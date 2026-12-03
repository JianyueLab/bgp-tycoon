import { computeBgp, type BgpResult, type SessionState } from "./bgp.ts";
import { buildFib, selectRoutes, type Fib } from "./fib.ts";
import { computeL2, connectedRoutes, staticRoutes, type Configs, type IfaceState, type L2 } from "./l2.ts";
import { computeOspf, type OspfNeighbor } from "./ospf.ts";
import type { Route } from "./route.ts";
import { computeRpki, type RoaDb, type RpkiSessionState } from "./rpki.ts";
import type { Topology } from "./topology.ts";

/** Network state derived from a topology and running configs. Not serialisable (holds tries); recompute instead. */
export interface NetState {
  l2: L2;
  /** Per device, same as `l2.ifaces`. */
  ifaceState: Map<string, IfaceState[]>;
  ospfNeighbors: OspfNeighbor[];
  sessions: SessionState[];
  /** Per device: every route, ordered by prefix then preference; `best` marks the FIB entry. */
  rib: Map<string, Route[]>;
  fib: Map<string, Fib>;
  /** BGP did not converge within the round cap. */
  oscillating: boolean;
  /** M6: RPKI-to-router sessions of every device. */
  rpki: RpkiSessionState[];
  /** M6: per device with ROA tables, their contents. */
  roa: Map<string, RoaDb>;
  /** M6: per device, BGP routes its import policies rejected. */
  filtered: Map<string, Route[]>;
}

/**
 * Routing in phases: interfaces, OSPF, BGP, then RPKI. RPKI caches are reached over the full FIBs, so BGP first runs
 * with empty ROA tables (as a router does before its caches sync), and runs again with the ROAs once a cache is up.
 * The cache stays up even if validation then withdraws the route to it, as the router keeps the ROAs until they expire.
 */
export function computeNet(topology: Topology, configs: Configs): NetState {
  const l2 = computeL2(topology, configs);
  const ospf = computeOspf(l2);
  const igpRoutes = new Map<string, Route[]>();
  const igpFibs = new Map<string, Fib>();
  for (const dev of l2.ifaces.keys()) {
    const routes = selectRoutes([...connectedRoutes(l2, dev), ...staticRoutes(l2, dev), ...(ospf.routes.get(dev) ?? [])]);
    igpRoutes.set(dev, routes);
    igpFibs.set(dev, buildFib(routes));
  }
  const tables = (bgp: BgpResult) => {
    const rib = new Map<string, Route[]>();
    const fib = new Map<string, Fib>();
    for (const dev of l2.ifaces.keys()) {
      const routes = selectRoutes([...igpRoutes.get(dev)!, ...(bgp.routes.get(dev) ?? [])]);
      rib.set(dev, routes);
      fib.set(dev, buildFib(routes));
    }
    return { rib, fib };
  };
  let bgp = computeBgp(l2, igpFibs, igpRoutes);
  let { rib, fib } = tables(bgp);
  const rpki = computeRpki(l2, fib);
  if ([...rpki.dbs.values()].some((db) => [...db.values()].some((t) => t.roas.length > 0))) {
    bgp = computeBgp(l2, igpFibs, igpRoutes, rpki.dbs);
    ({ rib, fib } = tables(bgp));
  }
  return { l2, ifaceState: l2.ifaces, ospfNeighbors: ospf.neighbors, sessions: bgp.sessions, rib, fib, oscillating: bgp.oscillating, rpki: rpki.sessions, roa: rpki.dbs, filtered: bgp.filtered };
}
