import type { IpAddr, Route } from "@bgp-tycoon/net";

/**
 * What the network-dependent commands (`ip`, `ping`, `traceroute`, `mtr`, `networkctl`, `birdc show`)
 * need to know about the computed network, seen from one device. The game builds it from `computeNet`;
 * tests stub it.
 */
export interface NetView {
  /** This device's interfaces as the network sees them (topology interfaces, then `lo` if configured). */
  ifaces(): IfaceView[];
  /** This device's RIB, both families; `best` marks FIB entries. */
  routes(): Route[];
  /** This device's BGP sessions by protocol name. */
  sessions(): SessionView[];
  ospfNeighbors(): OspfNeighborView[];
  /** Forwarding path from this device towards `dst`. */
  trace(dst: IpAddr): TraceView;
}

export interface IfaceView {
  name: string;
  /** Configured and administratively up. */
  admin: boolean;
  /** Admin up with carrier. */
  oper: boolean;
  mtu: number;
  addrs: { addr: IpAddr; len: number }[];
}

export interface SessionView {
  name: string;
  state: "Idle" | "Connect" | "Active" | "Established";
  /** Reason or detail shown in `birdc show protocols` (e.g. "Bad peer AS"). */
  info: string;
}

export interface OspfNeighborView {
  version: 2 | 3;
  routerId: number;
  iface: string;
  /** Neighbour's interface address (v3: link address stand-in). */
  addr: IpAddr;
  state: "Full" | "Init" | "Down";
}

export interface TraceView {
  /**
   * `reached`: last hop is `dst`. `noRoute`: no route on this device.
   * `unreachable`: the last hop answered "destination unreachable". `timeout`: packets vanish after the last hop.
   */
  outcome: "reached" | "noRoute" | "unreachable" | "timeout";
  /** Answering routers in order, ending with `dst` when reached. Round-trip time from this device. */
  hops: { addr: IpAddr; rttMs: number }[];
}

/** A device whose network has not been computed: nothing up, nothing routed. */
export const EMPTY_NET: NetView = {
  ifaces: () => [],
  routes: () => [],
  sessions: () => [],
  ospfNeighbors: () => [],
  trace: () => ({ outcome: "noRoute", hops: [] }),
};
