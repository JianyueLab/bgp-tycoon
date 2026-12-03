/**
 * Chapter 5 checks against the simulation and the running configs: ROAs that make our and our customers' prefixes
 * valid, route origin validation on every eBGP import, import limits on customer and peer sessions, and our own
 * more-specifics of the victim's prefix at an upstream.
 */
import { afOf, parseCidr, parsePrefix, prefixCovers, runPolicy, type Af, type BgpSession, type NetState, type Policy, type PolicyRoute, type Prefix, type RoaDb, type Route } from "@bgp-tycoon/net";
import { compileBird, compileSet } from "@bgp-tycoon/persona";
import { liveCustomers } from "../faults/kinds.ts";
import { customerById } from "../faults/overlay.ts";
import { rov } from "../registry/index.ts";
import type { GameState } from "../state.ts";
import { AGGREGATES } from "../world.ts";

const pfx = (s: string): Prefix => parsePrefix(s)!;
const afOfPrefix = (p: Prefix): Af => afOf(p.addr);

/** Prefixes that need a ROA: every allocation we hold, and every live customer's prefixes, with the origin each needs. */
export function roaTargets(s: GameState): { prefix: string; asn: number; holder: string }[] {
  return [
    ...s.registry.allocations.map((a) => ({ prefix: a.prefix, asn: s.registry.asn, holder: "self" })),
    ...liveCustomers(s).flatMap((c) => [c.prefix4, c.prefix6].map((prefix) => ({ prefix, asn: c.asn, holder: c.id }))),
  ];
}

/** The targets whose announcement by the right origin is not RPKI valid by the registry's ROAs. */
export const roasMissing = (s: GameState): { prefix: string; asn: number; holder: string }[] => roaTargets(s).filter((t) => rov(s.registry, t.prefix, t.asn) !== "valid");

const players = (s: GameState) => s.world.devices.filter((d) => d.applied?.bgp);

/** eBGP sessions of a player router, from its running config. */
export const ebgpSessions = (s: GameState, dev: string): BgpSession[] => {
  const cfg = s.world.devices.find((d) => d.id === dev)?.applied?.bgp;
  return cfg ? cfg.sessions.filter((x) => x.peerAs !== cfg.localAs) : [];
};

/** ROA tables a policy validates against. */
function roaTables(p: Policy): string[] {
  if (p.kind !== "rules") return [];
  return [...new Set(p.rules.flatMap((r) => r.match.flatMap((m) => (m.kind === "roa" ? m.tables : []))))];
}

const route = (prefix: Prefix, asPath: number[]): PolicyRoute => ({
  prefix,
  source: "bgp",
  attrs: { asPath: [...asPath], origin: "igp", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [] },
});

/** A route this session would bring in: one it brought in (or had filtered), else a customer's own prefix, else a documentation prefix. */
function probeRoute(s: GameState, net: NetState, dev: string, x: BgpSession, af: Af): { prefix: Prefix; asPath: number[] } {
  const ours = (r: Route) => r.proto === x.name && r.bgp !== null && afOfPrefix(r.prefix) === af;
  const seen = [...(net.rib.get(dev) ?? []), ...(net.filtered.get(dev) ?? [])].find(ours);
  if (seen?.bgp && seen.bgp.asPath.length > 0) return { prefix: seen.prefix, asPath: seen.bgp.asPath };
  const c = s.business.customers.find((k) => k.asn === x.peerAs);
  if (c) return { prefix: pfx(af === 4 ? c.prefix4 : c.prefix6), asPath: [c.asn] };
  return { prefix: pfx(af === 4 ? "192.0.2.0/24" : "2001:db8::/32"), asPath: [x.peerAs] };
}

/** Why a router's eBGP imports do not validate yet, or null when every one of them drops RPKI-invalid routes. */
export type RovGap = { dev: string; session: string | null; af: Af | null; why: "noCache" | "noCheck" | "accepts" };

/**
 * Route origin validation on every eBGP import of every player router, by the running configs and the network:
 * each eBGP family's import policy validates against ROA tables that an Established RPKI cache filled, and a route
 * that one of those tables makes invalid (the session's own kind of route, with another origin) is rejected.
 * Returns the first gap, or null when there is none (and at least one eBGP session exists).
 */
export function rovGap(s: GameState, net: NetState): RovGap | null {
  let any = false;
  for (const d of players(s)) {
    const sessions = ebgpSessions(s, d.id);
    if (sessions.length === 0) continue;
    any = true;
    const db = net.roa.get(d.id);
    const filled = (t: string, af: Af) => (db?.get(t)?.af === af && db.get(t)!.roas.length > 0) || false;
    if (!net.rpki.some((r) => r.dev === d.id && r.info === "established")) return { dev: d.id, session: null, af: null, why: "noCache" };
    for (const x of sessions) {
      for (const f of x.families) {
        const tables = roaTables(f.import).filter((t) => filled(t, f.af));
        if (tables.length === 0) return { dev: d.id, session: x.name, af: f.af, why: "noCheck" };
        const probe = probeRoute(s, net, d.id, x, f.af);
        const origin = probe.asPath.at(-1)!;
        // Every validating table says: this prefix belongs to another AS.
        const invalid: RoaDb = new Map(tables.map((t) => [t, { af: f.af, roas: [{ prefix: probe.prefix, maxLen: probe.prefix.len, asn: origin === 64496 ? 64497 : 64496, caches: [] }] }]));
        if (runPolicy(f.import, route(probe.prefix, probe.asPath), invalid)) return { dev: d.id, session: x.name, af: f.af, why: "accepts" };
      }
    }
  }
  return any ? null : { dev: s.names.routers[0]!, session: null, af: null, why: "noCheck" };
}

