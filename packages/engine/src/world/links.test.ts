import { expect, test } from "bun:test";
import { checkLinks } from "../../test/invariants.ts";
import { throughLinks } from "../../test/pipeline.ts";
import { ROUTER_MODELS } from "./models.ts";
import { ringOrder } from "./links.ts";
import type { Geo } from "./geo.ts";
import type { AsPlan } from "./ases.ts";

const SEEDS = Array.from({ length: 10 }, (_, i) => `links-${i}`);

test("same seed gives the same topology", () => {
  expect(throughLinks("l")).toEqual(throughLinks("l"));
});

test("link kinds, latencies, connectivity, realised relations, interfaces and capacities", () => {
  for (const seed of SEEDS) {
    const { world, plans } = throughLinks(seed);
    checkLinks(world, plans);
  }
});

test("interfaces fit the router's ports", () => {
  for (const seed of SEEDS) {
    for (const r of throughLinks(seed).world.routers) {
      const m = ROUTER_MODELS[r.model];
      expect(r.interfaces.length - 1).toBeLessThanOrEqual(m.ports10g + m.ports100g);
    }
  }
});

test("ring order runs counter-clockwise around the centroid", () => {
  const city = (id: number, x: number, y: number) => ({ id, name: `C${id}`, x, y, population: 10 });
  const geo: Geo = { cities: [city(0, 0, 10), city(1, 10, 0), city(2, -10, 0), city(3, 0, -10)], datacenters: [], ixes: [] };
  const plan = { as: { asn: 1, name: "x", kind: "tier1", policy: "open", blocks4: [], blocks6: [] }, home: 0, cities: [0, 1, 2, 3] } as AsPlan;
  expect(ringOrder(plan, geo)).toEqual([1, 0, 2, 3]);
});
