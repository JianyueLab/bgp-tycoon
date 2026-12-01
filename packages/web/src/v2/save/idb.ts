import { deserialize, GAME_VERSION, serialize, type Difficulty } from "@bgp-tycoon/engine";

/** The slot the worker's periodic snapshots are written to. */
export const AUTOSAVE_ID = "autosave";

/** What the slot list shows, without loading the save. */
export interface SlotMeta { id: string; name: string; seed: string; difficulty: Difficulty; day: number; cash: number; savedAt: number }

/** A stored save: `save` is `serialize(state)`. */
export interface SaveRecord { meta: SlotMeta; save: string }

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
  const s = JSON.parse(save) as { seed: string; difficulty: Difficulty; day: number; cash: number };
  return { id, name, seed: s.seed, difficulty: s.difficulty, day: s.day, cash: s.cash, savedAt };
}

export function autosave(store: SaveStore, save: string): Promise<void> {
  return store.put({ meta: metaOf(AUTOSAVE_ID, "Autosave", save), save });
}

const newest = (a: SlotMeta, b: SlotMeta) => b.savedAt - a.savedAt || a.id.localeCompare(b.id);

/** A store in memory, for tests and when IndexedDB is unavailable. */
export function memoryStore(): SaveStore {
  const slots = new Map<string, SaveRecord>();
  return {
    list: async () => [...slots.values()].map((r) => ({ ...r.meta })).sort(newest),
    get: async (id) => {
      const r = slots.get(id);
      return r ? { meta: { ...r.meta }, save: r.save } : null;
    },
    put: async (r) => void slots.set(r.meta.id, { meta: { ...r.meta }, save: r.save }),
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
export interface SaveFile { format: "bgp-tycoon-save"; version: typeof GAME_VERSION; name: string; state: unknown }

export function exportSave(record: SaveRecord): string {
  const file: SaveFile = { format: "bgp-tycoon-save", version: GAME_VERSION, name: record.meta.name, state: JSON.parse(record.save) };
  return JSON.stringify(file, null, 2);
}

/** Parses an exported file into a record for slot `id`; throws on anything that is not a valid save. */
export function importSave(text: string, id: string): SaveRecord {
  const file = JSON.parse(text) as Partial<SaveFile>;
  if (file.format !== "bgp-tycoon-save") throw new Error("not a bgp-tycoon save file");
  const save = serialize(deserialize(JSON.stringify(file.state)));
  return { meta: metaOf(id, typeof file.name === "string" ? file.name : "Imported", save), save };
}
