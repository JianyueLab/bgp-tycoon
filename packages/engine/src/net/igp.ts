import { Lpm, type IpAddr, type RouteAttrs } from "@bgp-tycoon/core";
import { baseRoute, connectedFor, type Connected } from "./connected.ts";
import { PREFERENCE } from "./fib.ts";
import { addrKey, type Topology } from "./l2.ts";

/** TTL of a packet; also the hop limit of an IGP walk without `multihop`. */
export const MAX_TTL = 64;

/** A router's non-BGP forwarding view (decision 6); `resolved` memoises `resolve`. */
export interface Igp { router: number; lpm: Lpm<RouteAttrs>; conn: readonly Connected[]; resolved: Map<string, Resolved | null> }
export interface Resolved { nextHop: IpAddr; iface: string; igpMetric: number }

/** LPM over connected networks, non-blackhole static routes and OSPF routes; per prefix the higher preference wins. */
export function buildIgp(router: number, conn: readonly Connected[], routes: readonly RouteAttrs[]): Igp {
  const best = new Map<string, RouteAttrs>();
  const offer = (r: RouteAttrs) => {
    const key = `${r.net.af}:${r.net.v}/${r.net.len}`;
    const cur = best.get(key);
    if (!cur || PREFERENCE[r.source] > PREFERENCE[cur.source]) best.set(key, r);
  };
  for (const c of conn) offer({ ...baseRoute(c.prefix, "device", "kernel"), iface: c.iface });
  for (const r of routes) if ((r.source === "static" && !r.blackhole) || r.source === "ospf") offer(r);
  const lpm = new Lpm<RouteAttrs>();
  for (const r of best.values()) lpm.insert(r.net, r);
  return { router, lpm, conn, resolved: new Map() };
}

/**
 * Resolves a BGP next hop. `direct` (single-hop session): the next hop must be on a connected network.
 * Otherwise recursively through the IGP, one level: `igpMetric` is the OSPF metric, 0 when connected.
 */
export function resolve(igp: Igp, nh: IpAddr, direct: boolean): Resolved | null {
  const key = `${direct ? "d" : "r"}${addrKey(nh)}`;
  let out = igp.resolved.get(key);
  if (out !== undefined) return out;
  if (direct) {
    const c = connectedFor(igp.conn, nh);
    out = c && { nextHop: nh, iface: c.iface, igpMetric: 0 };
  } else {
    const r = igp.lpm.lookup(nh)?.value;
    out = !r || r.iface === null || igp.conn.some((c) => c.addr.af === nh.af && c.addr.v === nh.v) ? null : { nextHop: r.nextHop ?? nh, iface: r.iface, igpMetric: r.igpMetric };
  }
  igp.resolved.set(key, out);
  return out;
}

/** Hops a packet from `src` to `dst` takes through the IGP tables, or -1 when it does not arrive within `MAX_TTL`. */
export function igpHops(topo: Topology, igps: readonly Igp[], src: number, dst: IpAddr): number {
  let cur = src;
  for (let hops = 0; hops <= MAX_TTL; hops++) {
    if (topo.owns(cur, dst)) return hops;
    const r = igps[cur]!.lpm.lookup(dst)?.value;
    if (!r || r.iface === null || !topo.up(cur, r.iface)) return -1;
    const next = topo.neighborOwning(cur, r.iface, r.nextHop ?? dst);
    if (!next) return -1;
    cur = next.router;
  }
  return -1;
}
