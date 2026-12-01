import { containsIp, formatIp, formatPrefix, prefixOf, type Af, type IpAddr, type Prefix, type RouteAttrs } from "@bgp-tycoon/core";
import { runFilter, type RouterCtx } from "./filter.ts";
import type { Topology } from "./l2.ts";

/** A network on an up interface (decision 3). Link-local addresses are never connected routes. */
export interface Connected { iface: string; prefix: Prefix; addr: IpAddr }

const patterns = new Map<string, RegExp>();

/** BIRD interface patterns: shell wildcards `*` and `?` (BIRD 2 user guide §3.2 "interface"). */
export function matchPattern(pattern: string, name: string): boolean {
  let re = patterns.get(pattern);
  if (re === undefined) {
    re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);
    patterns.set(pattern, re);
  }
  return re.test(name);
}

/** Does any of an interface clause's patterns match? */
export function matchAny(list: readonly string[], name: string): boolean {
  return list.some((p) => matchPattern(p, name));
}

/** Prefixes of every up interface, in interface order, v4 before v6 per interface. */
export function connectedOf(topo: Topology, router: number): Connected[] {
  const out: Connected[] = [];
  for (const i of topo.upIfaces(router)) {
    for (const a of [i.v4, i.v6]) if (a) out.push({ iface: i.name, prefix: prefixOf(a.addr, a.len), addr: a.addr });
  }
  return out;
}

/** The connected network holding `a` (not one of the router's own addresses). */
export function connectedFor(conn: readonly Connected[], a: IpAddr): Connected | null {
  return conn.find((c) => containsIp(c.prefix, a) && !(c.addr.af === a.af && c.addr.v === a.v)) ?? null;
}

/** Route with no protocol attributes yet. */
export function baseRoute(net: Prefix, source: RouteAttrs["source"], proto: string): RouteAttrs {
  return { net, source, proto, nextHop: null, iface: null, igpMetric: 0, blackhole: false, bgp: null };
}

/**
 * Routes of every `direct` and `static` protocol, in protocol order, after channel import filters.
 * `direct` turns matching up interfaces' prefixes into routes; a static `via` must be on a connected network,
 * else the route is not installed and the router logs it (decisions 3 and 4).
 */
export function localRoutes(rc: RouterCtx, conn: readonly Connected[]): RouteAttrs[] {
  const out: RouteAttrs[] = [];
  for (const p of rc.config?.protocols ?? []) {
    if (p.kind === "direct") {
      for (const ch of p.channels) {
        for (const c of conn) {
          if (c.prefix.af !== ch.af || !matchAny(p.interfaces, c.iface)) continue;
          const r = runFilter(rc, p.name, ch.import, { ...baseRoute(c.prefix, "direct", p.name), iface: c.iface });
          if (r) out.push(r);
        }
      }
    } else if (p.kind === "static") {
      const af: Af = p.channel.af;
      for (const s of p.routes) {
        if (s.net.af !== af) continue;
        let route: RouteAttrs;
        if (s.blackhole || s.via === null) route = { ...baseRoute(s.net, "static", p.name), blackhole: true };
        else {
          const c = connectedFor(conn, s.via);
          if (!c) {
            rc.logs.push(`${p.name}: ${formatPrefix(s.net)} via ${formatIp(s.via)}: next hop is not on a connected network, route not installed`);
            continue;
          }
          route = { ...baseRoute(s.net, "static", p.name), nextHop: s.via, iface: c.iface };
        }
        const r = runFilter(rc, p.name, p.channel.import, route);
        if (r) out.push(r);
      }
    }
  }
  return out;
}
