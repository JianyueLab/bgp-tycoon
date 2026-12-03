import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { computeNet, formatPrefix, type RunningConfig } from "@bgp-tycoon/net";
import { decodeState, encodeState } from "./codec.ts";
import { createGame, type GameEngine } from "./engine.ts";
import { send } from "./mail.ts";
import { m2Done } from "./playkit.ts";
import { ETH1_NETWORK, LO_NETWORK } from "./testing.ts";
import { PLAYER, UPSTREAM_A } from "./world.ts";

const LONG = "Hosting platform expansion: 180 customer VMs need public addresses this quarter.";

function game(): GameEngine {
  const g = createGame();
  g.newGame(7);
  return g;
}

/** r1 up with upstream A, announcing its prefixes plus 172.20.0.0/24. */
function withA(): GameEngine {
  const g = game();
  const bird = `router id 203.0.113.1;
protocol device {}
protocol static { ipv4; route 203.0.113.0/24 blackhole; route 172.20.0.0/24 blackhole; }
protocol static static6 { ipv6; route 2001:db8:100::/48 blackhole; }
filter announce { if source = RTS_STATIC then accept; reject; }
protocol bgp upstream_a { local as 64512; neighbor 198.51.100.0 as 64600; ipv4 { import all; export filter announce; }; }
`;
  for (const [path, text] of Object.entries({ "/etc/systemd/network/05-lo.network": LO_NETWORK, "/etc/systemd/network/10-eth1.network": ETH1_NETWORK, "/etc/bird/bird.conf": bird })) g.writeFile("r1", path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) g.shell("r1", "t", cmd);
  return g;
}

/** Prefixes upstream A has from the player, as `traceroute`/`birdc` would see them after the engine recomputes. */
function atUpstream(g: GameEngine): string[] {
  const s = decodeState(g.save());
  const configs: Record<string, RunningConfig | null> = {};
  for (const d of s.world.devices) configs[d.id] = d.applied;
  for (const d of s.world.ai) configs[d.id] = d.config;
  const net = computeNet(s.world.topology, configs);
  return (net.rib.get(UPSTREAM_A.id) ?? []).filter((r) => r.source === "bgp" && r.bgp?.asPath[0] === PLAYER.asn).map((r) => formatPrefix(r.prefix));
}

describe("registry API", () => {
  test("registryView: opening resources registered and RPKI-valid; the application rules", () => {
    const v = game().registryView();
    expect(v.asn).toBe(64512);
    expect(v.allocations.map((a) => a.prefix)).toEqual(["203.0.113.0/24", "2001:db8:100::/48"]);
    expect(v.routes.map((r) => [r.prefix, r.origin, r.rov])).toEqual([
      ["203.0.113.0/24", 64512, "valid"],
      ["2001:db8:100::/48", 64512, "valid"],
    ]);
    expect(v.roas.length).toBe(2);
    expect(v.asSet).toEqual({ name: "AS64512:AS-CUSTOMERS", members: [] });
    expect(v.lens).toEqual({ 4: { min: 20, max: 24 }, 6: { min: 32, max: 48 } });
    expect(v.minJustification).toBe(40);
  });

  test("rirApply: approved by mail within 3–5 working days; rirReply re-submits an application asked for information", () => {
    const g = game();
    const app = g.rirApply(4, 24, LONG);
    expect(app).toMatchObject({ id: "rir1", state: "pending", prefix: null });
    expect(() => g.rirApply(4, 16, LONG)).toThrow("prefix length must be /20 to /24");
    const short = g.rirApply(6, 48, "need space");
    for (let i = 0; i < 10; i++) g.endDay();
    const v = g.registryView();
    expect(v.applications.map((a) => a.state)).toEqual(["approved", "info"]);
    expect(v.allocations.map((a) => a.prefix)).toContain("172.20.0.0/24");
    expect(g.view().mail.map((m) => english(m.subject))).toContain("[rir1] IPv4 assignment approved: 172.20.0.0/24");
    expect(() => g.rirReply("rir1", LONG)).toThrow("rir1 is not waiting for information");
    expect(g.rirReply(short.id, LONG).state).toBe("pending");
  });

  test("route objects and ROAs change what the upstream accepts at once", () => {
    const g = withA();
    // Hold 172.20.0.0/24 without registering it.
    g.rirApply(4, 24, LONG);
    for (let i = 0; i < 10 && g.registryView().applications[0]!.state !== "approved"; i++) g.endDay();
    expect(atUpstream(g)).not.toContain("172.20.0.0/24");
    expect(() => g.routeAdd("10.0.0.0/24", 64512)).toThrow("10.0.0.0/24 is not inside your allocations");
    expect(g.routeAdd("172.20.0.0/24", 64512)).toEqual({ prefix: "172.20.0.0/24", origin: 64512, holder: "self" });
    expect(atUpstream(g)).toContain("172.20.0.0/24");
    expect(g.registryView().routes.find((r) => r.prefix === "172.20.0.0/24")!.rov).toBe("notfound");
    g.roaAdd("172.20.0.0/24", 24, 65000);
    expect(g.registryView().routes.find((r) => r.prefix === "172.20.0.0/24")!.rov).toBe("invalid");
    expect(atUpstream(g)).not.toContain("172.20.0.0/24");
    g.roaRemove("172.20.0.0/24", 24, 65000);
    expect(atUpstream(g)).toContain("172.20.0.0/24");
    expect(() => g.roaRemove("172.20.0.0/24", 24, 65000)).toThrow("no such ROA");
    g.routeRemove("172.20.0.0/24", 64512);
    expect(atUpstream(g)).not.toContain("172.20.0.0/24");
  });

  test("as-set members are sorted and unique; objects maintained by a customer cannot be removed", () => {
    const g = game();
    expect(g.asSetSet([65002, 65001, 65002]).members).toEqual([65001, 65002]);
    expect(() => g.asSetSet([-1])).toThrow("bad ASN");
    const s = decodeState(g.save());
    s.registry.routes.push({ prefix: "192.0.2.0/24", origin: 65001, holder: "cust1" });
    g.load(encodeState(s));
    expect(() => g.routeRemove("192.0.2.0/24", 65001)).toThrow("the route object for 192.0.2.0/24 is maintained by cust1");
  });
});

