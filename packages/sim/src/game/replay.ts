import { RUN_TICKS, SIM_VERSION } from "../balance.ts";
import { stateHash } from "../canon.ts";
import { ActionError, type Action } from "./actions.ts";
import { netWorth } from "./economy.ts";
import { createEngine, step } from "./engine.ts";
import type { GameState } from "./state.ts";

export interface ActionLogEntry {
  tick: number;
  action: Action;
}

export interface ReplayResult {
  state: GameState;
  score: number;
  hash: string;
}

/** Final score: net worth in cents. */
export function score(state: GameState): number {
  return netWorth(state);
}

/** Re-run a whole game from its seed and action log. Throws ActionError on any invalid input. */
export function replay(seed: string, log: readonly ActionLogEntry[], simVersion: string): ReplayResult {
  if (simVersion !== SIM_VERSION) throw new ActionError(`Sim version ${simVersion} does not match ${SIM_VERSION}`);
  let prev = 0;
  for (const entry of log) {
    if (typeof entry !== "object" || entry === null) throw new ActionError("Action log entry must be an object");
    if (!Number.isSafeInteger(entry.tick) || entry.tick < prev) throw new ActionError("Action log is not sorted by tick");
    if (entry.tick >= RUN_TICKS) throw new ActionError(`Action at tick ${entry.tick} is past the end of the run`);
    prev = entry.tick;
  }
  const e = createEngine(seed);
  let i = 0;
  while (!e.state.ended) {
    const actions: Action[] = [];
    while (i < log.length && log[i]?.tick === e.state.tick) actions.push((log[i++] as ActionLogEntry).action);
    step(e, actions);
  }
  if (i < log.length) throw new ActionError(`Action at tick ${log[i]?.tick} is after the run ended`);
  return { state: e.state, score: score(e.state), hash: stateHash(e.state) };
}
