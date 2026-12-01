import type { Router, World } from "@bgp-tycoon/core";
import { routeFlows } from "../net/traffic.ts";
import type { Flow, NetState, TrafficResult } from "../net/types.ts";
import { randRange } from "../rng.ts";
import { cityDistanceKm, firstHost } from "../world/geo.ts";
import { LONGHAUL_US_PER_KM } from "../world/links.ts";
import { MONTH_DAYS } from "./balance.ts";
import type { DayPhase } from "./day.ts";
import { derive, netOf, type Engine } from "./engine.ts";
import { ddosFlows } from "./events.ts";
import { gameRng, type GameState } from "./state.ts";

/**
 * Traffic and revenue (plan 5 decisions 9 and 10). Demand is v1's, re-expressed as flows between routers: every
 * content/hosting AS sends to every eyeball AS, sized by per-AS volumes drawn once from the `traffic` stream and
 * growing 2% per month. Player customers add their own flows; active DDoS events (`ddosFlows`) add attack flows
 * toward customers. Flows are routed with `routeFlows` and cached until `netVersion`, the month or the event ids
 * change.
 */

/** Total volume (Mbps) an AS sends (content, hosting) or receives (eyeball) in month 0. Hosting is a quarter. */
export const SOURCE_MBPS = { min: 2_000, max: 12_000 } as const;
export const EYEBALL_MBPS = { min: 2_000, max: 12_000 } as const;
/** Monthly demand growth (permille, compounding). */
export const DEMAND_GROWTH_PERMILLE = 1020;
/** Share of each AS-to-AS flow sent over IPv6 (percent); the rest goes over IPv4. */
export const V6_PERCENT = 30;
/** A customer's flows go to and come from this many of the largest ASes. */
export const CUSTOMER_TOP_DESTINATIONS = 5;
/** Revenue is paid in full at this delivered share; below it, pro rata (decision 10). */
export const FULL_REVENUE_SHARE = 0.95;
/** A flow's ideal latency is this many times the straight-line latency (10 µs per km) between its endpoint cities. */
export const IDEAL_LATENCY_FACTOR = 1.5;

/** What a flow is for: background AS-to-AS demand, a player customer's own traffic, or a DDoS toward a customer. */
export type FlowTag = { kind: "background" } | { kind: "customer"; customer: number } | { kind: "ddos"; customer: number };
/** A flow with its tag and its ideal latency (`IDEAL_LATENCY_FACTOR` × straight-line latency between its endpoint cities). */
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

/** Every flow of the current day (decision 9), in a deterministic order. */
export function gameFlows(s: GameState): GameFlow[] {
  const w = s.world;
  const demand = demandOf(s);
  const growth = growthOf(s.day);
  const flows: GameFlow[] = [];
  const ideal = (src: Router, dst: Router) => IDEAL_LATENCY_FACTOR * cityDistanceKm(cityOf(w, src), cityOf(w, dst)) * LONGHAUL_US_PER_KM;
  const push = (src: Router, dst: Router, prefixAs: number, mbps: number, tag: FlowTag, v6: boolean) => {
    const as = w.ases.find((a) => a.asn === prefixAs)!;
    const v4 = as.blocks4[0];
    const p6 = as.blocks6[0];
    const v6Mbps = v6 && p6 ? (mbps * V6_PERCENT) / 100 : 0;
    if (v4) flows.push({ src: src.id, dst: firstHost(v4), mbps: mbps - v6Mbps, tag, idealUs: ideal(src, dst) });
    if (v6Mbps > 0) flows.push({ src: src.id, dst: firstHost(p6!), mbps: v6Mbps, tag, idealUs: ideal(src, dst) });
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

  // Customers: half outbound, half inbound, spread over the largest other ASes (v4 only). The player carries them
  // between the internet and the player router of the customer link: outbound starts there, inbound ends at its
  // loopback. Routed from the customer's own router and blocks instead, the customer's other providers would carry
  // the traffic around the player. The customer link itself counts through the session (`customerTrafficStats`).
  for (const c of s.customers) {
    const pr = w.routers[c.router]!;
    const top = w.ases
      .filter((a) => a.asn !== c.asn && demand[a.asn]! > 0 && firstRouter(w, a.asn))
      .sort((a, b) => demand[b.asn]! - demand[a.asn]! || a.asn - b.asn)
      .slice(0, CUSTOMER_TOP_DESTINATIONS);
    const each = c.mbps / 2 / top.length;
    const tag: FlowTag = { kind: "customer", customer: c.id };
    for (const d of top) {
      const dr = firstRouter(w, d.asn)!;
      const v4 = d.blocks4[0];
      if (v4) flows.push({ src: pr.id, dst: firstHost(v4), mbps: each, tag, idealUs: ideal(pr, dr) });
      flows.push({ src: dr.id, dst: pr.loopback4, mbps: each, tag, idealUs: ideal(dr, pr) });
    }
  }

  // DDoS flows toward customers (`ddosFlows`), split over the `bad` ASes, aimed like inbound customer traffic.
  const bad = w.ases.filter((a) => a.kind === "bad").map((a) => firstRouter(w, a.asn)).filter((r): r is Router => r !== undefined);
  for (const x of ddosFlows(s)) {
    const c = s.customers.find((y) => y.id === x.customer);
    if (!c || bad.length === 0) continue;
    const pr = w.routers[c.router]!;
    for (const br of bad) flows.push({ src: br.id, dst: pr.loopback4, mbps: x.mbps / bad.length, tag: { kind: "ddos", customer: c.id }, idealUs: ideal(br, pr) });
  }
  return flows;
}

/** Cache key of the routed flows: `netVersion`, the month and the active event ids (events do not bump netVersion: a DDoS changes no config). */
function trafficKey(s: GameState): string {
  return `${s.netVersion}:${Math.floor(s.day / MONTH_DAYS)}:${s.events.map((ev) => ev.id).join(",")}`;
}

/** Today's routed flows, recomputed when `netVersion`, the month or the active events change. */
export function trafficOf(e: Engine): GameTraffic {
  return derive(e, "traffic", trafficKey(e.state), () => {
    const flows = gameFlows(e.state);
    return { flows, result: routeFlows(netOf(e), flows) };
  });
}

/**
 * Per customer id: delivered share of its own flows (DDoS excluded), and delivered-weighted mean latency and
 * ideal latency in µs (both 0 when nothing is delivered). A customer without an Established session to its player
 * router sends nothing through the player: share 0. Customers without flows have share 0. Cached with the flows.
 */
export function customerTrafficStats(e: Engine): Map<number, CustomerTraffic> {
  return derive(e, "customer-traffic", trafficKey(e.state), () => customerStatsOf(e.state, netOf(e), trafficOf(e)));
}

function customerStatsOf(s: GameState, net: NetState, { flows, result }: GameTraffic): Map<number, CustomerTraffic> {
  const w = s.world;
  const acc = new Map<number, { offered: number; delivered: number; lat: number; ideal: number }>();
  const live = new Set<number>();
  for (const c of s.customers) {
    acc.set(c.id, { offered: 0, delivered: 0, lat: 0, ideal: 0 });
    if (net.sessions.some((x) => x.router === c.router && x.peerRouter !== null && w.routers[x.peerRouter]!.asn === c.asn && x.state === "Established")) live.add(c.id);
  }
  flows.forEach((f, k) => {
    if (f.tag.kind !== "customer") return;
    const a = acc.get(f.tag.customer);
    if (!a) return;
    const r = result.flows[k]!;
    a.offered += r.offeredMbps;
    if (!live.has(f.tag.customer)) return;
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