describe("supplier API", () => {
  test("suppliersView: price lists, portal addresses and cabling", () => {
    const sv = game().suppliersView();
    expect(sv.map((s) => [s.name, s.asn, s.site, s.quote.commitMbps, s.quote.commitRate, s.cabled])).toEqual([
      ["Upstream A", 64600, "portal.upstream-a.net", 600, 1.85, true],
      ["Upstream B", 64700, "portal.upstream-b.net", 600, 2.55, false],
    ]);
  });

  test("ixView: route servers and members, the upstreams among them, sorted by ASN", () => {
    const ix = game().ixView();
    expect([ix.name, ix.site, ix.member]).toEqual(["City1-IX", "my.city1-ix.net", false]);
    expect(ix.routeServers.map((r) => r.v4)).toEqual(["185.0.10.1", "185.0.10.2"]);
    expect(ix.members.map((m) => m.asn)).toEqual([64600, 64700, 65010, 65020, 65030, 65040]);
    expect(ix.members[0]).toEqual({ name: "Upstream A", asn: 64600, policy: "selective", routeServer: false, v4: "185.0.10.10", v6: "2001:7f8:a10::a:1" });
    expect(ix.requests).toEqual([]);
  });

  test("ixView: peering request mails are listed, and their senders join the member list", () => {
    const g = game();
    const s = decodeState(g.save());
    for (const name of ["Kestrel CDN", "Puffin Social", "Kestrel CDN"]) send(s, { thread: `ix-${s.day}`, from: tx("sender.peering", { name, slug: "x" }), subject: tx("mail.peering.subject", { name }), body: tx("mail.peering.body", { name, company: s.company }) });
    g.load(encodeState(s));
    const ix = g.ixView();
    expect(ix.requests).toEqual([
      { day: 1, name: "Kestrel CDN", asn: 65100 },
      { day: 1, name: "Puffin Social", asn: 65101 },
      { day: 1, name: "Kestrel CDN", asn: 65100 },
    ]);
    expect(ix.members.slice(-2).map((m) => [m.name, m.asn, m.policy, m.routeServer])).toEqual([
      ["Kestrel CDN", 65100, "open", true],
      ["Puffin Social", 65101, "open", true],
    ]);
  });
});

test("registryView names the maintainer: you, or the customer whose LOA put its objects in the IRR", () => {
  const g = m2Done(1);
  g.endDay();
  g.quote("E-1", { portMbps: 1000, commitMbps: 200, commitRate: 6, burstRate: 7.8, termMonths: 12, deliveryDays: 15 });
  g.endDay();
  const c = g.businessView().customers[0]!;
  g.sendLoa(c.contract!);
  const v = g.registryView();
  expect(v.routes.map((r) => [r.prefix, r.maintainer])).toEqual([
    ["203.0.113.0/24", "you"],
    ["2001:db8:100::/48", "you"],
    [c.prefix4, c.name],
    [c.prefix6, c.name],
  ]);
  expect(v.roas.at(-1)!.maintainer).toBe(c.name);
});
