import { containsPrefix, formatPrefix, type Prefix, type World } from "@bgp-tycoon/core";
import type { NetState } from "../net/types.ts";
import { transitMonthlyEstimate } from "./billing.ts";
import { syncConfigs } from "./configs.ts";
import { removeCustomer } from "./commercial.ts";
import type { DayPhase } from "./day.ts";
import { derive, netOf, type Engine } from "./engine.ts";
import { addLog, type GameState, type ScoreDay } from "./state.ts";
import { customerTrafficStats } from "./traffic.ts";

/**
 * Operations score (plan 5 decision 12). Every component is 0–1000 per day; `total` is their weighted sum and the
 * displayed score (`operationsScore`) is the mean total over the last `SCORE_WINDOW_DAYS` days.
 */
export const SCORE_WEIGHTS = { availability: 0.3, latency: 0.15, stability: 0.15, security: 0.2, financial: 0.2 } as const;
export const SCORE_WINDOW_DAYS = 30;
/** A customer below this delivered share, or with its session down, has a bad day. */
export const CHURN_SHARE = 0.95;
export const CHURN_DAYS = 14;
/** Runway at which the financial component reaches 1000 (it is 0 below one month). */
export const FULL_RUNWAY_MONTHS = 12;

export interface CustomerStats { mbps: number; deliveredShare: number; latencyUs: number; idealUs: number }

const clamp = (x: number) => Math.max(0, Math.min(1000, Math.round(x)));

/** Delivered share of all customer traffic (by mbps) × 1000; 1000 without customers. */
export function availabilityScore(cs: readonly CustomerStats[]): number {
  const total = cs.reduce((n, c) => n + c.mbps, 0);
  if (total === 0) return 1000;
  return clamp((cs.reduce((n, c) => n + c.mbps * c.deliveredShare, 0) / total) * 1000);
}

/** Mean `ideal / actual` latency over customers that deliver anything, × 1000; 1000 when none do. */
export function latencyScore(cs: readonly CustomerStats[]): number {
  const live = cs.filter((c) => c.deliveredShare > 0 && c.latencyUs > 0);
  if (live.length === 0) return 1000;
  return clamp((live.reduce((n, c) => n + Math.min(1, c.idealUs / c.latencyUs), 0) / live.length) * 1000);
}

export function stabilityScore(oscillating: number, sessionChanges: number): number {
  return clamp(1000 - 100 * oscillating - 50 * sessionChanges);
}

export function securityScore(valleyViolations: number, foreignOrigins: number): number {
  return clamp(1000 - 300 * valleyViolations - 200 * foreignOrigins);
}

/** 1000 when the month is profitable; otherwise by months of runway, 0 below one month, 1000 at `FULL_RUNWAY_MONTHS`. */
export function financialScore(cash: number, monthlyProfit: number): number {
  if (monthlyProfit >= 0) return 1000;
  const runway = cash / -monthlyProfit;
  if (runway < 1) return 0;
  return clamp(((runway - 1) / (FULL_RUNWAY_MONTHS - 1)) * 1000);
}

/** Customer revenue minus every recurring cost, per month, in cents (transit: commit plus burst at the running 95th percentile). */
export function monthlyProfit(s: GameState): number {
  const sum = (xs: readonly { monthlyCents: number }[]) => xs.reduce((n, x) => n + x.monthlyCents, 0);
  const transit = s.contracts.reduce((n, t) => n + transitMonthlyEstimate(t), 0);
  return sum(s.customers) - sum(s.racks) - sum(s.routers) - sum(s.circuits) - transit - sum(s.ixPorts);
}

/** The player's blocks and its direct customers' blocks. */
function playerCone(w: World): Prefix[] {
  const P = w.playerAsn;
  const customers = new Set(w.relations.filter((r) => r.rel === "p2c" && r.a === P).map((r) => r.b));
  return w.ases.filter((a) => a.asn === P || customers.has(a.asn)).flatMap((a) => [...a.blocks4, ...a.blocks6]);
}

/**
 * Valley-free violations the player exported, from the neighbours' side: prefixes outside the player's cone that a
 * provider or peer router holds from the player (its Adj-RIB-In, best or not). One entry per AS and prefix.
 */
export function playerValleyViolations(w: World, net: NetState): string[] {
  const P = w.playerAsn;
  const upstream = new Set(w.relations.flatMap((r) => (r.rel === "p2c" ? (r.b === P ? [r.a] : []) : r.a === P ? [r.b] : r.b === P ? [r.a] : [])));
  const cone = playerCone(w);
  const out = new Set<string>();
  for (const r of w.routers) {
    if (!upstream.has(r.asn)) continue;
    for (const af of [4, 6] as const) {
      for (const [key, entries] of net.routers[r.id]!.tables[af]) {
        if (entries.some((x) => x.route.bgp?.fromAsn === P && !x.route.bgp.ibgp) && !cone.some((c) => containsPrefix(c, entries[0]!.route.net))) out.add(`AS${r.asn} ${key}`);
      }
    }
  }
  return [...out].sort();
}

/** The AS whose block most specifically contains `net`, or null. */
function ownerOf(w: World, net: Prefix): number | null {
  let best: { asn: number; len: number } | null = null;
  for (const a of w.ases) {
    for (const b of net.af === 4 ? a.blocks4 : a.blocks6) {
      if (containsPrefix(b, net) && (best === null || b.len > best.len)) best = { asn: a.asn, len: b.len };
    }
  }
  return best?.asn ?? null;
}

