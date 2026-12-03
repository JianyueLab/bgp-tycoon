import type { BgpSession, LimitDir, RunningConfig } from "./config.ts";
import type { Fib } from "./fib.ts";
import { traceFrom } from "./forward.ts";
import { afOf, compareIp, formatIp, prefixContains, prefixKey, prefixOf, type Af, type IpAddr, type Prefix } from "./ip.ts";
import { connectedIface, type L2 } from "./l2.ts";
import { runPolicy } from "./policy.ts";
import type { RoaDb } from "./rpki.ts";
import { PREFERENCE, type BgpAttrs, type NextHop, type Origin, type Route, type RouteSource } from "./route.ts";

export type SessionStateName = "Idle" | "Connect" | "Active" | "Established";

/**
 * Why a session is in its state:
 * - `noSource` (Idle): the configured source address is not on this device.
 * - `noRoute` (Idle): no route to the neighbour; for single-hop eBGP, not on a connected network.
 * - `timeout` (Connect): packets do not make it to the neighbour and back.
 * - `refused` (Active): the neighbour has no session for our address (TCP RST).
 * - `badPeerAs` (Active): an OPEN carried an unexpected AS. `local`: we rejected the neighbour's AS `as`;
 *   `remote`: the neighbour rejected our AS `as`.
 */
export type SessionInfo =
  | { code: "established" }
  | { code: "noSource" }
  | { code: "noRoute" }
  | { code: "timeout" }
  | { code: "refused" }
  | { code: "badPeerAs"; side: "local" | "remote"; as: number }
  /**
   * A route limit with action `restart` or `disable` took the session down. `local`: our limit in direction `dir`;
   * `remote`: the neighbour's (it sent a Cease NOTIFICATION). `trips`: times in a row the limit took it down;
   * `fresh`: how many of those happened in this computation (0 while it stays down from before).
   */
  | { code: "limit"; side: "local" | "remote"; dir: LimitDir; action: "restart" | "disable"; trips: number; fresh: number };

/**
 * What a device remembers of a BGP session's route limits between computations. The caller keeps it: the network
 * has no clock.
 */
export interface BgpLimitMemory {
  dev: string;
  name: string;
  /** Times a route limit took the session down so far (vendor-x `Flaps`). */
  flaps: number;
  /** The limit that took the session down last and `trips` (times in a row); null once it came back. */
  down: { dir: LimitDir; action: "restart" | "disable"; trips: number } | null;
  /** It stays down: the protocol is disabled, or its restart delay is not over. Otherwise it reconnects and is checked again. */
  hold: boolean;
  /** On reconnecting and going over the limit again: how many trips that counts for (those since the last one). Default 1. */
  cycles?: number;
}

export interface SessionFamily {
  af: Af;
  /** Routes accepted by the import policy. */
  imported: number;
  /** Routes rejected by the import policy. */
  filtered: number;
  /** Prefixes the export policy sends to the neighbour (`birdc show route export`); the count is its length. */
  exported: Prefix[];
  /** Imported routes that are the BGP best path. */
  preferred: number;
  /** Directions whose route limit is over its maximum (BIRD `[HIT]`). */
  limitHit: LimitDir[];
}

export interface SessionState {
  dev: string;
  name: string;
  state: SessionStateName;
  info: SessionInfo;
  ebgp: boolean;
  peer: IpAddr;
  peerAs: number;
  /** The AS this side runs the session as: the router's, or the session's local AS (the one it came up with). */
  localAs: number;
  /** Local address of the connection (or the one that would be used). */
  localAddr: IpAddr | null;
  peerDev: string | null;
  peerRouterId: number | null;
  /** Negotiated families; empty unless Established. */
  families: SessionFamily[];
  /** Times route limits took this session down, kept across computations by `BgpLimitMemory`. */
  flaps: number;
}

export interface BgpResult {
  sessions: SessionState[];
  /** Every BGP route per device (Adj-RIB-In after import), the BGP best path first per prefix. */
  routes: Map<string, Route[]>;
  /** The round cap was hit without convergence. */
  oscillating: boolean;
  /** M6: per device, routes its import policies rejected (BIRD `show route filtered`, Junos hidden routes), in session order. */
  filtered: Map<string, Route[]>;
}

export const BGP_ROUND_CAP = 64;

