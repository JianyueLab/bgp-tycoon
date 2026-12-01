import type { IpAddr } from "@bgp-tycoon/core";
import { MAX_TTL } from "./igp.ts";
import type { ForwardResult, Hop, NetState } from "./types.ts";

/**
 * Forwards a packet hop by hop (decision 11): delivered at a router holding `dst`; else longest-prefix match in
 * the router's FIB and on to the layer-2 neighbour holding the next hop (the destination itself on a connected
 * network). `down` is a FIB route whose interface or link is down in `net.topo`; `loop` is TTL expiry.
 */
export function forward(net: NetState, src: number, dst: IpAddr): ForwardResult {
  const topo = net.topo;
  const hops: Hop[] = [];
  let cur = src;
  for (let ttl = MAX_TTL; ; ttl--) {
    if (topo.owns(cur, dst)) return { outcome: "delivered", hops };
    if (ttl === 0) return { outcome: "loop", hops };
    const r = net.routers[cur]?.fib[dst.af].lookup(dst)?.value;
    if (!r) return { outcome: "no-route", hops };
    if (r.blackhole) return { outcome: "blackhole", hops };
    if (r.iface === null) return { outcome: "no-route", hops };
    if (!topo.up(cur, r.iface)) return { outcome: "down", hops };
    const next = topo.neighborOwning(cur, r.iface, r.nextHop ?? dst);
    if (!next) return { outcome: topo.neighbors(cur, r.iface).length === 0 ? "down" : "no-route", hops };
    const i = topo.iface(next.router, next.iface)!;
    hops.push({ ...next, addr: (dst.af === 4 ? i.v4?.addr : i.v6?.addr) ?? null });
    cur = next.router;
  }
}
