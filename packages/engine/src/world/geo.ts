import { Allocator, ipAdd, parsePrefix, type City, type Datacenter, type IpAddr, type Ix, type Prefix } from "@bgp-tycoon/core";
import { pick, randRange, shuffled, type RngState } from "../rng.ts";
import { CITY_NAMES, city3 } from "./names.ts";

export const MAP_W = 120;
export const MAP_H = 68;
export const KM_PER_TILE = 20;
export const CITY_COUNT = 12;
/** Minimum distance between two cities, in tiles. */
export const MIN_CITY_DIST = 14;
export const IX_COUNT = 4;
export const ROUTE_SERVER_COUNT = 2;
export const ROUTE_SERVER_ASN = 64999;
export const IX_POOL4 = parsePrefix("198.18.0.0/15");
export const IX_POOL6 = parsePrefix("fd99::/16");

export interface Geo { cities: City[]; datacenters: Datacenter[]; ixes: Ix[] }

export function makeGeo(r: RngState): Geo {
  const cities = placeCities(r);
  const datacenters = placeDatacenters(cities);
  const ixes = placeIxes(r, cities, datacenters);
  return { cities, datacenters, ixes };
}

/** 1–3 datacenters: under 35 population one, under 70 two, else three. */
export function datacenterCount(population: number): number {
  return Math.min(3, 1 + Math.floor(population / 35));
}

/** Map distance between two cities in kilometres. */
export function cityDistanceKm(a: City, b: City): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2) * KM_PER_TILE;
}

/** Cities ordered by population, largest first; ties by id. */
export function byPopulation(cities: readonly City[]): City[] {
  return cities.slice().sort((a, b) => b.population - a.population || a.id - b.id);
}

function placeCities(r: RngState): City[] {
  const names = shuffled(r, CITY_NAMES).slice(0, CITY_COUNT);
  const cities: City[] = [];
  while (cities.length < CITY_COUNT) {
    const x = randRange(r, 6, MAP_W - 7);
    const y = randRange(r, 6, MAP_H - 7);
    if (cities.some((c) => (c.x - x) ** 2 + (c.y - y) ** 2 < MIN_CITY_DIST ** 2)) continue;
    cities.push({ id: cities.length, name: names[cities.length] as string, x, y, population: randRange(r, 10, 100) });
  }
  return cities;
}

function placeDatacenters(cities: readonly City[]): Datacenter[] {
  const dcs: Datacenter[] = [];
  for (const c of cities) {
    for (let n = 1; n <= datacenterCount(c.population); n++) dcs.push({ id: dcs.length, city: c.id, name: `${city3(c.name).toUpperCase()}${n}` });
  }
  return dcs;
}

function placeIxes(r: RngState, cities: readonly City[], dcs: readonly Datacenter[]): Ix[] {
  const lan4 = new Allocator(IX_POOL4);
  const lan6 = new Allocator(IX_POOL6);
  return byPopulation(cities).slice(0, IX_COUNT).map((c, id) => {
    const v4 = lan4.next(24);
    const v6 = lan6.next(64);
    const dc = pick(r, dcs.filter((d) => d.city === c.id));
    const routeServer = id < ROUTE_SERVER_COUNT ? { asn: ROUTE_SERVER_ASN, addr4: firstHost(v4), addr6: firstHost(v6) } : null;
    return { id, name: `IX-${c.name.split(" ")[0]}`, city: c.id, datacenter: dc.id, lan4: v4, lan6: v6, routeServer };
  });
}

/** `.1` / `::1` of a LAN. */
export function firstHost(lan: Prefix): IpAddr {
  return ipAdd(lan.af === 4 ? { af: 4, v: lan.v } : { af: 6, v: lan.v }, 1);
}
