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
/**
 * IP transit: a port of one of `PORT_SPEEDS_MBPS` (the link capacity) with a commit in `CAPACITY_STEP_MBPS` steps up
 * to the port, billed per month on the commit at the commit rate plus the 95th percentile of the period's daily
 * samples above the commit at the burst rate (`BURST_RATE_PERMILLE` of the commit rate). No port fee beyond the
 * circuit. Commit rate (cents per Mbps per month) by provider tier:
 */
export const TRANSIT_COMMIT_RATE: Record<"tier1" | "tier2", number> = { tier1: 60, tier2: 100 };
/** Burst rate = commit rate × 1.25. */
export const BURST_RATE_PERMILLE = 1250;
/** Share of the period's daily samples dropped from the top before the burst is read (percent): 1 of 30. */
export const BURST_DROP_PERCENT = 5;
/** Customer offers carry their own price within this range (cents per Mbps per month). */
export const CUSTOMER_CENTS_PER_MBPS = { min: 150, max: 400 } as const;

/** Service speeds of circuits and transit ports. A router port runs any of them up to its maximum. */
export const PORT_SPEEDS_MBPS: readonly number[] = [1000, 10_000, 25_000, 40_000, 100_000, 400_000];
/** Transit commits are whole multiples of this. */
export const CAPACITY_STEP_MBPS = 100;
/** A private interconnect (PNI) is one 10G port. */
export const PNI_MBPS = 10_000;
/** Services up to this speed fit a 10G port; faster ones need a fast port (`RouterModel.fastPortMbps`). */
export const PORT_10G_MBPS = 10_000;

/** "1G", "25G", "400G". */
export function speedLabel(mbps: number): string {
  return `${mbps / 1000}G`;
}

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

/** 10G units of a capacity: started units from 10G up, a fraction below (1G is a tenth). */
export function tenGigUnits(mbps: number): number {
  return mbps < 10_000 ? mbps / 10_000 : Math.ceil(mbps / 10_000);
}

/** One-off and monthly price of a circuit of `kind` (`km`: map distance, used for long haul). */
export function circuitPrice(kind: LinkKind, mbps: number, km: number): { setupCents: number; monthlyCents: number } {
  if (kind === "xconnect") return { setupCents: XCONNECT_SETUP, monthlyCents: XCONNECT_MONTHLY };
  if (kind === "metro") return { setupCents: METRO_SETUP, monthlyCents: Math.round(METRO_MONTHLY_PER_10G * tenGigUnits(mbps)) };
  return { setupCents: 0, monthlyCents: Math.round(Math.round(LONGHAUL_MONTHLY_PER_KM_PER_10G * km) * tenGigUnits(mbps)) };
}

/** Commit and burst rates (cents per Mbps per month) of a provider tier. */
export function transitRates(tier: "tier1" | "tier2"): { commitRate: number; burstRate: number } {
  const commitRate = TRANSIT_COMMIT_RATE[tier];
  return { commitRate, burstRate: Math.round((commitRate * BURST_RATE_PERMILLE) / 1000) };
}

/** 95th percentile of daily samples: sorted descending, the top floor(n × 5%) dropped, the next one taken; 0 without samples. */
export function percentile95(samples: readonly number[]): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => b - a);
  return sorted[Math.floor((samples.length * BURST_DROP_PERCENT) / 100)]!;
}

/** A month of transit: the commit at the commit rate plus the 95th percentile above the commit at the burst rate. */
export function transitBill(commitMbps: number, rates: { commitRate: number; burstRate: number }, p95Mbps: number): { commitCents: number; burstCents: number } {
  return { commitCents: Math.round(commitMbps * rates.commitRate), burstCents: Math.round(Math.max(0, p95Mbps - commitMbps) * rates.burstRate) };
}
