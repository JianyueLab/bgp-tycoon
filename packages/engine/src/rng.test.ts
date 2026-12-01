import { expect, test } from "bun:test";
import { nextU32, randInt, rngFromSeed, rngFromState, shuffled, stepStream } from "./rng.ts";

test("xoshiro128** matches the reference sequence for state 1,2,3,4", () => {
  const r = rngFromState([1, 2, 3, 4]);
  expect([nextU32(r), nextU32(r), nextU32(r), nextU32(r)]).toEqual([11520, 0, 5927040, 70819200]);
});

test("same seed gives the same sequence", () => {
  const a = rngFromSeed("2026-12-01");
  const b = rngFromSeed("2026-12-01");
  const seqA = Array.from({ length: 50 }, () => nextU32(a));
  const seqB = Array.from({ length: 50 }, () => nextU32(b));
  expect(seqA).toEqual(seqB);
  expect(nextU32(rngFromSeed("2026-12-02"))).not.toBe(seqA[0]);
});

test("streams are independent: drawing from one does not shift another", () => {
  const geo = stepStream("seed", "geo");
  for (let i = 0; i < 100; i++) nextU32(geo);
  expect(nextU32(stepStream("seed", "links"))).toBe(nextU32(stepStream("seed", "links")));
  expect(nextU32(stepStream("seed", "geo"))).not.toBe(nextU32(stepStream("seed", "links")));
});

test("state survives structuredClone and continues identically", () => {
  const r = rngFromSeed("clone");
  nextU32(r);
  const copy = structuredClone(r);
  expect(nextU32(copy)).toBe(nextU32(r));
});

test("randInt stays in range and hits every value", () => {
  const r = rngFromSeed("range");
  const seen = new Set<number>();
  for (let i = 0; i < 2000; i++) {
    const x = randInt(r, 7);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(7);
    seen.add(x);
  }
  expect(seen.size).toBe(7);
  expect(() => randInt(r, 0)).toThrow();
});

test("shuffled returns a permutation without touching the input", () => {
  const input = [1, 2, 3, 4, 5, 6];
  const out = shuffled(rngFromSeed("shuffle"), input);
  expect(input).toEqual([1, 2, 3, 4, 5, 6]);
  expect([...out].sort((a, b) => a - b)).toEqual(input);
});
