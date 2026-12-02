import { deserialize, GAME_VERSION, operationsScore, serialize, type Difficulty, type ScoreDay } from "@bgp-tycoon/engine";
import { progressOf, type OrientationProgress } from "../orientation.ts";

/** The slot the worker's periodic snapshots are written to. */
export const AUTOSAVE_ID = "autosave";

/** The manual save slots, besides the autosave. */
export const SLOTS: readonly { id: string; name: string }[] = [
  { id: "slot1", name: "Slot 1" },
  { id: "slot2", name: "Slot 2" },
  { id: "slot3", name: "Slot 3" },
];

/** What the slot list shows, without loading the save. `score` is the displayed operations score. */
export interface SlotMeta { id: string; name: string; seed: string; difficulty: Difficulty; day: number; cash: number; score: number; savedAt: number }

/**
 * Client-only state saved with a game: editor drafts per router id (the engine has no draft action), on Normal the
 * engine draft each was last synced with, and the orientation quest's progress.
 */
export interface SaveUi { drafts?: Record<number, string>; bases?: Record<number, string>; orientation?: OrientationProgress }

/** A stored save: `save` is `serialize(state)`; `ui` is client state, absent in older records. */
export interface SaveRecord { meta: SlotMeta; save: string; ui?: SaveUi }

export interface SaveStore {
  /** Every slot, newest first. */
  list(): Promise<SlotMeta[]>;
  get(id: string): Promise<SaveRecord | null>;
  /** Creates or replaces the slot `record.meta.id`. */
  put(record: SaveRecord): Promise<void>;
  delete(id: string): Promise<void>;
}

/** Slot metadata read from a serialized state. */
export function metaOf(id: string, name: string, save: string, savedAt = Date.now()): SlotMeta {
  const s = JSON.parse(save) as { seed: string; difficulty: Difficulty; day: number; cash: number; scoreHistory: ScoreDay[] };
  return { id, name, seed: s.seed, difficulty: s.difficulty, day: s.day, cash: s.cash, score: operationsScore(s), savedAt };
}

export function autosave(store: SaveStore, save: string, ui?: SaveUi): Promise<void> {
  return store.put({ meta: metaOf(AUTOSAVE_ID, "Autosave", save), save, ...(ui ? { ui: structuredClone(ui) } : {}) });
}

const newest = (a: SlotMeta, b: SlotMeta) => b.savedAt - a.savedAt || a.id.localeCompare(b.id);

const copyRecord = (r: SaveRecord): SaveRecord => ({ meta: { ...r.meta }, save: r.save, ...(r.ui ? { ui: structuredClone(r.ui) } : {}) });

/** A store in memory, for tests and when IndexedDB is unavailable. */
export function memoryStore(): SaveStore {
  const slots = new Map<string, SaveRecord>();
  return {
    list: async () => [...slots.values()].map((r) => ({ ...r.meta })).sort(newest),
    get: async (id) => {
      const r = slots.get(id);
      return r ? copyRecord(r) : null;
    },
    put: async (r) => void slots.set(r.meta.id, copyRecord(r)),
    delete: async (id) => void slots.delete(id),
  };
}

const STORE = "saves";

function done<T>(req: IDBRequest<T>): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
  return promise;
}

/** A store in IndexedDB database `name`: one object store of `SaveRecord`s keyed by `meta.id`. */
export async function idbStore(factory: IDBFactory = indexedDB, name = "bgp-tycoon"): Promise<SaveStore> {
  const open = factory.open(name, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "meta.id" });
  const db = await done(open);
  const tx = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE);
  return {
    list: async () => ((await done(tx("readonly").getAll())) as SaveRecord[]).map((r) => r.meta).sort(newest),
    get: async (id) => ((await done(tx("readonly").get(id))) as SaveRecord | undefined) ?? null,
    put: async (r) => void (await done(tx("readwrite").put(r))),
    delete: async (id) => void (await done(tx("readwrite").delete(id))),
  };
}

/** Export file format: the state as readable JSON (addresses as text, see `serialize`). */
export interface SaveFile { format: "bgp-tycoon-save"; version: typeof GAME_VERSION; name: string; state: unknown; ui?: SaveUi }

export function exportSave(record: SaveRecord): string {
  const file: SaveFile = { format: "bgp-tycoon-save", version: GAME_VERSION, name: record.meta.name, state: JSON.parse(record.save), ...(record.ui ? { ui: record.ui } : {}) };
  return JSON.stringify(file, null, 2);
}

/** Parses an exported file into a record for slot `id`; throws on anything that is not a valid save. */
export function importSave(text: string, id: string): SaveRecord {
  const file = JSON.parse(text) as Partial<SaveFile>;
  if (file.format !== "bgp-tycoon-save") throw new Error("not a bgp-tycoon save file");
  const save = serialize(deserialize(JSON.stringify(file.state)));
  const ui = uiOf(file.ui);
  return { meta: metaOf(id, typeof file.name === "string" ? file.name : "Imported", save), save, ...(ui ? { ui } : {}) };
}

/** Keeps only integer router ids with string texts; anything else in a file is dropped. */
function textsOf(value: unknown): Record<number, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<number, string> = {};
  for (const [k, v] of Object.entries(value)) if (/^(0|[1-9]\d*)$/.test(k) && typeof v === "string") out[Number(k)] = v;
  return out;
}

/** The client state of an imported file, rebuilt field by field; undefined when there is none. */
function uiOf(value: unknown): SaveUi | undefined {
  if (!value || typeof value !== "object") return undefined;
  const drafts = "drafts" in value ? textsOf(value.drafts) : undefined;
  const bases = "bases" in value ? textsOf(value.bases) : undefined;
  const orientation = "orientation" in value ? progressOf(value.orientation) : undefined;
  if (!drafts && !bases && !orientation) return undefined;
  return { ...(drafts ? { drafts } : {}), ...(bases ? { bases } : {}), ...(orientation ? { orientation } : {}) };
}
