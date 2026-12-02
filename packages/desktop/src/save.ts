import { tx, type Text } from "@bgp-tycoon/i18n";
import type { Client } from "./rpc.ts";
import { normalizeSettings, type Settings } from "./settings.ts";
import { parseLayout, serializeLayout, type WmState } from "./wm/state.ts";

export interface SaveMeta {
  slot: string;
  savedAt: number;
  day: number;
}
export interface SaveRecord extends SaveMeta {
  /** Serialised game state from `GameApi.save()`. */
  data: string;
  /** Serialised window layout for this slot. */
  layout: string;
  settings: Settings;
}

export interface SaveStore {
  list(): Promise<SaveMeta[]>;
  get(slot: string): Promise<SaveRecord | null>;
  put(record: SaveRecord): Promise<void>;
  delete(slot: string): Promise<void>;
}

/** Writes the game, window layout and settings to `slot`. */
export async function saveSlot(client: Client, store: SaveStore, slot: string, wm: WmState, settings: Settings, now = Date.now()): Promise<void> {
  const [data, view] = await Promise.all([client.save(), client.view()]);
  await store.put({ slot, savedAt: now, day: view.day, data, layout: serializeLayout(wm), settings });
}

/** Restores the game in the worker; returns the layout and settings to apply. Nothing changes if the slot is damaged. */
export async function loadSlot(client: Client, store: SaveStore, slot: string): Promise<{ layout: WmState; settings: Settings }> {
  const rec: unknown = await store.get(slot);
  if (!rec) throw new Error(`no save in slot ${slot}`);
  const r = rec as Partial<Record<keyof SaveRecord, unknown>>;
  const settingsOk = r.settings === undefined || (r.settings !== null && typeof r.settings === "object");
  if (typeof r.data !== "string" || typeof r.layout !== "string" || !settingsOk) throw new Error(`save in slot ${slot} is damaged`);
  const layout = parseLayout(r.layout);
  const settings = normalizeSettings((r.settings ?? {}) as Partial<Settings>);
  await client.load(r.data);
  return { layout, settings };
}

/** Slot the desktop writes after every change and restores on start. */
export const AUTOSAVE = "autosave";

export interface Boot {
  /** The autosaved window layout, or null for a new game. */
  layout: WmState | null;
  /** Something the player must be told, e.g. that the autosave could not be restored. */
  notice: Text | null;
}

/**
 * Starts the session: restores the autosave, or starts a new game with `seed` when there is none. An autosave that
 * does not load is kept as `autosave-broken-<now>` (the autosave slot is about to be overwritten) and reported.
 */
export async function boot(client: Client, store: SaveStore, seed: number, now = Date.now()): Promise<Boot> {
  let rec: SaveRecord | null = null;
  try {
    rec = await store.get(AUTOSAVE);
    if (rec) return { layout: (await loadSlot(client, store, AUTOSAVE)).layout, notice: null };
  } catch (e) {
    console.error("autosave not restored", e);
    const reason = e instanceof Error ? e.message : String(e);
    let notice: Text = tx("notice.autosaveBroken", { reason });
    if (rec) {
      const slot = `${AUTOSAVE}-broken-${now}`;
      try {
        await store.put({ ...rec, slot });
        notice = tx("notice.autosaveKept", { reason, slot });
      } catch (copy) {
        console.error("broken autosave not kept", copy);
      }
    }
    await client.newGame(seed);
    return { layout: null, notice };
  }
  await client.newGame(seed);
  return { layout: null, notice: null };
}

const meta = ({ slot, savedAt, day }: SaveRecord): SaveMeta => ({ slot, savedAt, day });
const bySlot = (a: SaveMeta, b: SaveMeta) => a.slot.localeCompare(b.slot);

export class MemorySaveStore implements SaveStore {
  readonly #records = new Map<string, SaveRecord>();
  async list() {
    return [...this.#records.values()].map(meta).sort(bySlot);
  }
  async get(slot: string) {
    const r = this.#records.get(slot);
    return r ? { ...r } : null;
  }
  async put(record: SaveRecord) {
    this.#records.set(record.slot, { ...record });
  }
  async delete(slot: string) {
    this.#records.delete(slot);
  }
}

/** IndexedDB saves where the browser has IndexedDB (`factory`); otherwise saves that last as long as the tab. */
export function openSaveStore(factory: IDBFactory | undefined): { store: SaveStore; persistent: boolean } {
  return factory ? { store: new IdbSaveStore("bgp-tycoon", factory), persistent: true } : { store: new MemorySaveStore(), persistent: false };
}

const STORE = "saves";

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class IdbSaveStore implements SaveStore {
  readonly #db: Promise<IDBDatabase>;
  constructor(name = "bgp-tycoon", factory: IDBFactory = indexedDB) {
    const open = factory.open(name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "slot" });
    this.#db = req(open);
  }
  async #store(mode: IDBTransactionMode) {
    return (await this.#db).transaction(STORE, mode).objectStore(STORE);
  }
  async list() {
    const all = (await req((await this.#store("readonly")).getAll())) as SaveRecord[];
    return all.map(meta).sort(bySlot);
  }
  async get(slot: string) {
    return ((await req((await this.#store("readonly")).get(slot))) as SaveRecord | undefined) ?? null;
  }
  async put(record: SaveRecord) {
    await req((await this.#store("readwrite")).put(record));
  }
  async delete(slot: string) {
    await req((await this.#store("readwrite")).delete(slot));
  }
}
