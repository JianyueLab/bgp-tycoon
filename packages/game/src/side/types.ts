/** Side stories (M5 plan decision 6, spec §11 "Side stories", §12 M6): state stored in `GameState.side`. Plain JSON. */
import type { Flow, NetState, RunningConfig } from "@bgp-tycoon/net";
import type { GameState } from "../state.ts";

export type SideStoryId = "slow-internet" | "intern-change" | "fibre-degrading" | "competitor-undercut" | "ix-transit" | "ddos-extortion";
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
  /** The customer, fault, player device (or `dev:port`, or AI device) and prefix the story is about, as it needs. */
  customer: string | null;
  fault: string | null;
  device: string | null;
  prefix: string | null;
  /** M6: how the player answered or what decided the ending (a renewal's `match`, a transit leak's `leak:<asn>`). */
  choice: string | null;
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
  /** Answers its offer mail gives besides Decline; choosing one records it in `choice` and finishes the story. */
  choices?: readonly string[];
  /** Every morning while it runs, after the deadline check and before the network is recomputed (timed mail). */
  morning?(s: GameState, st: SideStory): void;
  /** Changes it makes to running configs while it runs (an AI router's side of a deal). */
  configs?(s: GameState, st: SideStory, configs: Record<string, RunningConfig | null>): Record<string, RunningConfig | null>;
  /** Traffic it adds to today's flows while it runs (an attack). */
  flows?(s: GameState, st: SideStory): Flow[];
}
