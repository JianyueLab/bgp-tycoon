import { computeBgp, type BgpLimitMemory, type BgpResult, type SessionState } from "./bgp.ts";
import { buildFib, selectRoutes, type Fib } from "./fib.ts";
import { computeL2, connectedRoutes, staticRoutes, type Configs, type IfaceState, type L2 } from "./l2.ts";
import { computeOspf, type OspfNeighbor } from "./ospf.ts";
import type { Route } from "./route.ts";
import { computeRpki, type RoaDb, type RpkiCarry, type RpkiSessionState } from "./rpki.ts";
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

/** Inputs that carry over from earlier computations. */
export interface NetMemory {
  /** ROAs routers still hold from caches they synchronised with before. */
  rpkiCarry?: readonly RpkiCarry[];
  /** What route limits did to BGP sessions before: which stay down, and their flap counts. */
  bgpLimits?: readonly BgpLimitMemory[];
}

/**
 * Routing in phases: interfaces, OSPF, BGP, then RPKI. RPKI caches are reached over the full FIBs, so BGP first runs
 * with the ROAs routers still hold from earlier syncs, and runs again with the caches' ROAs. A cache not reached yet
 * is retried, as BIRD's retry timer does, after each routing pass that brought new ROAs: one reachable only over a
 * route that validation accepts once another cache's ROAs arrive still comes up. An established cache stays up even
 * if validation then withdraws the route to it, as the router keeps the ROAs until they expire.
 */
export function computeNet(topology: Topology, configs: Configs, memory: NetMemory = {}): NetState {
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
  const carried = memory.rpkiCarry?.length ? computeRpki(l2, new Map(), memory.rpkiCarry).dbs : undefined;
  let bgp = computeBgp(l2, igpFibs, igpRoutes, carried, memory.bgpLimits);
  let { rib, fib } = tables(bgp);
  let rpki = computeRpki(l2, fib, memory.rpkiCarry);
  if (carried || [...rpki.dbs.values()].some((db) => [...db.values()].some((t) => t.roas.length > 0))) {
    // Each pass that connects another cache brings its ROAs; there are only so many caches, so this ends.
    for (;;) {
      bgp = computeBgp(l2, igpFibs, igpRoutes, rpki.dbs, memory.bgpLimits);
      ({ rib, fib } = tables(bgp));
      const up = new Map(rpki.sessions.filter((s) => s.server !== null).map((s) => [`${s.dev}\0${s.name}`, s.server!]));
      const next = computeRpki(l2, fib, memory.rpkiCarry, up);
      const more = next.sessions.filter((s) => s.server !== null).length > up.size;
      rpki = next;
      if (!more) break;
    }
  }
  return { l2, ifaceState: l2.ifaces, ospfNeighbors: ospf.neighbors, sessions: bgp.sessions, rib, fib, oscillating: bgp.oscillating, rpki: rpki.sessions, roa: rpki.dbs, filtered: bgp.filtered };
}
