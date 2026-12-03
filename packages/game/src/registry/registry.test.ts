import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { computeNet, formatPrefix, parsePrefix, type RunningConfig } from "@bgp-tycoon/net";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState } from "../engine.ts";
import { publishRpki } from "../rpki/index.ts";
import type { GameState } from "../state.ts";
import { kit } from "../playkit.ts";
import { DEFAULT_COMPANY, newNames } from "../world/names.ts";
import { RIR_POOLS } from "./registry.ts";
import { addRoa, addRoute, apply, newRegistry, registryAct, removeRoa, removeRoute, reply, rirMorning, rov, setAsSetMembers, type RegistryState } from "./index.ts";

const LONG = "Hosting platform expansion: 180 customer VMs need public addresses this quarter.";
/** The player's resources in `newState(1)`. */
const N1 = newNames(1, DEFAULT_COMPANY);
const ASN = N1.asn;
/** Block `k` of length `len` counted from the start of `cidr` (`k` = 0 is the first). */
const block = (cidr: string, k: number, len: number): string => {
  const p = parsePrefix(cidr)!;
  const width = typeof p.addr === "number" ? 32 : 128;
  return formatPrefix(typeof p.addr === "number" ? { addr: p.addr + k * 2 ** (width - len), len } : { addr: p.addr + BigInt(k) * (1n << BigInt(width - len)), len });
};
const P4 = N1.prefix4;
const P6 = N1.prefix6;
const P4_LO = block(P4, 0, 25);
const P4_HI = block(P4, 1, 25);
/** A block the player holds beyond its opening prefixes. */
const EXTRA = block(RIR_POOLS[4], 0, 24);
const fresh = (seed = 1): RegistryState => newRegistry({ asn: ASN, prefixes: [P4, P6], seed });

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
    expect(app.prefix).toBe(EXTRA);
    expect(reg.allocations.map((a) => a.prefix)).toContain(EXTRA);
    // The next one does not overlap.
    const b = apply(reg, 10, { af: 4, len: 23, justification: LONG });
    if (!b.ok) throw new Error(english(b.error));
    rirMorning(reg, 20);
    expect(b.value.prefix).toBe(block(RIR_POOLS[4], 1, 23));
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
    expect(big.value.prefix).toBe(block(RIR_POOLS[4], 0, 23));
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
    expect(mail.map((m) => english(m.subject))).toContain(`[rir1] IPv6 assignment approved: ${block(RIR_POOLS[6], 0, 48)}`);
  });
});

describe("ROA and IRR objects", () => {
  test("CRUD inside own space; foreign space refused for the player but accepted for a customer", () => {
    const reg = fresh();
    expect(addRoa(reg, { prefix: P4, maxLen: 25, asn: ASN }).ok).toBe(true);
    expect(addRoa(reg, { prefix: P4, maxLen: 25, asn: ASN }).ok).toBe(false);
    expect(addRoa(reg, { prefix: P4, maxLen: 23, asn: ASN }).ok).toBe(false);
    expect(addRoa(reg, { prefix: "192.0.2.0/24", maxLen: 24, asn: ASN }).ok).toBe(false);
    expect(removeRoa(reg, { prefix: P4, maxLen: 25, asn: ASN })).toBe(true);
    expect(removeRoa(reg, { prefix: P4, maxLen: 25, asn: ASN })).toBe(false);
    expect(addRoute(reg, { prefix: P4_HI, origin: ASN }).ok).toBe(true);
    expect(addRoute(reg, { prefix: "198.18.5.0/24", origin: 65010 }).ok).toBe(false);
    expect(addRoute(reg, { prefix: "198.18.5.0/24", origin: 65010, holder: "c1" }).ok).toBe(true);
    expect(removeRoute(reg, { prefix: P4_HI, origin: ASN })).toBe(true);
    expect(setAsSetMembers(reg, [65010, 65010, 64999]).ok).toBe(true);
    expect(reg.asSet.members).toEqual([64999, 65010]);
  });

  test("origin validation", () => {
    const reg = fresh();
    expect(rov(reg, P4, ASN)).toBe("valid");
    expect(rov(reg, P4_LO, ASN)).toBe("invalid");
    expect(rov(reg, P4, 65000)).toBe("invalid");
    expect(rov(reg, "192.0.2.0/24", ASN)).toBe("notfound");
  });
});

