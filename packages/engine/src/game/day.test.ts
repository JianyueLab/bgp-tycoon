import { describe, expect, test } from "bun:test";
import { applyAction } from "./actions.ts";
import { BANKRUPT_DAYS, MONTH_DAYS, RACK_MONTHLY, routerPowerMonthly, START_CASH } from "./balance.ts";
import { step } from "./day.ts";
import { createEngine, netOf, type Engine } from "./engine.ts";
import { operationsScore } from "./score.ts";
import { deserialize, serialize } from "./serialize.ts";
import { cityOf, downPlayerSessions, home } from "./testkit.ts";

/** Seed of the scripted Easy year: a tier 1 and an IX in the home city. */
const SCRIPTED_SEED = "scripted-2";

interface DayTiming { ms: number; recomputed: boolean; netChanged: boolean }

/** Steps one day, timing it and noting whether the network was recomputed and whether `netVersion` moved since the last computation. */
function timedStep(e: Engine): DayTiming {
  const computes = e.stats.netComputes;
  const version = e.netVersion;
  const t = performance.now();
  step(e);
  return { ms: performance.now() - t, recomputed: e.stats.netComputes > computes, netChanged: e.state.netVersion !== version };
}

/**
 * The scripted Easy game of plan 5 Task 8: 10G transit from a tier 1 in the home city, a 10G port on the home city's
 * IX, and the first two customer offers accepted on the home router; then a year of days.
 */
function scriptedYear(): { e: Engine; days: DayTiming[]; upDays: number } {
  const e = createEngine(SCRIPTED_SEED, "easy");
  const w = () => e.state.world;
  const city = cityOf(w(), home(e));
  const tier1 = w().ases.find((a) => a.kind === "tier1" && w().routers.some((r) => r.asn === a.asn && cityOf(w(), r) === city))!;
  applyAction(e, { type: "orderTransit", provider: tier1.asn, router: home(e).id, portMbps: 10_000, commitMbps: 3000 });
  applyAction(e, { type: "joinIx", ix: w().ixes.find((x) => x.city === city)!.id, router: home(e).id, speedMbps: 10_000 });
  const days: DayTiming[] = [];
  let accepted = 0;
  let upDays = 0;
  while (e.state.day < 365) {
    for (const o of [...e.state.offers]) {
      if (accepted === 2) break;
      applyAction(e, { type: "acceptOffer", offer: o.id, router: home(e).id });
      accepted++;
    }
    days.push(timedStep(e));
    if (downPlayerSessions(e, netOf(e)).length === 0) upDays++;
  }
  return { e, days, upDays };
}

describe("scripted Easy year", () => {
  const { e, days, upDays } = scriptedYear();
  const s = e.state;

  test("runs 365 days, serves two customers and stays serialisable", () => {
    expect(s.day).toBe(365);
    expect(s.ended).toBe(false);
    expect(s.customers).toHaveLength(2);
    expect(deserialize(serialize(s))).toEqual(s);
  });

  test("earns revenue and ends the year with more cash than it started with", () => {
    const revenue = s.ledger.filter((l) => l.category === "customer").reduce((n, l) => n + l.cents, 0);
    const costs = s.ledger.filter((l) => l.category !== "customer").reduce((n, l) => n + l.cents, 0);
    expect(revenue).toBeGreaterThan(0);
    expect(revenue + costs).toBeGreaterThan(0);
    expect(s.cash).toBeGreaterThan(START_CASH);
  });

  test("keeps the player's sessions Established", () => {
    // Fibre cuts may hit a player link for a few days; everything else stays up.
    expect(upDays).toBeGreaterThanOrEqual(Math.floor(0.95 * days.length));
    expect(downPlayerSessions(e, netOf(e))).toEqual([]);
  });

  test("scores above 600", () => {
    expect(operationsScore(s)).toBeGreaterThan(600);
  });

  test("a day with unchanged netVersion does not recompute the network; day times", () => {
    for (const d of days) if (!d.netChanged) expect(d.recomputed).toBe(false);
    const quiet = days.filter((d) => !d.recomputed);
    const busy = days.filter((d) => d.recomputed);
    const mean = (xs: DayTiming[]) => xs.reduce((n, d) => n + d.ms, 0) / Math.max(1, xs.length);
    console.log(
      `scripted Easy year: ${quiet.length} days without recomputation, mean ${mean(quiet).toFixed(2)} ms; ` +
        `${busy.length} with, mean ${mean(busy).toFixed(1)} ms, max ${Math.max(0, ...busy.map((d) => d.ms)).toFixed(1)} ms`,
    );
    expect(mean(quiet)).toBeLessThan(20);
  });
});

describe("bankruptcy", () => {
  // About 160 network recomputations (AI fibre cuts, leaks, hijacks) over 9 years: allow well over the 60 s default.
  test("a truly idle Easy game pays rack and power until it goes bankrupt on day 3300", () => {
    const e = createEngine("idle-0", "easy");
    const monthly = RACK_MONTHLY + routerPowerMonthly(home(e).model);
    while (!e.state.ended) step(e);
    // $250,000 at $2,322.90/month: cash goes negative on the 108th bill day (day 3240), the game ends 60 days later.
    const firstNegative = (Math.floor(START_CASH / monthly) + 1) * MONTH_DAYS;
    expect(firstNegative).toBe(3240);
    expect(e.state.day).toBe(firstNegative + BANKRUPT_DAYS);
    expect(e.state.negativeDays).toBe(BANKRUPT_DAYS);
    expect(e.state.log.at(-1)!.text).toMatch(/Bankrupt/);
    expect(() => step(e)).toThrow(/ended/);
  }, 300_000);
});