const STATE_OF: Record<SessionInfo["code"], SessionStateName> = {
  established: "Established",
  noSource: "Idle",
  noRoute: "Idle",
  timeout: "Connect",
  refused: "Active",
  badPeerAs: "Active",
  limit: "Idle",
};

interface Pair {
  dev: string;
  s: BgpSession;
  ebgp: boolean;
  peerDev: string;
  t: BgpSession;
  local: IpAddr;
  egress: string | null;
  afs: Af[];
  /** The AS this side runs the session as (with `alias`, the one the neighbour expected). */
  as: number;
}

/** ASes a session may send in its OPEN, preferred first: its local AS (and with `alias` the router's), or the router's. */
const openAses = (s: BgpSession, global: number): number[] => (!s.localAs ? [global] : s.localAs.alias ? [s.localAs.asn, global] : [s.localAs.asn]);

/** ASes prepended to an update sent over an eBGP session that runs as `as`; `own`: a route this router originates. */
function prependOut(s: BgpSession, as: number, global: number, own: boolean): number[] {
  const la = s.localAs;
  if (!la || as === global) return [global];
  return la.alias || la.separate || la.noPrependGlobal || own ? [la.asn] : [la.asn, global];
}

/** What best path selection looks at. */
export interface PathCandidate {
  attrs: BgpAttrs;
  /** Learned over eBGP. */
  ebgp: boolean;
  /** IGP metric to the next hop; `null` (unresolvable) is never selected. */
  igpMetric: number | null;
  peerRouterId: number;
  peerAddr: IpAddr;
}

interface Cand extends PathCandidate {
  prefix: Prefix;
  key: string;
  /** Set for routes originated on this device. */
  local: RouteSource | null;
  pair: Pair | null;
  nexthop: NextHop;
}

/**
 * RFC 4271 best path: highest local-pref, shortest AS path, lowest origin, lowest MED among routes from the
 * same neighbour AS (missing MED = 0), eBGP over iBGP, lowest IGP metric, lowest router id (originator id
 * when reflected), shortest cluster list, lowest peer address.
 */
export function bestPath<C extends PathCandidate>(cands: readonly C[], localAs: number): C | null {
  let pool = cands.filter((c) => c.igpMetric !== null);
  if (pool.length === 0) return null;
  const keep = (score: (c: C) => number) => {
    if (pool.length < 2) return;
    const min = Math.min(...pool.map(score));
    pool = pool.filter((c) => score(c) === min);
  };
  const neighborAs = (c: C) => c.attrs.asPath[0] ?? localAs;
  keep((c) => -c.attrs.localPref);
  keep((c) => c.attrs.asPath.length);
  keep((c) => ORIGIN_RANK[c.attrs.origin]);
  pool = pool.filter((c) => !pool.some((o) => neighborAs(o) === neighborAs(c) && (o.attrs.med ?? 0) < (c.attrs.med ?? 0)));
  keep((c) => (c.ebgp ? 0 : 1));
  keep((c) => c.igpMetric!);
  keep((c) => c.attrs.originatorId ?? c.peerRouterId);
  keep((c) => c.attrs.clusterList.length);
  pool.sort((a, b) => compareIp(a.peerAddr, b.peerAddr));
  return pool[0]!;
}

type Conn = { ok: true; peerDev: string; t: BgpSession; local: IpAddr; egress: string | null } | { ok: false; info: SessionInfo; local: IpAddr | null };

const ORIGIN_RANK: Record<Origin, number> = { igp: 0, egp: 1, incomplete: 2 };

/** A session's Adj-RIB-In: accepted routes, rejected counts per family, and the rejected routes. */
interface AdjIn {
  cands: Cand[];
  filtered: number[];
  dropped: Cand[];
  /** Per family, the receive/import limits gone over. */
  hits: LimitDir[][];
}

/**
 * BGP: session states from reachability over the IGP FIBs, then path-vector propagation to a fixed point
 * (devices updated in topology order each round) with RFC 4271 best path selection. `roaDbs`: each device's ROA
 * tables for `roa` policy matches (none: every route is unknown). `memory`: what route limits did before; a held
 * session stays down, its neighbour seeing the Cease it got.
 */
