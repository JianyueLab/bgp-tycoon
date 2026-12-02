import { computeBgp, type SessionState } from "./bgp.ts";
import { buildFib, selectRoutes, type Fib } from "./fib.ts";
import { computeL2, connectedRoutes, staticRoutes, type Configs, type IfaceState, type L2 } from "./l2.ts";
import { computeOspf, type OspfNeighbor } from "./ospf.ts";
import type { Route } from "./route.ts";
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
}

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
  const bgp = computeBgp(l2, igpFibs, igpRoutes);
  const rib = new Map<string, Route[]>();
  const fib = new Map<string, Fib>();
  for (const dev of l2.ifaces.keys()) {
    const routes = selectRoutes([...igpRoutes.get(dev)!, ...(bgp.routes.get(dev) ?? [])]);
    rib.set(dev, routes);
    fib.set(dev, buildFib(routes));
  }
  return { l2, ifaceState: l2.ifaces, ospfNeighbors: ospf.neighbors, sessions: bgp.sessions, rib, fib, oscillating: bgp.oscillating };
}
