import { computeRoutes, type BgpResult } from "../bgp/compute.ts";
import { bgpInputFor } from "./routing.ts";
import { addLog, createGame, type GameState } from "./state.ts";
import { computeTraffic, type TrafficResult } from "./traffic.ts";

/** Game state plus derived caches. Caches are never hashed or saved. */
export interface Engine {
  state: GameState;
  routes: BgpResult | null;
  routesVersion: number;
  traffic: TrafficResult | null;
  trafficKey: string;
}

export function engineFromState(state: GameState): Engine {
  return { state, routes: null, routesVersion: -1, traffic: null, trafficKey: "" };
}

export function createEngine(seed: string): Engine {
  return engineFromState(createGame(seed));
}

/** Drop both caches. */
export function invalidate(e: Engine): void {
  e.routes = null;
  e.routesVersion = -1;
  e.traffic = null;
  e.trafficKey = "";
}

/** Best routes for the current state; recomputed when routingVersion changed. */
export function routesOf(e: Engine): BgpResult {
  if (e.routes === null || e.routesVersion !== e.state.routingVersion) {
    e.routes = computeRoutes(bgpInputFor(e.state));
    e.routesVersion = e.state.routingVersion;
    if (!e.routes.converged) addLog(e.state, { tick: e.state.tick, kind: "warning", text: "Routing did not settle" });
  }
  return e.routes;
}

/** Traffic for the current state; recomputed when routing or demand changed. */
export function trafficOf(e: Engine): TrafficResult {
  const routes = routesOf(e);
  const key = `${e.state.routingVersion}:${e.state.demandVersion}`;
  if (e.traffic === null || e.trafficKey !== key) {
    e.traffic = computeTraffic(e.state, routes);
    e.trafficKey = key;
  }
  return e.traffic;
}
