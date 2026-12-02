import type { LinkKind, World } from "@bgp-tycoon/core";
import { rngFromSeed, type RngState } from "../rng.ts";
import { generateWorld } from "../world/generate.ts";
import { LOG_CAP, RACK_MONTHLY, routerPowerMonthly, START_CASH } from "./balance.ts";

/**
 * Game state: plain data. Everything except `IpAddr`/`Prefix` values (which may hold a `bigint`) survives
 * `JSON.parse(JSON.stringify(…))`; `serialize`/`deserialize` encode those as text. No `undefined` values, no
 * classes, maps or sets. Derived data (compiled configs, `NetState`, traffic) lives on the `Engine`.
 * `serialize` finds addresses by shape: any plain object with exactly `{ af: 4, v: number }` or `{ af: 6, v: bigint }`
 * (plus a numeric `len` for a prefix) is encoded as text. Never store another object of that shape in the state.
 *
 * Ids: `world.routers[i].id === i` and `world.links[i].id === i` always hold, so removing a router or link renumbers
 * the ones after it. Every field below that holds a router or link id is remapped by `remapIds` in `topology.ts`;
 * a new field holding such ids must be added there.
 */
export const GAME_VERSION = 2;

export type Difficulty = "easy" | "normal" | "hard";

/** A rented rack: holds `ROUTERS_PER_RACK` routers in its datacenter. */
export interface Rack { datacenter: number; since: number; monthlyCents: number }
/** A player router (in `world.routers`) with what it cost; `monthlyCents` is its power bill. */
export interface OwnedRouter { router: number; since: number; purchaseCents: number; monthlyCents: number }
/** Why the player pays for a link: its own backbone, a transit connection or a private interconnect. */
export type CircuitPurpose = "backbone" | "transit" | "peering";
/** A link (in `world.links`) the player pays for. `km` is the map distance (long haul only, else 0). */
export interface Circuit { link: number; kind: LinkKind; purpose: CircuitPurpose; mbps: number; km: number; since: number; setupCents: number; monthlyCents: number }
/**
 * Transit bought from `provider` over `link` (player end on `router`): a port of `portMbps` (the link capacity) with
 * `commitMbps` committed, billed at `commitRate` plus the 95th percentile of `samples` above the commit at
 * `burstRate` (cents per Mbps per month). `samples`: the link's busier-direction load (Mbps, at most the port) of
 * each day of the current billing period. `commits`: the commit from day `from` on, oldest first; the first entry
 * covers the period from its start. Both reset on the bill day.
 */
export interface TransitContract {
  provider: number; router: number; link: number; portMbps: number; commitMbps: number; commitRate: number; burstRate: number; since: number;
  samples: number[]; commits: { from: number; commitMbps: number }[];
}
/** An IX port on `router`; `metro` when the router reaches the IX datacenter over a metro hop (billed in `monthlyCents`). */
export interface IxPort { ix: number; router: number; iface: string; speedMbps: number; metro: boolean; since: number; setupCents: number; monthlyCents: number }
/** An accepted bilateral peering: over an IX both are members of, or over a private interconnect `link`. */
export interface Peering { asn: number; ix: number | null; link: number | null; since: number }
export type SessionType = "default" | "full";
/** A customer offer from an AI eyeball/hosting AS in `city`; open until `expires` (day). */
export interface Offer { id: number; asn: number; city: number; mbps: number; sessionType: SessionType; centsPerMbps: number; created: number; expires: number }
/**
 * A customer: AS `asn` connected to player `router` over `link` (the customer pays for the link). `monthlyCents` is
 * its full monthly price; `badDays` counts consecutive days below the delivery target (churn, Task 7).
 */
export interface Customer { id: number; asn: number; city: number; router: number; link: number; mbps: number; sessionType: SessionType; centsPerMbps: number; since: number; monthlyCents: number; badDays: number }
export interface ConfigHistoryEntry { day: number; text: string; note: string }

export type EventKind = "fibreCut" | "ixOutage" | "routeLeak" | "hijack" | "ddos";
/** An AI config edited by an event: `original` is restored on expiry. */
export interface AiConfigEdit { router: number; original: string; edited: string }
/**
 * An active event (Task 6, `events.ts`). `link` (fibre cut), `ix` (IX outage), `customer` (DDoS target) and
 * `edits` (route leak, hijack) are what it acts on; `ddosMbps` the extra traffic of a DDoS.
 */
export interface GameEvent { id: number; kind: EventKind; start: number; end: number; link: number | null; ix: number | null; customer: number | null; edits: AiConfigEdit[]; ddosMbps: number }

