import { expect, test } from "bun:test";
import { MAP_H, MAP_W, PLAYER_ASN, generateWorld } from "./generate.ts";

const seeds = Array.from({ length: 20 }, (_, i) => `seed-${i}`);

test("same seed gives an identical world", () => {
  expect(generateWorld("alpha")).toEqual(generateWorld("alpha"));
  expect(generateWorld("alpha")).not.toEqual(generateWorld("beta"));
});

test("worlds satisfy structural invariants", () => {
  for (const seed of seeds) {
    const w = generateWorld(seed);
    const byAsn = new Map(w.ases.map((a) => [a.asn, a]));
    expect(w.cities).toHaveLength(12);
    expect(w.ixes).toHaveLength(4);
    expect(w.ases).toHaveLength(66);
    expect(byAsn.size).toBe(66);
    expect(w.ases.map((a) => a.asn)).toEqual([...w.ases.map((a) => a.asn)].sort((a, b) => a - b));
    for (const c of w.cities) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThan(MAP_W);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeLessThan(MAP_H);
      expect(w.ases.filter((a) => a.kind === "tier1" && a.cities.includes(c.id)).length).toBeGreaterThanOrEqual(2);
    }
    w.links.forEach((l, i) => {
      expect(l.id).toBe(i);
      expect(byAsn.get(l.a)?.cities).toContain(l.city);
      expect(byAsn.get(l.b)?.cities).toContain(l.city);
      if (l.ix !== null) expect(w.ixes[l.ix]?.city).toBe(l.city);
    });
    for (const a of w.ases) {
      expect(a.cities).toContain(a.home);
      if (a.kind === "player") {
        expect(a.asn).toBe(PLAYER_ASN);
        expect(w.links.some((l) => l.a === a.asn || l.b === a.asn)).toBe(false);
      } else if (a.kind !== "tier1") {
        expect(w.links.some((l) => l.rel === "p2c" && l.b === a.asn)).toBe(true);
      }
    }
    w.prefixes.forEach((p, i) => expect(p.id).toBe(i));
    expect(new Set(w.prefixes.map((p) => p.owner)).size).toBe(w.prefixes.length);
  }
});
