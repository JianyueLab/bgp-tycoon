import { comparePrefix, formatPrefix, Lpm, type Af, type Prefix, type RouteAttrs, type RouteSource } from "@bgp-tycoon/core";
import { baseRoute, type Connected } from "./connected.ts";
import type { TableEntry } from "./types.ts";

/** BIRD default preferences (BIRD 2 user guide §3.3 "preference"); `device` marks connected networks. */
export const PREFERENCE: Record<RouteSource, number> = { device: 240, direct: 240, static: 200, ospf: 150, bgp: 100 };

/** A BGP route is unusable when its next hop did not resolve (spec §2 "Next-hop resolution"). */
export function usable(r: RouteAttrs): boolean {
  return r.source !== "bgp" || r.iface !== null || r.blackhole;
}

/** Highest preference wins; ties keep the earlier route (protocol config order, decision 10). */
export function bestNonBgp(routes: readonly RouteAttrs[]): RouteAttrs | null {
  let best: RouteAttrs | null = null;
  for (const r of routes) if (best === null || PREFERENCE[r.source] > PREFERENCE[best.source]) best = r;
  return best;
}

/** One prefix of a routing table: candidate routes with their BGP neighbour, and the selected one. */
export interface TableRow { prefix: Prefix; routes: { route: RouteAttrs; from: string | null }[]; best: RouteAttrs | null }

/** Table entries of one prefix: the best first, then the rest by preference (stable). */
export function entries(row: TableRow): TableEntry[] {
  const out = row.routes.map(({ route, from }) => ({ route, preference: PREFERENCE[route.source], best: route === row.best, from }));
  return out.sort((a, b) => Number(b.best) - Number(a.best) || b.preference - a.preference);
}

/** `formatPrefix` per prefix object: rows of one prefix share it across routers. */
const keys = new WeakMap<Prefix, string>();

/** Tables keyed by `formatPrefix`, in `comparePrefix` order. */
export function tablesOf(rows: readonly TableRow[]): Record<Af, Map<string, TableEntry[]>> {
  const out: Record<Af, Map<string, TableEntry[]>> = { 4: new Map(), 6: new Map() };
  for (const row of [...rows].sort((a, b) => comparePrefix(a.prefix, b.prefix))) {
    let key = keys.get(row.prefix);
    if (key === undefined) keys.set(row.prefix, (key = formatPrefix(row.prefix)));
    out[row.prefix.af].set(key, entries(row));
  }
  return out;
}

/**
 * Forwarding table per family: the selected route of every table prefix (decision 10), with connected
 * networks as the kernel knows them whatever BIRD runs; they win over any non-direct route for the same
 * prefix. Unresolved BGP routes are not installed.
 */
export function buildFib(conn: readonly Connected[], rows: readonly TableRow[]): Record<Af, Lpm<RouteAttrs>> {
  const fib: Record<Af, Lpm<RouteAttrs>> = { 4: new Lpm(), 6: new Lpm() };
  for (const row of rows) if (row.best && usable(row.best)) fib[row.prefix.af].insert(row.prefix, row.best);
  for (const c of conn) {
    if (fib[c.prefix.af].exact(c.prefix)?.source !== "direct") fib[c.prefix.af].insert(c.prefix, { ...baseRoute(c.prefix, "device", "kernel"), iface: c.iface });
  }
  return fib;
}
