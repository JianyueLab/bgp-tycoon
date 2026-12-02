import { Allocator, IpError, parsePrefix, type As, type AsKind, type AsRelation, type Ix, type PeeringPolicy, type Prefix } from "@bgp-tycoon/core";
import { chance, pick, randInt, randRange, shuffled, type RngState } from "../rng.ts";
import { CITY_COUNT, type Geo } from "./geo.ts";
import { AS_PREFIXES, AS_SUFFIX, PLAYER_NAME } from "./names.ts";

export const PLAYER_ASN = 64512;
export const FIRST_AI_ASN = 64600;
type AiKind = Exclude<AsKind, "player">;
export const AS_COUNTS: Record<AiKind, number> = { tier1: 5, tier2: 12, eyeball: 18, content: 10, hosting: 8, bad: 4 };
const TIER1_CITIES = 8;
/** How many ASes of each edge kind get a second city (and so a second router); the rest stay in their home city. */
export const SECOND_CITY_QUOTA: Record<"eyeball" | "content" | "hosting", number> = { eyeball: 14, content: 8, hosting: 6 };

export const POOL4 = [parsePrefix("10.0.0.0/8"), parsePrefix("100.64.0.0/10")];
export const POOL6 = [parsePrefix("fd00::/8")];
export const BLOCK_LEN4: Record<AsKind, number> = { tier1: 16, tier2: 18, eyeball: 22, content: 22, hosting: 22, bad: 22, player: 22 };
export const BLOCK_LEN6: Record<AsKind, number> = { tier1: 29, tier2: 32, eyeball: 40, content: 40, hosting: 40, bad: 40, player: 32 };

/** An AS plus generation-only facts the `World` does not carry. `cities` is sorted and includes `home`. */
export interface AsPlan { as: As; home: number; cities: number[] }
export interface AsGen { plans: AsPlan[]; relations: AsRelation[] }

/** Infrastructure range: the first /24 of the first v4 block (loopbacks, internal and provided links). */
export function infra4(as: As): Prefix {
  const b = as.blocks4[0];
  if (!b || b.af !== 4) throw new Error(`AS${as.asn} has no v4 block`);
  return { af: 4, v: b.v, len: 24 };
}

/** Infrastructure range: the first /48 of the first v6 block. */
export function infra6(as: As): Prefix {
  const b = as.blocks6[0];
  if (!b || b.af !== 6) throw new Error(`AS${as.asn} has no v6 block`);
  return { af: 6, v: b.v, len: 48 };
}

/** Non-tier-1 AI ASes present in the IX city join that IX. */
export function ixMemberPlans(plans: readonly AsPlan[], ix: Ix): AsPlan[] {
  return plans.filter((p) => p.as.kind !== "tier1" && p.as.kind !== "player" && p.cities.includes(ix.city));
}

export function makeAses(r: RngState, geo: Geo): AsGen {
  const plans = createPlans(r);
  assignBlocks(plans);
  const relations = relate(r, plans, geo.ixes);
  return { plans, relations };
}

function createPlans(r: RngState): AsPlan[] {
  const cityIds = Array.from({ length: CITY_COUNT }, (_, i) => i);
  const usedNames = new Set<string>();
  const name = (kind: AiKind): string => {
    for (;;) {
      const n = `${pick(r, AS_PREFIXES)} ${pick(r, AS_SUFFIX[kind])}`;
      if (!usedNames.has(n)) {
        usedNames.add(n);
        return n;
      }
    }
  };
  const as = (asn: number, n: string, kind: AsKind, policy: PeeringPolicy): As => ({ asn, name: n, kind, policy, blocks4: [], blocks6: [] });
  const plans: AsPlan[] = [];
  const home = randInt(r, CITY_COUNT);
  plans.push({ as: as(PLAYER_ASN, PLAYER_NAME, "player", "open"), home, cities: [home] });

  let asn = FIRST_AI_ASN;
  const tier1: AsPlan[] = [];
  for (let i = 0; i < AS_COUNTS.tier1; i++) {
    const cs = shuffled(r, cityIds).slice(0, TIER1_CITIES).sort((a, b) => a - b);
    tier1.push({ as: as(asn++, name("tier1"), "tier1", "restrictive"), home: cs[0] as number, cities: cs });
  }
  repairTier1(r, tier1, cityIds);
  plans.push(...tier1);

  const policies: PeeringPolicy[] = ["open", "selective", "restrictive"];
  for (const kind of ["tier2", "eyeball", "content", "hosting", "bad"] as const) {
    const second = kind === "tier2" || kind === "bad" ? new Set<number>() : new Set(shuffled(r, cityIds.slice(0, AS_COUNTS[kind])).slice(0, SECOND_CITY_QUOTA[kind]));
    for (let i = 0; i < AS_COUNTS[kind]; i++) {
      const h = randInt(r, CITY_COUNT);
      const extra = kind === "tier2" ? randRange(r, 2, 3) : second.has(i) ? 1 : 0;
      const cs = [h, ...shuffled(r, cityIds.filter((c) => c !== h)).slice(0, extra)].sort((a, b) => a - b);
      const policy: PeeringPolicy = kind === "tier2" ? pick(r, policies) : kind === "content" || kind === "bad" ? "open" : pick(r, ["open", "selective"] as const);
      plans.push({ as: as(asn++, name(kind), kind, policy), home: h, cities: cs });
    }
  }
  ensureHomeEyeball(plans, home);
  return plans;
}

