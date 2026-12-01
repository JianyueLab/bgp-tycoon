/**
 * Balance values. Money in cents, rates per month unless stated.
 * The state hash covers every value derived from these and the log text, so changing any value here,
 * any log message or any simulation rule changes hashes of existing runs: bump SIM_VERSION with it.
 */
export const SIM_VERSION = "3";

export const START_CASH = 50_000_000;
export const POP_CAPEX = 5_000_000;
export const POP_RENT = 500_000;
/** Per IX port, any size up to IX_PORT_MAX_MBPS. */
export const IX_PORT_FEE = 200_000;
export const IX_PORT_MAX_MBPS = 10_000;
/** Per Mbps per month, by provider tier. */
export const TRANSIT_PRICE = { tier1: 150, tier2: 250 } as const;
export const MARKET_PRICE_START = 400;
export const PLAYER_PRICE_START = 400;
/** ‰ applied to market price and AI transit price on a price war. */
export const PRICE_WAR_FACTOR = 800;
export const CONTENT_SIZE = { min: 50, max: 400 } as const;
export const EYEBALL_SIZE = { min: 50, max: 400 } as const;
export const DEMAND_DIV = 400;
/** ‰ per month, compounding on demandMul (starts 1000). */
export const DEMAND_GROWTH = 1025;
export const HOP_LATENCY_MS = 3;
/** ×1000 fixed ms per permille of utilisation above 700. */
export const CONGESTION_MS_PER_PERMILLE = 1;
export const CHURN_SAT = 600;
export const ACQUIRE_BASE = 120;
export const MAX_NEW_CUSTOMERS_PER_MONTH = 2;
export const GAME_MAX_ROUNDS = 40;
export const RUN_TICKS = 3650;
export const BILLING_PERIOD = 30;
export const BANKRUPT_DAYS = 90;
export const UNLOCK_ROV_TICK = 730;
export const UNLOCK_BLACKHOLE_TICK = 1095;
export const LOG_LIMIT = 200;

/** Monthly event chance, ‰. ddos only with at least one player customer. */
export const EVENT_CHANCE = { fiberCut: 300, ixOutage: 60, routeLeak: 120, hijack: 100, ddos: 100, depeer: 30, priceWar: 40 } as const;
/** Event durations in ticks, inclusive range. */
export const EVENT_DURATION = {
  fiberCut: { min: 3, max: 10 },
  ixOutage: { min: 1, max: 3 },
  routeLeak: { min: 2, max: 7 },
  hijack: { min: 2, max: 5 },
  ddos: { min: 1, max: 3 },
  depeer: { min: 10, max: 30 },
} as const;
/** DDoS traffic as a multiple of the target's normal traffic. */
export const DDOS_MULTIPLIER = 5;
