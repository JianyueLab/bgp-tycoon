import type { OspfArea, OspfAuth } from "./config.ts";
import { emptyAttrs, policyRoute } from "./filter.ts";
import { afOf, comparePrefix, prefixKey, prefixOf, type IpAddr, type Prefix } from "./ip.ts";
import { connectedRoutes, staticRoutes, type IfaceState, type L2 } from "./l2.ts";
import { runPolicy } from "./policy.ts";
import { PREFERENCE, unionHops, withHops, type EcmpHop, type Route } from "./route.ts";

export interface OspfNeighbor {
  dev: string;
  version: 2 | 3;
  iface: string;
  area: number;
  /** Neighbour device id and the interface it has on the link or segment. */
  neighbor: string;
  neighborIface: string;
  routerId: number;
  /** Neighbour's interface address (v3: its global address, if any). */
  addr: IpAddr | null;
  /** The neighbour's interface priority. */
  priority: number;
  /** The neighbour's position: point-to-point, or DR / BDR / other router of a broadcast segment. */
  role: "PtP" | "DR" | "BDR" | "Other";
  /**
   * `2-Way`: two routers of a segment that are neither DR nor BDR; `ExStart`: MTUs differ, the adjacency never forms;
   * `Init`: authentication does not match.
   */
  state: "Full" | "ExStart" | "2-Way" | "Init";
}

/**
 * Why two routers on a link form no adjacency, seen from `dev` (BIRD logs it): `areaType`: their areas differ in type
 * (`opts`: the options the neighbour's hellos carry, 2 normal, 0 stub, 8 NSSA).
 */
export type OspfProblem =
  | { dev: string; version: 2 | 3; iface: string; nbr: number; kind: "areaType"; opts: number }
  /** `auth`: packets from the neighbour fail authentication (packet.c `ospf_pkt_checkauth`): `desc` and `val` as BIRD logs them. */
  | { dev: string; version: 2 | 3; iface: string; nbr: number; kind: "auth"; desc: string; val: number };

export interface OspfResult {
  neighbors: OspfNeighbor[];
  /** OSPF routes per device (one per prefix). */
  routes: Map<string, Route[]>;
  ifaces: OspfIfaceState[];
  lsdb: OspfLsdb[];
  problems: OspfProblem[];
}

/** The DR or BDR of a segment: its router id and the device, interface and address it has there. */
export interface OspfSegmentRouter {
  id: number;
  addr: IpAddr | null;
  dev: string;
  iface: string;
}

/** An OSPF interface as `birdc show ospf interface` shows it (BIRD 2.15 proto/ospf/iface.c). */
export interface OspfIfaceState {
  dev: string;
  version: 2 | 3;
  iface: string;
  area: number;
  cost: number;
  priority: number;
  /** The protocol makes ECMP routes (`show ospf interface` then shows the weight). */
  ecmp: boolean;
  /** ECMP weight of the interface's next hops. */
  weight: number;
  /** Sends no hellos: passive, a loopback, or (v2) a host address. */
  stub: boolean;
  /**
   * `nbma`: a loopback, which has no multicast. Adjacency-forming interfaces follow the cabling: `broadcast` on a
   * switch, `ptp` on a cable. `vlink`: a virtual link (`vlink` holds its far end and transit area).
   */
  type: "ptp" | "broadcast" | "nbma" | "vlink";
  vlink?: { peer: number; peerAddr: IpAddr | null; transit: number };
  /** `Waiting`: a non-ptp stub, which has no wait timer to end it. */
  state: "PtP" | "DR" | "Backup" | "DROther" | "Waiting";
  dr: OspfSegmentRouter | null;
  bdr: OspfSegmentRouter | null;
  /** v2: the interface's network. */
  prefix: Prefix | null;
}

/**
 * A link of a router in the link-state database. `network`: a transit segment, named by its prefix (v2) or by its DR
 * and the DR's interface index (v3). `xnetwork`: a summary an ABR advertises into the area.
 */
export type OspfLink =
  | { kind: "router"; id: number; metric: number }
  | { kind: "vlink"; id: number; metric: number }
  | { kind: "network"; prefix: Prefix | null; dr: number; drIface: number; metric: number }
  | { kind: "stubnet" | "xnetwork"; prefix: Prefix; metric: number }
  /** An ASBR's external route: type 5 (`external`) or, in an NSSA, type 7 (`nssa-ext`). */
  | { kind: "external" | "nssa-ext"; prefix: Prefix; metric2: number };

/** The link-state database of one area as device `dev` holds it: the routers and transit segments it reaches. */
export interface OspfLsdb {
  dev: string;
  version: 2 | 3;
  area: number;
  /** By router id; `distance` from `dev`. */
  routers: { id: number; distance: number; links: OspfLink[] }[];
  /**
   * By DR address (v2) or DR and interface (v3). `routers`: the DR, then the routers adjacent to it; `addresses` (v3):
   * the prefixes of the link.
   */
  networks: { prefix: Prefix | null; dr: number; drIface: number; distance: number; routers: number[]; addresses: Prefix[] }[];
}

