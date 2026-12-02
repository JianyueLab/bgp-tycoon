/**
 * Balance (spec §9, M4 plan decision 9): scripted cautious, aggressive and idle players over one game year
 * (336 days) on three seeds. Targets: cautious grows cash; aggressive may earn more but meets capacity and burst
 * risk; idle nears bankruptcy within one to two years.
 */
import { describe, expect, test } from "bun:test";
import { play, type ArchetypeName, type BalanceRun } from "./player.ts";

const SEEDS = [1, 2, 3];
const runs = new Map<string, BalanceRun>();
const run = (a: ArchetypeName, seed: number) => {
  const key = `${a}:${seed}`;
  if (!runs.has(key)) runs.set(key, play(a, seed));
  return runs.get(key)!;
};
/** Average monthly change over the last six months. */
const trend = (r: BalanceRun) => (r.monthly.at(-1)! - r.monthly.at(-7)!) / 6;

describe("balance over one game year", () => {
  for (const seed of SEEDS) {
    test(`seed ${seed}: cautious grows cash`, () => {
      const r = run("cautious", seed);
      expect(r.gameOver).toBe(false);
      // Above where open play started (month 3, after the second router and the first customer) and still rising.
      expect(r.cash).toBeGreaterThan(r.monthly[2]! + 25_000);
      expect(trend(r)).toBeGreaterThan(0);
    }, 60_000);

    test(`seed ${seed}: aggressive signs more and meets capacity and burst risk`, () => {
      const a = run("aggressive", seed);
      const c = run("cautious", seed);
      expect(a.gameOver).toBe(false);
      expect(a.signed).toBeGreaterThan(2 * c.signed);
      // Transit above the commits is paid at burst rates, links run hot, and late deliveries cost reputation.
      expect(a.burst).toBeGreaterThan(5 * Math.max(1, c.burst));
      expect(a.hotDays).toBeGreaterThan(0);
      expect(a.reputation).toBeLessThan(c.reputation);
    }, 60_000);

    test(`seed ${seed}: idle nears bankruptcy within one to two years`, () => {
      const r = run("idle", seed);
      expect(r.gameOver).toBe(false);
      expect(r.cash).toBeLessThan(50_000);
      // At its last six months' pace the cash is gone before the end of year two.
      expect(trend(r)).toBeLessThan(0);
      expect(r.cash + 12 * trend(r)).toBeLessThan(0);
    }, 60_000);
  }
});
