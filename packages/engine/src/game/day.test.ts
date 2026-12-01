import { describe, expect, test } from "bun:test";
import { applyAction } from "./actions.ts";
import { BANKRUPT_DAYS, MONTH_DAYS, START_CASH } from "./balance.ts";
import { step } from "./day.ts";
import { createEngine, netOf, type Engine } from "./engine.ts";
import { operationsScore } from "./score.ts";
import { deserialize, serialize } from "./serialize.ts";
import { cityOf, downPlayerSessions, home } from "./testkit.ts";
import { cityDistanceKm } from "../world/geo.ts";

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
  applyAction(e, { type: "orderTransit", provider: tier1.asn, router: home(e).id, mbps: 10_000 });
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
  test("a Hard game that overextends on a 100G long haul and then idles goes bankrupt and ends", () => {
    const e = createEngine("bankrupt-0", "hard");
    const w = () => e.state.world;
    const h = home(e);
    const at = (dc: number) => w().cities[w().datacenters[dc]!.city]!;
    const far = w().datacenters.reduce((best, dc) => (cityDistanceKm(at(dc.id), at(h.datacenter)) > cityDistanceKm(at(best.id), at(h.datacenter)) ? dc : best));
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "large" });
    applyAction(e, { type: "rentRack", datacenter: far.id });
    applyAction(e, { type: "buyRouter", datacenter: far.id, model: "large" });
    const [a, b] = w().routers.filter((r) => r.asn === w().playerAsn && r.model === "large");
    applyAction(e, { type: "orderCircuit", a: a!.id, b: b!.id, mbps: 100_000 });
    while (!e.state.ended && e.state.day < 2000) step(e);
    expect(e.state.ended).toBe(true);
    expect(e.state.negativeDays).toBe(BANKRUPT_DAYS);
    // Cash first goes negative on a bill day; bankruptcy follows 60 days later.
    expect((e.state.day - BANKRUPT_DAYS) % MONTH_DAYS).toBe(0);
    expect(e.state.log.at(-1)!.text).toMatch(/Bankrupt/);
    expect(() => step(e)).toThrow(/ended/);
  });
});