export const BACKBONE = 0;
/** BIRD's type-2 metric of a redistributed route without `ospf_metric2`. */
export const EXTERNAL_METRIC = 10000;
/** BIRD's `default cost` of the default route into a stub area or NSSA. */
export const DEFAULT_COST = 1000;
/** Hello options by area type (E bit 2, N bit 8). */
const AREA_OPTS = { normal: 2, stub: 0, nssa: 8 } as const;
/** OSPF authentication type numbers (none 0, simple 1, cryptographic 2). */
const AUTYPE = { none: 0, simple: 1, cryptographic: 2 } as const;

/** Whether packets from `theirs` pass `mine`'s check; otherwise what BIRD logs (packet.c `ospf_pkt_checkauth`). */
function authCheck(mine: OspfAuth | null, theirs: OspfAuth | null): { desc: string; val: number } | null {
  if ((mine?.type ?? "none") !== (theirs?.type ?? "none")) return { desc: "authentication method mismatch", val: AUTYPE[theirs?.type ?? "none"] };
  if (!mine || mine.password === theirs!.password) return null;
  return mine.type === "simple" ? { desc: "wrong password", val: mine.id } : { desc: "wrong authentication code", val: mine.id };
}

export interface Enabled {
  iface: IfaceState;
  area: number;
  cost: number;
  passive: boolean;
  priority: number;
  /** ECMP weight of this interface's next hops. */
  weight: number;
  auth: OspfAuth | null;
}

export interface Edge {
  to: string;
  cost: number;
  iface: string;
  via: IpAddr | null;
  area: number;
  /** The broadcast segment the edge crosses; null for a point-to-point link. */
  seg: string | null;
  /** ECMP weight of the next hop this edge gives (default 1). */
  weight?: number;
  /** A virtual link's backbone edge (through the transit area's first hop `iface`). */
  vlink?: true;
}

export interface Stub {
  prefix: Prefix;
  cost: number;
  area: number;
}

/** A route candidate: its metric, first hops and advertising router, and the area it was learned in. */
interface Cand {
  prefix: Prefix;
  metric: number;
  /** Every first hop of an equal-cost path, the first path found first. */
  hops: EcmpHop[];
  router: number;
  area: number;
}

/** Lower metric wins, then the lower advertising router id; an earlier candidate keeps a tie. */
const better = (a: Cand, b: Cand | undefined): boolean => !b || a.metric < b.metric || (a.metric === b.metric && a.router < b.router);

/** Keeps the better of `c` and the candidate under `key`; an equal metric adds the other's first hops (ECMP). */
function offer(best: Map<string, Cand>, key: string, c: Cand): void {
  const cur = best.get(key);
  if (better(c, cur)) best.set(key, cur && cur.metric === c.metric ? { ...c, hops: unionHops(c.hops, cur.hops) } : c);
  else if (cur && cur.metric === c.metric) cur.hops = unionHops(cur.hops, c.hops);
}

/**
 * Dijkstra from `src` over the edges of `area`. `first`: every first hop of the shortest paths, the first path found
 * (scanning devices in order) first; the rest only matter with ECMP.
 */
export function spf(devs: readonly string[], edges: ReadonlyMap<string, Edge[]>, src: string, area: number): { dist: Map<string, number>; first: Map<string, EcmpHop[]> } {
  const dist = new Map<string, number>([[src, 0]]);
  const first = new Map<string, EcmpHop[]>();
  const done = new Set<string>();
  for (;;) {
    let cur: string | null = null;
    for (const d of devs) if (!done.has(d) && dist.has(d) && (cur === null || dist.get(d)! < dist.get(cur)!)) cur = d;
    if (cur === null) break;
    done.add(cur);
    for (const e of edges.get(cur) ?? []) {
      if (e.area !== area || done.has(e.to)) continue;
      const nd = dist.get(cur)! + e.cost;
      const hops = cur === src ? [{ iface: e.iface, via: e.via, weight: e.weight ?? 1 }] : first.get(cur)!;
      const old = dist.get(e.to);
      if (old !== undefined && old < nd) continue;
      if (old === nd) first.set(e.to, unionHops(first.get(e.to)!, hops));
      else {
        dist.set(e.to, nd);
        first.set(e.to, hops);
      }
    }
  }
  return { dist, first };
}

/** OSPF; v2 carries IPv4, v3 IPv6. SPF per area; ABRs summarise between areas through the backbone (RFC 2328 §16). */
export function computeOspf(l2: L2): OspfResult {
  const neighbors: OspfNeighbor[] = [];
  const routes = new Map<string, Route[]>();
  for (const dev of l2.ifaces.keys()) routes.set(dev, []);
  const ifaces: OspfIfaceState[] = [];
  const lsdb: OspfLsdb[] = [];
  const problems: OspfProblem[] = [];
  for (const version of [2, 3] as const) runVersion(l2, version, neighbors, routes, ifaces, lsdb, problems);
  return { neighbors, routes, ifaces, lsdb, problems };
}

