import { expect, test } from "bun:test";
import { containsPrefix, formatIp, formatPrefix } from "@bgp-tycoon/core";
import { stepStream } from "../rng.ts";
import { byPopulation, CITY_COUNT, datacenterCount, IX_POOL4, IX_POOL6, makeGeo, MAP_H, MAP_W, MIN_CITY_DIST, ROUTE_SERVER_ASN } from "./geo.ts";

const SEEDS = Array.from({ length: 10 }, (_, i) => `geo-${i}`);

test("same seed gives the same geography", () => {
  expect(makeGeo(stepStream("a", "geo"))).toEqual(makeGeo(stepStream("a", "geo")));
  expect(makeGeo(stepStream("a", "geo"))).not.toEqual(makeGeo(stepStream("b", "geo")));
});

test("12 cities inside the map, spaced like v1, unique names", () => {
  for (const seed of SEEDS) {
    const { cities } = makeGeo(stepStream(seed, "geo"));
    expect(cities.length).toBe(CITY_COUNT);
    expect(new Set(cities.map((c) => c.name)).size).toBe(CITY_COUNT);
    for (const c of cities) {
      expect(c.x).toBeGreaterThanOrEqual(6);
      expect(c.x).toBeLessThanOrEqual(MAP_W - 7);
      expect(c.y).toBeGreaterThanOrEqual(6);
      expect(c.y).toBeLessThanOrEqual(MAP_H - 7);
      for (const d of cities) if (d !== c) expect((c.x - d.x) ** 2 + (c.y - d.y) ** 2).toBeGreaterThanOrEqual(MIN_CITY_DIST ** 2);
    }
  }
});

test("each city has 1–3 datacenters weighted by population", () => {
  expect([10, 34, 35, 69, 70, 100].map(datacenterCount)).toEqual([1, 1, 2, 2, 3, 3]);
  for (const seed of SEEDS) {
    const { cities, datacenters } = makeGeo(stepStream(seed, "geo"));
    datacenters.forEach((d, i) => expect(d.id).toBe(i));
    for (const c of cities) expect(datacenters.filter((d) => d.city === c.id).length).toBe(datacenterCount(c.population));
  }
});

test("4 IXes in the 4 most populous cities, LANs from the IX pool, route servers on the 2 largest", () => {
  for (const seed of SEEDS) {
    const { cities, datacenters, ixes } = makeGeo(stepStream(seed, "geo"));
    const top = byPopulation(cities).slice(0, 4);
    expect(ixes.map((x) => x.city)).toEqual(top.map((c) => c.id));
    for (const [i, x] of ixes.entries()) {
      expect(x.id).toBe(i);
      expect(datacenters[x.datacenter]?.city).toBe(x.city);
      expect(x.lan4.len).toBe(24);
      expect(x.lan6.len).toBe(64);
      expect(containsPrefix(IX_POOL4, x.lan4)).toBe(true);
      expect(containsPrefix(IX_POOL6, x.lan6)).toBe(true);
      if (i < 2) {
        expect(x.routeServer?.asn).toBe(ROUTE_SERVER_ASN);
        const net4 = formatPrefix(x.lan4).split("/")[0] as string;
        expect(formatIp(x.routeServer!.addr4)).toBe(net4.replace(/\.0$/, ".1"));
        expect(formatIp(x.routeServer!.addr6)).toBe(`${formatPrefix(x.lan6).split("/")[0]}1`);
      } else {
        expect(x.routeServer).toBeNull();
      }
    }
    expect(new Set(ixes.map((x) => formatPrefix(x.lan4))).size).toBe(4);
    expect(new Set(ixes.map((x) => formatPrefix(x.lan6))).size).toBe(4);
  }
});
