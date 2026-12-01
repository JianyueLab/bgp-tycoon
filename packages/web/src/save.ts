import { effect, untracked } from "@preact/signals";
import { SIM_VERSION, type ActionLogEntry, type GameState } from "@bgp-tycoon/sim";
import { dailyDate, pauseReason, selection, send, snapshot } from "./store.ts";

export const SAVE_KEY = "bgp-tycoon:save";

export interface SaveData {
  version: string;
  seed: string;
  state: GameState;
  log: ActionLogEntry[];
  ui: unknown;
  /** UTC date when this is a daily challenge run. */
  daily?: string;
}

export interface ReadResult {
  save: SaveData | null;
  /** True when a save from another SIM_VERSION (or a corrupt one) was found and removed. */
  discarded: boolean;
}

function storageOf(s?: Storage): Storage {
  return s ?? localStorage;
}

/** Read the stored save; saves from another SIM_VERSION are deleted. */
export function readSave(storage?: Storage): ReadResult {
  const st = storageOf(storage);
  const raw = st.getItem(SAVE_KEY);
  if (raw === null) return { save: null, discarded: false };
  try {
    const s = JSON.parse(raw) as SaveData;
    if (s && s.version === SIM_VERSION && s.state && Array.isArray(s.log)) return { save: s, discarded: false };
  } catch {
    // fall through: corrupt saves are discarded like stale ones
  }
  st.removeItem(SAVE_KEY);
  return { save: null, discarded: true };
}

export function writeSave(data: SaveData, storage?: Storage): void {
  storageOf(storage).setItem(SAVE_KEY, JSON.stringify(data));
}

export function clearSave(storage?: Storage): void {
  storageOf(storage).removeItem(SAVE_KEY);
}

/** Hand a save to the worker (paused) and restore the client-side UI state. */
export function loadSave(save: SaveData, restoreUi?: (s: unknown) => void): void {
  selection.value = null;
  pauseReason.value = null;
  dailyDate.value = save.daily ?? null;
  restoreUi?.(save.ui);
  send({ type: "load", state: save.state, log: save.log });
}

export interface SaverDeps {
  getUi: () => unknown;
  restoreUi: (s: unknown) => void;
  storage?: Storage;
}

/** The page events that may be the last chance to save. */
export type PageTarget = EventTarget & Pick<Document, "visibilityState">;

export interface Saver {
  /** Write the worker's latest snapshot with the UI state; false when there is none yet. Synchronous. */
  save(): boolean;
  /** Load a save into the worker and restore UI state. */
  continueGame(save: SaveData): void;
  /**
   * Save each snapshot as it arrives (after every action and every SNAPSHOT_EVERY ticks), and again on
   * pagehide, beforeunload and visibilitychange to hidden, so UI state changed since then is kept.
   * Returns the unsubscribe function.
   */
  start(win?: EventTarget, doc?: PageTarget): () => void;
}

export function createSaver({ getUi, restoreUi, storage }: SaverDeps): Saver {
  // Synchronous on purpose: during unload there is no time to ask the worker and wait for a reply.
  function save(): boolean {
    const snap = snapshot.peek();
    if (!snap) return false;
    const { state, log } = snap;
    const daily = dailyDate.peek();
    writeSave({ version: SIM_VERSION, seed: state.seed, state, log, ui: getUi(), ...(daily ? { daily } : {}) }, storage);
    return true;
  }
  return {
    save,
    continueGame: (s) => loadSave(s, restoreUi),
    start(win: EventTarget = window, doc: PageTarget = document) {
      // Only a new snapshot triggers this; the UI signals read by getUi must not.
      const stop = effect(() => {
        if (snapshot.value) untracked(save);
      });
      const onLeave = () => void save();
      const onVisibility = () => {
        if (doc.visibilityState === "hidden") save();
      };
      win.addEventListener("pagehide", onLeave);
      win.addEventListener("beforeunload", onLeave);
      doc.addEventListener("visibilitychange", onVisibility);
      return () => {
        stop();
        win.removeEventListener("pagehide", onLeave);
        win.removeEventListener("beforeunload", onLeave);
        doc.removeEventListener("visibilitychange", onVisibility);
      };
    },
  };
}
