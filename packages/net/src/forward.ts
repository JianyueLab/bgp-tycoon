import type { NetState } from "./compute.ts";
import type { Fib } from "./fib.ts";
import { afOf, type IpAddr } from "./ip.ts";
import { resolveOnLink, type IfaceState, type L2 } from "./l2.ts";

/**
 * - `delivered`: the destination is an address of the last hop.
 * - `noRoute`: no FIB entry (ICMP network unreachable).
 * - `blackhole` / `unreachable`: a blackhole or unreachable route.
 * - `hostUnreachable`: the next hop does not answer on the link (no such address on the far end).
 * - `ttlExceeded`: hop limit reached (a forwarding loop).
 */
export type Outcome = "delivered" | "noRoute" | "blackhole" | "unreachable" | "hostUnreachable" | "ttlExceeded";

export interface Hop {
  dev: string;
  /** `null` on the first hop. */
  inIface: string | null;
  /** Ingress interface address in the destination's family: what traceroute prints. */
  addr: IpAddr | null;
  /** `null` on the last hop. */
  outIface: string | null;
  /** Outgoing link (index into `topology.links`) and its direction. */
  link: number | null;
  aToB: boolean;
  /** When the outgoing link ends at a switch (`Device.bridge`): the switch port's link on to the next device. */
  bridged?: { link: number; aToB: boolean };
}

export interface Trace {
  outcome: Outcome;
  /** Every device visited, starting at the source; the last one is where the packet ended. */
  hops: Hop[];
}

export const MAX_HOPS = 64;

function ownsAddr(l2: L2, dev: string, addr: IpAddr): boolean {
  return l2.ifaces.get(dev)?.some((i) => i.admin && i.addrs.some((a) => a.addr === addr)) ?? false;
}

function ingressAddr(i: IfaceState | undefined, dst: IpAddr): IpAddr | null {
  return i?.addrs.find((a) => afOf(a.addr) === afOf(dst))?.addr ?? null;
}

/** Hop-by-hop longest-prefix-match forwarding from `dev` towards `dst`. */
export function traceFrom(l2: L2, fibs: ReadonlyMap<string, Fib>, dev: string, dst: IpAddr, maxHops = MAX_HOPS): Trace {
  const hops: Hop[] = [];
  let cur = dev;
  let inIface: string | null = null;
  for (let ttl = 0; ttl < maxHops; ttl++) {
    const hop: Hop = { dev: cur, inIface, addr: inIface === null ? null : ingressAddr(l2.ifaces.get(cur)?.find((i) => i.name === inIface), dst), outIface: null, link: null, aToB: false };
    hops.push(hop);
    if (ownsAddr(l2, cur, dst)) return { outcome: "delivered", hops };
    const route = fibs.get(cur)?.lookup(dst)?.value;
    if (!route) return { outcome: "noRoute", hops };
    const nh = route.nexthop;
    if (nh.kind !== "iface") return { outcome: nh.kind, hops };
    const out = l2.ifaces.get(cur)?.find((i) => i.name === nh.iface);
    if (!out?.oper || !out.peer || out.link === null) return { outcome: "hostUnreachable", hops };
    const target = nh.via ?? dst;
    // Address resolution: the far end must own the target, except for on-link routes without a gateway address;
    // behind a switch the port owning the target answers.
    const next = route.source === "direct" || nh.via !== null || l2.bridges.has(out.peer.dev) ? resolveOnLink(l2, out, target) : out.peer;
    if (!next) return { outcome: "hostUnreachable", hops };
    const link = l2.topology.links[out.link]!;
    hop.outIface = out.name;
    hop.link = out.link;
    hop.aToB = link.a.dev === cur && link.a.iface === (out.phys ?? out.name);
    if (l2.bridges.has(out.peer.dev)) {
      const on = l2.ifaces.get(next.dev)!.find((i) => i.name === next.iface)!.link!;
      hop.bridged = { link: on, aToB: l2.topology.links[on]!.b.dev === next.dev };
    }
    cur = next.dev;
    inIface = next.iface;
  }
  return { outcome: "ttlExceeded", hops };
}

/** Forwards a packet from `dev` towards `dst` through the network's FIBs. */
export function forward(net: NetState, dev: string, dst: IpAddr): Trace {
  return traceFrom(net.l2, net.fib, dev, dst);
}

/** Source address for packets from `dev` to `dst`: the egress interface's address of that family, else any admin-up one. */
export function sourceFor(net: NetState, dev: string, dst: IpAddr): IpAddr | null {
  const ifaces = net.l2.ifaces.get(dev) ?? [];
  const nh = net.fib.get(dev)?.lookup(dst)?.value.nexthop;
  const egress = nh?.kind === "iface" ? ifaces.find((i) => i.name === nh.iface) : undefined;
  for (const i of egress ? [egress, ...ifaces] : ifaces) {
    if (!i.admin) continue;
    const a = i.addrs.find((x) => afOf(x.addr) === afOf(dst));
    if (a) return a.addr;
  }
  return null;
}
