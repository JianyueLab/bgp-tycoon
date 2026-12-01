import type { LinkKind, RouterModelId } from "@bgp-tycoon/core";
import { ROUTER_MODELS } from "../world/models.ts";

/** Game balance (plan 5 decision 1). Money in cents; recurring prices are per month unless stated. */

export const START_CASH = 25_000_000;
/** Days per billing month; bills fall on day 30, 60, …. */
export const MONTH_DAYS = 30;
/** Cash below zero for this many consecutive days ends the game. */
export const BANKRUPT_DAYS = 60;
/** RPKI (`roa_check`) unlocks on this day, or at the first hijack. */
export const RPKI_UNLOCK_DAY = 365;

export const RACK_MONTHLY = 225_000;
export const ROUTERS_PER_RACK = 4;
/** Share of the purchase price refunded when a router is sold (percent). */
export const ROUTER_RESALE_PERCENT = 50;
export const POWER_CENTS_PER_KWH = 22.5;
export const HOURS_PER_MONTH = 720;

export const XCONNECT_SETUP = 50_000;
export const XCONNECT_MONTHLY = 30_000;
export const METRO_SETUP = 100_000;
export const METRO_MONTHLY_PER_10G = 225_000;
export const LONGHAUL_MONTHLY_PER_KM_PER_10G = 1_800;

export const IX_PORT_MONTHLY: Record<number, number> = { 10_000: 80_000, 100_000: 350_000 };
export const TRANSIT_CENTS_PER_MBPS: Record<"tier1" | "tier2", number> = { tier1: 60, tier2: 100 };
/** Transit is billed on a commit of this share of the ordered capacity (percent). */
export const TRANSIT_COMMIT_PERCENT = 30;
/** Customer offers carry their own price within this range (cents per Mbps per month). */
export const CUSTOMER_CENTS_PER_MBPS = { min: 150, max: 400 } as const;

/** Circuit and transit capacity: whole multiples of `CAPACITY_STEP_MBPS` up to `MAX_LINK_MBPS`. */
export const CAPACITY_STEP_MBPS = 100;
export const MAX_LINK_MBPS = 100_000;
/** A private interconnect (PNI) is one 10G port. */
export const PNI_MBPS = 10_000;
/** Links up to this speed take a 10G port; faster ones a 100G port. */
export const PORT_10G_MBPS = 10_000;

/** Peering acceptance by policy: minimum number of player customers (open accepts everyone). */
export const PEERING_MIN_CUSTOMERS = { open: 0, selective: 3, restrictive: 10 } as const;

export const CONFIG_HISTORY_CAP = 50;
export const LOG_CAP = 1000;

export function routerPriceCents(model: RouterModelId): number {
  return ROUTER_MODELS[model].priceCents;
}

/** Monthly power bill of one router: draw × 720 h × $0.225/kWh, rounded to the cent. */
export function routerPowerMonthly(model: RouterModelId): number {
  return Math.round((ROUTER_MODELS[model].powerW * HOURS_PER_MONTH * POWER_CENTS_PER_KWH) / 1000);
}

/** Started 10G units of a capacity. */
export function tenGigUnits(mbps: number): number {
  return Math.ceil(mbps / 10_000);
}

/** One-off and monthly price of a circuit of `kind` (`km`: map distance, used for long haul). */
export function circuitPrice(kind: LinkKind, mbps: number, km: number): { setupCents: number; monthlyCents: number } {
  if (kind === "xconnect") return { setupCents: XCONNECT_SETUP, monthlyCents: XCONNECT_MONTHLY };
  if (kind === "metro") return { setupCents: METRO_SETUP, monthlyCents: METRO_MONTHLY_PER_10G * tenGigUnits(mbps) };
  return { setupCents: 0, monthlyCents: Math.round(LONGHAUL_MONTHLY_PER_KM_PER_10G * km) * tenGigUnits(mbps) };
}

/** Transit commit (Mbps) and monthly price for an ordered capacity. */
export function transitPrice(tier: "tier1" | "tier2", mbps: number): { commitMbps: number; centsPerMbps: number; monthlyCents: number } {
  const commitMbps = Math.round((mbps * TRANSIT_COMMIT_PERCENT) / 100);
  const centsPerMbps = TRANSIT_CENTS_PER_MBPS[tier];
  return { commitMbps, centsPerMbps, monthlyCents: commitMbps * centsPerMbps };
}
