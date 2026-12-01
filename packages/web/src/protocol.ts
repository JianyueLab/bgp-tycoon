import type { Action, ActionLogEntry, ActiveEvent, Customer, GameState, LogEntry, MonthReport, SessionPolicy, World } from "@bgp-tycoon/sim";

export type Speed = 0 | 1 | 2 | 3;

export type ToWorker =
  | { type: "new"; seed: string }
  | { type: "load"; state: GameState; log: ActionLogEntry[] }
  | { type: "action"; action: Action; reqId: number }
  | { type: "speed"; speed: Speed } // 0 = paused
  | { type: "query"; reqId: number; query: Query }
  // Dev only (`__bgp.fastForward()`): run the game to its end at once, ignoring auto-pauses.
  | { type: "fastForward" };

export type Query =
  | { kind: "lookingGlass"; asn: number; prefix: number }
  | { kind: "traceroute"; fromAsn: number; prefix: number };

/**
 * util is permille of capacity. capacity is current (world.links is only re-sent when links are added, so its
 * capacityMbps can be stale after an upgrade). commit and price (cents per Mbps per month) are 0 for peering.
 */
export interface LinkView {
  id: number;
  status: "up" | "down" | "removed";
  load: number;
  util: number;
  capacity: number;
  commit: number;
  price: number;
}

export interface View {
  tick: number;
  cash: number;
  netWorth: number;
  playerPrice: number;
  marketPrice: number;
  pops: number[];
  ixMemberships: number[];
  customers: Customer[];
  links: LinkView[];
  events: ActiveEvent[];
  log: LogEntry[];
  lastReport: MonthReport | null;
  unlocked: GameState["unlocked"];
  blackholed: number[];
  reach: number;
  ended: boolean;
  endReason: GameState["endReason"];
  speed: Speed;
  worldLinkCount: number;
  /** The player's session policies, keyed by link id. */
  sessions: Record<number, SessionPolicy>;
  /** Route origin validation on the player AS. */
  rov: boolean;
  /** ‰ applied to AI transit list prices (price wars lower it). */
  transitPriceFactor: number;
  /** Bumps whenever routing inputs change; panels showing routes re-query on it. */
  routingVersion: number;
}

export type FromWorker =
  | { type: "world"; world: World } // after new/load and whenever world.links or world.roas grows
  | { type: "view"; view: View }
  | { type: "actionResult"; reqId: number; ok: true }
  | { type: "actionResult"; reqId: number; ok: false; error: string }
  | { type: "queryResult"; reqId: number; result: unknown }
  | { type: "pause"; reason: LogEntry } // auto-pause on log entries with `explain`
  // A copy of the game to save: after new/load, after every applied action and every SNAPSHOT_EVERY ticks.
  | { type: "snapshot"; state: GameState; log: ActionLogEntry[] }
  // An unexpected failure in the worker; it has paused itself.
  | { type: "error"; message: string };

/** Ticks between periodic snapshots (autosaves). */
export const SNAPSHOT_EVERY = 30;

/** Ticks per second for each speed. */
export const TICKS_PER_SECOND: Record<Speed, number> = { 0: 0, 1: 1, 2: 2, 3: 4 };
