import type { FilterLog, IpAddr, KernelRoute, LimitDir, OspfIfaceState, OspfLsdb, OspfProblem, Prefix, RoaDb, Route, RpkiSessionState } from "@bgp-tycoon/net";

/**
 * What the network-dependent commands (`ip`, `ping`, `traceroute`, `mtr`, `networkctl`, `birdc show`)
 * need to know about the computed network, seen from one device. The game builds it with `netView`
 * (`net-adapter.ts`) from `computeNet`; tests may stub it.
 */
export interface NetView {
  /** This device's interfaces as the network sees them (topology interfaces, then `lo` if configured). */
  ifaces(): IfaceView[];
  /** This device's RIB, both families; `best` marks FIB entries. */
  routes(): Route[];
  /** This device's kernel table (`ip route`); absent on stub views, which use the best routes of `routes()`. */
  kernel?(): KernelRoute[];
  /** This device's BGP sessions by protocol name. */
  sessions(): SessionView[];
  ospfNeighbors(): OspfNeighborView[];
  /** This device's OSPF interfaces (absent on stub views: none). */
  ospfIfaces?(): OspfIfaceState[];
  /** The OSPF link-state databases this device holds, per version and area. */
  ospfLsdb?(): OspfLsdb[];
  /** Why this device's OSPF forms no adjacency with a neighbour (absent on stub views: none). */
  ospfProblems?(): OspfProblem[];
  /** Forwarding path from this device towards `dst`; replies go to `src` (default: the egress interface's address). */
  trace(dst: IpAddr, src?: IpAddr): TraceView;
  /** M6: this device's RPKI cache sessions (absent on stub views: none). */
  rpki?(): RpkiSessionState[];
  /** M6: this device's ROA tables by name. */
  roaTables?(): RoaDb;
  /** M6: BGP routes this device's import policies rejected, in session order. */
  filtered?(): Route[];
  /** This device's program filters: `print` output and runtime errors over the current routes (absent on stub views). */
  filterLog?(): FilterLog;
}

export interface IfaceView {
  name: string;
  /** Configured and administratively up. */
  admin: boolean;
  /** Admin up with carrier. */
  oper: boolean;
  mtu: number;
  addrs: { addr: IpAddr; len: number }[];
  /** `52:54:00:xx:xx:xx`; the IPv6 link-local address derives from it. */
  mac: string;
  /** Carrier, but received light barely above sensitivity: frames arrive with CRC errors (`ip -s link` counts them). */
  marginal?: boolean;
  /** A VLAN or bond interface. */
  kind?: "vlan" | "bond";
  /** VLAN: its parent (`ip link` shows `eth1.100@eth1`). */
  parent?: string;
  /** A bond member: its bond. */
  master?: string;
}

export interface SessionView {
  name: string;
  state: "Idle" | "Connect" | "Active" | "Established";
  /** Reason or detail shown in `birdc show protocols` (e.g. "Socket: Connection refused"); empty when Established. */
  info: string;
  /** Neighbour's router id once Established. */
  neighborId: number | null;
  /** Route counts per negotiated family, and the prefixes exported to the neighbour; empty unless Established. */
  /** `addPaths`: each side's add-paths setting, when either has one. */
  routes: { af: 4 | 6; imported: number; filtered: number; exported: Prefix[]; preferred: number; limitHit?: LimitDir[]; addPaths?: { local: "rx" | "tx" | "both" | null; peer: "rx" | "tx" | "both" | null } }[];
  /**
   * Our own route limit took the session down (`disable`: the protocol is down until enabled or reconfigured).
   * `trips`: times in a row; `fresh`: how many of them happened since the network was last computed.
   */
  limit?: { dir: LimitDir; action: "restart" | "disable"; trips: number; fresh: number };
  /** BIRD `passive` and not up: `birdc show protocols` says Passive. */
  passive?: true;
  /** The session failed on a Bad peer AS (either side): an error for `disable after error`. */
  badPeerAs?: true;
  /** A stalled UPDATE takes the session down on the hold timer (either side): an error for `disable after error`. */
  holdTimer?: true;
  /** Times route limits took the session down (vendor-x `Flaps`); absent when none. */
  flaps?: number;
  /** M7: the AS this side runs the session as, and the local address of the connection (absent on stub views). */
  localAs?: number;
  localAddr?: IpAddr | null;
}

export interface OspfNeighborView {
  version: 2 | 3;
  routerId: number;
  iface: string;
  /** Neighbour's interface address (v3: its link-local address). */
  addr: IpAddr;
  priority: number;
  /** The neighbour's position: point-to-point, or DR / BDR / other router of a broadcast segment. */
  role: "PtP" | "DR" | "BDR" | "Other";
  /** `ExStart`: the adjacency never forms (MTU mismatch); `2-Way`: two DROthers of a segment; `Init`: authentication fails. */
  state: "Full" | "ExStart" | "2-Way" | "Init";
}

export interface TraceView {
  /**
   * `reached`: last hop is `dst`. `noRoute`: no route on this device.
   * `unreachable`: the last hop answered "destination unreachable". `timeout`: packets vanish after the last hop.
   */
  outcome: "reached" | "noRoute" | "unreachable" | "timeout";
  /** Routers in order, ending with `dst` when reached; `addr: null` for one that did not answer. Round-trip time from this device. */
  hops: { addr: IpAddr | null; rttMs: number }[];
  /**
   * Each link the packets cross, in order: the sender's egress MTU and the receiver's ingress MTU, with the address
   * the sending router answers from (null for this device). `ping -s`/`-M do` reads it; absent on stub views.
   */
  mtus?: { egress: number; ingress: number; from: IpAddr | null }[];
}

/** A device whose network has not been computed: nothing up, nothing routed. */
export const EMPTY_NET: NetView = {
  ifaces: () => [],
  routes: () => [],
  sessions: () => [],
  ospfNeighbors: () => [],
  trace: () => ({ outcome: "noRoute", hops: [] }),
};

/** QEMU-style MAC of a device's interface: device number and interface number (1-based, `lo` excluded). */
export function macOf(devIndex: number, ifaceIndex: number): string {
  const hex = (n: number) => (n & 0xff).toString(16).padStart(2, "0");
  return `52:54:00:${hex(devIndex >> 8)}:${hex(devIndex)}:${hex(ifaceIndex)}`;
}

/** EUI-64 IPv6 link-local address of a MAC (`fe80::5054:ff:fe00:102`). */
export function linkLocal(mac: string): bigint {
  const b = mac.split(":").map((x) => Number.parseInt(x, 16));
  const bytes = [b[0]! ^ 0x02, b[1]!, b[2]!, 0xff, 0xfe, b[3]!, b[4]!, b[5]!];
  return (0xfe80n << 112n) | bytes.reduce((acc, x) => (acc << 8n) | BigInt(x), 0n);
}
