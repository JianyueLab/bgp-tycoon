import type { Af, IpAddr, Lpm, Prefix, RouteAttrs } from "@bgp-tycoon/core";
import type { Topology } from "./l2.ts";

export type SessionStateName = "Idle" | "Connect" | "Active" | "Established";
/** One BGP protocol instance. `peerRouter`/`peerProto` are null when no router answers (or the peer is an IX route server). */
export interface SessionState {
  router: number; proto: string; peerRouter: number | null; peerProto: string | null; state: SessionStateName; info: string; ibgp: boolean;
  families: Af[]; routesImported: Record<Af, number>; routesExported: Record<Af, number>;
}
/** `version`, `area` and `cost` come from this router's OSPF protocol and its interface clause. */
export interface OspfNeighbor { router: number; proto: string; version: 2 | 3; area: number; cost: number; iface: string; neighborRouter: number; neighborId: number; state: "Full" | "Down"; reason: string }
/** `from`: BGP neighbour address text. */
export interface TableEntry { route: RouteAttrs; preference: number; best: boolean; from: string | null }
/** `tables` are keyed by `formatPrefix(net)`, in `comparePrefix` order; the best entry of a prefix comes first. */
export interface RouterNet { router: number; routerId: number; tables: Record<Af, Map<string, TableEntry[]>>; fib: Record<Af, Lpm<RouteAttrs>>; ospf: OspfNeighbor[]; logs: string[] }
/** `topo` is the layer-2 view the network was computed on; `forward` and `routeFlows` walk it. */
export interface NetState { routers: RouterNet[]; sessions: SessionState[]; oscillating: Prefix[]; computeMs: number; topo: Topology }
export interface Roa { prefix: Prefix; maxLen: number; asn: number }
/** `ixDown`: IX ids whose LAN is out; `maxSteps`: filter step cap per route evaluation. */
export interface NetOptions { ixDown?: number[]; roas?: Roa[]; maxSteps?: number }

export type ForwardOutcome = "delivered" | "no-route" | "blackhole" | "loop" | "down";
/** A router a packet entered: through `link` or the LAN of `ix`, on `iface`, whose address `addr` traceroute shows. */
export interface Hop { router: number; iface: string; link: number | null; ix: number | null; addr: IpAddr | null }
/** `hops` excludes the source router. */
export interface ForwardResult { outcome: ForwardOutcome; hops: Hop[] }

export interface Flow { src: number; dst: IpAddr; mbps: number }
export interface FlowResult { outcome: ForwardOutcome; hops: Hop[]; offeredMbps: number; deliveredMbps: number; latencyMs: number }
/** Load on one IX port per direction: `inMbps` arrives from the LAN, `outMbps` leaves into it. */
export interface PortLoad { ix: number; router: number; iface: string; inMbps: number; outMbps: number; capacityMbps: number }
/** Load on one link per direction: `ab` from its `a` end to its `b` end, `ba` back. Links are full duplex. */
export interface LinkLoad { ab: number; ba: number }
/** `linkLoads` is indexed by link id. */
export interface TrafficResult { linkLoads: LinkLoad[]; portLoads: PortLoad[]; flows: FlowResult[]; offeredMbps: number; deliveredMbps: number; droppedMbps: number }
