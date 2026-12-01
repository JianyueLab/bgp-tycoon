import { effect, signal } from "@preact/signals";
import { clearSave } from "../save.ts";
import { newGame, view, world } from "../store.ts";
import { emptyTutorial, tutorialProgress, type TutorialUi } from "./model/tutorial.ts";

/** Start a fresh game: the old save and the client-side UI state are dropped. `daily` marks a daily challenge run. */
export function startNewGame(seed: string, daily: string | null = null): void {
  clearSave();
  restoreUi(undefined);
  newGame(seed, daily);
}

/** One month's profit, recorded client-side from `view.lastReport` changes. */
export interface ProfitPoint {
  tick: number;
  profit: number;
}

/** Every monthly profit seen this game, oldest first. Saved with the game. */
export const profitHistory = signal<ProfitPoint[]>([]);
export const tutorialUi = signal<TutorialUi>(emptyTutorial());

/** Saved as `ui` (decision 10). */
export interface UiSnapshot {
  tutorial: TutorialUi;
  profitHistory: ProfitPoint[];
}

export function uiSnapshot(): UiSnapshot {
  const t = tutorialUi.value;
  return { tutorial: { ...t, done: [...t.done] }, profitHistory: profitHistory.value.map((p) => ({ ...p })) };
}

/** Restore a saved snapshot; `undefined` resets to a fresh game. */
export function restoreUi(snapshot: UiSnapshot | undefined): void {
  tutorialUi.value = snapshot ? { ...emptyTutorial(), ...snapshot.tutorial, done: [...snapshot.tutorial.done] } : emptyTutorial();
  profitHistory.value = snapshot ? snapshot.profitHistory.map((p) => ({ ...p })) : [];
}

export function setTutorialFlag(flag: "lookingGlassOwn" | "traceroute" | "hidden", value: boolean): void {
  if (tutorialUi.value[flag] !== value) tutorialUi.value = { ...tutorialUi.value, [flag]: value };
}

/** Pure: append `report` unless already recorded. */
export function recordProfit(history: readonly ProfitPoint[], report: ProfitPoint | null): ProfitPoint[] | null {
  if (!report || history.some((p) => p.tick === report.tick)) return null;
  return [...history, { tick: report.tick, profit: report.profit }];
}

/**
 * Records profit history from `view.lastReport` and keeps `tutorialUi.done` current. Call once at startup
 * (app.tsx); returns a dispose function.
 */
export function startUiTracking(): () => void {
  const a = effect(() => {
    const v = view.value;
    const w = world.value;
    if (!v) return;
    const next = recordProfit(profitHistory.peek(), v.lastReport);
    if (next) profitHistory.value = next;
    if (!w) return;
    const ui = tutorialUi.peek();
    const { done } = tutorialProgress(w, v, ui);
    if (done.length !== ui.done.length) tutorialUi.value = { ...ui, done };
  });
  // Re-evaluate when the panels set a flag between views.
  const b = effect(() => {
    const ui = tutorialUi.value;
    const v = view.peek();
    const w = world.peek();
    if (!v || !w) return;
    const { done } = tutorialProgress(w, v, ui);
    if (done.length !== ui.done.length) tutorialUi.value = { ...ui, done };
  });
  return () => {
    a();
    b();
  };
}
