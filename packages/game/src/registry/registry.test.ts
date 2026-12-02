import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { computeNet, formatPrefix, type RunningConfig } from "@bgp-tycoon/net";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState } from "../engine.ts";
import type { GameState } from "../state.ts";
import { ETH1_NETWORK, LO_NETWORK } from "../testing.ts";
import { PLAYER, UPSTREAM_A } from "../world.ts";
import { addRoa, addRoute, apply, newRegistry, registryAct, removeRoa, removeRoute, reply, rirMorning, rov, setAsSetMembers, type RegistryState } from "./index.ts";

const LONG = "Hosting platform expansion: 180 customer VMs need public addresses this quarter.";
const fresh = (seed = 1): RegistryState => newRegistry({ asn: 64512, prefixes: ["203.0.113.0/24", "2001:db8:100::/48"], seed });

describe("RIR applications", () => {
  test("a good application is approved in 3–5 working days with the first free block; same seed, same day", () => {
    const run = (seed: number) => {
      const reg = fresh(seed);
      const a = apply(reg, 1, { af: 4, len: 24, justification: LONG });
      if (!a.ok) throw new Error(english(a.error));
      return { reg, app: a.value };
    };
    const { reg, app } = run(5);
    expect(app.dueDay).toBeGreaterThanOrEqual(4);
    expect(app.dueDay).toBeLessThanOrEqual(8);
    expect(run(5).app.dueDay).toBe(app.dueDay);
    expect(rirMorning(reg, app.dueDay - 1)).toEqual([]);
    const ev = rirMorning(reg, app.dueDay);
    expect(ev.map((e) => e.kind)).toEqual(["approved"]);
    expect(app.prefix).toBe("172.20.0.0/24");
    expect(reg.allocations.map((a) => a.prefix)).toContain("172.20.0.0/24");
    // The next one does not overlap.
    const b = apply(reg, 10, { af: 4, len: 23, justification: LONG });
    if (!b.ok) throw new Error(english(b.error));
    rirMorning(reg, 20);
    expect(b.value.prefix).toBe("172.20.2.0/23");
  });

  test("short justification or oversized request asks for information; a reply re-reviews", () => {
    const reg = fresh();
    const short = apply(reg, 1, { af: 6, len: 48, justification: "need space" });
    const big = apply(reg, 1, { af: 4, len: 20, justification: LONG });
    if (!short.ok || !big.ok) throw new Error("apply failed");
    expect(rirMorning(reg, 30).map((e) => [e.kind, e.app.id])).toEqual([
      ["info", short.value.id],
      ["info", big.value.id],
    ]);
    expect(reply(reg, 30, "rir99", { justification: LONG }).ok).toBe(false);
    const r = reply(reg, 30, big.value.id, { justification: LONG, len: 23 });
    if (!r.ok) throw new Error(english(r.error));
    expect(r.value.state).toBe("pending");
    rirMorning(reg, 40);
    expect(big.value.state).toBe("approved");
    expect(big.value.prefix).toBe("172.20.0.0/23");
    expect(apply(reg, 1, { af: 4, len: 8, justification: LONG }).ok).toBe(false);
  });

  test("the RIR answers by mail on the morning it is due", () => {
    const g = createGame();
    g.newGame(3);
    const before = g.view().mail.length;
    const s = decodeState(g.save());
    registryAct(s, { kind: "apply", af: 6, len: 48, justification: LONG });
    g.load(encodeState(s));
    for (let i = 0; i < 8; i++) g.endDay();
    const mail = g.view().mail.slice(before);
    expect(mail.some((m) => /rir1\] IPv6 assignment approved: 2001:db8:4000::\/48/.test(english(m.subject)))).toBe(true);
  });
});

describe("ROA and IRR objects", () => {
  test("CRUD inside own space; foreign space refused for the player but accepted for a customer", () => {
    const reg = fresh();
    expect(addRoa(reg, { prefix: "203.0.113.0/24", maxLen: 25, asn: 64512 }).ok).toBe(true);
    expect(addRoa(reg, { prefix: "203.0.113.0/24", maxLen: 25, asn: 64512 }).ok).toBe(false);
    expect(addRoa(reg, { prefix: "203.0.113.0/24", maxLen: 23, asn: 64512 }).ok).toBe(false);
    expect(addRoa(reg, { prefix: "192.0.2.0/24", maxLen: 24, asn: 64512 }).ok).toBe(false);
    expect(removeRoa(reg, { prefix: "203.0.113.0/24", maxLen: 25, asn: 64512 })).toBe(true);
    expect(removeRoa(reg, { prefix: "203.0.113.0/24", maxLen: 25, asn: 64512 })).toBe(false);
    expect(addRoute(reg, { prefix: "203.0.113.128/25", origin: 64512 }).ok).toBe(true);
    expect(addRoute(reg, { prefix: "198.18.5.0/24", origin: 65010 }).ok).toBe(false);
    expect(addRoute(reg, { prefix: "198.18.5.0/24", origin: 65010, holder: "c1" }).ok).toBe(true);
    expect(removeRoute(reg, { prefix: "203.0.113.128/25", origin: 64512 })).toBe(true);
    expect(setAsSetMembers(reg, [65010, 65010, 64999]).ok).toBe(true);
    expect(reg.asSet.members).toEqual([64999, 65010]);
  });

  test("origin validation", () => {
    const reg = fresh();
    expect(rov(reg, "203.0.113.0/24", 64512)).toBe("valid");
    expect(rov(reg, "203.0.113.0/25", 64512)).toBe("invalid");
    expect(rov(reg, "203.0.113.0/24", 65000)).toBe("invalid");
    expect(rov(reg, "192.0.2.0/24", 64512)).toBe("notfound");
  });
});

