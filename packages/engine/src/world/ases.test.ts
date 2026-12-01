import { expect, test } from "bun:test";
import { containsPrefix, formatPrefix, type AsKind } from "@bgp-tycoon/core";
import { stepStream } from "../rng.ts";
import { AS_COUNTS, BLOCK_LEN4, BLOCK_LEN6, infra4, infra6, makeAses, PLAYER_ASN, POOL4, POOL6, type AsPlan } from "./ases.ts";
import { makeGeo } from "./geo.ts";

const SEEDS = Array.from({ length: 10 }, (_, i) => `ases-${i}`);
const gen = (seed: string) => {
  const geo = makeGeo(stepStream(seed, "geo"));
  return { geo, ...makeAses(stepStream(seed, "ases"), geo) };
};

test("same seed gives the same ASes and relations", () => {
  expect(gen("x")).toEqual(gen("x"));
});

test("kind counts, unique ASNs and names, player first", () => {
  for (const seed of SEEDS) {
    const { plans } = gen(seed);
    const count = (k: AsKind) => plans.filter((p) => p.as.kind === k).length;
    for (const [k, n] of Object.entries(AS_COUNTS)) expect(count(k as AsKind)).toBe(n);
    expect(count("player")).toBe(1);
    expect(plans[0]?.as.asn).toBe(PLAYER_ASN);
    expect(plans.slice(1).every((p) => p.as.asn >= 64600)).toBe(true);
    expect(new Set(plans.map((p) => p.as.asn)).size).toBe(plans.length);
    expect(new Set(plans.map((p) => p.as.name)).size).toBe(plans.length);
    for (const p of plans) {
      expect(p.cities).toContain(p.home);
      expect([...p.cities].sort((a, b) => a - b)).toEqual(p.cities);
    }
  }
});

test("presence: tier 1 in 8 cities with ≥2 tier 1 per city; edge ASes in 1–2 cities", () => {
  for (const seed of SEEDS) {
    const { plans, geo } = gen(seed);
    const t1 = plans.filter((p) => p.as.kind === "tier1");
    for (const t of t1) expect(t.cities.length).toBe(8);
    for (const c of geo.cities) expect(t1.filter((t) => t.cities.includes(c.id)).length).toBeGreaterThanOrEqual(2);
    for (const p of plans) {
      if (p.as.kind === "tier2") expect(p.cities.length === 3 || p.cities.length === 4).toBe(true);
      if (p.as.kind === "eyeball" || p.as.kind === "content" || p.as.kind === "hosting") expect(p.cities.length === 1 || p.cities.length === 2).toBe(true);
      if (p.as.kind === "bad" || p.as.kind === "player") expect(p.cities.length).toBe(1);
    }
  }
});

test("blocks: right lengths, inside the pool, pairwise disjoint; infrastructure ranges inside", () => {
  for (const seed of SEEDS) {
    const { plans } = gen(seed);
    const all4 = plans.flatMap((p) => p.as.blocks4);
    const all6 = plans.flatMap((p) => p.as.blocks6);
    for (const { as } of plans) {
      expect(as.blocks4.map((b) => b.len)).toEqual([BLOCK_LEN4[as.kind]]);
      expect(as.blocks6.map((b) => b.len)).toEqual([BLOCK_LEN6[as.kind]]);
      expect(POOL4.some((p) => containsPrefix(p, as.blocks4[0]!))).toBe(true);
      expect(POOL6.some((p) => containsPrefix(p, as.blocks6[0]!))).toBe(true);
      expect(containsPrefix(as.blocks4[0]!, infra4(as))).toBe(true);
      expect(containsPrefix(as.blocks6[0]!, infra6(as))).toBe(true);
    }
    for (const all of [all4, all6]) {
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          const overlap = containsPrefix(all[i]!, all[j]!) || containsPrefix(all[j]!, all[i]!);
          if (overlap) throw new Error(`${formatPrefix(all[i]!)} overlaps ${formatPrefix(all[j]!)}`);
        }
      }
    }
  }
});

test("relations: tier-1 clique, providers local to the customer home, player unrelated", () => {
  for (const seed of SEEDS) {
    const { plans, relations } = gen(seed);
    const byAsn = new Map(plans.map((p) => [p.as.asn, p] as const));
    const kind = (asn: number) => byAsn.get(asn)!.as.kind;
    const t1 = plans.filter((p) => p.as.kind === "tier1").map((p) => p.as.asn);
    for (const a of t1) for (const b of t1) {
      if (a < b) expect(relations.filter((x) => x.a === a && x.b === b && x.rel === "p2p").length).toBe(1);
    }
    const seen = new Set<string>();
    for (const x of relations) {
      const key = [x.a, x.b].sort().join("-");
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      if (x.rel === "p2p") expect(x.a).toBeLessThan(x.b);
      expect(x.a).not.toBe(PLAYER_ASN);
      expect(x.b).not.toBe(PLAYER_ASN);
    }
    for (const p of plans) {
      if (p.as.kind === "player" || p.as.kind === "tier1") continue;
      const providers = relations.filter((x) => x.rel === "p2c" && x.b === p.as.asn).map((x) => byAsn.get(x.a) as AsPlan);
      expect(providers.length).toBeGreaterThanOrEqual(1);
      for (const pr of providers) expect(pr.cities).toContain(p.home);
      if (p.as.kind === "tier2") expect(providers.map((x) => x.as.kind)).toEqual(["tier1", "tier1"]);
      if (p.as.kind === "bad") expect(providers.length).toBe(1);
      if (p.as.kind !== "tier2") expect(providers.length).toBeLessThanOrEqual(2);
      for (const pr of providers) expect(["tier1", "tier2"]).toContain(pr.as.kind);
    }
    for (const x of relations) if (x.rel === "p2p" && !(kind(x.a) === "tier1" && kind(x.b) === "tier1")) {
      expect(kind(x.a)).not.toBe("tier1");
      expect(kind(x.b)).not.toBe("tier1");
    }
  }
});
