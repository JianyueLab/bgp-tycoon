import { expect, test } from "bun:test";
import { MONTH_DAYS } from "./balance.ts";
import { step } from "./day.ts";
import { createEngine } from "./engine.ts";
import { generateOffers } from "./offers.ts";
import { addOffer, cityOf, kindOf, playerRouters } from "./testkit.ts";

test("a fresh game gets at least one offer on its first bill day (6 seeds, every difficulty)", () => {
  for (const difficulty of ["easy", "normal", "hard"] as const) {
    for (let k = 0; k < 2; k++) {
      const e = createEngine(`first-offer-${difficulty}-${k}`, difficulty);
      while (e.state.day <= MONTH_DAYS) step(e);
      const first = e.state.offers.filter((o) => o.created === MONTH_DAYS);
      expect(first.length).toBeGreaterThanOrEqual(1);
      const w = e.state.world;
      for (const o of first) expect(["eyeball", "hosting"]).toContain(kindOf(w, o.asn));
    }
  }
});

test("with no customers and no open offer even a zero score yields one offer when an eyeball or hosting AS is local", () => {
  let guaranteed = 0;
  for (let k = 0; k < 10; k++) {
    const e = createEngine(`zero-score-${k}`, "normal");
    const w = e.state.world;
    const home = cityOf(w, playerRouters(w)[0]!);
    const local = w.routers.some((r) => ["eyeball", "hosting"].includes(kindOf(w, r.asn)) && cityOf(w, r) === home);
    // Seed 4 has none in the home city: nobody there could connect as a customer.
    const made = generateOffers(e.state, 0).length;
    expect(made >= 1).toBe(local);
    if (local) guaranteed++;
  }
  expect(guaranteed).toBe(9);
  let none = 0;
  for (let k = 0; k < 10; k++) {
    const e = createEngine(`zero-score-${k}`, "normal");
    const h = playerRouters(e.state.world)[0]!;
    addOffer(e, e.state.world.ases.find((a) => a.kind === "eyeball")!.asn, cityOf(e.state.world, h));
    if (generateOffers(e.state, 0).length === 0) none++;
  }
  expect(none).toBeGreaterThan(0);
});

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