/**
 * At least one eyeball AS has a router in the player's home city, so a new player always has a possible first customer.
 * When none does, the first eyeball moves its home city there (same number of cities, so the same routers); no random
 * draw, so worlds that already have one are unchanged.
 */
function ensureHomeEyeball(plans: AsPlan[], home: number): void {
  const eyeballs = plans.filter((p) => p.as.kind === "eyeball");
  if (eyeballs.some((p) => p.cities.includes(home))) return;
  const p = eyeballs[0]!;
  p.cities = p.cities.map((c) => (c === p.home ? home : c)).sort((a, b) => a - b);
  p.home = home;
}

/** Keep every tier 1 in exactly TIER1_CITIES cities: move presences from crowded cities until each city has ≥2 tier 1. */
function repairTier1(r: RngState, tier1: AsPlan[], cityIds: number[]): void {
  const count = (c: number) => tier1.filter((t) => t.cities.includes(c)).length;
  for (const c of cityIds) {
    while (count(c) < 2) {
      const movable = tier1.filter((t) => !t.cities.includes(c) && t.cities.some((d) => count(d) > 2));
      const t = pick(r, movable);
      const from = t.cities.filter((d) => count(d) > 2).sort((a, b) => count(b) - count(a) || a - b)[0] as number;
      t.cities = [...t.cities.filter((d) => d !== from), c].sort((a, b) => a - b);
      t.home = t.cities[0] as number;
    }
  }
}

class Pool {
  readonly #allocs: Allocator[];
  constructor(blocks: Prefix[]) {
    this.#allocs = blocks.map((b) => new Allocator(b));
  }
  next(len: number): Prefix {
    for (const a of this.#allocs) {
      try {
        return a.next(len);
      } catch (e) {
        if (!(e instanceof IpError) || e.message !== "exhausted") throw e;
      }
    }
    throw new IpError("address pool exhausted");
  }
}

function assignBlocks(plans: AsPlan[]): void {
  const v4 = new Pool(POOL4);
  const v6 = new Pool(POOL6);
  for (const { as } of plans) {
    as.blocks4 = [v4.next(BLOCK_LEN4[as.kind])];
    as.blocks6 = [v6.next(BLOCK_LEN6[as.kind])];
  }
}

function relate(r: RngState, plans: AsPlan[], ixes: readonly Ix[]): AsRelation[] {
  const relations: AsRelation[] = [];
  const related = (a: number, b: number) => relations.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  const of = (...kinds: AsKind[]) => plans.filter((p) => kinds.includes(p.as.kind));
  const buy = (customer: AsPlan, candidates: AsPlan[], count: number) => {
    const local = candidates.filter((p) => p.cities.includes(customer.home));
    for (const p of shuffled(r, local).slice(0, count)) relations.push({ a: p.as.asn, b: customer.as.asn, rel: "p2c" });
  };

  const t1 = of("tier1");
  for (let i = 0; i < t1.length; i++) {
    for (let j = i + 1; j < t1.length; j++) relations.push({ a: (t1[i] as AsPlan).as.asn, b: (t1[j] as AsPlan).as.asn, rel: "p2p" });
  }
  for (const p of of("tier2")) buy(p, t1, 2);
  const upstreams = of("tier1", "tier2");
  for (const p of of("eyeball", "content", "hosting")) buy(p, upstreams, randRange(r, 1, 2));
  for (const p of of("bad")) {
    const local = of("tier2").filter((u) => u.cities.includes(p.home));
    buy(p, local.length > 0 ? local : t1, 1);
  }

  // Public peering: IX members never include tier 1s (they peer through the clique, realised as links),
  // so every p2p rolled here is realised as an IX session.
  for (const x of ixes) {
    const members = ixMemberPlans(plans, x);
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const a = (members[i] as AsPlan).as;
        const b = (members[j] as AsPlan).as;
        if (related(a.asn, b.asn)) continue;
        if (chance(r, Math.floor((peerWill(a.policy) * peerWill(b.policy)) / 1000))) relations.push({ a: a.asn, b: b.asn, rel: "p2p" });
      }
    }
  }
  return relations;
}

function peerWill(p: PeeringPolicy): number {
  return p === "open" ? 800 : p === "selective" ? 400 : 100;
}
