import { idiv, LOCAL_PREF, TRANSIT_PRICE, type Neighbor, type PeeringPolicy, type World } from "@bgp-tycoon/sim";
import type { View } from "../../protocol.ts";
import type { AiKind } from "./city.ts";
import { asMap, cityName, livePlayerLinks } from "./common.ts";

/** Capacities offered when buying transit (decision 2). */
export const MBPS_STEPS: readonly number[] = [100, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
export const MAX_MBPS = 100_000;

export interface TransitOffer {
  asn: number;
  name: string;
  kind: "tier1" | "tier2";
  /** Cents per Mbps per month, after the transit price factor. */
  price: number;
  /** Player PoP cities where this provider is present, ascending. */
  cities: number[];
}

function hasLiveLink(world: World, view: View, asn: number): boolean {
  return livePlayerLinks(world, view).some((l) => l.a === asn || l.b === asn);
}

/** Cities where the player can buy transit from `provider`: its cities that hold a player PoP. */
export function buyCities(world: World, view: View, provider: number): number[] {
  const prov = world.ases.find((a) => a.asn === provider);
  if (!prov || (prov.kind !== "tier1" && prov.kind !== "tier2")) return [];
  return view.pops.filter((c) => prov.cities.includes(c));
}

/** Tier-1/tier-2 present in a player PoP city with no live link to the player, ascending ASN. */
export function transitOffers(world: World, view: View): TransitOffer[] {
  const offers: TransitOffer[] = [];
  for (const a of world.ases) {
    if (a.kind !== "tier1" && a.kind !== "tier2") continue;
    const cities = buyCities(world, view, a.asn);
    if (cities.length === 0 || hasLiveLink(world, view, a.asn)) continue;
    offers.push({ asn: a.asn, name: a.name, kind: a.kind, price: idiv(TRANSIT_PRICE[a.kind] * view.transitPriceFactor, 1000), cities });
  }
  return offers;
}

/** Upgrade targets: doublings of `capacity` while below MAX_MBPS, ending at MAX_MBPS. */
export function upgradeSteps(capacity: number): number[] {
  const steps: number[] = [];
  for (let c = capacity; c > 0 && c < MAX_MBPS; ) {
    c = Math.min(c * 2, MAX_MBPS);
    steps.push(c);
  }
  return steps;
}

export interface TransitRow {
  link: number;
  asn: number;
  name: string;
  city: number;
  cityName: string;
  status: "up" | "down" | "removed";
  capacity: number;
  commit: number;
  load: number;
  /** ‰ of capacity. */
  util: number;
  /** Cents per Mbps per month. */
  price: number;
  /** Cents: max(commit, load) × price. */
  monthlyCost: number;
  upgrades: number[];
}

/** Live links where the player buys transit, ascending link id. */
export function transitRows(world: World, view: View): TransitRow[] {
  const P = world.playerAsn;
  const ases = asMap(world);
  return livePlayerLinks(world, view)
    .filter((l) => l.rel === "p2c" && l.b === P)
    .map((l) => {
      const lv = view.links[l.id];
      const capacity = lv?.capacity ?? l.capacityMbps;
      const commit = lv?.commit ?? 0;
      const load = lv?.load ?? 0;
      const price = lv?.price ?? 0;
      return {
        link: l.id,
        asn: l.a,
        name: ases.get(l.a)?.name ?? `AS${l.a}`,
        city: l.city,
        cityName: cityName(world, l.city),
        status: lv?.status ?? "up",
        capacity,
        commit,
        load,
        util: lv?.util ?? 0,
        price,
        monthlyCost: Math.max(commit, load) * price,
        upgrades: upgradeSteps(capacity),
      };
    });
}

export interface PeeringRow {
  link: number;
  asn: number;
  name: string;
  ix: number;
  ixName: string;
  status: "up" | "down" | "removed";
  load: number;
  util: number;
}

/** Live player peering links, ascending link id. */
export function peeringRows(world: World, view: View): PeeringRow[] {
  const P = world.playerAsn;
  const ases = asMap(world);
  return livePlayerLinks(world, view)
    .filter((l) => l.rel === "p2p")
    .map((l) => {
      const asn = l.a === P ? l.b : l.a;
      const lv = view.links[l.id];
      const ix = l.ix ?? -1;
      return {
        link: l.id,
        asn,
        name: ases.get(asn)?.name ?? `AS${asn}`,
        ix,
        ixName: world.ixes[ix]?.name ?? cityName(world, l.city),
        status: lv?.status ?? "up",
        load: lv?.load ?? 0,
        util: lv?.util ?? 0,
      };
    });
}

export interface PeeringCandidate {
  asn: number;
  name: string;
  kind: AiKind;
  policy: PeeringPolicy;
  /** The policy, or "never peers" for tier-1s. */
  policyLabel: PeeringPolicy | "never peers";
  ix: number;
  ixName: string;
}

/** Most willing first, so the default choice is one that may accept. */
export const POLICY_ORDER: readonly PeeringCandidate["policyLabel"][] = ["open", "selective", "restrictive", "never peers"];

/** ASes at IXes the player is a member of, without a live link to the player; most willing first, then IX, then ASN. */
export function peeringCandidates(world: World, view: View): PeeringCandidate[] {
  const out: PeeringCandidate[] = [];
  for (const ixId of view.ixMemberships) {
    const ix = world.ixes[ixId];
    if (!ix) continue;
    for (const a of world.ases) {
      if (a.kind === "player" || !a.cities.includes(ix.city) || hasLiveLink(world, view, a.asn)) continue;
      out.push({
        asn: a.asn,
        name: a.name,
        kind: a.kind,
        policy: a.policy,
        policyLabel: a.kind === "tier1" ? "never peers" : a.policy,
        ix: ix.id,
        ixName: ix.name,
      });
    }
  }
  return out.sort((x, y) => POLICY_ORDER.indexOf(x.policyLabel) - POLICY_ORDER.indexOf(y.policyLabel) || x.ix - y.ix || x.asn - y.asn);
}

export interface PolicyRow {
  link: number;
  asn: number;
  name: string;
  /** The neighbour's role, seen from the player. */
  rel: Neighbor;
  city: number;
  cityName: string;
  /** Effective values: the session override, else the default. */
  localPref: number;
  prepend: number;
  med: number;
}

/** One row per live player link (decision 4), ascending link id. */
export function policyRows(world: World, view: View): PolicyRow[] {
  const P = world.playerAsn;
  const ases = asMap(world);
  return livePlayerLinks(world, view).map((l) => {
    const asn = l.a === P ? l.b : l.a;
    const rel: Neighbor = l.rel === "p2p" ? "peer" : l.a === P ? "customer" : "provider";
    const s = view.sessions[l.id];
    return {
      link: l.id,
      asn,
      name: ases.get(asn)?.name ?? `AS${asn}`,
      rel,
      city: l.city,
      cityName: cityName(world, l.city),
      localPref: s?.localPref ?? LOCAL_PREF[rel],
      prepend: s?.prepend ?? 0,
      med: s?.med ?? 0,
    };
  });
}
