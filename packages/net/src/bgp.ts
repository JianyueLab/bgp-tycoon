import type { BgpSession, LimitDir, RunningConfig } from "./config.ts";
import type { Fib } from "./fib.ts";
import { cloneAttrs, newFilterLog, type FilterLog, type PolicyRoute } from "./filter.ts";
import { traceFrom } from "./forward.ts";
import { afOf, compareIp, formatIp, prefixContains, prefixKey, prefixOf, type Af, type IpAddr, type Prefix } from "./ip.ts";
import { connectedIface, resolveOnLink, type L2 } from "./l2.ts";
import { runPolicy } from "./policy.ts";
import type { RoaDb } from "./rpki.ts";
import { PREFERENCE, type BgpAttrs, type NextHop, type Origin, type Route } from "./route.ts";

export type SessionStateName = "Idle" | "Connect" | "Active" | "Established";

/**
 * Why a session is in its state:
 * - `noSource` (Idle): the configured source address is not on this device.
 * - `noRoute` (Idle): no route to the neighbour; for single-hop eBGP, not on a connected network.
 * - `timeout` (Connect): packets do not make it to the neighbour and back.
 * - `refused` (Active): the neighbour has no session for our address (TCP RST).
 * - `badPeerAs` (Active): an OPEN carried an unexpected AS. `local`: we rejected the neighbour's AS `as`;
 *   `remote`: the neighbour rejected our AS `as`.
 * - `disabled`: our protocol is disabled (`local`, Idle) or the neighbour's is (`remote`, Active: it sent an
 *   administrative shutdown).
 * - `waiting` (Idle): BIRD runs no device protocol, so it knows no interface to reach `addr` through.
 * - `passive` (Idle): BIRD `passive`, and the neighbour did not connect.
 * - `holdTimer` (Active): an UPDATE larger than the path MTU never arrives; the receiver's hold timer expires
 *   (`local`), the sender gets its NOTIFICATION (`remote`); the session comes up and goes down again.
 */
export type SessionInfo =
  | { code: "established" }
  | { code: "noSource" }
  | { code: "noRoute" }
  | { code: "disabled"; side: "local" | "remote" }
  | { code: "timeout" }
  | { code: "refused" }
  | { code: "badPeerAs"; side: "local" | "remote"; as: number }
  | { code: "waiting"; addr: IpAddr }
  | { code: "passive" }
  | { code: "holdTimer"; side: "local" | "remote" }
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
  /** add-paths as each side configured it, for the capabilities `show protocols all` lists. */
  addPaths?: { local: "rx" | "tx" | "both" | null; peer: "rx" | "tx" | "both" | null };
  /** Directions whose route limit is over its maximum (BIRD `[HIT]`). */
  limitHit: LimitDir[];
}

export interface SessionState {
  dev: string;
  name: string;
  state: SessionStateName;
  info: SessionInfo;
  /** BIRD `passive` and not Established: it waits for the neighbour to connect. */
  passive?: true;
  /** A spawned dynamic session: its listener's name. */
  dynamic?: string;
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
  /** Per device with program filters: what one more pass of them over the converged routes logged. */
  filterLog: Map<string, FilterLog>;
}

export const BGP_ROUND_CAP = 64;

/** What takes an established session down for a whole computation: a route limit, or a stalled UPDATE. */
type DownInfo = Extract<SessionInfo, { code: "limit" | "holdTimer" }>;

/** RFC 1997 well-known communities. */
export const NO_EXPORT: [number, number] = [65535, 65281];
export const NO_ADVERTISE: [number, number] = [65535, 65282];
export const NO_EXPORT_SUBCONFED: [number, number] = [65535, 65283];

const carries = (attrs: BgpAttrs, [a, b]: [number, number]): boolean => attrs.communities.some(([x, y]) => x === a && y === b);

/** fe80::/10. */
const isLinkLocal = (a: IpAddr): boolean => typeof a === "bigint" && a >> 118n === 0x3fan;

/** BGP's largest message (RFC 4271). */
const MAX_MESSAGE = 4096;

/** A path attribute on the wire: flags, type, length (two bytes past 255), value. */
const attrBytes = (value: number): number => (value > 255 ? 4 : 3) + value;