/** Signed amount: income positive, expenses negative. */
export interface LedgerEntry { day: number; category: LedgerCategory; text: string; cents: number }
export type LedgerCategory = "rack" | "router" | "power" | "xconnect" | "metro" | "longhaul" | "ix" | "transit" | "customer";
/** Daily operations score (Task 7, `score.ts`); every component 0–1000. */
export interface ScoreDay { day: number; availability: number; latency: number; stability: number; security: number; financial: number; total: number }
export type LogKind = "info" | "warning" | "alert" | "config" | "money";
/** `explain` is an optional paragraph shown with the entry (events name the BIRD-level fix there). */
export interface LogEntry { day: number; kind: LogKind; text: string; explain?: string }

export interface GameState {
  version: typeof GAME_VERSION;
  seed: string;
  difficulty: Difficulty;
  /** Days simulated so far; the next `step` simulates day `day`. */
  day: number;
  cash: number;
  world: World;
  /** Bumped on every change to the network: world topology, configs, `ixDown`. The engine recomputes on change. */
  netVersion: number;
  unlocked: { rpki: boolean };

  // Assets and contracts.
  racks: Rack[];
  routers: OwnedRouter[];
  circuits: Circuit[];
  contracts: TransitContract[];
  ixPorts: IxPort[];
  peerings: Peering[];
  customers: Customer[];

  // Configs, keyed by router id. `configs` themselves are `world.routers[id].configs["bird.conf"]` (the applied text).
  /** Editor drafts; Normal difficulty appends commented snippets here. */
  drafts: Record<number, string>;
  /** Applied configs per router, oldest first, at most `CONFIG_HISTORY_CAP`. */
  history: Record<number, ConfigHistoryEntry[]>;

  // Offers and score (Task 7).
  offers: Offer[];
  scoreHistory: ScoreDay[];

  // Events (Task 6). `ixDown` is passed to `computeNetwork`; change it together with `netVersion`.
  events: GameEvent[];
  ixDown: number[];

  // Money and log.
  ledger: LedgerEntry[];
  log: LogEntry[];
  /** Consecutive days with cash below zero. */
  negativeDays: number;
  ended: boolean;

  /** Named random streams of the game (`gameRng`); world generation has its own. */
  rng: Record<string, RngState>;
  /** Next id for offers, customers and events. */
  nextId: number;

  // Traffic and revenue (Task 5). Keyed by ASN and customer id, which are stable: nothing to remap.
  /** Per-AS demand volume (Mbps, month 0) drawn from the `traffic` stream on first use; `null` until then. */
  demand: Record<number, number> | null;
  /** Revenue accrued per customer since the last bill day (fractional cents); booked and cleared on bill days. */
  revenueAccrued: { customer: number; asn: number; cents: number }[];
  /** Task 7 (score.ts): yesterday's Established player sessions ("<hostname> <proto>"), null before the first day. */
  sessionsUp: string[] | null;
}

/** A new game before configs: the generated world, one rack and the generated router at home, start cash. `createGame` adds configs. */
export function initialState(seed: string, difficulty: Difficulty): GameState {
  const world = generateWorld(seed);
  const home = world.routers.find((r) => r.asn === world.playerAsn);
  if (!home) throw new Error("world has no player router");
  return {
    version: GAME_VERSION,
    seed,
    difficulty,
    day: 0,
    cash: START_CASH,
    world,
    netVersion: 0,
    unlocked: { rpki: false },
    racks: [{ datacenter: home.datacenter, since: 0, monthlyCents: RACK_MONTHLY }],
    // The starting router was free: selling it refunds nothing.
    routers: [{ router: home.id, since: 0, purchaseCents: 0, monthlyCents: routerPowerMonthly(home.model) }],
    circuits: [],
    contracts: [],
    ixPorts: [],
    peerings: [],
    customers: [],
    drafts: {},
    history: {},
    offers: [],
    scoreHistory: [],
    events: [],
    ixDown: [],
    ledger: [],
    log: [],
    negativeDays: 0,
    ended: false,
    rng: {},
    nextId: 1,
    demand: null,
    revenueAccrued: [],
    sessionsUp: null,
  };
}

/** The game's random stream `name`, created from the seed on first use. Mutating draws change the state. */
export function gameRng(s: GameState, name: string): RngState {
  return (s.rng[name] ??= rngFromSeed(`${s.seed}:game:${name}`));
}

export function addLog(s: GameState, entry: Omit<LogEntry, "day">): void {
  s.log.push({ day: s.day, ...entry });
  if (s.log.length > LOG_CAP) s.log.splice(0, s.log.length - LOG_CAP);
}

/** Records a ledger entry and moves cash by `cents` (negative for an expense). */
export function book(s: GameState, category: LedgerCategory, text: string, cents: number): void {
  s.ledger.push({ day: s.day, category, text, cents });
  s.cash += cents;
}

export function nextId(s: GameState): number {
  return s.nextId++;
}
