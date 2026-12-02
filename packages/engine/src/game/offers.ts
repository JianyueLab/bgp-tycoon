import type { AsKind, World } from "@bgp-tycoon/core";
import { randRange, shuffled, chance, pick, type RngState } from "../rng.ts";
import { CUSTOMER_CENTS_PER_MBPS, MONTH_DAYS } from "./balance.ts";
import type { DayPhase } from "./day.ts";
import type { Engine } from "./engine.ts";
import { operationsScore } from "./score.ts";
import { addLog, gameRng, nextId, type GameState, type Offer } from "./state.ts";
import { asTrafficMbps } from "./traffic.ts";

/**
 * Customer offers (plan 5 decision 8). On each bill day expired offers are dropped and new ones generated: count =
 * round(score / 250) + 0–3 extra, from eyeball and hosting ASes with a router in a city where the player has one.
 * Each offer asks for `OFFER_SHARE_PERCENT` of the AS's current traffic volume (`asTrafficMbps`), rounded up to
 * 100 Mbps. A player with no customers and no open offer always gets at least one, so a new network is never
 * left waiting for its first customer.
 */
export const OFFER_KINDS: readonly AsKind[] = ["eyeball", "hosting"];
/**
 * Share of its traffic an offering AS buys from the player (percent). Decision 8 said 1–5%; against the per-AS
 * volumes of `traffic.ts` (1–8 Gbps) that gave 100–400 Mbps customers worth less than a rack, so it is tuned up.
 */
export const OFFER_SHARE_PERCENT = { min: 10, max: 40 } as const;

/** 0–3 extra offers: P(≥1) 60%, P(≥2) 25%, P(3) 8%. */
function extraOffers(r: RngState): number {
  let n = 0;
  for (const p of [600, 420, 320]) {
    if (!chance(r, p)) break;
    n++;
  }
  return n;
}

const cityOf = (w: World, router: number) => w.datacenters[w.routers[router]!.datacenter]!.city;

/** Candidate (asn, city) pairs: offering kinds, in a player city, without a relation or an open offer. */
function candidates(s: GameState): { asn: number; city: number }[] {
  const w = s.world;
  const playerCities = new Set(w.routers.filter((r) => r.asn === w.playerAsn).map((r) => cityOf(w, r.id)));
  const related = new Set(w.relations.flatMap((r) => (r.a === w.playerAsn ? [r.b] : r.b === w.playerAsn ? [r.a] : [])));
  const offered = new Set(s.offers.map((o) => o.asn));
  const out: { asn: number; city: number }[] = [];
  for (const a of w.ases) {
    if (!OFFER_KINDS.includes(a.kind) || related.has(a.asn) || offered.has(a.asn)) continue;
    const cities = [...new Set(w.routers.filter((r) => r.asn === a.asn).map((r) => cityOf(w, r.id)))].filter((c) => playerCities.has(c)).sort((x, y) => x - y);
    for (const city of cities) out.push({ asn: a.asn, city });
  }
  return out;
}

/** Drops expired offers and adds new ones for today. Returns the new offers. */
export function generateOffers(s: GameState, score: number): Offer[] {
  s.offers = s.offers.filter((o) => o.expires >= s.day);
  const r = gameRng(s, "offers");
  const drawn = Math.round(score / 250) + extraOffers(r);
  const want = s.customers.length === 0 && s.offers.length === 0 ? Math.max(1, drawn) : drawn;
  const made: Offer[] = [];
  const used = new Set<number>();
  for (const c of shuffled(r, candidates(s))) {
    if (made.length >= want) break;
    if (used.has(c.asn)) continue;
    used.add(c.asn);
    const share = randRange(r, OFFER_SHARE_PERCENT.min, OFFER_SHARE_PERCENT.max);
    const mbps = Math.max(100, Math.ceil((asTrafficMbps(s, c.asn) * share) / 100 / 100) * 100);
    const o: Offer = {
      id: nextId(s), asn: c.asn, city: c.city, mbps, sessionType: pick(r, ["default", "full"] as const),
      centsPerMbps: randRange(r, CUSTOMER_CENTS_PER_MBPS.min, CUSTOMER_CENTS_PER_MBPS.max), created: s.day, expires: s.day + MONTH_DAYS,
    };
    s.offers.push(o);
    made.push(o);
  }
  if (made.length > 0) addLog(s, { kind: "info", text: `${made.length} new customer offer${made.length === 1 ? "" : "s"} this month.` });
  return made;
}

/** Bill days (`isBillDay`, inlined to keep `day.ts` free of import cycles): new offers from the displayed operations score. */
export const offersPhase: DayPhase = {
  name: "offers",
  run(e: Engine) {
    if (e.state.day > 0 && e.state.day % MONTH_DAYS === 0) generateOffers(e.state, operationsScore(e.state));
  },
};
