import type { As, LinkKind, Router, RouterModelId, World } from "@bgp-tycoon/core";
import {
  circuitPrice,
  IX_PORT_MONTHLY,
  METRO_MONTHLY_PER_10G,
  METRO_SETUP,
  placement,
  PNI_MBPS,
  portProblem,
  PORT_SPEEDS_MBPS,
  routerPowerMonthly,
  routerPriceCents,
  ROUTERS_PER_RACK,
  tenGigUnits,
  transitBill,
  transitRates,
  type Rack,
} from "@bgp-tycoon/engine";

/**
 * World lookups and price quotes for the build modals. Prices come from the engine's balance functions, so a quote
 * is what the action books: `setup` once on confirming, `monthly` on every bill day.
 */

export interface Quote { setup: number; monthly: number }

export const cityOf = (w: World, router: Router): number => w.datacenters[router.datacenter]!.city;

export const playerRouters = (w: World): Router[] => w.routers.filter((r) => r.asn === w.playerAsn);

export const asByAsn = (w: World, asn: number): As | undefined => w.ases.find((a) => a.asn === asn);

export function related(w: World, x: number, y: number): boolean {
  return w.relations.some((r) => (r.a === x && r.b === y) || (r.a === y && r.b === x));
}

/** The router of `asn` an order from `near` connects to: same datacenter first, then the lowest id in the city (as the engine). */
export function localRouter(w: World, asn: number, near: Router): Router | null {
  const city = cityOf(w, near);
  const own = w.routers.filter((r) => r.asn === asn && cityOf(w, r) === city);
  return own.find((r) => r.datacenter === near.datacenter) ?? own[0] ?? null;
}

/** Free router slots in a datacenter: rented racks × routers per rack − player routers there. */
export function freeSlots(w: World, racks: readonly Rack[], dc: number): number {
  const slots = racks.filter((r) => r.datacenter === dc).length * ROUTERS_PER_RACK;
  return slots - playerRouters(w).filter((r) => r.datacenter === dc).length;
}

export const routerQuote = (model: RouterModelId): Quote => ({ setup: routerPriceCents(model), monthly: routerPowerMonthly(model) });

export function circuitQuote(w: World, a: Router, b: Router, mbps: number): Quote & { kind: LinkKind; km: number } {
  const { kind, km } = placement(w, a, b);
  const p = circuitPrice(kind, mbps, km);
  return { kind, km, setup: p.setupCents, monthly: p.monthlyCents };
}

/** An IX port; a router in another datacenter of the IX city reaches it over a metro hop billed with the port. */
export function ixQuote(w: World, ix: number, router: Router, speedMbps: number): Quote & { metro: boolean } {
  const metro = router.datacenter !== w.ixes[ix]!.datacenter;
  const port = IX_PORT_MONTHLY[speedMbps] ?? 0;
  return { metro, setup: metro ? METRO_SETUP : 0, monthly: port + (metro ? METRO_MONTHLY_PER_10G * tenGigUnits(speedMbps) : 0) };
}

/** A transit quote: `monthly` is the commit plus the circuit; `estimate` adds the burst above the commit at a 95th percentile. */
export interface TransitQuote extends Quote { kind: LinkKind; circuitMonthly: number; commitCents: number; commitRate: number; burstRate: number; estimate: number }

/** The monthly side of a transit contract over a circuit of `circuitMonthly`, with the burst at `p95Mbps`. */
export function transitMonthly(tier: "tier1" | "tier2", circuitMonthly: number, commitMbps: number, p95Mbps: number): Omit<TransitQuote, "kind" | "setup"> {
  const rates = transitRates(tier);
  const bill = transitBill(commitMbps, rates, p95Mbps);
  return { ...rates, circuitMonthly, commitCents: bill.commitCents, monthly: circuitMonthly + bill.commitCents, estimate: circuitMonthly + bill.commitCents + bill.burstCents };
}

/** Transit: a port of `portMbps` with `commitMbps` committed, over the circuit to the provider's local router; null when it has none in the city. */
export function transitQuote(w: World, provider: As, router: Router, portMbps: number, commitMbps: number, p95Mbps = 0): TransitQuote | null {
  if (provider.kind !== "tier1" && provider.kind !== "tier2") return null;
  const pr = localRouter(w, provider.asn, router);
  if (!pr) return null;
  const c = circuitQuote(w, pr, router, portMbps);
  return { kind: c.kind, setup: c.setup, ...transitMonthly(provider.kind, c.monthly, commitMbps, p95Mbps) };
}

/** One end of a link to price: its router and, when resizing, the interface whose port is counted as free. */
export interface LinkEnd { router: Router; except?: string }

/** Speeds every end has a free port for, as the engine checks them (`portProblem`; AI routers are not limited). */
export function speedChoices(w: World, ends: readonly LinkEnd[]): number[] {
  return PORT_SPEEDS_MBPS.filter((s) => ends.every((e) => portProblem(w, e.router, s, e.except ?? null) === null));
}

/** A private interconnect (one 10G port) to the AS's local router; null when it has none in the city. */
export function pniQuote(w: World, asn: number, router: Router): (Quote & { kind: LinkKind }) | null {
  const pr = localRouter(w, asn, router);
  if (!pr) return null;
  const c = circuitQuote(w, router, pr, PNI_MBPS);
  return { kind: c.kind, setup: c.setup, monthly: c.monthly };
}

/** IXes where both the player and `asn` have a port. */
export function sharedIxes(w: World, asn: number): number[] {
  const on = (owner: number) => new Set(w.ixMembers.filter((m) => w.routers[m.router]?.asn === owner).map((m) => m.ix));
  const mine = on(w.playerAsn);
  return [...on(asn)].filter((ix) => mine.has(ix)).sort((a, b) => a - b);
}