/**
 * The largest UPDATE packet a session sends for `adv` (routes of family `af`), with `headers` bytes of IP and TCP:
 * routes with identical attributes share an UPDATE (split at 4096 bytes); attributes are counted as encoded (IPv6
 * routes in MP_REACH_NLRI), each prefix as `1 + ceil(len / 8)` bytes. 0 when nothing is sent.
 */
export function updatePacketSize(adv: readonly { prefix: Prefix; attrs: BgpAttrs; pathId?: number }[], af: Af, ibgp: boolean, headers: number): number {
  const groups = new Map<string, { attrs: BgpAttrs; nlri: number }>();
  for (const a of adv) {
    const x = a.attrs;
    const key = [x.asPath.join(" "), x.confed?.join(" ") ?? "", x.origin, x.med, ibgp ? x.localPref : "", x.communities.join(" "), x.largeCommunities.join(" "), x.nextHop === null ? "" : formatIp(x.nextHop), x.originatorId, x.clusterList.join(" ")].join("|");
    const g = groups.get(key) ?? { attrs: x, nlri: 0 };
    // add-paths puts a four-byte path identifier in front of each prefix.
    g.nlri += 1 + Math.ceil(a.prefix.len / 8) + (a.pathId === undefined ? 0 : 4);
    groups.set(key, g);
  }
  let largest = 0;
  for (const { attrs: x, nlri } of groups.values()) {
    const segments = (x.asPath.length > 0 ? 2 + 4 * x.asPath.length : 0) + (x.confed?.length ? 2 + 4 * x.confed.length : 0);
    let attrs = attrBytes(1) + attrBytes(segments);
    if (x.med !== null) attrs += attrBytes(4);
    if (ibgp) attrs += attrBytes(4);
    if (x.communities.length > 0) attrs += attrBytes(4 * x.communities.length);
    if (x.largeCommunities.length > 0) attrs += attrBytes(12 * x.largeCommunities.length);
    if (x.originatorId !== null) attrs += attrBytes(4);
    if (x.clusterList.length > 0) attrs += attrBytes(4 * x.clusterList.length);
    // IPv4: NEXT_HOP and NLRI after the attributes; IPv6: both inside MP_REACH_NLRI (AFI, SAFI, next hop, reserved).
    const body = af === 4 ? attrs + attrBytes(4) + nlri : attrs + attrBytes(5 + 16 + nlri);
    largest = Math.max(largest, Math.min(MAX_MESSAGE, 23 + body));
  }
  return largest === 0 ? 0 : largest + headers;
}

const STATE_OF: Record<Exclude<SessionInfo["code"], "disabled">, SessionStateName> = {
  established: "Established",
  noSource: "Idle",
  noRoute: "Idle",
  timeout: "Connect",
  refused: "Active",
  badPeerAs: "Active",
  limit: "Idle",
  waiting: "Idle",
  passive: "Idle",
  holdTimer: "Active",
};

const stateOf = (info: SessionInfo): SessionStateName => (info.code === "disabled" ? (info.side === "local" ? "Idle" : "Active") : STATE_OF[info.code]);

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
  /** A confederation member session: eBGP between member ASes, internal for local-pref, MED and next hop. */
  member: boolean;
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
  /** Set for routes originated on this device: the non-BGP route it comes from. */
  local: Route | null;
  pair: Pair | null;
  nexthop: NextHop;
  /** add-paths: the path identifier it was received with. */
  pathId?: number;
}

/** An UPDATE entry: with add-paths, its path identifier. */
interface Advert {
  prefix: Prefix;
  key: string;
  attrs: BgpAttrs;
  pathId?: number;
}

/** Whether `mode` lets a side send (`tx`) or receive (`rx`) several paths. */
const addPathMode = (mode: "rx" | "tx" | "both" | undefined, dir: "rx" | "tx"): boolean => mode === dir || mode === "both";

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

