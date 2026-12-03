import type { LargeCommunity } from "./config.ts";
import type { IpAddr, Prefix } from "./ip.ts";

export type RouteSource = "direct" | "static" | "ospf" | "bgp";

/** `via: null` on a direct route means the destination itself is on the link. */
export type NextHop = { kind: "iface"; iface: string; via: IpAddr | null } | { kind: "blackhole" } | { kind: "unreachable" };

/** Route preference, higher wins (BIRD defaults). */
export const PREFERENCE: Record<RouteSource, number> = { direct: 240, static: 200, ospf: 150, bgp: 100 };

export type Origin = "igp" | "egp" | "incomplete";

export interface BgpAttrs {
  asPath: number[];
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
}

export interface OspfRouteInfo {
  version: 2 | 3;
  area: number;
  type: "intra" | "inter";
  /** Router id of the advertising router. */
  router: number;
}

export interface Route {
  prefix: Prefix;
  source: RouteSource;
  /** "direct", "static", "ospf2"/"ospf3", or the BGP session name. */
  proto: string;
  nexthop: NextHop;
  metric: number;
  pref: number;
  /** Selected for the FIB (BGP: also the best path). */
  best: boolean;
  ospf: OspfRouteInfo | null;
  bgp: BgpRouteInfo | null;
}
