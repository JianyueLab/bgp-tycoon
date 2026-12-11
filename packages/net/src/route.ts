import type { LargeCommunity } from "./config.ts";
import { compareIp, type IpAddr, type Prefix } from "./ip.ts";

export type RouteSource = "direct" | "static" | "ospf" | "bgp";

/** `via: null` on a direct route means the destination itself is on the link. */
export type NextHop = { kind: "iface"; iface: string; via: IpAddr | null } | { kind: "blackhole" } | { kind: "unreachable" };

/** One next hop of a multipath route, with its ECMP weight (1–256). */
export interface EcmpHop {
  iface: string;
  via: IpAddr | null;
  weight: number;
}

/** Next hops a FIB entry holds at most. */
export const MAX_PATHS = 16;

/** Route preference, higher wins (BIRD defaults). */
export const PREFERENCE: Record<RouteSource, number> = { direct: 240, static: 200, ospf: 150, bgp: 100 };

/** BIRD's `nexthop_sort` order: by gateway (none first), then interface name. */
export function sortHops(hops: readonly EcmpHop[]): EcmpHop[] {
  return [...hops].sort((a, b) => (a.via === null ? (b.via === null ? 0 : -1) : b.via === null ? 1 : compareIp(a.via, b.via)) || (a.iface < b.iface ? -1 : a.iface > b.iface ? 1 : 0));
}

/** Adds the hops of `more` that `hops` lacks (same interface and gateway), keeping order. */
export function unionHops(hops: readonly EcmpHop[], more: readonly EcmpHop[]): EcmpHop[] {
  const out = [...hops];
  for (const h of more) if (!out.some((x) => x.iface === h.iface && x.via === h.via)) out.push(h);
  return out;
}

/** The next hops of a route through an interface: its multipath list, or its one next hop; none for blackholes. */
export function hopsOf(r: Pick<Route, "nexthop" | "multipath">): EcmpHop[] {
  if (r.multipath) return r.multipath;
  return r.nexthop.kind === "iface" ? [{ iface: r.nexthop.iface, via: r.nexthop.via, weight: 1 }] : [];
}

/** `nexthop` and `multipath` of a route over `hops` (non-empty), at most `limit` of them; one hop keeps today's form. */
export function withHops(hops: readonly EcmpHop[], limit: number): Pick<Route, "nexthop"> & { multipath?: EcmpHop[] } {
  if (hops.length === 1 || limit <= 1) return { nexthop: { kind: "iface", iface: hops[0]!.iface, via: hops[0]!.via } };
  const list = sortHops(hops).slice(0, Math.min(limit, MAX_PATHS));
  return { nexthop: { kind: "iface", iface: list[0]!.iface, via: list[0]!.via }, multipath: list };
}

export type Origin = "igp" | "egp" | "incomplete";

export interface BgpAttrs {
  asPath: number[];
  /** AS_CONFED_SEQUENCE inside a confederation (RFC 5065), leftmost first; absent or empty outside one. */
  confed?: number[];
  origin: Origin;
  localPref: number;
  med: number | null;
  communities: [number, number][];
  largeCommunities: LargeCommunity[];
  /** BGP NEXT_HOP as received (after import). */
  nextHop: IpAddr | null;
  /** Route reflection: router id of the originating iBGP speaker. */
  originatorId: number | null;
  clusterList: number[];
}

export interface BgpRouteInfo extends BgpAttrs {
  /** Learned over eBGP. */
  ebgp: boolean;
  peerAddr: IpAddr;
  peerRouterId: number;
  peerAs: number;
  /** IGP metric to the next hop; `null` when unresolvable. */
  igpMetric: number | null;
  /** add-paths: the path identifier the neighbour sent it with. */
  pathId?: number;
}

export interface OspfRouteInfo {
  version: 2 | 3;
  area: number;
  /** `ext2`: an external route of type 2 (`metric` is the distance to the ASBR). */
  type: "intra" | "inter" | "ext2";
  /** Router id of the advertising router (externals: the ASBR). */
  router: number;
  /** Externals: the type-2 metric. */
  metric2?: number;
}

export interface Route {
  prefix: Prefix;
  source: RouteSource;
  /** "direct", "static", "ospf2"/"ospf3", or the BGP session name. */
  proto: string;
  /** The first next hop (`multipath[0]` when there are several). */
  nexthop: NextHop;
  /** Equal-cost multipath: every next hop (2 to 16), in BIRD order. Absent: `nexthop` alone. */
  multipath?: EcmpHop[];
  metric: number;
  pref: number;
  /** Selected for the FIB (BGP: also the best path). */
  best: boolean;
  ospf: OspfRouteInfo | null;
  bgp: BgpRouteInfo | null;
}
