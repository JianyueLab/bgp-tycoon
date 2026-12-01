import { expect, test } from "bun:test";
import { createEngine } from "./engine.ts";
import { generateOffers } from "./offers.ts";
import { cityOf, kindOf, playerRouters } from "./testkit.ts";

function offersAt(seed: string, score: number) {
  const e = createEngine(seed, "easy");
  return { e, offers: generateOffers(e.state, score) };
}

test("offers come from eyeball/hosting ASes in player cities, per decision 8", () => {
  for (let k = 0; k < 5; k++) {
    const { e, offers } = offersAt(`offers-${k}`, 1000);
    const w = e.state.world;
    const cities = new Set(playerRouters(w).map((r) => cityOf(w, r)));
    for (const o of offers) {
      expect(["eyeball", "hosting"]).toContain(kindOf(w, o.asn));
      expect(cities.has(o.city)).toBe(true);
      expect(w.routers.some((r) => r.asn === o.asn && cityOf(w, r) === o.city)).toBe(true);
      expect(o.mbps % 100).toBe(0);
      expect(o.mbps).toBeGreaterThanOrEqual(100);
      expect(o.centsPerMbps).toBeGreaterThanOrEqual(150);
      expect(o.centsPerMbps).toBeLessThanOrEqual(400);
      expect(o.expires).toBe(o.created + 30);
    }
    expect(new Set(offers.map((o) => o.asn)).size).toBe(offers.length);
  }
});

test("offer count grows with score: round(score/250) plus 0–3", () => {
  let low = 0;
  let high = 0;
  for (let k = 0; k < 10; k++) {
    const a = offersAt(`count-${k}`, 0).offers.length;
    const b = offersAt(`count-${k}`, 1000).offers.length;
    expect(a).toBeLessThanOrEqual(3);
    low += a;
    high += b;
  }
  expect(high).toBeGreaterThan(low);
});

test("deterministic per seed; expired offers are dropped", () => {
  expect(offersAt("det", 800).offers).toEqual(offersAt("det", 800).offers);
  const { e } = offersAt("det", 800);
  e.state.day = 31;
  const fresh = generateOffers(e.state, 0);
  expect(e.state.offers).toEqual(fresh);
});
