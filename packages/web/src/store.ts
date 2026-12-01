import { signal } from "@preact/signals";
import type { Action, ActionLogEntry, GameState, LogEntry, World } from "@bgp-tycoon/sim";
import type { FromWorker, Query, Speed, ToWorker, View } from "./protocol.ts";

export type Selection = { kind: "city"; id: number };

export const world = signal<World | null>(null);
export const view = signal<View | null>(null);
/** Mirrors the worker's speed from the latest view. */
export const speed = signal<Speed>(0);
export const selection = signal<Selection | null>(null);
/** The latest auto-pause reason; Plan 4 shows its explanation. */
export const pauseReason = signal<LogEntry | null>(null);
/** The worker's latest copy of the game, written to localStorage by the saver. */
export const snapshot = signal<{ state: GameState; log: ActionLogEntry[] } | null>(null);
/** The latest worker failure; the app shows it as a toast. `id` makes a repeated message a new value. */
export const workerError = signal<{ id: number; text: string } | null>(null);
/** UTC date of the daily challenge being played, or null for free play. Saved with the game. */
export const dailyDate = signal<string | null>(null);

/** The subset of `Worker` the client needs, so tests can pass a fake. */
export interface WorkerLike {
  postMessage(m: ToWorker): void;
  onmessage: ((ev: MessageEvent<FromWorker>) => void) | null;
  onerror?: ((ev: ErrorEvent) => void) | null;
}

interface Pending {
  resolve(v: unknown): void;
  reject(e: Error): void;
}

let worker: WorkerLike | null = null;
let nextReqId = 1;
const pending = new Map<number, Pending>();

function settle(reqId: number, fn: (p: Pending) => void): void {
  const p = pending.get(reqId);
  if (!p) return;
  pending.delete(reqId);
  fn(p);
}

/** The worker failed: nothing pending will be answered, and the game is paused. */
function fail(message: string): void {
  // Same text for the rejections and the toast, so a failed action's own toast says the same thing.
  const text = `Simulation error: ${message}`;
  const all = [...pending.values()];
  pending.clear();
  for (const p of all) p.reject(new Error(text));
  speed.value = 0;
  workerError.value = { id: (workerError.peek()?.id ?? 0) + 1, text };
}

function onMessage(m: FromWorker): void {
  switch (m.type) {
    case "world":
      world.value = m.world;
      return;
    case "view":
      view.value = m.view;
      speed.value = m.view.speed;
      return;
    case "pause":
      pauseReason.value = m.reason;
      return;
    case "snapshot":
      snapshot.value = { state: m.state, log: m.log };
      return;
    case "actionResult":
      settle(m.reqId, (p) => (m.ok ? p.resolve(undefined) : p.reject(new Error(m.error))));
      return;
    case "queryResult":
      settle(m.reqId, (p) => p.resolve(m.result));
      return;
    case "error":
      fail(m.message);
      return;
  }
}

/** Attach the client to a worker; drops requests pending on the previous one. */
export function connect(w: WorkerLike): void {
  worker = w;
  pending.clear();
  w.onmessage = (ev) => onMessage(ev.data);
  // An error that escaped the handler (or a worker that failed to load): pause in case it is still ticking.
  w.onerror = (ev) => {
    fail(ev.message || "The simulation stopped unexpectedly");
    try {
      w.postMessage({ type: "speed", speed: 0 });
    } catch {
      // A worker that cannot take messages is not ticking either.
    }
  };
}

export function send(m: ToWorker): void {
  if (!worker) throw new Error("store: no worker connected");
  worker.postMessage(m);
}

function call(make: (reqId: number) => ToWorker): Promise<unknown> {
  const reqId = nextReqId++;
  return new Promise((resolve, reject) => {
    pending.set(reqId, { resolve, reject });
    send(make(reqId));
  });
}

/** Run a query in the worker; resolves with its result. */
export function request(query: Query): Promise<unknown> {
  return call((reqId) => ({ type: "query", reqId, query }));
}

/** Apply a player action; rejects with the ActionError message when the sim refuses it. */
export async function act(action: Action): Promise<void> {
  await call((reqId) => ({ type: "action", reqId, action }));
}

export function setSpeed(s: Speed): void {
  send({ type: "speed", speed: s });
}

export function newGame(seed: string, daily: string | null = null): void {
  selection.value = null;
  pauseReason.value = null;
  snapshot.value = null;
  dailyDate.value = daily;
  send({ type: "new", seed });
  setSpeed(1);
}
