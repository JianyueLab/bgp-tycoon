import type { Router, World } from "@bgp-tycoon/core";
import { routeFlows } from "../net/traffic.ts";
import type { Flow, TrafficResult } from "../net/types.ts";
import { randRange } from "../rng.ts";
import { cityDistanceKm, firstHost } from "../world/geo.ts";
import { LONGHAUL_US_PER_KM } from "../world/links.ts";
import { MONTH_DAYS } from "./balance.ts";
import type { DayPhase } from "./day.ts";
import { derive, netOf, type Engine } from "./engine.ts";
import { gameRng, type GameState } from "./state.ts";

/**
 * Traffic and revenue (plan 5 decisions 9 and 10). Demand is v1's, re-expressed as flows between routers: every
 * content/hosting AS sends to every eyeball AS, sized by per-AS volumes drawn once from the `traffic` stream and
 * growing 2% per month. Player customers add their own flows; `extraCustomerFlows` adds attack flows toward
 * customers. Flows are routed with `routeFlows` and cached until `netVersion`, the month, the event ids or the extra
 * flows change.
 */

/** Total volume (Mbps) an AS sends (content, hosting) or receives (eyeball) in month 0. Hosting is a quarter. */
export const SOURCE_MBPS = { min: 1_000, max: 8_000 } as const;
export const EYEBALL_MBPS = { min: 1_000, max: 8_000 } as const;
/** Monthly demand growth (permille, compounding). */
export const DEMAND_GROWTH_PERMILLE = 1020;
/** Share of each AS-to-AS flow sent over IPv6 (percent); the rest goes over IPv4. */
export const V6_PERCENT = 30;
/** A customer's flows go to and come from this many of the largest ASes. */
export const CUSTOMER_TOP_DESTINATIONS = 5;
/** Revenue is paid in full at this delivered share; below it, pro rata (decision 10). */
export const FULL_REVENUE_SHARE = 0.95;

/** What a flow is for: background AS-to-AS demand, a player customer's own traffic, or a DDoS toward a customer. */
export type FlowTag = { kind: "background" } | { kind: "customer"; customer: number } | { kind: "ddos"; customer: number };
/** A flow with its tag and the great-circle latency between its endpoint cities. */
export interface GameFlow extends Flow { tag: FlowTag; idealUs: number }
export interface GameTraffic { flows: GameFlow[]; result: TrafficResult }
export interface CustomerTraffic { deliveredShare: number; latencyUs: number; idealUs: number }

/** Per-AS demand volumes by ASN (0 for ASes that neither send nor receive), drawn on first use. */
export function demandOf(s: GameState): Record<number, number> {
  if (s.demand) return s.demand;
  const r = gameRng(s, "traffic");
  const demand: Record<number, number> = {};
  for (const a of s.world.ases) {
    if (a.kind === "content") demand[a.asn] = randRange(r, SOURCE_MBPS.min, SOURCE_MBPS.max);
    else if (a.kind === "hosting") demand[a.asn] = Math.round(randRange(r, SOURCE_MBPS.min, SOURCE_MBPS.max) / 4);
    else if (a.kind === "eyeball") demand[a.asn] = randRange(r, EYEBALL_MBPS.min, EYEBALL_MBPS.max);
    else demand[a.asn] = 0;
  }
  return (s.demand = demand);
}

/** Demand multiplier of `day`: 2% compound growth per completed month. */
export function growthOf(day: number): number {
  return (DEMAND_GROWTH_PERMILLE / 1000) ** Math.floor(day / MONTH_DAYS);
}

/** An AS's current traffic volume in Mbps (offers size themselves on it). */
export function asTrafficMbps(s: GameState, asn: number): number {
  return (demandOf(s)[asn] ?? 0) * growthOf(s.day);
}

const firstRouter = (w: World, asn: number): Router | undefined => w.routers.find((r) => r.asn === asn);
const cityOf = (w: World, r: Router) => w.cities[w.datacenters[r.datacenter]!.city]!;

/** The customer's own router: the far end of its link. */
function customerRouter(w: World, link: number, playerRouter: number): Router {
  const l = w.links[link]!;
  return w.routers[l.a.router === playerRouter ? l.b.router : l.a.router]!;
}