/** Prefixes a player router uses (best BGP route) whose origin AS is not the owner of the address block. */
export function foreignOriginRoutes(w: World, net: NetState): string[] {
  const out = new Set<string>();
  for (const r of w.routers) {
    if (r.asn !== w.playerAsn) continue;
    for (const af of [4, 6] as const) {
      for (const [key, entries] of net.routers[r.id]!.tables[af]) {
        const best = entries[0];
        const origin = best?.best ? best.route.bgp?.path.at(-1) : undefined;
        if (origin === undefined) continue;
        const owner = ownerOf(w, best!.route.net);
        if (owner !== null && owner !== origin) out.add(key);
      }
    }
  }
  return [...out].sort();
}

/** Oscillating prefixes inside the player's cone or present in a player router's table. */
export function playerOscillating(w: World, net: NetState): number {
  const cone = playerCone(w);
  const mine = w.routers.filter((r) => r.asn === w.playerAsn);
  return net.oscillating.filter((p) => cone.some((c) => containsPrefix(c, p)) || mine.some((r) => net.routers[r.id]!.tables[p.af].has(formatPrefix(p)))).length;
}

/** "<hostname> <proto>" of every Established session on or towards a player router (hostnames survive id remaps). */
export function playerSessionsUp(w: World, net: NetState): string[] {
  const P = w.playerAsn;
  return net.sessions
    .filter((x) => x.state === "Established" && (w.routers[x.router]!.asn === P || (x.peerRouter !== null && w.routers[x.peerRouter]!.asn === P)))
    .map((x) => `${w.routers[x.router]!.hostname} ${x.proto}`)
    .sort();
}

/** Sessions whose Established state differs between two `playerSessionsUp` lists. */
export function sessionChanges(before: readonly string[], after: readonly string[]): number {
  const a = new Set(before);
  const b = new Set(after);
  return [...a].filter((k) => !b.has(k)).length + [...b].filter((k) => !a.has(k)).length;
}

/** Today's network checks (sessions, oscillation, security), which depend only on the network: cached per `netVersion`. */
function netChecks(e: Engine): { up: string[]; oscillating: number; valley: number; foreign: number } {
  return derive(e, "score-net", String(e.state.netVersion), () => {
    const w = e.state.world;
    const net = netOf(e);
    return { up: playerSessionsUp(w, net), oscillating: playerOscillating(w, net), valley: playerValleyViolations(w, net).length, foreign: foreignOriginRoutes(w, net).length };
  });
}

/** Computes today's score, records it in `scoreHistory` and remembers today's sessions for tomorrow's stability. */
export function scoreToday(e: Engine): ScoreDay {
  const s = e.state;
  const stats = customerTrafficStats(e);
  const cs: CustomerStats[] = s.customers.map((c) => ({ mbps: c.mbps, ...(stats.get(c.id) ?? { deliveredShare: 0, latencyUs: 0, idealUs: 0 }) }));
  const checks = netChecks(e);
  const changes = s.sessionsUp === null ? 0 : sessionChanges(s.sessionsUp, checks.up);
  s.sessionsUp = checks.up;
  const parts = {
    availability: availabilityScore(cs),
    latency: latencyScore(cs),
    stability: stabilityScore(checks.oscillating, changes),
    security: securityScore(checks.valley, checks.foreign),
    financial: financialScore(s.cash, monthlyProfit(s)),
  };
  const total = clamp(Object.entries(SCORE_WEIGHTS).reduce((n, [k, wgt]) => n + wgt * parts[k as keyof typeof parts], 0));
  const day: ScoreDay = { day: s.day, ...parts, total };
  s.scoreHistory.push(day);
  return day;
}

/** The displayed score: mean total of the last `SCORE_WINDOW_DAYS` days; 1000 before the first day. */
export function operationsScore(s: Pick<GameState, "scoreHistory">): number {
  const recent = s.scoreHistory.slice(-SCORE_WINDOW_DAYS);
  if (recent.length === 0) return 1000;
  return Math.round(recent.reduce((n, d) => n + d.total, 0) / recent.length);
}

/**
 * Churn (decision 8): a customer with a delivered share below `CHURN_SHARE` (0 while its session is down, see
 * `customerTrafficStats`) has a bad day; after `CHURN_DAYS` consecutive bad days it leaves (relation and link
 * removed, configs synced).
 */
export function churn(e: Engine): void {
  const s = e.state;
  const stats = customerTrafficStats(e);
  const leaving: number[] = [];
  for (const c of s.customers) {
    const share = stats.get(c.id)?.deliveredShare ?? 0;
    c.badDays = share >= CHURN_SHARE ? 0 : c.badDays + 1;
    if (c.badDays === 1)
      addLog(s, {
        kind: "warning",
        text: `AS${c.asn} gets ${Math.floor(share * 100)}% of its traffic delivered; it leaves after ${CHURN_DAYS} such days in a row.`,
        explain: POOR_SERVICE,
      });
    if (c.badDays >= CHURN_DAYS) leaving.push(c.id);
  }
  for (const id of leaving) {
    const c = s.customers.find((x) => x.id === id)!;
    syncConfigs(s, removeCustomer(s, id));
    addLog(s, { kind: "alert", text: `AS${c.asn} cancelled its contract after ${CHURN_DAYS} days of poor service.`, explain: POOR_SERVICE });
  }
}

const POOR_SERVICE =
  "Customers leave when their BGP session is down or less than 95% of their traffic is delivered for two weeks. Check the session state, link capacity (a full transit or circuit drops the excess) and your export filters towards them.";

/** Daily: score first (on today's network), then churn. */
export const scorePhase: DayPhase = {
  name: "score",
  run(e) {
    scoreToday(e);
    churn(e);
  },
};
