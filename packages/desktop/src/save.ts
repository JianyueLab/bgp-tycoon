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
}

export interface SaveStore {
  list(): Promise<SaveMeta[]>;
  get(slot: string): Promise<SaveRecord | null>;
  put(record: SaveRecord): Promise<void>;
  delete(slot: string): Promise<void>;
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
