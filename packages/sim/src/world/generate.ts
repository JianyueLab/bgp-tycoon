import { idiv } from "../fixed.ts";
import { chance, pick, randInt, randRange, rngFromSeed, shuffled, type RngState } from "../rng.ts";
import type { As, AsKind, City, Ix, Link, LinkRel, PeeringPolicy, Prefix, Roa, World } from "../types.ts";
import { AS_PREFIXES, AS_SUFFIX, CITY_NAMES } from "./names.ts";

export const MAP_W = 120;
export const MAP_H = 68;
export const PLAYER_ASN = 64512;

const CITY_COUNT = 12;
const IX_COUNT = 4;
const MIN_CITY_DIST2 = 14 * 14;
const COUNTS: Record<Exclude<AsKind, "player">, number> = { tier1: 5, tier2: 15, eyeball: 25, content: 15, bad: 5 };
const TIER1_CITIES = 8;

export function generateWorld(seed: string): World {
  const r = rngFromSeed(`${seed}:world`);
  const cities = placeCities(r);
  const ixes = placeIxes(r, cities);
  const ases = createAses(r, cities);
  const links = connect(r, ases, ixes);
  const prefixes: Prefix[] = ases.map((as, i) => ({ id: i, label: `10.${i}.0.0/16`, owner: as.asn }));
  const roas: Roa[] = [];
  for (const p of prefixes) {
    const kind = ases[p.id]?.kind;
    const permille = kind === "tier1" || kind === "content" ? 900 : kind === "player" || kind === "bad" ? 0 : 400;
    if (chance(r, permille)) roas.push({ prefix: p.id, asn: p.owner });
  }
  return { seed, cities, ixes, ases, links, prefixes, roas, playerAsn: PLAYER_ASN };
}

function placeCities(r: RngState): City[] {
  const names = shuffled(r, CITY_NAMES).slice(0, CITY_COUNT);
  const cities: City[] = [];
  while (cities.length < CITY_COUNT) {
    const x = randRange(r, 6, MAP_W - 7);
    const y = randRange(r, 6, MAP_H - 7);
    if (cities.some((c) => (c.x - x) ** 2 + (c.y - y) ** 2 < MIN_CITY_DIST2)) continue;
    cities.push({ id: cities.length, name: names[cities.length] as string, x, y, population: randRange(r, 10, 100) });
  }
  return cities;
}

function placeIxes(r: RngState, cities: City[]): Ix[] {
  const byPop = cities.slice().sort((a, b) => b.population - a.population || a.id - b.id);
  return byPop.slice(0, IX_COUNT).map((c, id) => ({ id, name: `IX-${c.name.split(" ")[0]}`, city: c.id }));
}

function createAses(r: RngState, cities: City[]): As[] {
  const cityIds = cities.map((c) => c.id);
  const usedNames = new Set<string>();
  const ases: As[] = [];
  const name = (kind: AsKind): string => {
    for (;;) {
      const n = `${pick(r, AS_PREFIXES)} ${pick(r, AS_SUFFIX[kind] ?? ["Net"])}`;
      if (!usedNames.has(n)) {
        usedNames.add(n);
        return n;
      }
    }
  };
  const home = randInt(r, CITY_COUNT);
  ases.push({ asn: PLAYER_ASN, name: "Your Network", kind: "player", policy: "open", home, cities: [home] });

  let asn = 64600;
  // Tier 1: TIER1_CITIES cities each, then repair so every city has at least two tier-1 PoPs.
  const tier1: As[] = [];
  for (let i = 0; i < COUNTS.tier1; i++) {
    const cs = shuffled(r, cityIds).slice(0, TIER1_CITIES).sort((a, b) => a - b);
    tier1.push({ asn: asn++, name: name("tier1"), kind: "tier1", policy: "restrictive", home: cs[0] as number, cities: cs });
  }
  for (const c of cityIds) {
    for (;;) {
      const present = tier1.filter((t) => t.cities.includes(c));
      if (present.length >= 2) break;
      const absent = tier1.filter((t) => !t.cities.includes(c));
      const t = pick(r, absent);
      t.cities = [...t.cities, c].sort((a, b) => a - b);
    }
  }
  ases.push(...tier1);

  const policies: PeeringPolicy[] = ["open", "selective", "restrictive"];
  for (const kind of ["tier2", "eyeball", "content", "bad"] as const) {
    for (let i = 0; i < COUNTS[kind]; i++) {
      const h = randInt(r, CITY_COUNT);
      const extra = kind === "tier2" ? randRange(r, 1, 3) : kind === "content" ? randRange(r, 0, 2) : 0;
      const cs = new Set([h, ...shuffled(r, cityIds).slice(0, extra)]);
      const policy: PeeringPolicy = kind === "tier2" ? pick(r, policies) : kind === "content" || kind === "bad" ? "open" : pick(r, ["open", "selective"] as const);
      ases.push({ asn: asn++, name: name(kind), kind, policy, home: h, cities: [...cs].sort((a, b) => a - b) });
    }
  }
  return ases;
}

