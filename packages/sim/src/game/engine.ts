import { BANKRUPT_DAYS, BILLING_PERIOD, DEMAND_GROWTH, RUN_TICKS, UNLOCK_BLACKHOLE_TICK, UNLOCK_ROV_TICK } from "../balance.ts";
import { computeRoutes, routingKey, type BgpResult } from "../bgp/compute.ts";
import { idiv } from "../fixed.ts";
import { ActionError, applyAction, type Action } from "./actions.ts";
import { acquire, churn, resizeCustomerLinks, updateSatisfaction } from "./ai.ts";
import { bill } from "./economy.ts";
import { drawMonthlyEvents, expireEvents } from "./events.ts";
import { bgpInputFor } from "./routing.ts";
import { addLog, createGame, type GameState } from "./state.ts";
import { computeTraffic, type TrafficResult } from "./traffic.ts";

/** Routing results kept per engine. A link that fails and comes back returns routing to an input seen a few versions ago. */
const ROUTE_CACHE_SIZE = 8;

/** Game state plus derived caches. Caches are never hashed or saved. */
export interface Engine {
  state: GameState;
  routes: BgpResult | null;
  routesVersion: number;
  /** Recent routing results by `routingKey` of their input, least recently used first. */
  routeCache: Map<string, BgpResult>;
  traffic: TrafficResult | null;
  trafficKey: string;
}

export function engineFromState(state: GameState): Engine {
  return { state, routes: null, routesVersion: -1, routeCache: new Map(), traffic: null, trafficKey: "" };
}

export function createEngine(seed: string): Engine {
  return engineFromState(createGame(seed));
}

/** Drop every cache. */
export function invalidate(e: Engine): void {
  e.routes = null;
  e.routesVersion = -1;
  e.routeCache.clear();
  e.traffic = null;
  e.trafficKey = "";
}

/**
 * Best routes for the current state; looked up again when routingVersion changed, and computed only when the
 * routing input differs from every cached one.
 * Logs "Routing did not settle" once per unsettled routingVersion, so cache rebuilds do not change the state.
 */
export function routesOf(e: Engine): BgpResult {
  const s = e.state;
  if (e.routes === null || e.routesVersion !== s.routingVersion) {
    const input = bgpInputFor(s);
    const key = routingKey(input);
    const routes = e.routeCache.get(key) ?? computeRoutes(input);
    e.routeCache.delete(key);
    e.routeCache.set(key, routes);
    if (e.routeCache.size > ROUTE_CACHE_SIZE) e.routeCache.delete(e.routeCache.keys().next().value as string);
    e.routes = routes;
    e.routesVersion = s.routingVersion;
    if (!e.routes.converged && s.lastUnsettledVersion !== s.routingVersion) {
      s.lastUnsettledVersion = s.routingVersion;
      addLog(s, { tick: s.tick, kind: "warning", text: "Routing did not settle" });
    }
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

/**
 * Advance one tick. Applies `actions` in order first, then simulates the tick. Throws ActionError if the run has ended.
 *
 * Not atomic: if an action throws ActionError, the actions before it stay applied and the tick does not advance.
 * Callers that need all-or-nothing batches apply actions one by one with `applyAction` (as the web worker does)
 * and then call `step(engine, [])`.
 */
export function step(e: Engine, actions: readonly Action[]): void {
  const s = e.state;
  if (s.ended) throw new ActionError("Run has ended");
  for (const a of actions) applyAction(e, a);
  const t = s.tick;

  expireEvents(e);
  for (const ls of s.links) {
    if (ls.status === "down" && ls.downUntil <= t) {
      ls.status = "up";
      ls.downUntil = -1;
      s.routingVersion++;
    }
  }
  if (t >= UNLOCK_ROV_TICK && (!s.unlocked.rov || !s.unlocked.roa)) {
    s.unlocked.rov = true;
    s.unlocked.roa = true;
    addLog(s, {
      tick: t,
      kind: "info",
      text: "ROV and ROAs unlocked.",
      explain:
        "Route origin validation lets you drop routes whose origin AS does not match a published ROA, and ROAs let you publish which AS may originate your prefixes. Together they protect you and your customers from hijacks.",
    });
  }
  if (t >= UNLOCK_BLACKHOLE_TICK && !s.unlocked.blackhole) {
    s.unlocked.blackhole = true;
    addLog(s, {
      tick: t,
      kind: "info",
      text: "Blackhole communities unlocked.",
      explain:
        "A blackhole community asks upstream networks to drop all traffic towards a customer under attack. The customer goes offline for the duration, but the flood no longer saturates your links.",
    });
  }

  if (t > 0 && t % BILLING_PERIOD === 0) {
    drawMonthlyEvents(e);
    resizeCustomerLinks(e);
    updateSatisfaction(e);
    churn(e);
    acquire(e);
    bill(e);
    s.demandMul = idiv(s.demandMul * DEMAND_GROWTH, 1000);
    s.demandVersion++;
  }

  const { loads } = trafficOf(e);
  const P = s.world.playerAsn;
  for (const link of s.world.links) {
    const ls = s.links[link.id];
    if (!ls) continue;
    if (ls.status === "up") ls.loadSum += loads[link.id] ?? 0;
    else if (ls.status === "down" && (link.a === P || link.b === P)) ls.downDays++;
  }

  s.negativeDays = s.cash < 0 ? s.negativeDays + 1 : 0;
  if (s.negativeDays >= BANKRUPT_DAYS) {
    s.ended = true;
    s.endReason = "bankrupt";
    addLog(s, { tick: t, kind: "warning", text: "Bankrupt: cash stayed below zero for too long." });
  }
  s.tick = t + 1;
  if (!s.ended && s.tick >= RUN_TICKS) {
    s.ended = true;
    s.endReason = "time";
    addLog(s, { tick: t, kind: "info", text: "The run is over." });
  }
}
