import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { computeNet, formatPrefix, parsePrefix, type RunningConfig } from "@bgp-tycoon/net";
import { decodeState, encodeState } from "./codec.ts";
import { createGame, type GameEngine } from "./engine.ts";
import { send } from "./mail.ts";
import { kit, m2Done, namesOf } from "./playkit.ts";
import { RIR_POOLS } from "./registry/registry.ts";
import { byTeam } from "./cast.ts";
import type { UpstreamSpec } from "./world/names.ts";

/** The first block the RIR assigns: the start of its IPv4 pool. */
const EXTRA = formatPrefix({ ...parsePrefix(RIR_POOLS[4])!, len: 24 });
const LONG = "Hosting platform expansion: 180 customer VMs need public addresses this quarter.";

function game(): GameEngine {
  const g = createGame();
  g.newGame(7);
  return g;
}

/** The first router up with the first upstream (IPv4 only), announcing its prefixes plus `EXTRA`. */
function withA(): GameEngine {
  const g = game();
  const k = kit(g);
  const bird = k.birdA({ v6: false }).replace(/(protocol static \{ ipv4; route [^;]+ blackhole;)/, `$1 route ${EXTRA} blackhole;`);
  for (const [path, text] of Object.entries({ "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": bird })) g.writeFile(k.r1, path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) g.shell(k.r1, "t", cmd);
  return g;
}

/** Prefixes the first upstream has from the player, as `traceroute`/`birdc` would see them after the engine recomputes. */
function atUpstream(g: GameEngine): string[] {
  const s = decodeState(g.save());
  const configs: Record<string, RunningConfig | null> = {};
  for (const d of s.world.devices) configs[d.id] = d.applied;
  for (const d of s.world.ai) configs[d.id] = d.config;
  const net = computeNet(s.world.topology, configs);
  const n = s.names;
  return (net.rib.get(n.upstreams[0]!.id) ?? []).filter((r) => r.source === "bgp" && r.bgp?.asPath[0] === n.asn).map((r) => formatPrefix(r.prefix));
}

describe("registry API", () => {
  test("registryView: opening resources registered and RPKI-valid; the application rules", () => {
    const g = game();
    const n = namesOf(g);
    const v = g.registryView();
    expect(v.asn).toBe(n.asn);
    expect(v.allocations.map((a) => a.prefix)).toEqual([n.prefix4, n.prefix6]);
    expect(v.routes.map((r) => [r.prefix, r.origin, r.rov])).toEqual([
      [n.prefix4, n.asn, "valid"],
      [n.prefix6, n.asn, "valid"],
    ]);
    expect(v.roas.length).toBe(2);
    expect(v.asSet).toEqual({ name: `AS${n.asn}:AS-CUSTOMERS`, members: [] });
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
    expect(v.allocations.map((a) => a.prefix)).toContain(EXTRA);
    expect(g.view().mail.map((m) => english(m.subject))).toContain(`[rir1] IPv4 assignment approved: ${EXTRA}`);
    expect(() => g.rirReply("rir1", LONG)).toThrow("rir1 is not waiting for information");
    expect(g.rirReply(short.id, LONG).state).toBe("pending");
  });

  test("route objects and ROAs change what the upstream accepts at once", () => {
    const g = withA();
    // Hold EXTRA without registering it.
    const asn = namesOf(g).asn;
    g.rirApply(4, 24, LONG);
    for (let i = 0; i < 10 && g.registryView().applications[0]!.state !== "approved"; i++) g.endDay();
    expect(atUpstream(g)).not.toContain(EXTRA);
    expect(() => g.routeAdd("10.0.0.0/24", asn)).toThrow("10.0.0.0/24 is not inside your allocations");
    expect(g.routeAdd(EXTRA, asn)).toEqual({ prefix: EXTRA, origin: asn, holder: "self" });
    expect(atUpstream(g)).toContain(EXTRA);
    expect(g.registryView().routes.find((r) => r.prefix === EXTRA)!.rov).toBe("notfound");
    g.roaAdd(EXTRA, 24, 65000);
    expect(g.registryView().routes.find((r) => r.prefix === EXTRA)!.rov).toBe("invalid");
    expect(atUpstream(g)).not.toContain(EXTRA);
    g.roaRemove(EXTRA, 24, 65000);
    expect(atUpstream(g)).toContain(EXTRA);
    expect(() => g.roaRemove(EXTRA, 24, 65000)).toThrow("no such ROA");
    g.routeRemove(EXTRA, asn);
    expect(atUpstream(g)).not.toContain(EXTRA);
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
    const g = game();
    const [a, b] = namesOf(g).upstreams as [UpstreamSpec, UpstreamSpec];
    const sv = g.suppliersView();
    expect(sv.map((s) => [s.name, s.asn, s.site, s.quote.commitMbps, s.quote.commitRate, s.cabled])).toEqual([
      [a.name, a.asn, `portal.${a.domain}`, 600, 1.85, true],
      [b.name, b.asn, `portal.${b.domain}`, 600, 2.55, false],
    ]);
  });

  test("ixView: route servers and members, the upstreams among them, sorted by ASN", () => {
    const g = game();
    const n = namesOf(g);
    const ix = g.ixView();
    const lan4 = n.ix.lan4.replace(/0\/24$/, "");
    const lan6 = n.ix.lan6.replace(/\/64$/, "");
    expect([ix.name, ix.site, ix.member]).toEqual([`${n.ix.name} (${n.ix.short})`, `my.${n.ix.domain}`, false]);
    expect(ix.routeServers.map((r) => r.v4)).toEqual([`${lan4}1`, `${lan4}2`]);
    const members = [...n.upstreams, ...n.ix.members].sort((x, y) => x.asn - y.asn);
    expect(ix.members.map((m) => m.asn)).toEqual(members.map((m) => m.asn));
    const first = members[0]!;
    expect(ix.members[0]).toEqual({ name: first.name, asn: first.asn, policy: first.policy, routeServer: "routeServer" in first ? first.routeServer : false, v4: `${lan4}10`, v6: `${lan6}a:1` });
    expect(ix.requests).toEqual([]);
  });

  test("ixView: peering request mails are listed, and their senders join the member list", () => {
    const g = game();
    const s = decodeState(g.save());
    const [j1, j2] = s.names.ix.joiners as [{ name: string; asn: number }, { name: string; asn: number }];
    for (const { name } of [j1, j2, j1]) send(s, { thread: `ix-${s.day}`, subject: tx("mail.peering.subject", { name }), ...byTeam({ name, domain: "x.net" }, "peering", tx("mail.peering.body", { name, company: s.company, ix: s.names.ix.short })) });
    g.load(encodeState(s));
    const ix = g.ixView();
    expect(ix.requests).toEqual([
      { day: 1, ...j1 },
      { day: 1, ...j2 },
      { day: 1, ...j1 },
    ]);
    const joined = ix.members.filter((m) => m.name === j1.name || m.name === j2.name);
    expect(joined.map((m) => [m.name, m.asn, m.policy, m.routeServer])).toEqual([j1, j2].sort((x, y) => x.asn - y.asn).map((j) => [j.name, j.asn, "open", true]));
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
    [namesOf(g).prefix4, "you"],
    [namesOf(g).prefix6, "you"],
    [c.prefix4, c.name],
    [c.prefix6, c.name],
  ]);
  expect(v.roas.at(-1)!.maintainer).toBe(c.name);
});
