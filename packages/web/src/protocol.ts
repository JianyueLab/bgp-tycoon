import type { Diagnostic, RouterModelId, World } from "@bgp-tycoon/core";
import type {
  Action,
  Circuit,
  ConfigHistoryEntry,
  Customer,
  DiffLine,
  Difficulty,
  GameEvent,
  IxPort,
  LedgerEntry,
  LogEntry,
  Offer,
  OrientationFacts,
  Peering,
  Rack,
  ScoreDay,
  SessionStateName,
  TransitContract,
} from "@bgp-tycoon/engine";
import { MONTH_DAYS } from "@bgp-tycoon/engine";

/** 0 = paused. */
export type Speed = 0 | 1 | 2 | 3;

/** Days simulated per second at each speed. */
export const DAYS_PER_SECOND: Record<Speed, number> = { 0: 0, 1: 1, 2: 2, 3: 4 };

/** Days between periodic snapshots (autosaves). */
export const SNAPSHOT_EVERY = 30;

/** Log entries in a view. */
export const VIEW_LOG = 50;

/** Months in the bills chart. */
export const PROFIT_MONTHS = 12;

/** Booked money of one month: `income` ≥ 0, `expense` ≤ 0 (cents). */
export interface MonthTotals { month: number; income: number; expense: number }

/** Month of a ledger day: month m ends with the bill on day 30·m; day 0 (setup before the first day) is month 1. */
export const monthOf = (day: number): number => Math.max(1, Math.ceil(day / MONTH_DAYS));

/** A config text to diff: the applied one, a history version (index into the history), or editor text. */
export type ConfigRef = { kind: "applied" } | { kind: "version"; index: number } | { kind: "text"; text: string };

export type Query =
  | { kind: "terminal"; router: number; command: string }
  | { kind: "config"; router: number }
  | { kind: "diff"; router: number; a: ConfigRef; b: ConfigRef }
  /** Compiles `text` for `router` without applying it (the editor's Check). */
  | { kind: "check"; router: number; text: string };

export interface ConfigInfo { applied: string; draft: string; history: ConfigHistoryEntry[] }

export interface QueryResults {
  terminal: string;
  config: ConfigInfo;
  diff: DiffLine[];
  check: Diagnostic[];
}

export type ToWorker =
  | { type: "new"; seed: string; difficulty: Difficulty }
  /** `save` is `serialize(state)`. */
  | { type: "load"; save: string }
  | { type: "action"; action: Action; reqId: number }
  | { type: "speed"; speed: Speed }
  /** Asks for a `snapshot` now (autosave on page hide). */
  | { type: "snapshot" }
  | { type: "query"; query: Query; reqId: number };

export type ActionResult = { ok: true } | { ok: false; error: string; diagnostics: Diagnostic[] };

/** A player router: where it is and how many ports it uses. */
export interface RouterView { id: number; hostname: string; model: RouterModelId; datacenter: number; portsUsed: number; portsTotal: number }

/** A link with a player end: load per direction (`ab` from its `a` end), `mbps` the busier one, `util` = mbps / capacity (0–1+). */
export interface LinkView { id: number; up: boolean; ab: number; ba: number; mbps: number; capacityMbps: number; util: number }

/** A player IX port with its load per direction; `mbps` the busier one, `util` = mbps / capacity. */
export interface PortView { ix: number; router: number; iface: string; inMbps: number; outMbps: number; mbps: number; capacityMbps: number; util: number }

/** A BGP session on a player router. `peerAsn` is null when nobody owns the neighbour address. */
export interface SessionView { router: number; proto: string; peerRouter: number | null; peerAsn: number | null; state: SessionStateName; info: string; ibgp: boolean }

export interface Assets {
  racks: Rack[];
  routers: RouterView[];
  circuits: Circuit[];
  contracts: TransitContract[];
  ixPorts: IxPort[];
  peerings: Peering[];
  customers: Customer[];
}

/** Everything the UI shows that changes day by day. */
export interface View {
  day: number;
  cash: number;
  difficulty: Difficulty;
  speed: Speed;
  ended: boolean;
  rpki: boolean;
  /** Displayed score: mean total of the last 30 days. */
  score: number;
  /** Today's components, null before the first day. */
  components: ScoreDay | null;
  /** Totals of the last 30 days, oldest first (trend). */
  scoreTrend: number[];
  monthlyProfit: number;
  /** Active events. */
  events: GameEvent[];
  /** Alert log entries of the last 30 days, newest last. */
  alerts: LogEntry[];
  log: LogEntry[];
  assets: Assets;
  links: LinkView[];
  ports: PortView[];
  sessions: SessionView[];
  /** Open offers (not yet expired). */
  offers: Offer[];
  /** The last billed month itemised (month 1 so far before the first bill day). Months: see `monthOf`. */
  bills: { month: number; complete: boolean; entries: LedgerEntry[] };
  /** Income and expenses of the last `PROFIT_MONTHS` months including the current one, oldest first. */
  months: MonthTotals[];
  /** Bumped whenever the network changes; panels showing routes re-query on it. */
  netVersion: number;
  /** What the orientation quest checks in the state (`orientationFacts`). */
  orientation: OrientationFacts;
}

export type FromWorker =
  /** After new/load and on structural change (routers, links, IX memberships). */
  | { type: "world"; world: World }
  | { type: "view"; view: View }
  | ({ type: "actionResult"; reqId: number } & ActionResult)
  | { type: "queryResult"; reqId: number; result: QueryResults[Query["kind"]] | null }
  /** `save` is `serialize(state)`: after new/load, every applied action, every SNAPSHOT_EVERY days, at the end and on request. */
  | { type: "snapshot"; save: string }
  /** An unexpected failure in the worker; it has paused itself. */
  | { type: "error"; message: string };