/** `at`: on a Bad peer AS, the neighbour's session (`sk` key) the connection reached. */
type Conn = { ok: true; peerDev: string; t: BgpSession; local: IpAddr; egress: string | null } | { ok: false; info: SessionInfo; local: IpAddr | null; at?: string };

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
  /** Sessions route limits or stalled UPDATEs took down, by `dev\0name`: computed by rerunning until none is new. */
  tripped: ReadonlyMap<string, DownInfo> = new Map(),
  /** Kernel FIBs: BGP's TCP connections follow the kernel's routes (default: BIRD's own). */
  kernelFibs: ReadonlyMap<string, Fib> = igpFibs,
): BgpResult {
  const mem = new Map(memory.map((m) => [`${m.dev}\0${m.name}`, m]));
  const down = new Map<string, DownInfo>(tripped);
  for (const [key, m] of mem) {
    if (m.hold && m.down && !down.has(key)) down.set(key, { code: "limit", side: "local", dir: m.down.dir, action: m.down.action, trips: m.down.trips, fresh: 0 });
  }
  const devs = [...l2.ifaces.keys()];
  const owns = (dev: string, addr: IpAddr): boolean => l2.ifaces.get(dev)?.some((i) => i.admin && i.addrs.some((a) => a.addr === addr)) ?? false;
  const addrOn = (dev: string, iface: string | null, af: Af): IpAddr | null => {
    const list = l2.ifaces.get(dev) ?? [];
    const pick = (i: (typeof list)[number] | undefined) => i?.addrs.find((a) => afOf(a.addr) === af)?.addr ?? null;
    return pick(list.find((i) => i.name === iface)) ?? list.filter((i) => i.admin).map(pick).find((a) => a !== null) ?? null;
  };
  /** The source address `dev` connects from over `s`: its configured one, the connected one, or the egress one. */
  const sourceOf = (dev: string, s: BgpSession): IpAddr | null => {
    if (s.source !== null) return s.source;
    const af = afOf(s.peer);
    const on = connectedIface(l2, dev, s.peer)?.addrs.find((a) => afOf(a.addr) === af && prefixContains(prefixOf(a.addr, a.len), s.peer));
    if (on) return on.addr;
    const r = kernelFibs.get(dev)?.lookup(s.peer)?.value;
    return r?.nexthop.kind === "iface" ? addrOn(dev, r.nexthop.iface, af) : null;
  };
  // Dynamic neighbours (BIRD `neighbor range`, proto/bgp/bgp.c bgp_spawn): each remote session aimed at an address of
  // the listener's router, from an address in the range and with the listener's AS, spawns a passive session named
  // `<dynamic name><N>` with the listener's channels, in topology order.
  const spawned = new Map<string, RunningConfig>();
  for (const dev of devs) {
    const base = l2.configs[dev];
    const listeners = base?.bgp?.sessions.filter((s) => s.range) ?? [];
    if (listeners.length === 0) continue;
    const extra: BgpSession[] = [];
    const counts = new Map<string, number>();
    for (const other of devs) {
      const ob = l2.configs[other]?.bgp;
      if (other === dev || !ob) continue;
      for (const s of ob.sessions) {
        if (s.range || !owns(dev, s.peer)) continue;
        const local = sourceOf(other, s);
        if (local === null || base!.bgp!.sessions.some((x) => !x.range && x.peer === local)) continue;
        const l = listeners.find((x) => prefixContains(x.range!, local) && x.peerAs === (s.localAs?.asn ?? ob.localAs));
        if (!l) continue;
        const prefix = l.dynamicName ?? "dynbgp";
        const n = (counts.get(prefix) ?? 0) + 1;
        counts.set(prefix, n);
        const { range: _range, dynamicName: _name, ...rest } = l;
        extra.push({ ...rest, name: `${prefix}${n}`, peer: local, passive: true, dynamic: l.name });
      }
    }
    spawned.set(dev, { ...base!, bgp: { ...base!.bgp!, sessions: [...base!.bgp!.sessions, ...extra] } });
  }
  const cfgOf = (dev: string): RunningConfig | null => spawned.get(dev) ?? l2.configs[dev] ?? null;
  /**
   * A BGP next hop through BIRD's table (IGP and connected routes): the resolved next hop and its metric. A link-local
   * next hop of a session bound to `iface` is on that interface.
   */
  const resolve = (dev: string, nh: IpAddr | null, iface?: string): { nexthop: NextHop; metric: number } | null => {
    if (iface !== undefined && nh !== null && isLinkLocal(nh)) return { nexthop: { kind: "iface", iface, via: nh }, metric: 0 };
    const r = nh === null ? undefined : igpFibs.get(dev)?.lookup(nh)?.value;
    if (r?.nexthop.kind !== "iface") return null;
    return { nexthop: { kind: "iface", iface: r.nexthop.iface, via: r.source === "direct" ? nh : r.nexthop.via }, metric: r.metric };
  };

  /** ASes `dev` may send in its OPEN over `s`: a confederation member speaks to outsiders as the confederation AS. */
  const ases = (dev: string, s: BgpSession): number[] => {
    const b = cfgOf(dev)!.bgp!;
    return b.confederation !== undefined && !s.confedMember && !s.localAs && s.peerAs !== b.localAs ? [b.confederation] : openAses(s, b.localAs);
  };

  const connect = (dev: string, s: BgpSession): Conn => {
    if (s.disabled) return { ok: false, info: { code: "disabled", side: "local" }, local: s.source };
    if (cfgOf(dev)!.device === false) return { ok: false, info: { code: "waiting", addr: s.peer }, local: s.source };
    // A dynamic listener only takes connections, in the sessions it spawns.
    if (s.passive || s.range) return { ok: false, info: { code: "passive" }, local: s.source };
    const af = afOf(s.peer);
    const fail = (info: SessionInfo, local: IpAddr | null): Conn => ({ ok: false, info, local });
    /** The neighbour's side of a connection that reached `peerDev` (on `farIface` for a link-local session). */
    const answer = (peerDev: string, local: IpAddr, egress: string | null, farIface?: string): Conn => {
      const pb = cfgOf(peerDev)?.bgp;
      const t = pb?.sessions.find((x) => x.peer === local && !x.range && (farIface === undefined || x.iface === farIface));
      if (!pb || !t || (t.source !== null && t.source !== s.peer)) return fail({ code: "refused" }, local);
      if (t.disabled) return fail({ code: "disabled", side: "remote" }, local);
      if (t.iface === undefined && !ases(peerDev, t).includes(t.peerAs) && !t.multihop && !connectedIface(l2, peerDev, local)) return fail({ code: "refused" }, local);
      // A BIRD without interfaces does not take the connection.
      if (cfgOf(peerDev)?.device === false) return fail({ code: "refused" }, local);
      if (!ases(peerDev, t).includes(s.peerAs)) return { ok: false, info: { code: "badPeerAs", side: "local", as: ases(peerDev, t)[0]! }, local, at: sk(peerDev, t.name) };
      if (!ases(dev, s).includes(t.peerAs)) return { ok: false, info: { code: "badPeerAs", side: "remote", as: ases(dev, s)[0]! }, local, at: sk(peerDev, t.name) };
      return { ok: true, peerDev, t, local, egress };
    };
    // A link-local neighbour: on its interface, from our link-local address there.
    if (s.iface !== undefined) {
      const ifc = l2.ifaces.get(dev)?.find((i) => i.name === s.iface && i.oper);
      if (!ifc?.ll) return fail({ code: "noRoute" }, null);
      const far = resolveOnLink(l2, ifc, s.peer);
      return far ? answer(far.dev, ifc.ll, ifc.name, far.iface) : fail({ code: "timeout" }, ifc.ll);
    }
    let local: IpAddr | null = null;
    if (s.source !== null) {
      if (afOf(s.source) !== af || !owns(dev, s.source)) return fail({ code: "noSource" }, s.source);
      local = s.source;
    }
    let egress: string | null;
    if (!ases(dev, s).includes(s.peerAs) && !s.multihop) {
      const ifc = connectedIface(l2, dev, s.peer);
      if (!ifc) return fail({ code: "noRoute" }, local);
      egress = ifc.name;
      local ??= ifc.addrs.find((a) => afOf(a.addr) === af && prefixContains(prefixOf(a.addr, a.len), s.peer))!.addr;
    } else {
      const r = kernelFibs.get(dev)?.lookup(s.peer)?.value;
      if (r?.nexthop.kind !== "iface") return fail({ code: "noRoute" }, local);
      egress = r.nexthop.iface;
      local ??= addrOn(dev, egress, af);
      if (local === null) return fail({ code: "noRoute" }, null);
    }
    const there = traceFrom(l2, kernelFibs, dev, s.peer);
    const peerDev = there.hops.at(-1)!.dev;
    if (there.outcome !== "delivered" || peerDev === dev) return fail({ code: there.hops.length === 1 ? "noRoute" : "timeout" }, local);
    const back = traceFrom(l2, kernelFibs, peerDev, local);
    if (back.outcome !== "delivered" || back.hops.at(-1)!.dev !== dev) return fail({ code: "timeout" }, local);
    return answer(peerDev, local, egress);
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
  // A passive side answers the neighbour's connection: an AS mismatch shows on both ends, the sides swapped.
  for (const c of conns.values()) {
    if (c.ok || c.info.code !== "badPeerAs" || c.at === undefined) continue;
    const mine = conns.get(c.at);
    if (mine && !mine.ok && mine.info.code === "passive") conns.set(c.at, { ...mine, info: { ...c.info, side: c.info.side === "local" ? "remote" : "local" } });
  }
  const all = new Map<string, Pair>();
  for (const dev of devs) {
    const bgp = cfgOf(dev)?.bgp;
    for (const s of bgp?.sessions ?? []) {
      const c = conns.get(sk(dev, s.name))!;
      let pair: Omit<Pair, "afs"> | null = null;
      const member = s.confedMember === true && bgp!.confederation !== undefined;
      if (c.ok) pair = { dev, s, ebgp: s.peerAs !== c.t.peerAs, peerDev: c.peerDev, t: c.t, local: c.local, egress: c.egress, as: c.t.peerAs, member };
      else {
        const inc = incoming.get(sk(dev, s.name));
        if (inc) {
          const r = kernelFibs.get(dev)?.lookup(s.peer)?.value;
          const egress = s.iface ?? connectedIface(l2, dev, s.peer)?.name ?? (r?.nexthop.kind === "iface" ? r.nexthop.iface : null);
          pair = { dev, s, ebgp: s.peerAs !== inc.s.peerAs, peerDev: inc.from, t: inc.s, local: inc.s.peer, egress, as: inc.s.peerAs, member };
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
  const igpKeys = new Map<string, Map<string, Route>>();
  for (const dev of devs) {
    const m = new Map<string, Route>();
    for (const r of igpRoutes.get(dev) ?? []) if (r.best) m.set(prefixKey(r.prefix), r);
    igpKeys.set(dev, m);
  }
  const locals = new Map<string, Cand[]>();
  for (const dev of devs) {
    const list: Cand[] = [];
    const cfg = cfgOf(dev);
    const offer = (r: Route): void => {
      // BIRD marks routes from non-BGP protocols ORIGIN incomplete.
      const attrs: BgpAttrs = { asPath: [], origin: "incomplete", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [] };
      list.push({ prefix: r.prefix, key: prefixKey(r.prefix), attrs, ebgp: false, peerRouterId: cfg!.routerId, peerAddr: 0, local: r, pair: null, igpMetric: 0, nexthop: r.nexthop });
    };
    for (const p of cfg?.originate ?? []) {
      const key = prefixKey(prefixOf(p.addr, p.len));
      const r = igpKeys.get(dev)!.get(key);
      if (!r || list.some((c) => c.key === key)) continue;
      offer(r);
    }
    if (cfg?.originateOspf) {
      for (const r of igpRoutes.get(dev) ?? []) {
        const key = prefixKey(r.prefix);
        if (r.best && r.source === "ospf" && !list.some((c) => c.key === key)) offer(r);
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
  /** add-paths: every usable path per prefix (the best first, then session order), numbered from 1 per prefix. */
  const allCache = new Map<string, { v: number; list: { c: Cand; id: number }[] }>();
  const allCands = (dev: string): { c: Cand; id: number }[] => {
    const v = version.get(dev)!;
    const hit = allCache.get(dev);
    if (hit?.v === v) return hit.list;
    const igp = igpKeys.get(dev)!;
    const others = new Map<string, Cand[]>();
    for (const s of cfgOf(dev)?.bgp?.sessions ?? []) {
      for (const c of adjIn.get(sk(dev, s.name))?.cands ?? []) if (c.igpMetric !== null) others.set(c.key, [...(others.get(c.key) ?? []), c]);
    }
    const list = locals.get(dev)!.map((c) => ({ c, id: 1 }));
    for (const [key, b] of best.get(dev)!) {
      if (igp.has(key)) continue;
      list.push({ c: b, id: 1 });
      let id = 1;
      for (const c of others.get(key) ?? []) if (c !== b) list.push({ c, id: ++id });
    }
    allCache.set(dev, { v, list });
    return list;
  };
  /** add-paths is negotiated from `p.dev` to its neighbour in family `af`: it may send, the neighbour may receive. */
  const sendsAll = (p: Pair, af: Af): boolean => addPathMode(p.s.families.find((f) => f.af === af)?.addPaths, "tx") && addPathMode(p.t.families.find((f) => f.af === af)?.addPaths, "rx");

  /** Advertisements `p.dev` sends over `p` in family `af` before its export limit. */
  const advertiseAll = (p: Pair, af: Af, log?: FilterLog): Advert[] => {
    const cfg = cfgOf(p.dev)!;
    const localAs = cfg.bgp!.localAs;
    const fam = p.s.families.find((f) => f.af === af)!;
    const policy = fam.export;
    const self = afOf(p.local) === af ? p.local : addrOn(p.dev, p.egress, af);
    const out: Advert[] = [];
    const all = sendsAll(p, af);
    for (const { c, id } of all ? allCands(p.dev) : exportCands(p.dev).map((c) => ({ c, id: 0 }))) {
      if (afOf(c.prefix.addr) !== af) continue;
      if (c.pair && c.pair.s === p.s) continue;
      const learnedIbgp = c.pair !== null && !c.pair.ebgp;
      if (learnedIbgp && !p.ebgp && !c.pair!.s.rrClient && !p.s.rrClient) continue;
      // Well-known communities on the route as it stands, before the export filter (BIRD's `interpret communities`):
      // NO_ADVERTISE goes to nobody, NO_EXPORT not out of the AS or confederation, NO_EXPORT_SUBCONFED not over eBGP
      // (confederation members included).
      if (carries(c.attrs, NO_ADVERTISE) || (p.ebgp && !p.member && carries(c.attrs, NO_EXPORT)) || (p.ebgp && carries(c.attrs, NO_EXPORT_SUBCONFED))) continue;
      const attrs = cloneAttrs(c.attrs);
      if (p.ebgp && !p.member && c.pair) attrs.med = null;
      const route: PolicyRoute = { prefix: c.prefix, source: c.local?.source ?? "bgp", attrs, nexthop: c.nexthop, ...(c.local?.ospf && { ospf: c.local.ospf.type }) };
      if (!runPolicy(policy, route, roaDbs?.get(p.dev), log)) continue;
      // A next hop the export filter set is kept; only `next hop self` overrides it (BIRD's bgp_use_next_hop).
      const keepHop = route.written?.has("bgp_next_hop") === true && !fam.nextHopSelf;
      if (p.member) {
        // RFC 5065: the member AS goes into AS_CONFED_SEQUENCE; local-pref, MED and next hop cross unchanged.
        attrs.confed = [localAs, ...(attrs.confed ?? [])];
        if (!keepHop && (!c.pair || fam.nextHopSelf)) attrs.nextHop = self;
        attrs.originatorId = null;
        attrs.clusterList = [];
      } else if (p.ebgp) {
        const confed = cfg.bgp!.confederation;
        // A route server is transparent to its clients: no AS prepended, next hop kept (own routes still get ours).
        // Out of a confederation, its segments are replaced by the confederation AS.
        if (confed !== undefined && !p.s.localAs) {
          delete attrs.confed;
          attrs.asPath = [confed, ...attrs.asPath];
        } else if (!p.s.rsClient) attrs.asPath = [...prependOut(p.s, p.as, localAs, c.pair === null), ...attrs.asPath];
        if (!keepHop && (!p.s.rsClient || !c.pair)) attrs.nextHop = self;
        attrs.localPref = 100;
        attrs.originatorId = null;
        attrs.clusterList = [];
      } else {
        if (!keepHop && (!c.pair || fam.nextHopSelf)) attrs.nextHop = self;
        if (learnedIbgp) {
          attrs.originatorId ??= routerId(c.pair!.peerDev);
          attrs.clusterList = [cfg.routerId, ...attrs.clusterList];
        }
      }
      out.push({ prefix: c.prefix, key: c.key, attrs, ...(all && { pathId: id }) });
    }
    return out;
  };
  /** What `p.dev` sends over `p` in family `af`: with an export limit that blocks, only the first `max` routes. */
  const advertise = (p: Pair, af: Af): Advert[] => {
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
  /** `log`: where program import filters write, for the log pass after convergence. */
  const receive = (p: Pair, log?: FilterLog): AdjIn => {
    const cfg = cfgOf(p.dev)!;
    const la = p.s.localAs;
    const confed = cfg.bgp!.confederation;
    const loops = la?.separate ? [la.asn] : confed !== undefined ? [...ownAses(p.dev), confed] : ownAses(p.dev);
    const allowed = p.s.allowLocalAs === "all" ? Number.POSITIVE_INFINITY : (p.s.allowLocalAs ?? 0);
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
          // A confederation member drops routes that already passed its member AS.
          const looped = p.member ? (attrs.confed?.includes(cfg.bgp!.localAs) ?? false) || attrs.asPath.includes(confed!) : attrs.asPath.filter((a) => loops.includes(a)).length > allowed;
          if (p.ebgp ? looped : attrs.originatorId === cfg.routerId || attrs.clusterList.includes(cfg.routerId)) continue;
          if (lim?.receive && rx >= lim.receive.max) {
            hit.add("receive");
            // Blocked by the receive limit: forgotten.
            if (lim.receive.action === "block") continue;
          }
          if (p.ebgp && !p.member) attrs.localPref = p.s.defaultLocalPref ?? 100;
          // gw and ifname in the import filter: the next hop as received, resolved.
          const pre = resolve(p.dev, attrs.nextHop, p.s.iface);
          let accepted = runPolicy(fam.import, { prefix: adv.prefix, source: "bgp", attrs, ...(pre && { nexthop: pre.nexthop }) }, roaDbs?.get(p.dev), log);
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
          const res = resolve(p.dev, nh, p.s.iface);
          (accepted ? cands : dropped).push({
            prefix: adv.prefix,
            key: adv.key,
            attrs,
            // Confederation members count as internal in best-path selection.
            ebgp: p.ebgp && !p.member,
            peerRouterId: routerId(p.peerDev),
            peerAddr: p.s.peer,
            local: null,
            pair: p,
            igpMetric: res ? res.metric : null,
            nexthop: res ? res.nexthop : { kind: "unreachable" },
            ...(adv.pathId !== undefined && { pathId: adv.pathId }),
          });
        }
      }
      filtered.push(rejected);
      hits.push([...hit]);
    }
    return { cands, filtered, dropped, hits };
  };

  const signature = (c: Cand): string =>
    [c.pair!.s.name, c.pathId ?? 0, c.attrs.asPath.join(" "), c.attrs.confed?.join(" ") ?? "", c.attrs.localPref, c.attrs.med, c.attrs.origin, c.attrs.communities.join(" "), c.attrs.largeCommunities.join(" "), c.attrs.nextHop === null ? "-" : formatIp(c.attrs.nextHop), c.igpMetric, c.attrs.originatorId, c.attrs.clusterList.join(" ")].join("|");

  // Gauss-Seidel rounds. A device's Adj-RIB-In from a peer only changes when that peer's best paths
  // change (with add-paths, any of its paths), so received routes are cached against the peer's version.
  const txDevs = new Set(devs.filter((d) => cfgOf(d)?.bgp?.sessions.some((s) => s.families.some((f) => addPathMode(f.addPaths, "tx")))));
  const allSigs = new Map<string, string>();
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
      // With add-paths every path is advertised: a change among the others counts too.
      let others = false;
      if (txDevs.has(dev)) {
        const sig = [...byKey.values()].flatMap((list) => list.map(signature)).join("\n");
        others = sig !== allSigs.get(dev);
        allSigs.set(dev, sig);
      }
      if (others || next.size !== prev.size || [...next].some(([k, c]) => prev.get(k) === undefined || signature(prev.get(k)!) !== signature(c))) {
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
  if (trips.size > 0) return computeBgp(l2, igpFibs, igpRoutes, roaDbs, memory, new Map([...down, ...trips]), kernelFibs);

  // MTU: TCP sends an UPDATE in segments of up to the sender's MTU; one larger than the smallest MTU on the path never
  // arrives, and the receiver's hold timer expires.
  const mtuOf = (dev: string, iface: string | null): number => l2.ifaces.get(dev)?.find((i) => i.name === iface)?.mtu ?? Number.POSITIVE_INFINITY;
  /** The largest packet that crosses the path from `dev` to `to` and the MTU of `dev`'s egress interface. */
  const pathMtu = (dev: string, to: IpAddr): { path: number; egress: number } => {
    const t = traceFrom(l2, kernelFibs, dev, to);
    let path = Number.POSITIVE_INFINITY;
    t.hops.forEach((h, i) => {
      if (h.outIface !== null) path = Math.min(path, mtuOf(h.dev, h.outIface), t.hops[i + 1] ? mtuOf(t.hops[i + 1]!.dev, t.hops[i + 1]!.inIface) : Number.POSITIVE_INFINITY);
    });
    return { path, egress: mtuOf(dev, t.hops[0]?.outIface ?? null) };
  };
  const stalled = new Map<string, DownInfo>();
  for (const p of pairs.values()) {
    const receiver = sk(p.peerDev, p.t.name);
    if (!pairs.has(receiver) || stalled.has(receiver)) continue;
    const headers = afOf(p.s.peer) === 4 ? 40 : 60;
    const size = Math.max(0, ...p.afs.map((af) => updatePacketSize(advertise(p, af), af, !p.ebgp, headers)));
    if (size === 0) continue;
    const mtu = pathMtu(p.dev, p.s.peer);
    if (Math.min(size, mtu.egress) > mtu.path) stalled.set(receiver, { code: "holdTimer", side: "local" });
  }
  if (stalled.size > 0) return computeBgp(l2, igpFibs, igpRoutes, roaDbs, memory, new Map([...down, ...stalled]), kernelFibs);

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
        if (lim?.code === "holdTimer") {
          sessions.push({ dev, name: s.name, state: "Active", info: lim, ebgp, peer: s.peer, peerAs: s.peerAs, localAs: myAs, localAddr: c.local, peerDev: null, peerRouterId: null, families: [], flaps });
          continue;
        }
        if (lim) {
          const local = lim.side === "local";
          sessions.push({ dev, name: s.name, state: local ? "Idle" : "Active", info: lim, ebgp, peer: s.peer, peerAs: s.peerAs, localAs: myAs, localAddr: c.local, peerDev: null, peerRouterId: null, families: [], flaps: flaps + (local ? lim.fresh : 0) });
          continue;
        }
        sessions.push({
          dev,
          name: s.name,
          // BIRD's passive side never leaves Idle (birdc shows Passive).
          state: s.passive || s.range ? "Idle" : c.ok ? "Established" : stateOf(c.info),
          info: c.ok ? { code: "established" } : c.info,
          ...((s.passive || s.range) && { passive: true as const }),
          ebgp,
          peer: s.peer,
          peerAs: s.peerAs,
          localAs: myAs,
          localAddr: c.local,
          peerDev: null,
          peerRouterId: null,
          families: [],
          flaps,
        });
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
          ...((p.s.families.find((f) => f.af === af)?.addPaths || p.t.families.find((f) => f.af === af)?.addPaths) && {
            addPaths: { local: p.s.families.find((f) => f.af === af)?.addPaths ?? null, peer: p.t.families.find((f) => f.af === af)?.addPaths ?? null },
          }),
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
        bgp: { ...x.attrs, ebgp: p.ebgp && !p.member, peerAddr: s.peer, peerRouterId: routerId(p.peerDev), peerAs: s.peerAs, igpMetric: x.igpMetric, ...(x.pathId !== undefined && { pathId: x.pathId }) },
      });
      for (const x of got.cands) (devBest.get(x.key) === x ? first : out).push(route(x));
      for (const x of got.dropped) rejected.push(route(x));
    }
    routes.set(dev, [...first, ...out]);
    if (rejected.length > 0) filteredRoutes.set(dev, rejected);
  }
  for (const x of sessions) {
    const dyn = cfgOf(x.dev)?.bgp?.sessions.find((y) => y.name === x.name)?.dynamic;
    if (dyn !== undefined) x.dynamic = dyn;
  }
  // Program filters run once more over what they see now, for their prints and runtime errors.
  const filterLog = new Map<string, FilterLog>();
  for (const p of pairs.values()) {
    const fams = p.afs.map((af) => p.s.families.find((f) => f.af === af)!);
    const imports = fams.some((f) => f.import.kind === "program");
    if (!imports && !fams.some((f) => f.export.kind === "program")) continue;
    const log = filterLog.get(p.dev) ?? newFilterLog();
    filterLog.set(p.dev, log);
    for (const f of fams) if (f.export.kind === "program") advertiseAll(p, f.af, log);
    if (imports) receive(p, log);
  }
  return { sessions, routes, oscillating, filtered: filteredRoutes, filterLog };
}
