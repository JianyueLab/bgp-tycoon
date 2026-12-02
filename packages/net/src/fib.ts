import { comparePrefix, prefixKey } from "./ip.ts";
import { Lpm } from "./lpm.ts";
import type { Route } from "./route.ts";

/** Forwarding table of one device: the selected route per prefix, both families. */
export type Fib = Lpm<Route>;

/** BGP routes whose next hop does not resolve never reach the FIB. */
function eligible(r: Route): boolean {
  return r.source !== "bgp" || r.bgp?.igpMetric != null;
}

/**
 * Preference merge: orders routes by prefix, then preference (stable within a source, so a
 * protocol's own best comes first), and sets `best` on the first eligible route per prefix.
 */
export function selectRoutes(routes: Route[]): Route[] {
  const out = routes.map((r, i) => ({ r: { ...r, best: false }, i }));
  out.sort((x, y) => comparePrefix(x.r.prefix, y.r.prefix) || y.r.pref - x.r.pref || x.i - y.i);
  const chosen = new Set<string>();
  for (const { r } of out) {
    const key = prefixKey(r.prefix);
    if (chosen.has(key) || !eligible(r)) continue;
    r.best = true;
    chosen.add(key);
  }
  return out.map((x) => x.r);
}

export function buildFib(routes: Route[]): Fib {
  const fib: Fib = new Lpm();
  for (const r of routes) if (r.best) fib.set(r.prefix, r);
  return fib;
}