/** An external route: its ASBR (a translating ABR for translated NSSA routes) and type-2 metric. */
interface External {
  prefix: Prefix;
  asbr: string;
  metric2: number;
}

/** A router's interface on a broadcast segment. */
interface Member {
  dev: string;
  e: Enabled;
  rid: number;
  addr: IpAddr | null;
}

function runVersion(l2: L2, version: 2 | 3, neighbors: OspfNeighbor[], routes: Map<string, Route[]>, ifaces: OspfIfaceState[], lsdb: OspfLsdb[], problems: OspfProblem[]): void {
  const af = version === 2 ? 4 : 6;
  const devs = [...l2.ifaces.keys()];
  const enabled = new Map<string, Map<string, Enabled>>();
  const routerId = new Map<string, number>();
  const instanceOf = (dev: string) => l2.configs[dev]?.ospf.find((o) => o.version === version);
  const areaCfg = (dev: string, area: number): OspfArea | undefined => instanceOf(dev)?.areas.find((a) => a.id === area);
  const typeOf = (dev: string, area: number): "normal" | "stub" | "nssa" => areaCfg(dev, area)?.type ?? "normal";
  for (const dev of devs) {
    const cfg = l2.configs[dev];
    const map = new Map<string, Enabled>();
    // BIRD without a device protocol runs OSPF on no interface.
    for (const inst of cfg?.device === false ? [] : (cfg?.ospf ?? [])) {
      if (inst.version !== version) continue;
      for (const area of inst.areas) {
        for (const oi of area.ifaces) {
          const iface = l2.ifaces.get(dev)!.find((i) => i.name === oi.name);
          if (iface?.oper && !map.has(oi.name)) map.set(oi.name, { iface, area: area.id, cost: oi.cost, passive: oi.passive, priority: oi.priority ?? 1, weight: oi.weight ?? 1, auth: oi.auth ?? null });
        }
      }
    }
    enabled.set(dev, map);
    routerId.set(dev, cfg?.routerId ?? 0);
  }

  const famAddrs = (i: IfaceState) => i.addrs.filter((a) => afOf(a.addr) === af);
  /** A virtual link's far-end address: the first address of its interfaces in the transit area. */
  const transitAddr = (dev: string, area: number): IpAddr | null => [...enabled.get(dev)!.values()].filter((e) => e.area === area).flatMap((e) => famAddrs(e.iface))[0]?.addr ?? null;
  const edges = new Map<string, Edge[]>(devs.map((d) => [d, []]));
  const stubs = new Map<string, Stub[]>();
  for (const dev of devs) {
    const own: Stub[] = [];
    for (const e of enabled.get(dev)!.values()) {
      // A host address (/32, /128) is a stub of metric 0 (topology.c, IA_HOST); a subnet has the interface cost.
      for (const a of famAddrs(e.iface)) own.push({ prefix: prefixOf(a.addr, a.len), cost: a.len === (af === 4 ? 32 : 128) ? 0 : e.cost, area: e.area });
      // Interfaces on a switch form a broadcast segment, handled below.
      if (e.passive || !e.iface.peer || l2.bridges.has(e.iface.peer.dev)) continue;
      const far = enabled.get(e.iface.peer.dev)?.get(e.iface.peer.iface);
      if (!far || far.passive || far.area !== e.area) continue;
      // hello.c: the E and N option bits must match, or hellos are dropped and no neighbour appears.
      const theirs = typeOf(e.iface.peer.dev, far.area);
      if (theirs !== typeOf(dev, e.area)) {
        problems.push({ dev, version, iface: e.iface.name, nbr: routerId.get(e.iface.peer.dev)!, kind: "areaType", opts: AREA_OPTS[theirs] });
        continue;
      }
      let addr: IpAddr | null = null;
      if (version === 2) {
        const shared = famAddrs(far.iface).find((b) => famAddrs(e.iface).some((a) => a.len === b.len && prefixOf(a.addr, a.len).addr === prefixOf(b.addr, b.len).addr));
        if (!shared) continue;
        addr = shared.addr;
      } else {
        addr = famAddrs(far.iface)[0]?.addr ?? null;
      }
      const full = e.iface.mtu === far.iface.mtu;
      // Authentication is checked both ways with the same outcome: a mismatch leaves both ends in Init.
      const bad = authCheck(e.auth, far.auth);
      if (bad) problems.push({ dev, version, iface: e.iface.name, nbr: routerId.get(e.iface.peer.dev)!, kind: "auth", ...bad });
      neighbors.push({ dev, version, iface: e.iface.name, area: e.area, neighbor: e.iface.peer.dev, neighborIface: e.iface.peer.iface, routerId: routerId.get(e.iface.peer.dev)!, addr, priority: far.priority, role: "PtP", state: bad ? "Init" : full ? "Full" : "ExStart" });
      if (bad) continue;
      if (full) edges.get(dev)!.push({ to: e.iface.peer.dev, cost: e.cost, iface: e.iface.name, via: addr, area: e.area, seg: null, weight: e.weight });
    }
    stubs.set(dev, own);
  }

  // Broadcast segments: the interfaces in one area on one switch (v2: on one subnet). DR and BDR by priority, then
  // router id; every router is adjacent to them, the others stay 2-Way; transit crosses the segment from any router
  // Full with the DR to any other (RFC 2328 network-LSA).
  const segments = new Map<string, Member[]>();
  for (const dev of devs) {
    for (const e of enabled.get(dev)!.values()) {
      if (e.passive || !e.iface.peer || !l2.bridges.has(e.iface.peer.dev)) continue;
      const a = famAddrs(e.iface)[0];
      if (version === 2 && !a) continue;
      const key = `${e.iface.peer.dev}\0${e.area}\0${version === 2 ? prefixKey(prefixOf(a!.addr, a!.len)) : ""}`;
      const list = segments.get(key) ?? [];
      list.push({ dev, e, rid: routerId.get(dev)!, addr: a?.addr ?? null });
      segments.set(key, list);
    }
  }
  // Routers of one segment whose areas differ in type drop each other's hellos, and so do routers whose
  // authentication does not match (they stay Init): each group forms its own segment.
  const group = (m: Member): string => `${typeOf(m.dev, m.e.area)}\0${m.e.auth?.type ?? "none"}\0${m.e.auth?.password ?? ""}`;
  for (const [key, list] of [...segments]) {
    const groups = new Set(list.map(group));
    if (groups.size < 2) continue;
    for (const m of list) {
      for (const n of list) {
        if (m === n || group(m) === group(n)) continue;
        if (typeOf(m.dev, m.e.area) !== typeOf(n.dev, n.e.area)) {
          problems.push({ dev: m.dev, version, iface: m.e.iface.name, nbr: n.rid, kind: "areaType", opts: AREA_OPTS[typeOf(n.dev, n.e.area)] });
          continue;
        }
        const mine = authCheck(m.e.auth, n.e.auth);
        if (mine) problems.push({ dev: m.dev, version, iface: m.e.iface.name, nbr: n.rid, kind: "auth", ...mine });
        neighbors.push({ dev: m.dev, version, iface: m.e.iface.name, area: m.e.area, neighbor: n.dev, neighborIface: n.e.iface.name, routerId: n.rid, addr: n.addr, priority: n.e.priority, role: "Other", state: "Init" });
      }
    }
    segments.delete(key);
    for (const g of groups) segments.set(`${key}\0${g}`, list.filter((m) => group(m) === g));
  }
  /** `attached`: the DR, then by router id the routers Full with it (same MTU); a transit network needs two of them. */
  const segmentOf = new Map<string, { prefix: Prefix | null; dr: Member | null; bdr: Member | null; attached: Member[] }>();
  for (const [key, list] of segments) {
    const elect = list.filter((m) => m.e.priority > 0).sort((x, y) => y.e.priority - x.e.priority || y.rid - x.rid);
    const dr = elect[0] ?? null;
    const bdr = elect[1] ?? null;
    const first = famAddrs(list[0]!.e.iface)[0];
    const full = dr ? list.filter((m) => m.e.iface.mtu === dr.e.iface.mtu) : [];
    const info = { prefix: version === 2 && first ? prefixOf(first.addr, first.len) : null, dr, bdr, attached: dr ? [dr, ...full.filter((m) => m !== dr).sort((x, y) => x.rid - y.rid)] : [] };
    for (const m of list) segmentOf.set(`${m.dev}\0${m.e.iface.name}`, info);
    for (const m of list) {
      for (const n of list) {
        if (m === n) continue;
        const adjacent = m === dr || m === bdr || n === dr || n === bdr;
        const full = m.e.iface.mtu === n.e.iface.mtu;
        const role = n === dr ? "DR" : n === bdr ? "BDR" : "Other";
        neighbors.push({ dev: m.dev, version, iface: m.e.iface.name, area: m.e.area, neighbor: n.dev, neighborIface: n.e.iface.name, routerId: n.rid, addr: n.addr, priority: n.e.priority, role, state: adjacent ? (full ? "Full" : "ExStart") : "2-Way" });
      }
    }
    for (const m of full) for (const n of full) if (m !== n) edges.get(m.dev)!.push({ to: n.dev, cost: m.e.cost, iface: m.e.iface.name, via: n.addr, area: m.e.area, seg: key, weight: m.e.weight });
  }

  /** Devices with a virtual link up: they are in the backbone through it. */
  const vlinked = new Set<string>();
  const areasOf = (dev: string): Set<number> => {
    const out = new Set([...enabled.get(dev)!.values()].map((e) => e.area));
    if (vlinked.has(dev)) out.add(BACKBONE);
    return out;
  };
  const ownKeys = new Map(devs.map((d) => [d, new Set(stubs.get(d)!.map((s) => prefixKey(s.prefix)))]));
  const isAbr = (dev: string): boolean => {
    const a = areasOf(dev);
    return a.has(BACKBONE) && a.size > 1;
  };

  // Virtual links (RFC 2328 §15): both ends name each other in the same normal transit area and reach each other
  // inside it; the link is a backbone point-to-point link of the transit distance, through the transit first hops.
  // Interfaces are numbered vlink1, vlink2, … per router in config order (iface.c `ospf_iface_new_vlink`).
  const vlinks = new Map<string, { name: string; peer: string; transit: number; cost: number }[]>();
  for (const dev of devs) {
    if (enabled.get(dev)!.size === 0) continue;
    let n = 0;
    for (const area of instanceOf(dev)?.areas ?? []) {
      for (const rid of area.vlinks ?? []) {
        n++;
        const peer = devs.find((d) => d !== dev && routerId.get(d) === rid && enabled.get(d)!.size > 0);
        if (!peer || area.id === BACKBONE || typeOf(dev, area.id) !== "normal") continue;
        if (!areaCfg(peer, area.id)?.vlinks?.includes(routerId.get(dev)!) || !areasOf(dev).has(area.id) || !areasOf(peer).has(area.id)) continue;
        const tree = spf(devs, edges, dev, area.id);
        const cost = tree.dist.get(peer);
        if (cost === undefined) continue;
        for (const h of tree.first.get(peer)!) edges.get(dev)!.push({ to: peer, cost, iface: h.iface, via: h.via, area: BACKBONE, seg: null, weight: h.weight, vlink: true });
        vlinks.set(dev, [...(vlinks.get(dev) ?? []), { name: `vlink${n}`, peer, transit: area.id, cost }]);
        vlinked.add(dev);
      }
    }
  }
  for (const [dev, list] of vlinks) {
    for (const v of list) {
      const back = vlinks.get(v.peer)?.find((x) => x.peer === dev && x.transit === v.transit);
      if (!back) continue;
      neighbors.push({ dev, version, iface: v.name, area: BACKBONE, neighbor: v.peer, neighborIface: back.name, routerId: routerId.get(v.peer)!, addr: transitAddr(v.peer, v.transit), priority: 1, role: "PtP", state: "Full" });
    }
  }

  // Intra-area routes: an SPF tree per area the router is in; a stub counts in its own area only.
  const trees = new Map<string, Map<number, ReturnType<typeof spf>>>();
  const intra = new Map<string, Map<string, Cand>>();
  for (const src of devs) {
    const byArea = new Map<number, ReturnType<typeof spf>>();
    const best = new Map<string, Cand>();
    for (const area of areasOf(src)) {
      const tree = spf(devs, edges, src, area);
      byArea.set(area, tree);
      for (const [r, d] of tree.dist) {
        if (r === src) continue;
        for (const s of stubs.get(r)!) {
          const key = prefixKey(s.prefix);
          if (s.area !== area || ownKeys.get(src)!.has(key)) continue;
          offer(best, key, { prefix: s.prefix, metric: d + s.cost, hops: tree.first.get(r)!, router: routerId.get(r)!, area });
        }
      }
    }
    trees.set(src, byArea);
    intra.set(src, best);
  }

  /**
   * What ABR `b` advertises into `area`: its own prefixes and intra-area routes of its other areas, and, into a
   * non-backbone area, the inter-area routes it learned from the backbone (`inter`). Into a stub area or NSSA it sends
   * these only with `summary yes`, and a default route into a stub area always, into an NSSA without `summary`.
   */
  const memo = new Map<string, Map<string, { prefix: Prefix; cost: number }>>();
  const summaries = (b: string, area: number, inter: Map<string, Cand> | undefined): Map<string, { prefix: Prefix; cost: number }> => {
    const key = `${b}\0${area}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const out = new Map<string, { prefix: Prefix; cost: number }>();
    const add = (prefix: Prefix, cost: number): void => {
      const k = prefixKey(prefix);
      const cur = out.get(k);
      if (!cur || cost < cur.cost) out.set(k, { prefix, cost });
    };
    const ac = areaCfg(b, area);
    if (!ac?.type || ac.summary) {
      for (const s of stubs.get(b)!) if (s.area !== area) add(s.prefix, s.cost);
      for (const c of intra.get(b)!.values()) if (c.area !== area) add(c.prefix, c.metric);
      if (area !== BACKBONE) for (const c of inter?.values() ?? []) add(c.prefix, c.metric);
    }
    if (ac?.type === "stub" || (ac?.type === "nssa" && !ac.summary)) add(prefixOf(af === 4 ? 0 : 0n, 0), ac.defaultCost ?? DEFAULT_COST);
    memo.set(key, out);
    return out;
  };

  /** Inter-area routes of `src` from the summaries the ABRs it reaches advertise into its areas (`backboneOnly`: area 0's). */
  const interOf = (src: string, backboneOnly: boolean, into: (b: string, area: number) => Map<string, { prefix: Prefix; cost: number }>): Map<string, Cand> => {
    const best = new Map<string, Cand>();
    for (const [area, tree] of trees.get(src)!) {
      if (backboneOnly && area !== BACKBONE) continue;
      for (const [b, d] of tree.dist) {
        if (b === src || !isAbr(b)) continue;
        for (const s of into(b, area).values()) {
          const key = prefixKey(s.prefix);
          if (ownKeys.get(src)!.has(key) || intra.get(src)!.has(key)) continue;
          offer(best, key, { prefix: s.prefix, metric: d + s.cost, hops: tree.first.get(b)!, router: routerId.get(b)!, area });
        }
      }
    }
    return best;
  };

  // ABRs consider only the backbone's summaries (RFC 2328 §16.2); every other router takes those of its ABRs.
  const abrInter = new Map<string, Map<string, Cand>>();
  for (const dev of devs) if (isAbr(dev)) abrInter.set(dev, interOf(dev, true, (b) => summaries(b, BACKBONE, undefined)));
  const route = (c: Cand, type: "intra" | "inter" | "ext2", limit: number, metric2?: number): Route => ({
    prefix: c.prefix,
    source: "ospf",
    proto: `ospf${version}`,
    ...withHops(c.hops, limit),
    metric: c.metric,
    pref: PREFERENCE.ospf,
    best: false,
    ospf: { version, area: c.area, type, router: c.router, ...(metric2 !== undefined && { metric2 }) },
    bgp: null,
  });

  // Externals (BIRD's OSPF export filter): type 5 from a router with a normal area, type 7 into each of its NSSAs.
  const ext5: External[] = [];
  const ext7 = new Map<number, External[]>();
  for (const dev of devs) {
    const policy = instanceOf(dev)?.export;
    if (!policy || policy.kind === "none" || enabled.get(dev)!.size === 0) continue;
    const offered = new Set(l2.configs[dev]!.originate.map(prefixKey));
    const seen = new Set<string>();
    const areas = [...areasOf(dev)];
    for (const r of [...staticRoutes(l2, dev), ...connectedRoutes(l2, dev).filter((x) => offered.has(prefixKey(x.prefix)))]) {
      const key = prefixKey(r.prefix);
      if (afOf(r.prefix.addr) !== af || seen.has(key)) continue;
      seen.add(key);
      if (!runPolicy(policy, policyRoute(r, emptyAttrs()))) continue;
      const e = { prefix: r.prefix, asbr: dev, metric2: EXTERNAL_METRIC };
      if (areas.some((a) => typeOf(dev, a) === "normal")) ext5.push(e);
      for (const a of areas) if (typeOf(dev, a) === "nssa") ext7.set(a, [...(ext7.get(a) ?? []), e]);
    }
  }
  // NSSA translation: of the ABRs that reach the type-7 ASBR inside the NSSA, the one with `translator yes`, else the
  // highest router id, re-originates the route as type 5.
  for (const [area, list] of ext7) {
    const abrs = devs.filter((d) => isAbr(d) && areasOf(d).has(area));
    for (const e of list) {
      const reach = abrs.filter((b) => trees.get(b)!.get(area)!.dist.has(e.asbr));
      const flagged = reach.filter((b) => areaCfg(b, area)?.translator);
      const pool = flagged.length > 0 ? flagged : reach;
      if (pool.length === 0) continue;
      const t = pool.reduce((x, y) => (routerId.get(y)! > routerId.get(x)! ? y : x));
      if (!ext5.some((x) => x.asbr === t && prefixKey(x.prefix) === prefixKey(e.prefix))) ext5.push({ prefix: e.prefix, asbr: t, metric2: e.metric2 });
    }
  }

  // ASBR reachability for type-5 routes, like prefixes: intra-area in a normal area, else through ABRs (ABRs look at
  // the backbone only). Keyed by device; `prefix` is unused.
  const anyPrefix = prefixOf(af === 4 ? 0 : 0n, 0);
  const intraAsbr = new Map<string, Map<string, Cand>>();
  for (const src of devs) {
    const best = new Map<string, Cand>();
    for (const [area, tree] of trees.get(src)!) {
      if (typeOf(src, area) !== "normal") continue;
      for (const [r, d] of tree.dist) if (r !== src) offer(best, r, { prefix: anyPrefix, metric: d, hops: tree.first.get(r)!, router: routerId.get(r)!, area });
    }
    intraAsbr.set(src, best);
  }
  const abrAsbr = new Map<string, Map<string, Cand>>();
  for (const b of devs) {
    if (!isAbr(b)) continue;
    const best = new Map(intraAsbr.get(b)!);
    const tree = trees.get(b)!.get(BACKBONE)!;
    for (const [x, d] of tree.dist) {
      if (x === b || !isAbr(x)) continue;
      for (const [asbr, c] of intraAsbr.get(x)!) if (c.area !== BACKBONE && asbr !== b) offer(best, asbr, { prefix: anyPrefix, metric: d + c.metric, hops: tree.first.get(x)!, router: c.router, area: BACKBONE });
    }
    abrAsbr.set(b, best);
  }
  const asbrOf = (src: string): Map<string, Cand> => {
    const hit = abrAsbr.get(src);
    if (hit) return hit;
    const best = new Map(intraAsbr.get(src)!);
    for (const [area, tree] of trees.get(src)!) {
      if (typeOf(src, area) !== "normal") continue;
      for (const [b, d] of tree.dist) {
        if (b === src || !isAbr(b)) continue;
        for (const [asbr, c] of abrAsbr.get(b)!) if (asbr !== src) offer(best, asbr, { prefix: anyPrefix, metric: d + c.metric, hops: tree.first.get(b)!, router: c.router, area });
      }
    }
    return best;
  };

  /** External routes of `src`: lowest type-2 metric, then distance to the ASBR, then ASBR router id; ties add hops. */
  const externalsOf = (src: string, taken: (key: string) => boolean): Map<string, { c: Cand; metric2: number }> => {
    const best = new Map<string, { c: Cand; metric2: number }>();
    const consider = (c: Cand, metric2: number): void => {
      const key = prefixKey(c.prefix);
      if (taken(key)) return;
      const cur = best.get(key);
      if (!cur || metric2 < cur.metric2 || (metric2 === cur.metric2 && better(c, cur.c))) best.set(key, { c: cur && metric2 === cur.metric2 && c.metric === cur.c.metric ? { ...c, hops: unionHops(c.hops, cur.c.hops) } : c, metric2 });
      else if (metric2 === cur.metric2 && c.metric === cur.c.metric) cur.c.hops = unionHops(cur.c.hops, c.hops);
    };
    if ([...areasOf(src)].some((a) => typeOf(src, a) === "normal")) {
      const reach = asbrOf(src);
      for (const e of ext5) {
        const r = e.asbr === src ? undefined : reach.get(e.asbr);
        if (r) consider({ prefix: e.prefix, metric: r.metric, hops: r.hops, router: routerId.get(e.asbr)!, area: r.area }, e.metric2);
      }
    }
    for (const [area, list] of ext7) {
      const tree = trees.get(src)!.get(area);
      if (!tree) continue;
      for (const e of list) {
        const d = e.asbr === src ? undefined : tree.dist.get(e.asbr);
        if (d !== undefined) consider({ prefix: e.prefix, metric: d, hops: tree.first.get(e.asbr)!, router: routerId.get(e.asbr)!, area }, e.metric2);
      }
    }
    return best;
  };

  for (const dev of devs) {
    if (enabled.get(dev)!.size === 0) continue;
    const inter = abrInter.get(dev) ?? interOf(dev, false, (b, area) => summaries(b, area, abrInter.get(b)));
    const out = routes.get(dev)!;
    const limit = instanceOf(dev)?.ecmp ?? 1;
    for (const c of intra.get(dev)!.values()) out.push(route(c, "intra", limit));
    for (const c of inter.values()) out.push(route(c, "inter", limit));
    // Intra-area routes win over inter-area ones, both over externals (RFC 2328 §16.4).
    const taken = (key: string) => ownKeys.get(dev)!.has(key) || intra.get(dev)!.has(key) || inter.has(key);
    for (const { c, metric2 } of externalsOf(dev, taken).values()) out.push(route(c, "ext2", limit, metric2));
  }
  const who = (m: Member | null | undefined): OspfSegmentRouter | null => (m ? { id: m.rid, addr: m.addr, dev: m.dev, iface: m.e.iface.name } : null);
  for (const dev of devs) {
    for (const e of enabled.get(dev)!.values()) {
      const a = famAddrs(e.iface)[0];
      // An OSPFv2 interface is one of the interface's addresses (iface.c ospf_ifa_notify2): none without one.
      if (version === 2 && !a) continue;
      const seg = segmentOf.get(`${dev}\0${e.iface.name}`);
      const bridged = e.iface.peer !== null && l2.bridges.has(e.iface.peer.dev);
      // iface.c ospf_iface_stubby: a host address on a multi-access interface is a stub too.
      const stub = e.passive || e.iface.loopback || (version === 2 && a!.len === 32);
      // iface.c ospf_iface_classify: an address with an opposite end (/30, /31) is ptp, a loopback (no multicast) nbma.
      const type = e.iface.loopback ? "nbma" : !stub ? (bridged ? "broadcast" : "ptp") : version === 2 && (a!.len === 30 || a!.len === 31) ? "ptp" : "broadcast";
      // iface.c ospf_iface_sm: priority 0 is DROther at once; a stub sends no hellos and starts no wait timer.
      const state = type === "ptp" ? "PtP" : stub || !seg?.dr ? (e.priority === 0 ? "DROther" : "Waiting") : seg.dr.dev === dev ? "DR" : seg.bdr?.dev === dev ? "Backup" : "DROther";
      const ecmp = (l2.configs[dev]?.ospf.find((o) => o.version === version)?.ecmp ?? 1) > 1;
      ifaces.push({ dev, version, iface: e.iface.name, area: e.area, cost: e.cost, priority: e.priority, ecmp, weight: e.weight, stub, type, state, dr: stub ? null : who(seg?.dr), bdr: stub ? null : who(seg?.bdr), prefix: version === 2 ? prefixOf(a!.addr, a!.len) : null });
    }
  }

  for (const [dev, list] of vlinks) {
    const ecmp = (instanceOf(dev)?.ecmp ?? 1) > 1;
    for (const v of list) {
      ifaces.push({ dev, version, iface: v.name, area: BACKBONE, cost: v.cost, priority: 1, ecmp, weight: 1, stub: false, type: "vlink", state: "PtP", dr: null, bdr: null, prefix: null, vlink: { peer: routerId.get(v.peer)!, peerAddr: transitAddr(v.peer, v.transit), transit: v.transit } });
    }
  }

  const phys = new Map(l2.topology.devices.map((d) => [d.id, d.ifaces.filter((n) => n !== "lo")]));
  /** The kernel interface index (`ip link`), which names a v3 network: `lo` is 1, the topology's interfaces follow. */
  const ifIndex = (m: Member): number => (m.e.iface.name === "lo" ? 1 : phys.get(m.dev)!.indexOf(m.e.iface.name) + 2);
  // lsa_compare_for_state: v2 networks by the network-LSA's id, the DR's address; v3 by DR, then the DR's interface.
  const transit = [...new Set(segmentOf.values())]
    .filter((s) => s.attached.length > 1)
    .sort((s, t) => (version === 2 ? (s.dr!.addr as number) - (t.dr!.addr as number) : s.dr!.rid - t.dr!.rid || ifIndex(s.dr!) - ifIndex(t.dr!)));
  for (const dev of devs) {
    for (const [area, tree] of trees.get(dev)!) {
      const here = transit.filter((s) => s.dr!.e.area === area);
      const reached = [...tree.dist.keys()].sort((x, y) => routerId.get(x)! - routerId.get(y)!);
      const routers = reached.map((r) => {
        const links: OspfLink[] = [];
        const seen = new Set<string>();
        for (const e of edges.get(r)!) {
          if (e.area !== area || e.seg !== null || (e.vlink && seen.has(e.to))) continue;
          if (e.vlink) seen.add(e.to);
          links.push({ kind: e.vlink ? "vlink" : "router", id: routerId.get(e.to)!, metric: e.cost });
        }
        const covered = new Set<string>();
        for (const s of here) {
          const m = s.attached.find((x) => x.dev === r);
          if (!m) continue;
          links.push({ kind: "network", prefix: s.prefix, dr: s.dr!.rid, drIface: ifIndex(s.dr!), metric: m.e.cost });
          // The DR advertises the link's prefixes (v3: but for host addresses) in the network (topology.c).
          if (s.prefix) covered.add(prefixKey(s.prefix));
          else for (const x of famAddrs(m.e.iface)) if (x.len < 128) covered.add(prefixKey(prefixOf(x.addr, x.len)));
        }
        for (const st of stubs.get(r)!) if (st.area === area && !covered.has(prefixKey(st.prefix))) links.push({ kind: "stubnet", prefix: st.prefix, metric: st.cost });
        if (isAbr(r)) for (const s of [...summaries(r, area, abrInter.get(r)).values()].sort((x, y) => comparePrefix(x.prefix, y.prefix))) links.push({ kind: "xnetwork", prefix: s.prefix, metric: s.cost });
        // An area holds the type-5 routes unless it is a stub area or NSSA, and an NSSA its own type-7 routes.
        const own = (list: External[]) => list.filter((e) => e.asbr === r).sort((x, y) => comparePrefix(x.prefix, y.prefix));
        if (typeOf(dev, area) === "normal") for (const e of own(ext5)) links.push({ kind: "external", prefix: e.prefix, metric2: e.metric2 });
        for (const e of own(ext7.get(area) ?? [])) links.push({ kind: "nssa-ext", prefix: e.prefix, metric2: e.metric2 });
        return { id: routerId.get(r)!, distance: tree.dist.get(r)!, links };
      });
      const networks = here
        .filter((s) => s.attached.some((m) => tree.dist.has(m.dev)))
        .map((s) => {
          const addresses = new Map<string, Prefix>();
          if (version === 3) for (const m of s.attached) for (const x of famAddrs(m.e.iface)) addresses.set(prefixKey(prefixOf(x.addr, x.len)), prefixOf(x.addr, x.len));
          return {
            prefix: s.prefix,
            dr: s.dr!.rid,
            drIface: ifIndex(s.dr!),
            distance: Math.min(...s.attached.filter((m) => tree.dist.has(m.dev)).map((m) => tree.dist.get(m.dev)! + m.e.cost)),
            routers: s.attached.map((m) => m.rid),
            addresses: [...addresses.values()],
          };
        });
      lsdb.push({ dev, version, area, routers, networks });
    }
  }
}
