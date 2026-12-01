import { expect, test } from "bun:test";
import type { AsKind } from "@bgp-tycoon/core";
import { stepStream } from "../rng.ts";
import { makeAses } from "./ases.ts";
import { makeGeo } from "./geo.ts";
import { asSlug, city3 } from "./names.ts";
import { makeRouters, ROUTER_MODEL_OF } from "./routers.ts";

const SEEDS = Array.from({ length: 20 }, (_, i) => `routers-${i}`);
const gen = (seed: string) => {
  const geo = makeGeo(stepStream(seed, "geo"));
  const { plans } = makeAses(stepStream(seed, "ases"), geo);
  return { geo, plans, routers: makeRouters(stepStream(seed, "routers"), geo, plans) };
};
const RANGE: Record<AsKind, [number, number]> = { tier1: [6, 10], tier2: [2, 4], eyeball: [1, 2], content: [1, 2], hosting: [1, 2], bad: [1, 1], player: [1, 1] };

test("same seed gives the same routers", () => {
  expect(gen("r")).toEqual(gen("r"));
});

test("router counts per kind and in total stay inside the scale target", () => {
  for (const seed of SEEDS) {
    const { plans, routers } = gen(seed);
    expect(routers.length).toBeGreaterThanOrEqual(150);
    expect(routers.length).toBeLessThanOrEqual(250);
    for (const p of plans) {
      const n = routers.filter((r) => r.asn === p.as.asn).length;
      const [lo, hi] = RANGE[p.as.kind];
      expect(n).toBeGreaterThanOrEqual(lo);
      expect(n).toBeLessThanOrEqual(hi);
    }
  }
});

test("hostnames unique and patterned, models per kind, placement in present cities", () => {
  for (const seed of SEEDS) {
    const { geo, plans, routers } = gen(seed);
    expect(new Set(routers.map((r) => r.hostname)).size).toBe(routers.length);
    routers.forEach((r, i) => expect(r.id).toBe(i));
    for (const r of routers) {
      const plan = plans.find((p) => p.as.asn === r.asn)!;
      const dc = geo.datacenters[r.datacenter]!;
      const city = geo.cities[dc.city]!;
      expect(plan.cities).toContain(city.id);
      const role = plan.as.kind === "tier1" || plan.as.kind === "tier2" ? "cr" : "br";
      expect(r.hostname).toMatch(new RegExp(`^${role}[12]\\.${city3(city.name)}\\.${asSlug(plan.as.name)}$`));
      expect(r.model).toBe(ROUTER_MODEL_OF[plan.as.kind]);
      expect(r.configs).toEqual({ "bird.conf": "" });
    }
    const player = routers.filter((r) => r.asn === 64512);
    expect(player.length).toBe(1);
    expect(player[0]!.hostname).toMatch(/^br1\.[a-z]{3}\.yournetwork$/);
    expect(player[0]!.model).toBe("medium");
  }
});

test("a tier 1 with two routers in a city spreads them over two datacenters when the city has two", () => {
  for (const seed of SEEDS) {
    const { geo, routers } = gen(seed);
    const groups = new Map<string, number[]>();
    for (const r of routers) {
      const key = `${r.asn}/${geo.datacenters[r.datacenter]!.city}`;
      groups.set(key, [...(groups.get(key) ?? []), r.datacenter]);
    }
    for (const [key, dcs] of groups) {
      if (dcs.length < 2) continue;
      const city = Number(key.split("/")[1]);
      if (geo.datacenters.filter((d) => d.city === city).length >= 2) expect(new Set(dcs).size).toBe(2);
    }
  }
});
