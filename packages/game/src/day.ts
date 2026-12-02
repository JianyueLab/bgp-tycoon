import type { GameState } from "./state.ts";
import { isCabled, UPSTREAM_A, UPSTREAM_B } from "./world.ts";

/** Daily costs in dollars (plan decision 12). */
export const COSTS = { rack: 50, transitA: 40, transitB: 55 } as const;

export const STARTING_CASH = 100_000;

/** Costs of the day that is ending: rack rent and every cabled transit port. */
export function dailyCosts(state: GameState): { label: string; amount: number }[] {
  const out = [{ label: "Rack rent, city1", amount: -COSTS.rack }];
  if (isCabled(state.world, UPSTREAM_A)) out.push({ label: "Transit, Upstream A", amount: -COSTS.transitA });
  if (isCabled(state.world, UPSTREAM_B)) out.push({ label: "Transit, Upstream B", amount: -COSTS.transitB });
  return out;
}

/** Books today's costs and moves to the next morning. Scenario morning events and checks are the caller's. */
export function closeDay(state: GameState): void {
  for (const c of dailyCosts(state)) {
    state.ledger.push({ day: state.day, ...c });
    state.cash += c.amount;
  }
  state.day += 1;
}
