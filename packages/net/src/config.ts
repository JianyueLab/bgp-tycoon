import type { IpAddr, Prefix, PrefixRange } from "./ip.ts";

/**
 * Unified running config: what a personality compiles its configuration files to.
 * The network core knows nothing about the syntax that produced it.
 */
export interface RunningConfig {
  hostname: string;
  /** u32 */
  routerId: number;
  /** Interfaces named in the topology, plus `lo` (always a loopback). Others are ignored. */
  interfaces: Interface[];
  statics: StaticRoute[];
  ospf: OspfInstance[];
  bgp: { localAs: number; sessions: BgpSession[] } | null;
  /**
   * Prefixes offered to BGP from non-BGP routes (static/direct/OSPF), resolved by the personality.
   * An entry is advertised only while the device has a non-BGP route for exactly that prefix;
   * each session's export policy still applies.
   */
  originate: Prefix[];
  /**
   * Offer every best OSPF route to BGP as well (as in BIRD, where OSPF routes sit in the table BGP exports from);
   * each session's export policy still applies, and a prefix with a better static or direct route is not offered.
   */
  originateOspf: boolean;
}

export interface Interface {
  name: string;
  up: boolean;
  mtu: number;
  /** Address with its prefix length; host bits set. */
  addrs: { addr: IpAddr; len: number }[];
}

export interface StaticRoute {
  net: Prefix;
  /** Gateway; must lie in a connected prefix for the route to be installed. */
  via: IpAddr | null;
  /** Discard silently. A route with neither `via` nor `blackhole` is an unreachable route. */
  blackhole: boolean;
}

export interface OspfInstance {
  /** 2 carries IPv4, 3 carries IPv6. */
  version: 2 | 3;
  areas: { id: number; ifaces: OspfIface[] }[];
}

export interface OspfIface {
  name: string;
  cost: number;
  passive: boolean;
}

export interface BgpSession {
  /** Unique per device. */
  name: string;
  peer: IpAddr;
  peerAs: number;
  /** Local address; `null` picks the egress interface address. */
  source: IpAddr | null;
  multihop: boolean;
  /** The peer is our route-reflector client. */
  rrClient: boolean;
  /** The peer is our route-server client (eBGP): routes go out without our AS prepended and with the next hop unchanged. */
  rsClient?: true;
  /** Per family; `nextHopSelf` rewrites the next hop of every route exported over iBGP, reflected ones included. */
  families: { af: 4 | 6; import: Policy; export: Policy; nextHopSelf: boolean }[];
}

export type Policy = { kind: "all" } | { kind: "none" } | { kind: "rules"; rules: Rule[]; default: "accept" | "reject" };

/** All matches must hold; then actions apply and `terminal` decides (null: continue with the next rule). */
export interface Rule {
  match: Match[];
  actions: Action[];
  terminal: "accept" | "reject" | null;
}

export type Match =
  | { kind: "prefix"; set: PrefixRange[]; negate: boolean }
  | { kind: "asPath"; pattern: AsPathPattern; negate: boolean }
  /** True when the route carries any of `values`. */
  | { kind: "community"; values: [number, number][]; negate: boolean }
  /** True when the route carries a large community (RFC 8092) matching any of `values`; `null` matches any number. */
  | { kind: "largeCommunity"; values: LargeCommunityPattern[]; negate: boolean }
  | { kind: "source"; source: "bgp" | "static" | "direct" | "ospf" };

export type Action =
  | { kind: "localPref"; value: number }
  | { kind: "med"; value: number }
  | { kind: "prepend"; asn: number; count: number }
  | { kind: "communityAdd"; value: [number, number] }
  | { kind: "communityDelete"; value: [number, number] }
  | { kind: "largeCommunityAdd"; value: LargeCommunity }
  | { kind: "largeCommunityDelete"; value: LargeCommunity };

/** RFC 8092 large community: global administrator (an AS number), local data 1, local data 2. */
export type LargeCommunity = [number, number, number];
export type LargeCommunityPattern = [number | null, number | null, number | null];

/**
 * Whole-path pattern, BIRD `[= … =]`: `asn` matches that AS, `one` (`?`) any single AS,
 * `any` (`*`) any sequence including none. The leftmost element is the neighbour AS.
 */
export type AsPathPattern = AsPathToken[];
export type AsPathToken = { kind: "asn"; asn: number } | { kind: "one" } | { kind: "any" };
