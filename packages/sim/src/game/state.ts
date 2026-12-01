import { CONTENT_SIZE, EYEBALL_SIZE, LOG_LIMIT, MARKET_PRICE_START, PLAYER_PRICE_START, SIM_VERSION, START_CASH } from "../balance.ts";
import { emptyPolicies } from "../bgp/policy.ts";
import { idiv } from "../fixed.ts";
import { createStreams, randRange } from "../rng.ts";
import { generateWorld } from "../world/generate.ts";
import type { Policies } from "../bgp/policy.ts";
import type { RngStreams } from "../rng.ts";
import type { World } from "../types.ts";

export type LinkStatus = "up" | "down" | "removed";

export interface LinkState {
  id: number;                 // equals world.links index
  status: LinkStatus;
  downUntil: number;          // tick when a "down" link comes back; -1 otherwise
  /** Monthly price per Mbps in cents, for p2c links involving the player; 0 otherwise. */
  pricePerMbps: number;
  commitMbps: number;         // billed minimum, 0 for peering
  loadSum: number;            // Mbps·days accumulated this billing period
  downDays: number;           // days down this billing period
}

export interface Customer {
  asn: number;
  link: number;               // p2c link, player = provider
  satisfaction: number;       // 0..1000
  since: number;              // tick signed
}

export type EventKind = "fiberCut" | "ixOutage" | "routeLeak" | "hijack" | "ddos" | "depeer" | "priceWar";

export interface ActiveEvent {
  id: number;                 // increasing
  kind: EventKind;
  start: number;
  end: number;                // tick the effect ends (exclusive); priceWar: start + 1
  /** Kind-specific: link ids, asn, prefix, ix. */
  links: number[];
  asn: number;                // -1 when unused
  prefix: number;             // -1 when unused
  ix: number;                 // -1 when unused
}

export interface LogEntry {
  tick: number;
  kind: "info" | "event" | "money" | "customer" | "warning";
  text: string;
  explain?: string;
}

export interface MonthReport {
  tick: number;
  revenue: number;
  transit: number;
  ixFees: number;
  rent: number;
  profit: number;
}

export interface GameState {
  simVersion: string;
  seed: string;
  tick: number;
  world: World;
  links: LinkState[];
  policies: Policies;
  rng: RngStreams;
  cash: number;
  playerPrice: number;
  marketPrice: number;
  transitPriceFactor: number;   // ‰, starts 1000, priceWar multiplies by PRICE_WAR_FACTOR
  ixMemberships: number[];      // ix ids, ascending
  customers: Customer[];        // ascending asn
  /** Per-AS traffic sizes, indexed like world.ases; 0 for kinds that do not source/sink. */
  contentSize: number[];
  eyeballSize: number[];
  demandMul: number;            // ‰, starts 1000
  extraOrigins: { prefix: number; asn: number }[];   // hijacks, ascending prefix then asn
  events: ActiveEvent[];        // active only, ascending id
  nextEventId: number;
  unlocked: { rov: boolean; roa: boolean; blackhole: boolean };
  blackholed: number[];         // customer ASNs with blackhole on, ascending
  routingVersion: number;
  /** routingVersion last logged as unsettled; -1 when none. Keeps the log independent of cache rebuilds. */
  lastUnsettledVersion: number;
  demandVersion: number;
  negativeDays: number;
  lastReport: MonthReport | null;
  log: LogEntry[];
  ended: boolean;
  endReason: "time" | "bankrupt" | null;
}

/** Create the initial state for a seed. */
export function createGame(seed: string): GameState {
  const world = generateWorld(seed);
  const rng = createStreams(seed);
  const links: LinkState[] = world.links.map((l) => ({ id: l.id, status: "up", downUntil: -1, pricePerMbps: 0, commitMbps: 0, loadSum: 0, downDays: 0 }));
  const contentSize: number[] = [];
  const eyeballSize: number[] = [];
  const quarter = (r: { min: number; max: number }) => ({ min: idiv(r.min, 4), max: idiv(r.max, 4) });
  for (const a of world.ases) {
    let c = 0;
    let e = 0;
    if (a.kind === "content") c = randRange(rng.ai, CONTENT_SIZE.min, CONTENT_SIZE.max);
    else if (a.kind === "eyeball") e = randRange(rng.ai, EYEBALL_SIZE.min, EYEBALL_SIZE.max);
    else if (a.kind === "tier2") {
      const qc = quarter(CONTENT_SIZE);
      const qe = quarter(EYEBALL_SIZE);
      c = randRange(rng.ai, qc.min, qc.max);
      e = randRange(rng.ai, qe.min, qe.max);
    }
    contentSize.push(c);
    eyeballSize.push(e);
  }
  const player = world.ases.find((a) => a.asn === world.playerAsn);
  if (player === undefined) throw new RangeError("createGame: world has no player AS");
  const home = world.cities.find((c) => c.id === player.home)?.name ?? "?";
  return {
    simVersion: SIM_VERSION,
    seed,
    tick: 0,
    world,
    links,
    policies: emptyPolicies(),
    rng,
    cash: START_CASH,
    playerPrice: PLAYER_PRICE_START,
    marketPrice: MARKET_PRICE_START,
    transitPriceFactor: 1000,
    ixMemberships: [],
    customers: [],
    contentSize,
    eyeballSize,
    demandMul: 1000,
    extraOrigins: [],
    events: [],
    nextEventId: 1,
    unlocked: { rov: false, roa: false, blackhole: false },
    blackholed: [],
    routingVersion: 1,
    lastUnsettledVersion: -1,
    demandVersion: 1,
    negativeDays: 0,
    lastReport: null,
    log: [{ tick: 0, kind: "info", text: `Welcome to ${player.name}, AS${world.playerAsn} in ${home}.` }],
    ended: false,
    endReason: null,
  };
}

/** Append a log entry, keeping the last LOG_LIMIT. */
export function addLog(state: GameState, entry: LogEntry): void {
  state.log.push(entry);
  if (state.log.length > LOG_LIMIT) state.log.splice(0, state.log.length - LOG_LIMIT);
}
