import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { SIM_VERSION, stateHash } from "@bgp-tycoon/sim";
import type { FromWorker, ToWorker } from "./protocol.ts";
import { clearSave, createSaver, readSave, SAVE_EVERY, SAVE_KEY, writeSave, type SaveData } from "./save.ts";
import { connect, view, type WorkerLike } from "./store.ts";
import { createHandler, type Handler } from "./worker/handler.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());
beforeEach(() => localStorage.clear());

/** A worker running the real handler synchronously. */
function inProcess(): { w: WorkerLike; h: Handler } {
  const w: WorkerLike = { onmessage: null, postMessage: (m: ToWorker) => h.onMessage(m) };
  const h = createHandler((m: FromWorker) => w.onmessage?.({ data: m } as MessageEvent<FromWorker>));
  connect(w);
  return { w, h };
}

function run(h: Handler, n: number): void {
  for (let i = 0; i < n && !h.engine!.state.ended; i++) {
    if (h.speed === 0) h.onMessage({ type: "speed", speed: 3 });
    h.tick();
  }
}

test("round trip through localStorage", async () => {
  const { h } = inProcess();
  h.onMessage({ type: "new", seed: "save-rt" });
  run(h, 5);
  const saver = createSaver({ getUi: () => ({ tutorial: [1, 2] }), restoreUi: () => {} });
  await saver.save();
  const { save, discarded } = readSave();
  expect(discarded).toBe(false);
  expect(save!.version).toBe(SIM_VERSION);
  expect(save!.seed).toBe("save-rt");
  expect(save!.ui).toEqual({ tutorial: [1, 2] });
  expect(stateHash(save!.state)).toBe(stateHash(h.engine!.state));
  clearSave();
  expect(readSave()).toEqual({ save: null, discarded: false });
});

test("a save from another version is discarded", () => {
  writeSave({ version: `${SIM_VERSION}-next`, seed: "x", state: {}, log: [], ui: null } as unknown as SaveData);
  expect(readSave()).toEqual({ save: null, discarded: true });
  expect(localStorage.getItem(SAVE_KEY)).toBeNull();
  localStorage.setItem(SAVE_KEY, "{not json");
  expect(readSave().discarded).toBe(true);
});

test("Continue restores UI and resumes to the same hash as an uninterrupted run", async () => {
  const a = inProcess();
  a.h.onMessage({ type: "new", seed: "save-continue" });
  run(a.h, 40);
  await createSaver({ getUi: () => "ui-snap", restoreUi: () => {} }).save();
  run(a.h, 100);

  const b = inProcess();
  let restored: unknown;
  const saver = createSaver({ getUi: () => null, restoreUi: (s) => (restored = s) });
  saver.continueGame(readSave().save!);
  expect(restored).toBe("ui-snap");
  expect(b.h.speed).toBe(0);
  run(b.h, 100);
  expect(b.h.engine!.state.tick).toBe(a.h.engine!.state.tick);
  expect(stateHash(b.h.engine!.state)).toBe(stateHash(a.h.engine!.state));
});

test("autosaves every SAVE_EVERY ticks and on beforeunload", async () => {
  const { h } = inProcess();
  h.onMessage({ type: "new", seed: "save-auto" });
  const saver = createSaver({ getUi: () => null, restoreUi: () => {} });
  const target = new EventTarget();
  const stop = saver.start(target);
  run(h, SAVE_EVERY - 1);
  await Promise.resolve();
  expect(localStorage.getItem(SAVE_KEY)).toBeNull();
  run(h, 1);
  await Promise.resolve();
  expect(readSave().save!.state.tick).toBe(view.value!.tick);
  localStorage.clear();
  target.dispatchEvent(new Event("beforeunload"));
  await Promise.resolve();
  expect(readSave().save).not.toBeNull();
  stop();
  localStorage.clear();
  run(h, SAVE_EVERY);
  target.dispatchEvent(new Event("beforeunload"));
  await Promise.resolve();
  expect(localStorage.getItem(SAVE_KEY)).toBeNull();
});