/** Every flow of the current day (decision 9), in a deterministic order. */
export function gameFlows(s: GameState): GameFlow[] {
  const w = s.world;
  const demand = demandOf(s);
  const growth = growthOf(s.day);
  const flows: GameFlow[] = [];
  const push = (src: Router, dst: Router, prefixAs: number, mbps: number, tag: FlowTag, v6: boolean) => {
    const as = w.ases.find((a) => a.asn === prefixAs)!;
    const ideal = cityDistanceKm(cityOf(w, src), cityOf(w, dst)) * LONGHAUL_US_PER_KM;
    const v4 = as.blocks4[0];
    const p6 = as.blocks6[0];
    const v6Mbps = v6 && p6 ? (mbps * V6_PERCENT) / 100 : 0;
    if (v4) flows.push({ src: src.id, dst: firstHost(v4), mbps: mbps - v6Mbps, tag, idealUs: ideal });
    if (v6Mbps > 0) flows.push({ src: src.id, dst: firstHost(p6!), mbps: v6Mbps, tag, idealUs: ideal });
  };

  const sources = w.ases.filter((a) => (a.kind === "content" || a.kind === "hosting") && demand[a.asn]! > 0);
  const sinks = w.ases.filter((a) => a.kind === "eyeball" && demand[a.asn]! > 0);
  const sinkTotal = sinks.reduce((t, a) => t + demand[a.asn]!, 0);
  for (const src of sources) {
    const sr = firstRouter(w, src.asn);
    if (!sr) continue;
    for (const dst of sinks) {
      const dr = firstRouter(w, dst.asn);
      if (!dr) continue;
      push(sr, dr, dst.asn, (demand[src.asn]! * demand[dst.asn]! * growth) / sinkTotal, { kind: "background" }, true);
    }
  }

  // Customers: half inbound, half outbound, spread over the largest other ASes (v4 only).
  for (const c of s.customers) {
    const cr = customerRouter(w, c.link, c.router);
    const top = w.ases
      .filter((a) => a.asn !== c.asn && demand[a.asn]! > 0 && firstRouter(w, a.asn))
      .sort((a, b) => demand[b.asn]! - demand[a.asn]! || a.asn - b.asn)
      .slice(0, CUSTOMER_TOP_DESTINATIONS);
    const each = c.mbps / 2 / top.length;
    for (const d of top) {
      const dr = firstRouter(w, d.asn)!;
      push(cr, dr, d.asn, each, { kind: "customer", customer: c.id }, false);
      push(dr, cr, c.asn, each, { kind: "customer", customer: c.id }, false);
    }
  }

  // Extra customer-bound flows (DDoS), split over the `bad` ASes.
  const bad = w.ases.filter((a) => a.kind === "bad").map((a) => firstRouter(w, a.asn)).filter((r): r is Router => r !== undefined);
  for (const x of extraCustomerFlows(s)) {
    const c = s.customers.find((y) => y.id === x.customer);
    if (!c || bad.length === 0) continue;
    const cr = customerRouter(w, c.link, c.router);
    for (const br of bad) push(br, cr, c.asn, x.mbps / bad.length, { kind: "ddos", customer: c.id }, false);
  }
  return flows;
}

/**
 * Hook for attack flows toward customers. Integration wires `ddosFlows(state)` from `events.ts` (Task 6) in here;
 * until then there are none. Its flows are tagged `ddos` and excluded from the customer's delivered share.
 */
export function extraCustomerFlows(_s: GameState): { customer: number; mbps: number }[] {
  return [];
}

/** Today's routed flows, recomputed when `netVersion`, the month or the active DDoS events change. */
export function trafficOf(e: Engine): GameTraffic {
  const s = e.state;
  // Events do not bump netVersion: key on their ids and on the extra flows they produce.
  const events = s.events.map((ev) => ev.id).join(",");
  const extra = extraCustomerFlows(s).map((x) => `${x.customer}/${x.mbps}`).join(",");
  const key = `${s.netVersion}:${Math.floor(s.day / MONTH_DAYS)}:${events}:${extra}`;
  return derive(e, "traffic", key, () => {
    const flows = gameFlows(s);
    return { flows, result: routeFlows(netOf(e), flows) };
  });
}

/**
 * Per customer id: delivered share of its own flows (DDoS excluded), and delivered-weighted mean latency and
 * ideal latency in µs (both 0 when nothing is delivered). Customers without flows have share 0.
 */
export function customerTrafficStats(e: Engine): Map<number, { deliveredShare: number; latencyUs: number; idealUs: number }> {
  const { flows, result } = trafficOf(e);
  const acc = new Map<number, { offered: number; delivered: number; lat: number; ideal: number }>();
  for (const c of e.state.customers) acc.set(c.id, { offered: 0, delivered: 0, lat: 0, ideal: 0 });
  flows.forEach((f, k) => {
    if (f.tag.kind !== "customer") return;
    const a = acc.get(f.tag.customer);
    if (!a) return;
    const r = result.flows[k]!;
    a.offered += r.offeredMbps;
    a.delivered += r.deliveredMbps;
    a.lat += r.deliveredMbps * r.latencyMs * 1000;
    a.ideal += r.deliveredMbps * f.idealUs;
  });
  const out = new Map<number, CustomerTraffic>();
  for (const [id, a] of acc) {
    out.set(id, {
      deliveredShare: a.offered > 0 ? a.delivered / a.offered : 0,
      latencyUs: a.delivered > 0 ? a.lat / a.delivered : 0,
      idealUs: a.delivered > 0 ? a.ideal / a.delivered : 0,
    });
  }
  return out;
}

/** One day of revenue for a customer (decision 10), in fractional cents. */
export function dailyRevenue(centsPerMbps: number, mbps: number, deliveredShare: number): number {
  return ((centsPerMbps * mbps) / MONTH_DAYS) * Math.min(1, deliveredShare / FULL_REVENUE_SHARE);
}

/** Accrues each customer's daily revenue into `revenueAccrued`; the bill day books it (`billing.ts`). */
export const trafficPhase: DayPhase = {
  name: "traffic",
  run(e) {
    const s = e.state;
    if (s.customers.length === 0) return;
    const stats = customerTrafficStats(e);
    for (const c of s.customers) {
      const cents = dailyRevenue(c.centsPerMbps, c.mbps, stats.get(c.id)?.deliveredShare ?? 0);
      const row = s.revenueAccrued.find((x) => x.customer === c.id);
      if (row) row.cents += cents;
      else s.revenueAccrued.push({ customer: c.id, asn: c.asn, cents });
    }
  },
};
