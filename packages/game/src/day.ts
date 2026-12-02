import type { GameState } from "./state.ts";

/** Daily costs in dollars (M1 plan decision 12). Transit is billed monthly by its supplier contract (`finance/`). */
export const COSTS = { rack: 50 } as const;

export const STARTING_CASH = 100_000;

/** Costs of the day that is ending: rack rent. */
export function dailyCosts(_state: GameState): { label: string; amount: number }[] {
  return [{ label: "Rack rent, city1", amount: -COSTS.rack }];
}

/** Books today's costs and moves to the next morning. Scenario morning events and checks are the caller's. */
export function closeDay(state: GameState): void {
  for (const c of dailyCosts(state)) {
    state.ledger.push({ day: state.day, ...c });
    state.cash += c.amount;
  }
  state.day += 1;
}
