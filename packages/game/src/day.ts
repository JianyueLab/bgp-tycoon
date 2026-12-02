import type { GameState } from "./state.ts";

/** Daily costs in dollars (M1 plan decision 12): rent per rack in use. Transit is billed monthly by its supplier contract (`finance/`). */
export const COSTS = { rack: 50 } as const;

export const STARTING_CASH = 100_000;

/** Costs of the day that is ending: rent for each rack holding one of the player's routers (M4 Task 6 balance). */
export function dailyCosts(state: GameState): { label: string; amount: number }[] {
  const player = new Set(state.world.devices.map((d) => d.id));
  return state.dc.racks.filter((r) => state.dc.devices.some((d) => d.rack === r.id && player.has(d.id))).map((r) => ({ label: `Rack rent, ${r.name}`, amount: -COSTS.rack }));
}

/** Books today's costs and moves to the next morning. Scenario morning events and checks are the caller's. */
export function closeDay(state: GameState): void {
  for (const c of dailyCosts(state)) {
    state.ledger.push({ day: state.day, ...c });
    state.cash += c.amount;
  }
  state.day += 1;
}
