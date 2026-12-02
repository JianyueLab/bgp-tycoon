import { batch, effect, signal } from "@preact/signals";
import type { World } from "@bgp-tycoon/core";
import type { Action, Difficulty } from "@bgp-tycoon/engine";
import { advance, initialProgress, recordEvent, type OrientationEvent, type OrientationProgress } from "./orientation.ts";
import type { ActionResult, FromWorker, Query, QueryResults, Speed, ToWorker, View } from "./protocol.ts";
import { autosave, metaOf, type SaveStore, type SaveUi } from "./save/idb.ts";

export const world = signal<World | null>(null);
export const view = signal<View | null>(null);
/** Mirrors the worker's speed from the latest view. */
export const speed = signal<Speed>(0);
/** The worker's latest `serialize(state)`; the autosaver writes it. */
export const snapshot = signal<string | null>(null);
/** The latest worker failure. `id` makes a repeated message a new value. */
export const workerError = signal<{ id: number; text: string } | null>(null);
/** The router the panel, editor and terminal show. */
export const selectedRouter = signal<number | null>(null);
/** Editor drafts per router id, kept on the client (the engine has no draft action) and saved as `SaveRecord.ui`. */
export const drafts = signal<Record<number, string>>({});
/** Normal: per router id, the engine draft a client draft was last synced with (see `followEngineDraft`). */
export const draftBases = signal<Record<number, string>>({});
/** The save store: IndexedDB, or memory when the browser refuses it (private mode); null until opened. */
export const saves = signal<SaveStore | null>(null);
/** The orientation quest's progress, saved as `SaveRecord.ui`; null until the first view of a game without one. */
export const orientation = signal<OrientationProgress | null>(null);

export function setDraft(router: number, text: string): void {
  drafts.value = { ...drafts.peek(), [router]: text };
}

/**
 * Normal: keeps a client draft in step with the engine's draft, where structural actions append commented snippets.
 * Snippets appended since the last sync are appended to the client draft too; an untouched draft simply becomes
 * the engine draft. When the engine draft was rewritten under an edited one, the player's text is left alone.
 */
export function followEngineDraft(router: number, engineDraft: string): void {
  const mine = drafts.peek()[router];
  const base = draftBases.peek()[router];
  draftBases.value = { ...draftBases.peek(), [router]: engineDraft };
  if (mine === undefined || mine === base) setDraft(router, engineDraft);
  else if (base !== undefined && engineDraft.startsWith(base)) setDraft(router, mine + engineDraft.slice(base.length));
}

/** Counts a UI action toward the current orientation step, then completes whatever now holds. */
export function recordOrientation(event: OrientationEvent): void {
  const p = orientation.peek();
  const v = view.peek();
  if (!p || !v) return;
  const next = recordEvent(p, event);
  if (next !== p) orientation.value = advance(next, v.orientation, v.difficulty);
}

/** The client state to save with a snapshot. */
export const uiState = (): SaveUi => {
  const o = orientation.peek();
  return { drafts: { ...drafts.peek() }, bases: { ...draftBases.peek() }, ...(o ? { orientation: structuredClone(o) } : {}) };
};

/** Restores client state from a loaded save; missing fields reset (orientation starts from the difficulty's default). */
export function restoreUi(ui: SaveUi | undefined): void {
  drafts.value = { ...ui?.drafts };
  draftBases.value = { ...ui?.bases };
  orientation.value = ui?.orientation ? structuredClone(ui.orientation) : null;
  sameGame = false;
}

/** False between new/load and the first `world` of that game: router ids of the previous world mean nothing then. */
let sameGame = false;

/** Router ids shift when a router is sold; moves the per-router client state to the new ids by hostname. */
function remapRouterIds(prev: World, next: World): void {
  const ids = new Map(next.routers.map((r) => [r.hostname, r.id]));
  const remap = <T>(rec: Record<number, T>): Record<number, T> => {
    const out: Record<number, T> = {};
    for (const [k, v] of Object.entries(rec)) {
      const id = ids.get(prev.routers[Number(k)]?.hostname ?? "");
      if (id !== undefined) out[id] = v;
    }
    return out;
  };
  drafts.value = remap(drafts.peek());
  draftBases.value = remap(draftBases.peek());
  const sel = selectedRouter.peek();
  if (sel !== null) selectedRouter.value = ids.get(prev.routers[sel]?.hostname ?? "") ?? null;
}

/** The subset of `Worker` the client needs, so tests can pass a fake. */
export interface WorkerLike {
  postMessage(m: ToWorker): void;
  onmessage: ((ev: MessageEvent<FromWorker>) => void) | null;
  onerror?: ((ev: ErrorEvent) => void) | null;
}

