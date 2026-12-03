/** What running side stories add to the network the game computes and to today's traffic (`faults/overlay.ts`). */
import type { Flow, RunningConfig } from "@bgp-tycoon/net";
import type { GameState } from "../state.ts";
import { STORIES } from "./stories.ts";

const running = (s: GameState) => s.side.stories.filter((st) => st.state === "active").map((st) => ({ st, def: STORIES.find((d) => d.id === st.id)! }));

export function sideConfigs(s: GameState, configs: Record<string, RunningConfig | null>): Record<string, RunningConfig | null> {
  let out = configs;
  for (const { st, def } of running(s)) if (def.configs) out = def.configs(s, st, out);
  return out;
}

export const sideFlows = (s: GameState): Flow[] => running(s).flatMap(({ st, def }) => def.flows?.(s, st) ?? []);
