import type { NetState } from "./compute.ts";
import type { Fib } from "./fib.ts";
import { afOf, formatIp, type IpAddr } from "./ip.ts";
import { resolveOnLink, type IfaceState, type L2 } from "./l2.ts";
import { hopsOf, type Route } from "./route.ts";
import type { LinkEnd } from "./topology.ts";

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

/** A next hop's way out of `cur`: the oper interface and the device answering for the gateway (or destination). */
function stepOf(l2: L2, cur: string, route: Route, hop: { iface: string; via: IpAddr | null }, dst: IpAddr): { out: IfaceState; next: LinkEnd } | null {
  const out = l2.ifaces.get(cur)?.find((i) => i.name === hop.iface);
  if (!out?.oper || !out.peer || out.link === null) return null;
  const target = hop.via ?? dst;
  // Address resolution: the far end must own the target, except for on-link routes without a gateway address;
  // behind a switch the port owning the target answers.
  const next = route.source === "direct" || hop.via !== null || l2.bridges.has(out.peer.dev) ? resolveOnLink(l2, out, target) : out.peer;
  return next ? { out, next } : null;
}

/** FNV-1a over the flow's source device and destination: Linux's L3 multipath hash in spirit, stable per flow. */
function flowHash(src: string, dst: IpAddr): number {
  let h = 0x811c9dc5;
  for (const ch of `${src}\0${formatIp(dst)}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h;
}

/** The next hops of `route` out of `cur` that work now (interface oper, gateway answering), with their weights. */
function liveSteps(l2: L2, cur: string, route: Route, dst: IpAddr): { out: IfaceState; next: LinkEnd; weight: number }[] {
  const out: { out: IfaceState; next: LinkEnd; weight: number }[] = [];
  for (const h of hopsOf(route)) {
    const s = stepOf(l2, cur, route, h, dst);
    if (s) out.push({ ...s, weight: h.weight });
  }
  return out;
}

/** Fills in `hop`'s egress for a step (link, direction, and the switch port's link behind a bridge). */
function takeStep(l2: L2, cur: string, hop: Hop, s: { out: IfaceState; next: LinkEnd }): void {
  const link = l2.topology.links[s.out.link!]!;
  hop.outIface = s.out.name;
  hop.link = s.out.link;
  hop.aToB = link.a.dev === cur && link.a.iface === (s.out.phys ?? s.out.name);
  if (l2.bridges.has(s.out.peer!.dev)) {
    const on = l2.ifaces.get(s.next.dev)!.find((i) => i.name === s.next.iface)!.link!;
    hop.bridged = { link: on, aToB: l2.topology.links[on]!.b.dev === s.next.dev };
  }
}

/**
 * Hop-by-hop longest-prefix-match forwarding from `dev` towards `dst`. At a multipath route the flow takes one live
 * next hop, chosen by a hash of `dev` and `dst`; a dead next hop is skipped and the flow re-hashes over the rest.
 */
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
    let s: { out: IfaceState; next: LinkEnd } | null;
    if (route.multipath) {
      const live = liveSteps(l2, cur, route, dst);
      s = live.length === 0 ? null : live[flowHash(dev, dst) % live.length]!;
    } else s = stepOf(l2, cur, route, nh, dst);
    if (!s) return { outcome: "hostUnreachable", hops };
    takeStep(l2, cur, hop, s);
    cur = s.next.dev;
    inIface = s.next.iface;
  }
  return { outcome: "ttlExceeded", hops };
}

/** Sub-flows a flow fans out into at most; a branch beyond that follows its first live next hop. */
export const MAX_SPLIT = 256;

/**
 * Every path a flow from `dev` to `dst` takes with its share: at each multipath route the flow splits over the live
 * next hops by weight (ECMP), at most `MAX_SPLIT` paths. Shares add up to 1.
 */
export function splitFrom(l2: L2, fibs: ReadonlyMap<string, Fib>, dev: string, dst: IpAddr): { trace: Trace; share: number }[] {
  const out: { trace: Trace; share: number }[] = [];
  let open = 1;
  const walk = (cur: string, inIface: string | null, hops: Hop[], share: number): void => {
    for (let ttl = hops.length; ttl < MAX_HOPS; ttl++) {
      const hop: Hop = { dev: cur, inIface, addr: inIface === null ? null : ingressAddr(l2.ifaces.get(cur)?.find((i) => i.name === inIface), dst), outIface: null, link: null, aToB: false };
      hops.push(hop);
      const end = (outcome: Outcome): void => void out.push({ trace: { outcome, hops }, share });
      if (ownsAddr(l2, cur, dst)) return end("delivered");
      const route = fibs.get(cur)?.lookup(dst)?.value;
      if (!route) return end("noRoute");
      if (route.nexthop.kind !== "iface") return end(route.nexthop.kind);
      const live = route.multipath ? liveSteps(l2, cur, route, dst) : [stepOf(l2, cur, route, route.nexthop, dst)].flatMap((s) => (s ? [{ ...s, weight: 1 }] : []));
      if (live.length === 0) return end("hostUnreachable");
      if (live.length > 1 && open + live.length - 1 <= MAX_SPLIT) {
        open += live.length - 1;
        const total = live.reduce((t, s) => t + s.weight, 0);
        for (const s of live) {
          const copy = hops.map((h) => ({ ...h }));
          takeStep(l2, cur, copy.at(-1)!, s);
          walk(s.next.dev, s.next.iface, copy, (share * s.weight) / total);
        }
        return;
      }
      const s = live[0]!;
      takeStep(l2, cur, hop, s);
      cur = s.next.dev;
      inIface = s.next.iface;
    }
    out.push({ trace: { outcome: "ttlExceeded", hops }, share });
  };
  walk(dev, null, [], 1);
  return out;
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