// --- Import limits ---------------------------------------------------------------------------------------------

/** One family's route limits as the routers will hold them (BIRD `import limit` / `receive limit`, vendor-x `prefix-limit`). */
interface Limit {
  max: number;
  action: string;
}

let limitsProbe: boolean | null = null;

/**
 * Whether the routers take import limits yet: a BIRD config with `import limit` and a vendor-x one with
 * `prefix-limit` both compile. Until they do, the limits step of chapter 5 is skipped.
 */
export function limitsSupported(): boolean {
  if (limitsProbe !== null) return limitsProbe;
  const conf = `router id 192.0.2.1;
protocol bgp probe {
  local as 64500;
  neighbor 192.0.2.2 as 64501;
  ipv4 { import all; export none; import limit 10 action block; };
}`;
  const bird = compileBird(conf, { ifaces: ["eth1"], interfaces: [{ name: "eth1", up: true, mtu: 1500, addrs: [parseCidr("192.0.2.1/24")!] }] });
  const vx = compileSet(
    ["set protocols bgp group probe type external", "set protocols bgp group probe peer-as 64501", "set protocols bgp group probe neighbor 192.0.2.2 family inet unicast prefix-limit maximum 10 teardown"].join("\n"),
    { hostname: "probe" },
  );
  limitsProbe = bird.ok && vx.ok;
  return limitsProbe;
}

const isLimit = (v: unknown): v is Limit => typeof v === "object" && v !== null && "max" in v && typeof v.max === "number" && "action" in v && typeof v.action === "string";

/**
 * The limit that protects a family: an import limit, or a receive limit, that does more than warn. Read without
 * the config type knowing `limits`, so the check works before and after the routers support them.
 */
function familyLimit(f: BgpSession["families"][number]): Limit | null {
  const limits: unknown = "limits" in f ? f.limits : undefined;
  if (typeof limits !== "object" || limits === null) return null;
  const found = [("import" in limits && limits.import) || null, ("receive" in limits && limits.receive) || null].find((x) => isLimit(x) && x.action !== "warn");
  return isLimit(found) ? found : null;
}

/** Routes per family an upstream's full table has here: the aggregates, its own specific and every IX member's prefix. */
export const fullTable = (s: GameState, af: Af): number => AGGREGATES.filter((a) => afOfPrefix(pfx(a)) === af).length + 1 + s.names.ix.members.length;

export type LimitGap = { dev: string; session: string; af: Af; why: "none" | "high" | "down" };

/** Customer and peer sessions (customers, IX route servers and members), by peer AS. */
export function customerOrPeer(s: GameState, peerAs: number): boolean {
  return liveCustomers(s).some((c) => c.asn === peerAs) || peerAs === s.names.ix.rsAsn || s.names.ix.members.some((m) => m.asn === peerAs);
}

/**
 * Every customer and peer session family has a limit below a full table that blocks, restarts or disables the
 * session, and the session is still Established under it. Returns the first gap, or null.
 */
export function limitGap(s: GameState, net: NetState): LimitGap | null {
  for (const d of players(s)) {
    for (const x of ebgpSessions(s, d.id).filter((k) => customerOrPeer(s, k.peerAs))) {
      for (const f of x.families) {
        const l = familyLimit(f);
        if (!l) return { dev: d.id, session: x.name, af: f.af, why: "none" };
        if (l.max < 1 || l.max >= fullTable(s, f.af)) return { dev: d.id, session: x.name, af: f.af, why: "high" };
        if (net.sessions.find((k) => k.dev === d.id && k.name === x.name)?.state !== "Established") return { dev: d.id, session: x.name, af: f.af, why: "down" };
      }
    }
  }
  return null;
}

// --- Competing more-specifics ------------------------------------------------------------------------------------

/**
 * Whether an upstream hears our more-specifics of the victim's IPv4 prefix: a route for a longer prefix inside it
 * whose path starts with our AS, accepted or dropped by the upstream's filters.
 */
export function competing(s: GameState, net: NetState): boolean {
  const c = customerById(s, s.ch5.victim);
  if (!c) return false;
  const victim = pfx(c.prefix4);
  return s.names.upstreams.some((u) =>
    [...(net.rib.get(u.id) ?? []), ...(net.filtered.get(u.id) ?? [])].some((r) => r.bgp !== null && r.bgp.asPath[0] === s.names.asn && r.prefix.len > victim.len && prefixCovers(victim, r.prefix)),
  );
}