function connect(r: RngState, ases: As[], ixes: Ix[]): Link[] {
  const links: Link[] = [];
  const has = (a: number, b: number) => links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  const add = (a: As, b: As, rel: LinkRel, city: number, capacityMbps: number) => {
    const ix = rel === "p2p" ? (ixes.find((x) => x.city === city)?.id ?? null) : null;
    links.push({ id: links.length, a: a.asn, b: b.asn, rel, city, ix, capacityMbps });
  };
  const shared = (a: As, b: As) => a.cities.filter((c) => b.cities.includes(c));
  const of = (kind: AsKind) => ases.filter((a) => a.kind === kind);

  // Tier-1 clique. Any two tier-1s share a city because each covers TIER1_CITIES > CITY_COUNT / 2.
  const t1 = of("tier1");
  for (let i = 0; i < t1.length; i++) {
    for (let j = i + 1; j < t1.length; j++) {
      const a = t1[i] as As;
      const b = t1[j] as As;
      add(a, b, "p2p", pick(r, shared(a, b)), 100_000);
    }
  }

  // Transit: every non-tier-1 AS buys from providers present in its home city.
  const buy = (customer: As, candidates: As[], count: number, capacityMbps: number) => {
    const local = candidates.filter((p) => p.cities.includes(customer.home) && !has(p.asn, customer.asn));
    for (const p of shuffled(r, local).slice(0, count)) add(p, customer, "p2c", customer.home, capacityMbps);
  };
  for (const a of of("tier2")) buy(a, t1, 2, 20_000);
  const upstreams = [...t1, ...of("tier2")];
  for (const a of of("eyeball")) buy(a, upstreams, randRange(r, 1, 2), 5_000);
  for (const a of of("content")) buy(a, upstreams, 2, 10_000);
  for (const a of of("bad")) buy(a, of("tier2").length ? upstreams.filter((u) => u.kind === "tier2") : upstreams, 1, 1_000);
  for (const a of ases) {
    if (a.kind === "player" || a.kind === "tier1") continue;
    if (!links.some((l) => l.rel === "p2c" && l.b === a.asn)) buy(a, t1, 1, 1_000);
  }

  // Public peering at IXes between non-tier-1, non-player ASes present in the IX city.
  for (const x of ixes) {
    const members = ases.filter((a) => a.kind !== "player" && a.kind !== "tier1" && a.cities.includes(x.city));
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const a = members[i] as As;
        const b = members[j] as As;
        if (has(a.asn, b.asn)) continue;
        const permille = idiv(peerWill(a) * peerWill(b), 1000);
        if (chance(r, permille)) add(a, b, "p2p", x.city, 2_000);
      }
    }
  }
  return links;
}

function peerWill(a: As): number {
  return a.policy === "open" ? 800 : a.policy === "selective" ? 400 : 100;
}
