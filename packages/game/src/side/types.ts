/** Side stories (M5 plan decision 6, spec §11 "Side stories"): state stored in `GameState.side`. Plain JSON. */
import type { NetState } from "@bgp-tycoon/net";
import type { GameState } from "../state.ts";

export type SideStoryId = "slow-internet" | "intern-change" | "fibre-degrading";
export type SideStoryState = "active" | "declined" | "done" | "failed";

export interface SideStory {
  id: SideStoryId;
  state: SideStoryState;
  day: number;
  /** Last working day to finish it. */
  deadline: number;
  endDay: number | null;
  /** Steps done so far. */
  step: number;
  /** The customer, fault, player device (or `dev:port`) and prefix the story is about, as it needs. */
  customer: string | null;
  fault: string | null;
  device: string | null;
  prefix: string | null;
}

export interface SideState {
  stories: SideStory[];
}

export const newSide = (): SideState => ({ stories: [] });

export interface SideStoryDef {
  id: SideStoryId;
  /** Days after open play's faults started before the story may trigger. */
  after: number;
  /** Working days the player has. */
  days: number;
  /** The conditions in this world, now. */
  trigger(s: GameState, net: () => NetState): boolean;
  /** Sets the problem up and mails the offer (with a decline button); false when it cannot start after all, nothing changed. */
  start(s: GameState, st: SideStory, net: () => NetState): boolean;
  /** Simulation-checked steps, in order. */
  steps: readonly ((s: GameState, net: NetState, st: SideStory) => boolean)[];
  /** Failed before the deadline (the deadline itself always fails it). */
  fail(s: GameState, net: NetState, st: SideStory): boolean;
  /** Mail and consequences of the way it ended. */
  end(s: GameState, st: SideStory, how: "declined" | "done" | "failed"): void;
}
