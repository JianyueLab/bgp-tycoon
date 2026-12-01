import { billingPhase } from "./billing.ts";
import { eventsPhase } from "./events.ts";
import { trafficPhase } from "./traffic.ts";
import { BANKRUPT_DAYS, MONTH_DAYS, RPKI_UNLOCK_DAY } from "./balance.ts";
import type { Engine } from "./engine.ts";
import { ActionError } from "./errors.ts";
import { addLog } from "./state.ts";

/**
 * The day loop. `step` runs every phase in `DAY_PHASES` order for day `state.day`, then advances the day. A phase
 * reads and writes `e.state`; it may call `netOf(e)` / `derive(e, …)` for derived data. A phase that changes the
 * network bumps `state.netVersion`; one that changes relations or links (churn) runs `syncConfigs` with its changes.
 *
 * Order (plan 5 architecture): events expire and start → on bill days offers, churn and bills → traffic and revenue
 * → score → bankruptcy. Each module adds its phase under its own comment below.
 */
export interface DayPhase { name: string; run(e: Engine): void }

/** Bill days are day 30, 60, … (not day 0). */
export function isBillDay(day: number): boolean {
  return day > 0 && day % MONTH_DAYS === 0;
}

/** RPKI unlocks on `RPKI_UNLOCK_DAY` (events unlock it earlier at the first hijack). */
export const unlockPhase: DayPhase = {
  name: "unlocks",
  run(e) {
    const s = e.state;
    if (s.unlocked.rpki || s.day < RPKI_UNLOCK_DAY) return;
    s.unlocked.rpki = true;
    addLog(s, {
      kind: "info",
      text: "RPKI unlocked: roa_check is now available in your configs.",
      explain: "Route origin validation compares the origin AS of a route with the ROAs the game publishes for every address block. Declare `roa4 table r4;` and `roa6 table r6;`, then reject `roa_check(r4, net, bgp_path.last) = ROA_INVALID` in your import filters to drop hijacked routes.",
    });
  },
};

/** Cash below zero for `BANKRUPT_DAYS` consecutive days ends the game. */
export const bankruptcyPhase: DayPhase = {
  name: "bankruptcy",
  run(e) {
    const s = e.state;
    s.negativeDays = s.cash < 0 ? s.negativeDays + 1 : 0;
    if (s.negativeDays < BANKRUPT_DAYS) return;
    s.ended = true;
    addLog(s, { kind: "alert", text: `Bankrupt: cash stayed below zero for ${BANKRUPT_DAYS} days. The game is over.` });
  },
};

export const DAY_PHASES: readonly DayPhase[] = [
  unlockPhase,
  // events.ts (Task 6): expire and start events.
  eventsPhase,

  // offers.ts, billing.ts (Tasks 5, 7): on bill days, offers and churn, then bills.
  billingPhase,

  // traffic.ts (Task 5): traffic and revenue accrual.
  trafficPhase,

  // score.ts (Task 7): daily score components.

  bankruptcyPhase,
];

/** Simulates day `state.day` and advances to the next. Throws `ActionError` once the game has ended. */
export function step(e: Engine): void {
  if (e.state.ended) throw new ActionError("The game has ended");
  for (const phase of DAY_PHASES) phase.run(e);
  e.state.day++;
}
