import type { IpAddr, Prefix } from "./ip.ts";

export type RouteSource = "device" | "direct" | "static" | "ospf" | "bgp";
/** 0 igp, 1 egp, 2 incomplete. */
export type BgpOrigin = 0 | 1 | 2;
export interface BgpAttrs {
  path: number[]; localPref: number; med: number | null; origin: BgpOrigin; nextHop: IpAddr;
  communities: [number, number][]; largeCommunities: [number, number, number][];
  fromAsn: number; fromAddr: IpAddr; ibgp: boolean; originatorId: number | null; clusterList: number[];
}
export interface RouteAttrs {
  /** `proto` is the protocol instance name. */
  net: Prefix; source: RouteSource; proto: string;
  /** Resolved forwarding next hop. */
  nextHop: IpAddr | null; iface: string | null;
  igpMetric: number; blackhole: boolean;
  bgp: BgpAttrs | null;
}
