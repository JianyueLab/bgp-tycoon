import { tx, type Text } from "@bgp-tycoon/i18n";
import { acqRackRent } from "./acq/staff.ts";
import type { GameState } from "./state.ts";

/** Daily costs in dollars (M1 plan decision 12): rent per rack in use. Transit is billed monthly by its supplier contract (`finance/`). */
export const COSTS = { rack: 50 } as const;

export const STARTING_CASH = 100_000;

/**
 * Costs of the day that is ending: rent for each rack holding one of the player's routers (M4 Task 6 balance); a
 * bought company's rack at its own colocation price (M7 balance).
 */
export function dailyCosts(state: GameState): { label: Text; amount: number }[] {
  const player = new Set(state.world.devices.map((d) => d.id));
  const bought = acqRackRent(state);
  return state.dc.racks
    .filter((r) => state.dc.devices.some((d) => d.rack === r.id && player.has(d.id)))
    .map((r) => ({ label: tx("ledger.rackRent", { rack: r.name }), amount: -(r.id === bought?.rack ? bought.daily : COSTS.rack) }));
}

/** Books today's costs and moves to the next morning. Scenario morning events and checks are the caller's. */
export function closeDay(state: GameState): void {
  for (const c of dailyCosts(state)) {
    state.ledger.push({ day: state.day, ...c });
    state.cash += c.amount;
  }
  state.day += 1;
}
