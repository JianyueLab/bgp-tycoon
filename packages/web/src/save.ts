import { effect } from "@preact/signals";
import { SIM_VERSION, type ActionLogEntry, type GameState } from "@bgp-tycoon/sim";
import { pauseReason, request, selection, send, view } from "./store.ts";

export const SAVE_KEY = "bgp-tycoon:save";
/** Ticks between autosaves. */
export const SAVE_EVERY = 30;

export interface SaveData {
  version: string;
  seed: string;
  state: GameState;
  log: ActionLogEntry[];
  ui: unknown;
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
  restoreUi?.(save.ui);
  send({ type: "load", state: save.state, log: save.log });
}

export interface SaverDeps {
  getUi: () => unknown;
  restoreUi: (s: unknown) => void;
  storage?: Storage;
}

export interface Saver {
  /** Ask the worker for its state and store it with the UI snapshot. */
  save(): Promise<void>;
  /** Load a save into the worker and restore UI state. */
  continueGame(save: SaveData): void;
  /** Autosave every SAVE_EVERY ticks and on `beforeunload`; returns the unsubscribe function. */
  start(target?: EventTarget): () => void;
}

export function createSaver({ getUi, restoreUi, storage }: SaverDeps): Saver {
  async function save(): Promise<void> {
    const ui = getUi();
    const { state, log } = (await request({ kind: "save" })) as { state: GameState; log: ActionLogEntry[] };
    writeSave({ version: SIM_VERSION, seed: state.seed, state, log, ui }, storage);
  }
  const quiet = () => void save().catch(() => {});
  return {
    save,
    continueGame: (s) => loadSave(s, restoreUi),
    start(target: EventTarget = window) {
      let last = view.peek()?.tick ?? 0;
      const stop = effect(() => {
        const t = view.value?.tick;
        if (t === undefined) return;
        if (t < last) last = t; // new game or load rewound the clock
        if (t - last >= SAVE_EVERY) {
          last = t;
          quiet();
        }
      });
      target.addEventListener("beforeunload", quiet);
      return () => {
        stop();
        target.removeEventListener("beforeunload", quiet);
      };
    },
  };
}