/** r1 up with upstream A, announcing its two prefixes plus `extra` (static blackholes). */
function withA(extra: string[]): GameState {
  const g = createGame();
  g.newGame(7);
  const statics = extra.map((p) => `route ${p} blackhole;`).join(" ");
  const bird = `router id 203.0.113.1;
protocol device {}
protocol static { ipv4; route 203.0.113.0/24 blackhole; ${statics} }
protocol static static6 { ipv6; route 2001:db8:100::/48 blackhole; }
filter announce { if source = RTS_STATIC then accept; reject; }
protocol bgp upstream_a { local as 64512; neighbor 198.51.100.0 as 64600; ipv4 { import all; export filter announce; }; }
protocol bgp upstream_a6 { local as 64512; neighbor 2001:db8:ffff:: as 64600; ipv6 { import all; export filter announce; }; }
`;
  for (const [path, text] of Object.entries({ "/etc/systemd/network/05-lo.network": LO_NETWORK, "/etc/systemd/network/10-eth1.network": ETH1_NETWORK, "/etc/bird/bird.conf": bird })) g.writeFile("r1", path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) g.shell("r1", "t", cmd);
  return decodeState(g.save());
}

/** BGP prefixes upstream A holds from the player. */
function atUpstream(s: GameState): string[] {
  const configs: Record<string, RunningConfig | null> = {};
  for (const d of s.world.devices) configs[d.id] = d.applied;
  for (const d of s.world.ai) configs[d.id] = d.config;
  const net = computeNet(s.world.topology, configs);
  return (net.rib.get(UPSTREAM_A.id) ?? []).filter((r) => r.source === "bgp" && r.bgp?.asPath[0] === PLAYER.asn).map((r) => formatPrefix(r.prefix));
}

describe("IRR/ROA filters in the network core", () => {
  test("new game: the upstream accepts exactly the registered opening prefixes", () => {
    expect(atUpstream(withA([])).sort()).toEqual(["2001:db8:100::/48", "203.0.113.0/24"]);
    expect(newState(1).world.ai.find((d) => d.id === UPSTREAM_A.id)!.config.bgp!.sessions[0]!.families[0]!.import.kind).toBe("rules");
  });

  test("an approved prefix is dropped until registered, then accepted; a ROA-invalid one is dropped", () => {
    const s = withA(["172.20.0.0/24"]);
    s.registry.allocations.push({ prefix: "172.20.0.0/24", day: 1 });
    expect(atUpstream(s)).not.toContain("172.20.0.0/24");
    expect(registryAct(s, { kind: "addRoute", prefix: "172.20.0.0/24", origin: 64512 }).ok).toBe(true);
    expect(atUpstream(s)).toContain("172.20.0.0/24");
    // A ROA for another origin makes the route invalid.
    expect(registryAct(s, { kind: "addRoa", prefix: "172.20.0.0/24", maxLen: 24, asn: 65000 }).ok).toBe(true);
    expect(atUpstream(s)).not.toContain("172.20.0.0/24");
    expect(registryAct(s, { kind: "addRoa", prefix: "172.20.0.0/24", maxLen: 24, asn: 64512 }).ok).toBe(true);
    expect(atUpstream(s)).toContain("172.20.0.0/24");
    // Removing the route object drops it again.
    expect(registryAct(s, { kind: "removeRoute", prefix: "172.20.0.0/24", origin: 64512 }).ok).toBe(true);
    expect(atUpstream(s)).not.toContain("172.20.0.0/24");
  });

  test("route-server sessions facing the player are regenerated too; others are untouched", () => {
    const s = newState(1);
    const peer = (peerAs: number) => ({ name: `p${peerAs}`, peer: 1, peerAs, source: null, multihop: false, rrClient: false, families: [{ af: 4 as const, import: { kind: "all" as const }, export: { kind: "all" as const }, nextHopSelf: false }] });
    s.world.ai.push({ id: "rs1", role: "routeserver", config: { hostname: "rs1", routerId: 1, interfaces: [], statics: [], ospf: [], bgp: { localAs: 65500, sessions: [peer(64512), peer(65001)] }, originate: [], originateOspf: false } });
    registryAct(s, { kind: "setAsSet", members: [] });
    const rs = s.world.ai.find((d) => d.id === "rs1")!.config.bgp!.sessions;
    expect(rs[0]!.families[0]!.import.kind).toBe("rules");
    expect(rs[1]!.families[0]!.import.kind).toBe("all");
  });
});