/** The first router up with the first upstream, announcing its two prefixes plus `extra` (static blackholes). */
function withA(extra: string[]): GameState {
  const g = createGame();
  g.newGame(7);
  const k = kit(g);
  const statics = extra.map((p) => ` route ${p} blackhole;`).join("");
  const bird = k.birdA().replace(/(protocol static \{ ipv4; route [^;]+ blackhole;)/, `$1${statics}`);
  for (const [path, text] of Object.entries({ "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": bird })) g.writeFile(k.r1, path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) g.shell(k.r1, "t", cmd);
  return decodeState(g.save());
}

/** BGP prefixes the first upstream holds from the player. */
function atUpstream(s: GameState): string[] {
  const configs: Record<string, RunningConfig | null> = {};
  for (const d of s.world.devices) configs[d.id] = d.applied;
  for (const d of s.world.ai) configs[d.id] = d.config;
  const net = computeNet(s.world.topology, configs);
  return (net.rib.get(s.names.upstreams[0]!.id) ?? []).filter((r) => r.source === "bgp" && r.bgp?.asPath[0] === s.names.asn).map((r) => formatPrefix(r.prefix));
}

describe("IRR/ROA filters in the network core", () => {
  test("new game: the upstream accepts exactly the registered opening prefixes", () => {
    const s = withA([]);
    expect(atUpstream(s).sort()).toEqual([s.names.prefix4, s.names.prefix6].sort());
    expect(newState(1).world.ai.find((d) => d.id === N1.upstreams[0]!.id)!.config.bgp!.sessions[0]!.families[0]!.import.kind).toBe("rules");
  });

  test("an approved prefix is dropped until registered, then accepted; a ROA-invalid one is dropped once the ROA is published", () => {
    const s = withA([EXTRA]);
    s.registry.allocations.push({ prefix: EXTRA, day: 1 });
    expect(atUpstream(s)).not.toContain(EXTRA);
    expect(registryAct(s, { kind: "addRoute", prefix: EXTRA, origin: s.names.asn }).ok).toBe(true);
    expect(atUpstream(s)).toContain(EXTRA);
    // A ROA for another origin makes the route invalid, from the caches' next publication.
    expect(registryAct(s, { kind: "addRoa", prefix: EXTRA, maxLen: 24, asn: 65000 }).ok).toBe(true);
    expect(atUpstream(s)).toContain(EXTRA);
    publishRpki(s);
    expect(atUpstream(s)).not.toContain(EXTRA);
    expect(registryAct(s, { kind: "addRoa", prefix: EXTRA, maxLen: 24, asn: s.names.asn }).ok).toBe(true);
    expect(atUpstream(s)).not.toContain(EXTRA);
    publishRpki(s);
    expect(atUpstream(s)).toContain(EXTRA);
    // Removing the route object drops it again.
    expect(registryAct(s, { kind: "removeRoute", prefix: EXTRA, origin: s.names.asn }).ok).toBe(true);
    expect(atUpstream(s)).not.toContain(EXTRA);
  });

  test("route-server sessions facing the player are regenerated too; others are untouched", () => {
    const s = newState(1);
    const peer = (peerAs: number) => ({ name: `p${peerAs}`, peer: 1, peerAs, source: null, multihop: false, rrClient: false, families: [{ af: 4 as const, import: { kind: "all" as const }, export: { kind: "all" as const }, nextHopSelf: false }] });
    s.world.ai.push({ id: "rs1", role: "routeserver", config: { hostname: "rs1", routerId: 1, interfaces: [], statics: [], ospf: [], bgp: { localAs: 65500, sessions: [peer(ASN), peer(65001)] }, originate: [], originateOspf: false } });
    registryAct(s, { kind: "setAsSet", members: [] });
    const rs = s.world.ai.find((d) => d.id === "rs1")!.config.bgp!.sessions;
    expect(rs[0]!.families[0]!.import.kind).toBe("rules");
    expect(rs[1]!.families[0]!.import.kind).toBe("all");
  });
});