interface Pending { resolve(v: unknown): void; reject(e: Error): void }

let worker: WorkerLike | null = null;
let nextReqId = 1;
const pending = new Map<number, Pending>();
/** Waiting for the next `snapshot` message (`freshSnapshot`). */
let snapshotWaiters: Pending[] = [];
/** Client state of a save being loaded; applied with the worker's first `world` of it, dropped if the load fails. */
let pendingUi: SaveUi | null = null;

/** The worker failed: nothing pending will be answered, and the game is paused. `text` is shown as it is. */
function fail(text: string): void {
  const all = [...pending.values(), ...snapshotWaiters];
  pending.clear();
  snapshotWaiters = [];
  pendingUi = null;
  for (const p of all) p.reject(new Error(text));
  speed.value = 0;
  workerError.value = { id: (workerError.peek()?.id ?? 0) + 1, text };
}

function settle(reqId: number, value: unknown): void {
  const p = pending.get(reqId);
  pending.delete(reqId);
  p?.resolve(value);
}

export function onWorkerMessage(m: FromWorker): void {
  switch (m.type) {
    case "world":
      if (pendingUi) {
        restoreUi(pendingUi);
        pendingUi = null;
      }
      if (sameGame && world.peek()) remapRouterIds(world.peek()!, m.world);
      sameGame = true;
      world.value = m.world;
      return;
    case "view": {
      const progress = orientation.peek() ?? initialProgress(m.view.difficulty);
      batch(() => {
        view.value = m.view;
        speed.value = m.view.speed;
        orientation.value = advance(progress, m.view.orientation, m.view.difficulty);
      });
      return;
    }
    case "actionResult": {
      const { type: _t, reqId, ...result } = m;
      settle(reqId, result);
      return;
    }
    case "queryResult":
      settle(m.reqId, m.result);
      return;
    case "snapshot":
      snapshot.value = m.save;
      for (const p of snapshotWaiters.splice(0)) p.resolve(m.save);
      return;
    case "error":
      fail(m.message);
      return;
  }
}

/** Connects the store to a worker; replaces any previous one and fails its pending requests. */
export function connect(w: WorkerLike): void {
  if (worker) fail("Simulation error: worker replaced");
  worker = w;
  w.onmessage = (ev) => onWorkerMessage(ev.data);
  w.onerror = (ev) => fail(`Simulation error: ${ev.message}`);
}

export function send(m: ToWorker): void {
  if (!worker) throw new Error("no worker connected");
  worker.postMessage(m);
}

function request<T>(build: (reqId: number) => ToWorker): Promise<T> {
  const reqId = nextReqId++;
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  pending.set(reqId, { resolve: resolve as (v: unknown) => void, reject });
  send(build(reqId));
  return promise;
}

export function newGame(seed: string, difficulty: Difficulty): void {
  pendingUi = null;
  restoreUi(undefined);
  send({ type: "new", seed, difficulty });
}
/** Loads `save`; the client state saved with it replaces the current one once the worker has accepted the save. */
export function loadGame(save: string, ui?: SaveUi): void {
  pendingUi = ui ?? {};
  send({ type: "load", save });
}
export const setSpeed = (s: Speed) => send({ type: "speed", speed: s });
export const requestSnapshot = () => send({ type: "snapshot" });
export const act = (action: Action) => request<ActionResult>((reqId) => ({ type: "action", action, reqId }));

/** Resolves null when no game is running or the router is not the player's. */
export function query<Q extends Query>(q: Q): Promise<QueryResults[Q["kind"]] | null> {
  return request((reqId) => ({ type: "query", query: q, reqId }));
}

/** Writes every snapshot to the autosave slot; returns the unsubscribe. Write failures go to `workerError`. */
export function startAutosave(store: SaveStore): () => void {
  return effect(() => {
    const save = snapshot.value;
    if (save === null) return;
    autosave(store, save, uiState()).catch((err: unknown) => {
      workerError.value = { id: (workerError.peek()?.id ?? 0) + 1, text: `Autosave failed: ${err instanceof Error ? err.message : String(err)}` };
    });
  });
}

/** Asks the worker for a snapshot and resolves with it. */
export function freshSnapshot(): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  snapshotWaiters.push({ resolve: resolve as (v: unknown) => void, reject });
  requestSnapshot();
  return promise;
}

/** Writes the current game and client state to slot `id`. */
export async function saveToSlot(store: SaveStore, id: string, name: string): Promise<void> {
  const save = await freshSnapshot();
  await store.put({ meta: metaOf(id, name, save), save, ui: uiState() });
}
