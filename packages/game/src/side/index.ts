/**
 * Side stories (M5 plan decision 6): each is triggered by conditions in the world once open play has run for a while,
 * mails its offer through the cast, and ends done (all its simulation-checked steps hold), failed (its deadline
 * passed, or its own failure condition) or declined by the player. At most one runs at a time; each runs once.
 */
import { TextError, tx } from "@bgp-tycoon/i18n";
import type { NetState } from "@bgp-tycoon/net";
import { generatorOn } from "../business/generator.ts";
import { addWorkingDays, isWorkingDay } from "../calendar.ts";
import { worldNet } from "../faults/overlay.ts";
import type { GameState } from "../state.ts";
import { STORIES } from "./stories.ts";
import type { SideStory, SideStoryDef, SideStoryId } from "./types.ts";

export * from "./types.ts";
export { STORIES } from "./stories.ts";

const defOf = (id: SideStoryId): SideStoryDef => STORIES.find((d) => d.id === id)!;

function end(s: GameState, st: SideStory, how: "declined" | "done" | "failed"): void {
  st.state = how;
  st.endDay = s.day;
  defOf(st.id).end(s, st, how);
}

/** Starts story `id` now if its conditions hold (the schedule, and tests skipping its wait); returns it or null. */
export function startSideStory(s: GameState, id: SideStoryId): SideStory | null {
  const def = defOf(id);
  let net: NetState | null = null;
  const lazy = () => (net ??= worldNet(s));
  if (s.side.stories.some((x) => x.id === id || x.state === "active") || !def.trigger(s, lazy)) return null;
  const st: SideStory = { id, state: "active", day: s.day, deadline: addWorkingDays(s.day, def.days), endDay: null, step: 0, customer: null, fault: null, device: null, prefix: null };
  if (!def.start(s, st, lazy)) return null;
  s.side.stories.push(st);
  return st;
}

/**
 * Morning, before the network is recomputed: stories past their deadline fail (their rollbacks change routers, so
 * this must not happen inside a check over an already computed network); then, once open play has run long enough,
 * the first story whose conditions hold starts (one at a time).
 */
export function sideMorning(s: GameState): void {
  for (const st of s.side.stories) if (st.state === "active" && s.day > st.deadline) end(s, st, "failed");
  const start = s.faults.start;
  if (!generatorOn(s) || start === null || !isWorkingDay(s.day)) return;
  for (const def of STORIES) if (s.day - start >= def.after && startSideStory(s, def.id)) return;
}

/** After every network change: steps that now hold advance the story; the last one finishes it; failures end it. */
export function sideCheck(s: GameState, net: NetState): void {
  for (const st of s.side.stories) {
    if (st.state !== "active") continue;
    const def = defOf(st.id);
    while (st.step < def.steps.length && def.steps[st.step]!(s, net, st)) st.step++;
    if (st.step === def.steps.length) end(s, st, "done");
    else if (def.fail(s, net, st)) end(s, st, "failed");
  }
}

/** Mail action: the player declines a running side story. */
export function declineSideStory(s: GameState, id: string): void {
  const st = s.side.stories.find((x) => x.id === id);
  if (!st) throw new TextError(tx("error.side.none", { story: id }));
  if (st.state !== "active") throw new TextError(tx("error.side.closed", { story: id }));
  end(s, st, "declined");
}

export const sideStoriesView = (s: GameState): SideStory[] => structuredClone(s.side.stories);
