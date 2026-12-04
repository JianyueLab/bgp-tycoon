/**
 * Balance (spec §13, M7 Task 5): scripted cautious, aggressive and careless players play chapters 1 to 7 from a new
 * game to an ending. The full pass (12 seeds each) is in the M7 balance report; this runs one seed per archetype and
 * asserts the targets as bounds: the cautious player affords the acquisition with a loan and ends independent or
 * public, the aggressive one survives to an ending (public, sold or, often, independent), the careless one is
 * replaced or goes bankrupt; nobody goes bankrupt before chapter 4.
 */
import { describe, expect, test } from "bun:test";
import type { ArchetypeName } from "./player.ts";
import { play, type BalanceRun } from "./run.ts";

const SEEDS: Record<ArchetypeName, number> = { cautious: 2, aggressive: 2, careless: 1 };
const runs = new Map<ArchetypeName, BalanceRun>();
const run = (a: ArchetypeName) => {
  if (!runs.has(a)) runs.set(a, play(a, SEEDS[a]));
  return runs.get(a)!;
};
/** Chapter `n` (3 to 7): the days it started and finished. */
const chapter = (r: BalanceRun, n: number) => r.chapters[n - 3]!;

describe("balance from a new game to an ending", () => {
  test("cautious: every chapter, the acquisition bought with a loan, independent or public", () => {
    const r = run("cautious");
    expect(r.errors).toEqual([]);
    expect(["independent", "ipo"]).toContain(r.outcome);
    for (let n = 3; n <= 7; n++) expect(chapter(r, n).end).not.toBeNull();
    expect(r.price).toBeGreaterThan(0);
    expect(r.loan).toBeGreaterThan(0);
    expect(r.minCash).toBeGreaterThan(0);
    // The chapters are spread over open play: the final review comes after the first board meeting.
    expect(r.moods.length).toBeGreaterThanOrEqual(2);
    expect(r.uptimePct).toBeGreaterThanOrEqual(99.5);
  }, 600_000);

  test("aggressive: every chapter, more customers, burst and breaches than the cautious, and an ending", () => {
    const r = run("aggressive");
    expect(r.errors).toEqual([]);
    expect(["ipo", "acquired", "independent"]).toContain(r.outcome);
    expect(chapter(r, 7).end).not.toBeNull();
    expect(r.signed).toBeGreaterThan(run("cautious").signed);
    expect(r.burst).toBeGreaterThan(run("cautious").burst);
    expect(r.breaches).toBeGreaterThan(run("cautious").breaches);
  }, 600_000);

  test("careless: replaced or bankrupt, and not before chapter 4", () => {
    const r = run("careless");
    expect(["replaced", "bankrupt"]).toContain(r.outcome);
    expect(chapter(r, 4).start).not.toBeNull();
    expect(r.day).toBeGreaterThan(chapter(r, 4).start!);
    expect(r.breaches).toBeGreaterThan(run("cautious").breaches);
  }, 600_000);
});