export function computeBgp(
  l2: L2,
  igpFibs: ReadonlyMap<string, Fib>,
  igpRoutes: ReadonlyMap<string, Route[]>,
  roaDbs?: ReadonlyMap<string, RoaDb>,
  memory: readonly BgpLimitMemory[] = [],
  /** Sessions route limits took down, by `dev\0name`: computed by rerunning until no new limit trips. */
  tripped: ReadonlyMap<string, SessionInfo & { code: "limit" }> = new Map(),
): BgpResult {
  const mem = new Map(memory.map((m) => [`${m.dev}\0${m.name}`, m]));
  const down = new Map(tripped);
  for (const [key, m] of mem) {
    if (m.hold && m.down && !down.has(key)) down.set(key, { code: "limit", side: "local", dir: m.down.dir, action: m.down.action, trips: m.down.trips, fresh: 0 });
  }
  const devs = [...l2.ifaces.keys()];
  const cfgOf = (dev: string): RunningConfig | null => l2.configs[dev] ?? null;
  const owns = (dev: string, addr: IpAddr): boolean => l2.ifaces.get(dev)?.some((i) => i.admin && i.addrs.some((a) => a.addr === addr)) ?? false;
  const addrOn = (dev: string, iface: string | null, af: Af): IpAddr | null => {
    const list = l2.ifaces.get(dev) ?? [];
    const pick = (i: (typeof list)[number] | undefined) => i?.addrs.find((a) => afOf(a.addr) === af)?.addr ?? null;
    return pick(list.find((i) => i.name === iface)) ?? list.filter((i) => i.admin).map(pick).find((a) => a !== null) ?? null;
  };

  const connect = (dev: string, s: BgpSession): Conn => {
    const bgp = cfgOf(dev)!.bgp!;
    const af = afOf(s.peer);
    const fail = (info: SessionInfo, local: IpAddr | null): Conn => ({ ok: false, info, local });
    let local: IpAddr | null = null;
    if (s.source !== null) {
      if (afOf(s.source) !== af || !owns(dev, s.source)) return fail({ code: "noSource" }, s.source);
      local = s.source;
    }
    let egress: string | null;
    if (!openAses(s, bgp.localAs).includes(s.peerAs) && !s.multihop) {
      const ifc = connectedIface(l2, dev, s.peer);
      if (!ifc) return fail({ code: "noRoute" }, local);
      egress = ifc.name;
      local ??= ifc.addrs.find((a) => afOf(a.addr) === af && prefixContains(prefixOf(a.addr, a.len), s.peer))!.addr;
    } else {
      const r = igpFibs.get(dev)?.lookup(s.peer)?.value;
      if (r?.nexthop.kind !== "iface") return fail({ code: "noRoute" }, local);
      egress = r.nexthop.iface;
      local ??= addrOn(dev, egress, af);
      if (local === null) return fail({ code: "noRoute" }, null);
    }
    const there = traceFrom(l2, igpFibs, dev, s.peer);
    const peerDev = there.hops.at(-1)!.dev;
    if (there.outcome !== "delivered" || peerDev === dev) return fail({ code: there.hops.length === 1 ? "noRoute" : "timeout" }, local);
    const back = traceFrom(l2, igpFibs, peerDev, local);
    if (back.outcome !== "delivered" || back.hops.at(-1)!.dev !== dev) return fail({ code: "timeout" }, local);
    const pb = cfgOf(peerDev)?.bgp;
    const t = pb?.sessions.find((x) => x.peer === local);
    if (!pb || !t || (t.source !== null && t.source !== s.peer)) return fail({ code: "refused" }, local);
    if (!openAses(t, pb.localAs).includes(t.peerAs) && !t.multihop && !connectedIface(l2, peerDev, local)) return fail({ code: "refused" }, local);
    if (!openAses(t, pb.localAs).includes(s.peerAs)) return fail({ code: "badPeerAs", side: "local", as: openAses(t, pb.localAs)[0]! }, local);
    if (!openAses(s, bgp.localAs).includes(t.peerAs)) return fail({ code: "badPeerAs", side: "remote", as: openAses(s, bgp.localAs)[0]! }, local);
    return { ok: true, peerDev, t, local, egress };
  };

  // Sessions: established when either side's connection succeeds.
  const sk = (dev: string, name: string) => `${dev}\0${name}`;
  const conns = new Map<string, Conn>();
  const incoming = new Map<string, { from: string; s: BgpSession; egress: string | null }>();
  for (const dev of devs) {
    for (const s of cfgOf(dev)?.bgp?.sessions ?? []) {
      const c = connect(dev, s);
      conns.set(sk(dev, s.name), c);
      if (c.ok) incoming.set(sk(c.peerDev, c.t.name), { from: dev, s, egress: c.egress });
    }
  }
  const all = new Map<string, Pair>();
  for (const dev of devs) {
    const bgp = cfgOf(dev)?.bgp;
    for (const s of bgp?.sessions ?? []) {
      const c = conns.get(sk(dev, s.name))!;
      let pair: Omit<Pair, "afs"> | null = null;
      if (c.ok) pair = { dev, s, ebgp: s.peerAs !== c.t.peerAs, peerDev: c.peerDev, t: c.t, local: c.local, egress: c.egress, as: c.t.peerAs };
      else {
        const inc = incoming.get(sk(dev, s.name));
        if (inc) {
          const r = igpFibs.get(dev)?.lookup(s.peer)?.value;
          const egress = connectedIface(l2, dev, s.peer)?.name ?? (r?.nexthop.kind === "iface" ? r.nexthop.iface : null);
          pair = { dev, s, ebgp: s.peerAs !== inc.s.peerAs, peerDev: inc.from, t: inc.s, local: inc.s.peer, egress, as: inc.s.peerAs };
        }
      }
      if (pair) {
        const theirs = new Set(pair.t.families.map((f) => f.af));
        all.set(sk(dev, s.name), { ...pair, afs: s.families.map((f) => f.af).filter((af) => theirs.has(af)) });
      }
    }
  }
  // A session a limit took down is closed on both sides: the neighbour got its Cease.
  for (const [key, info] of [...down]) {
    const p = all.get(key);
    if (info.side !== "local" || !p) continue;
    const peerKey = sk(p.peerDev, p.t.name);
    if (!down.has(peerKey)) down.set(peerKey, { ...info, side: "remote" });
  }
  const pairs = new Map([...all].filter(([key]) => !down.has(key)));

  // Non-BGP routes per device: a BGP route for such a prefix is not exported; originate needs one.
  const igpKeys = new Map<string, Map<string, RouteSource>>();
  for (const dev of devs) {
    const m = new Map<string, RouteSource>();
    for (const r of igpRoutes.get(dev) ?? []) if (r.best) m.set(prefixKey(r.prefix), r.source);
    igpKeys.set(dev, m);
  }
  const locals = new Map<string, Cand[]>();
  for (const dev of devs) {
    const list: Cand[] = [];
    const cfg = cfgOf(dev);
    const offer = (prefix: Prefix, src: RouteSource): void => {
      // BIRD marks routes from non-BGP protocols ORIGIN incomplete.
      const attrs: BgpAttrs = { asPath: [], origin: "incomplete", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [] };
      list.push({ prefix, key: prefixKey(prefix), attrs, ebgp: false, peerRouterId: cfg!.routerId, peerAddr: 0, local: src, pair: null, igpMetric: 0, nexthop: { kind: "unreachable" } });
    };
    for (const p of cfg?.originate ?? []) {
      const prefix = prefixOf(p.addr, p.len);
      const key = prefixKey(prefix);
      const src = igpKeys.get(dev)!.get(key);
      if (!src || list.some((c) => c.key === key)) continue;
      offer(prefix, src);
    }
    if (cfg?.originateOspf) {
      for (const r of igpRoutes.get(dev) ?? []) {
        const key = prefixKey(r.prefix);
        if (r.best && r.source === "ospf" && !list.some((c) => c.key === key)) offer(r.prefix, "ospf");
      }
    }
    locals.set(dev, list);
  }

  const best = new Map<string, Map<string, Cand>>(devs.map((d) => [d, new Map()]));
  const adjIn = new Map<string, AdjIn>();
  const routerId = (dev: string) => cfgOf(dev)?.routerId ?? 0;

  /** Bumped whenever a device's best paths change. */
  const version = new Map<string, number>(devs.map((d) => [d, 0]));
  const exportCache = new Map<string, { v: number; list: Cand[] }>();
  const exportCands = (dev: string): Cand[] => {
    const v = version.get(dev)!;
    const hit = exportCache.get(dev);
    if (hit?.v === v) return hit.list;
    const list = [...locals.get(dev)!];
    const igp = igpKeys.get(dev)!;
    for (const [key, c] of best.get(dev)!) if (!igp.has(key)) list.push(c);
    exportCache.set(dev, { v, list });
    return list;
  };

  /** Advertisements `p.dev` sends over `p` in family `af` before its export limit. */
  const advertiseAll = (p: Pair, af: Af): { prefix: Prefix; key: string; attrs: BgpAttrs }[] => {
    const cfg = cfgOf(p.dev)!;
    const localAs = cfg.bgp!.localAs;
    const fam = p.s.families.find((f) => f.af === af)!;
    const policy = fam.export;
    const self = afOf(p.local) === af ? p.local : addrOn(p.dev, p.egress, af);
    const out: { prefix: Prefix; key: string; attrs: BgpAttrs }[] = [];
    for (const c of exportCands(p.dev)) {
      if (afOf(c.prefix.addr) !== af) continue;
      if (c.pair && c.pair.s === p.s) continue;
      const learnedIbgp = c.pair !== null && !c.pair.ebgp;
      if (learnedIbgp && !p.ebgp && !c.pair!.s.rrClient && !p.s.rrClient) continue;
      const attrs: BgpAttrs = { ...c.attrs, asPath: [...c.attrs.asPath], communities: c.attrs.communities.map(([a, b]) => [a, b]), largeCommunities: c.attrs.largeCommunities.map(([a, b, d]) => [a, b, d]), clusterList: [...c.attrs.clusterList] };
      if (p.ebgp && c.pair) attrs.med = null;
      if (!runPolicy(policy, { prefix: c.prefix, source: c.local ?? "bgp", attrs }, roaDbs?.get(p.dev))) continue;
      if (p.ebgp) {
        // A route server is transparent to its clients: no AS prepended, next hop kept (own routes still get ours).
        if (!p.s.rsClient) attrs.asPath = [...prependOut(p.s, p.as, localAs, c.pair === null), ...attrs.asPath];
        if (!p.s.rsClient || !c.pair) attrs.nextHop = self;
        attrs.localPref = 100;
        attrs.originatorId = null;
        attrs.clusterList = [];
      } else {
        if (!c.pair || fam.nextHopSelf) attrs.nextHop = self;
        if (learnedIbgp) {
          attrs.originatorId ??= routerId(c.pair!.peerDev);
          attrs.clusterList = [cfg.routerId, ...attrs.clusterList];
        }
      }
      out.push({ prefix: c.prefix, key: c.key, attrs });
    }
    return out;
  };
  /** What `p.dev` sends over `p` in family `af`: with an export limit that blocks, only the first `max` routes. */
  const advertise = (p: Pair, af: Af): { prefix: Prefix; key: string; attrs: BgpAttrs }[] => {
    const out = advertiseAll(p, af);
    const lim = p.s.families.find((f) => f.af === af)!.limits?.export;
    return lim?.action === "block" && out.length > lim.max ? out.slice(0, lim.max) : out;
  };
  const exportHit = (p: Pair, af: Af): boolean => {
    const lim = p.s.families.find((f) => f.af === af)!.limits?.export;
    return lim !== undefined && advertiseAll(p, af).length > lim.max;
  };

  /** Per device, the ASes eBGP loop detection looks for: its own and every (non-separate) local AS configured on it. */
  const loopAses = new Map<string, number[]>();
  const ownAses = (dev: string): number[] => {
    let list = loopAses.get(dev);
    if (!list) {
      const bgp = cfgOf(dev)!.bgp!;
      list = [bgp.localAs, ...bgp.sessions.flatMap((x) => (x.localAs && !x.localAs.separate ? [x.localAs.asn] : []))];
      loopAses.set(dev, list);
    }
    return list;
  };
  const receive = (p: Pair): AdjIn => {
    const cfg = cfgOf(p.dev)!;
    const la = p.s.localAs;
    const loops = la?.separate ? [la.asn] : ownAses(p.dev);
    // Junos `local-as` without `private` or `alias`: received routes carry the local AS.
    const inbound = p.ebgp && la && !la.private && !la.alias && !la.separate && p.as === la.asn ? la.asn : null;
    const back = pairs.get(sk(p.peerDev, p.t.name));
    const cands: Cand[] = [];
    const dropped: Cand[] = [];
    const filtered: number[] = [];
    const hits: LimitDir[][] = [];
    for (const af of p.afs) {
      let rejected = 0;
      const hit = new Set<LimitDir>();
      if (back && back.peerDev === p.dev) {
        const fam = p.s.families.find((f) => f.af === af)!;
        const lim = fam.limits;
        // BIRD counts the routes received and kept (rejected ones only with keep filtered) and the routes imported.
        let rx = 0;
        let imp = 0;
        for (const adv of advertise(back, af)) {
          const attrs = adv.attrs;
          if (p.ebgp ? attrs.asPath.some((a) => loops.includes(a)) : attrs.originatorId === cfg.routerId || attrs.clusterList.includes(cfg.routerId)) continue;
          if (lim?.receive && rx >= lim.receive.max) {
            hit.add("receive");
            // Blocked by the receive limit: forgotten.
            if (lim.receive.action === "block") continue;
          }
          if (p.ebgp) attrs.localPref = 100;
          let accepted = runPolicy(fam.import, { prefix: adv.prefix, source: "bgp", attrs }, roaDbs?.get(p.dev));
          if (accepted && lim?.import && imp >= lim.import.max) {
            hit.add("import");
            // Blocked by the import limit: handled like a filtered route.
            if (lim.import.action === "block") accepted = false;
          }
          if (accepted) imp++;
          if (accepted || fam.keepFiltered) rx++;
          if (!accepted) rejected++;
          if (inbound !== null) attrs.asPath = [inbound, ...attrs.asPath];
          const nh = attrs.nextHop;
          if (accepted && nh !== null && owns(p.dev, nh)) continue;
          const r = nh === null ? undefined : igpFibs.get(p.dev)?.lookup(nh)?.value;
          const resolved = r?.nexthop.kind === "iface" ? r.nexthop : null;
          (accepted ? cands : dropped).push({
            prefix: adv.prefix,
            key: adv.key,
            attrs,
            ebgp: p.ebgp,
            peerRouterId: routerId(p.peerDev),
            peerAddr: p.s.peer,
            local: null,
            pair: p,
            igpMetric: resolved ? r!.metric : null,
            nexthop: resolved ? { kind: "iface", iface: resolved.iface, via: r!.source === "direct" ? nh : resolved.via } : { kind: "unreachable" },
          });
        }
      }
      filtered.push(rejected);
      hits.push([...hit]);
    }
    return { cands, filtered, dropped, hits };
  };

  const signature = (c: Cand): string =>
    [c.pair!.s.name, c.attrs.asPath.join(" "), c.attrs.localPref, c.attrs.med, c.attrs.origin, c.attrs.communities.join(" "), c.attrs.largeCommunities.join(" "), c.attrs.nextHop === null ? "-" : formatIp(c.attrs.nextHop), c.igpMetric, c.attrs.originatorId, c.attrs.clusterList.join(" ")].join("|");

  // Gauss-Seidel rounds. A device's Adj-RIB-In from a peer only changes when that peer's best paths
  // change, so received routes are cached against the peer's version.
  const seen = new Map<string, number>();
  let oscillating = true;
  for (let round = 0; round < BGP_ROUND_CAP; round++) {
    let changed = false;
    for (const dev of devs) {
      const bgp = cfgOf(dev)?.bgp;
      if (!bgp) continue;
      let stale = round === 0;
      for (const s of bgp.sessions) {
        const p = pairs.get(sk(dev, s.name));
        if (!p || seen.get(sk(dev, s.name)) === version.get(p.peerDev)) continue;
        seen.set(sk(dev, s.name), version.get(p.peerDev)!);
        adjIn.set(sk(dev, s.name), receive(p));
        stale = true;
      }
      if (!stale) continue;
      const byKey = new Map<string, Cand[]>();
      for (const s of bgp.sessions) {
        for (const c of adjIn.get(sk(dev, s.name))?.cands ?? []) {
          const list = byKey.get(c.key);
          if (list) list.push(c);
          else byKey.set(c.key, [c]);
        }
      }
      const prev = best.get(dev)!;
      const next = new Map<string, Cand>();
      for (const [key, list] of byKey) {
        const b = bestPath(list, bgp.localAs);
        if (b) next.set(key, b);
      }
      best.set(dev, next);
      if (next.size !== prev.size || [...next].some(([k, c]) => prev.get(k) === undefined || signature(prev.get(k)!) !== signature(c))) {
        changed = true;
        version.set(dev, version.get(dev)! + 1);
      }
    }
    if (!changed) {
      oscillating = false;
      break;
    }
  }

  // Limits with action restart or disable take their sessions down; the network is recomputed without them.
  const trips = new Map<string, SessionInfo & { code: "limit" }>();
  for (const [key, p] of pairs) {
    const got = adjIn.get(key);
    const trip = p.afs
      .flatMap((af, i) => {
        const lim = p.s.families.find((f) => f.af === af)!.limits;
        const over = (dir: LimitDir) => (dir === "export" ? exportHit(p, af) : (got?.hits[i]?.includes(dir) ?? false));
        return (["receive", "import", "export"] as const).flatMap((dir) => {
          const action = lim?.[dir]?.action;
          return (action === "restart" || action === "disable") && over(dir) ? [{ dir, action }] : [];
        });
      })
      .at(0);
    if (!trip) continue;
    const m = mem.get(key);
    const cycles = m?.cycles ?? 1;
    trips.set(key, { code: "limit", side: "local", ...trip, trips: (m?.down?.trips ?? 0) + cycles, fresh: cycles });
  }
  if (trips.size > 0) return computeBgp(l2, igpFibs, igpRoutes, roaDbs, memory, new Map([...down, ...trips]));

  // Outputs.
  const routes = new Map<string, Route[]>();
  const filteredRoutes = new Map<string, Route[]>();
  const sessions: SessionState[] = [];
  for (const dev of devs) {
    const bgp = cfgOf(dev)?.bgp;
    // The BGP best path first per prefix, then the others in session order.
    const first: Route[] = [];
    const out: Route[] = [];
    const rejected: Route[] = [];
    const devBest = best.get(dev)!;
    for (const s of bgp?.sessions ?? []) {
      const p = pairs.get(sk(dev, s.name));
      const c = conns.get(sk(dev, s.name))!;
      const myAs = p?.as ?? s.localAs?.asn ?? bgp!.localAs;
      const ebgp = s.peerAs !== myAs;
      const flaps = mem.get(sk(dev, s.name))?.flaps ?? 0;
      if (!p) {
        const lim = down.get(sk(dev, s.name));
        if (lim) {
          const local = lim.side === "local";
          sessions.push({ dev, name: s.name, state: local ? "Idle" : "Active", info: lim, ebgp, peer: s.peer, peerAs: s.peerAs, localAs: myAs, localAddr: c.local, peerDev: null, peerRouterId: null, families: [], flaps: flaps + (local ? lim.fresh : 0) });
          continue;
        }
        sessions.push({ dev, name: s.name, state: STATE_OF[c.ok ? "established" : c.info.code], info: c.ok ? { code: "established" } : c.info, ebgp, peer: s.peer, peerAs: s.peerAs, localAs: myAs, localAddr: c.local, peerDev: null, peerRouterId: null, families: [], flaps });
        continue;
      }
      const got = adjIn.get(sk(dev, s.name)) ?? { cands: [], filtered: p.afs.map(() => 0), dropped: [], hits: p.afs.map(() => []) };
      const back = pairs.get(sk(p.peerDev, p.t.name));
      const families = p.afs.map((af, i): SessionFamily => {
        const mine = got.cands.filter((x) => afOf(x.prefix.addr) === af);
        return {
          af,
          imported: mine.length,
          filtered: got.filtered[i] ?? 0,
          exported: back && back.peerDev === dev ? advertise(p, af).map((x) => x.prefix) : [],
          preferred: mine.filter((x) => devBest.get(x.key) === x).length,
          limitHit: [...(got.hits[i] ?? []), ...(exportHit(p, af) ? (["export"] as const) : [])],
        };
      });
      sessions.push({ dev, name: s.name, state: "Established", info: { code: "established" }, ebgp, peer: s.peer, peerAs: s.peerAs, localAs: myAs, localAddr: p.local, peerDev: p.peerDev, peerRouterId: routerId(p.peerDev), families, flaps });
      const route = (x: Cand): Route => ({
        prefix: x.prefix,
        source: "bgp",
        proto: s.name,
        nexthop: x.nexthop,
        metric: x.igpMetric ?? 0,
        pref: PREFERENCE.bgp,
        best: false,
        ospf: null,
        bgp: { ...x.attrs, ebgp: p.ebgp, peerAddr: s.peer, peerRouterId: routerId(p.peerDev), peerAs: s.peerAs, igpMetric: x.igpMetric },
      });
      for (const x of got.cands) (devBest.get(x.key) === x ? first : out).push(route(x));
      for (const x of got.dropped) rejected.push(route(x));
    }
    routes.set(dev, [...first, ...out]);
    if (rejected.length > 0) filteredRoutes.set(dev, rejected);
  }
  return { sessions, routes, oscillating, filtered: filteredRoutes };
}
