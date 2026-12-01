import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { SIM_VERSION, stateHash } from "@bgp-tycoon/sim";
import { SNAPSHOT_EVERY, type FromWorker, type ToWorker } from "./protocol.ts";
import { clearSave, createSaver, readSave, SAVE_KEY, writeSave, type PageTarget, type SaveData } from "./save.ts";
import { connect, snapshot, type WorkerLike } from "./store.ts";
import { createHandler, type Handler } from "./worker/handler.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());
beforeEach(() => {
  localStorage.clear();
  snapshot.value = null;
});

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

/** A stand-in for `document` whose visibility the test controls. */
function page(): PageTarget & { visibilityState: DocumentVisibilityState } {
  return Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
}

test("round trip through localStorage", () => {
  const { h } = inProcess();
  h.onMessage({ type: "new", seed: "save-rt" });
  run(h, SNAPSHOT_EVERY);
  const saver = createSaver({ getUi: () => ({ tutorial: [1, 2] }), restoreUi: () => {} });
  expect(saver.save()).toBe(true);
  const { save, discarded } = readSave();
  expect(discarded).toBe(false);
  expect(save!.version).toBe(SIM_VERSION);
  expect(save!.seed).toBe("save-rt");
  expect(save!.ui).toEqual({ tutorial: [1, 2] });
  expect(stateHash(save!.state)).toBe(stateHash(h.engine!.state));
  clearSave();
  expect(readSave()).toEqual({ save: null, discarded: false });
});

test("save() without a snapshot writes nothing", () => {
  expect(createSaver({ getUi: () => null, restoreUi: () => {} }).save()).toBe(false);
  expect(localStorage.getItem(SAVE_KEY)).toBeNull();
});

test("a save from another version is discarded", () => {
  writeSave({ version: `${SIM_VERSION}-next`, seed: "x", state: {}, log: [], ui: null } as unknown as SaveData);
  expect(readSave()).toEqual({ save: null, discarded: true });
  expect(localStorage.getItem(SAVE_KEY)).toBeNull();
  localStorage.setItem(SAVE_KEY, "{not json");
  expect(readSave().discarded).toBe(true);
});

test("Continue restores UI and resumes to the same hash as an uninterrupted run", () => {
  const a = inProcess();
  a.h.onMessage({ type: "new", seed: "save-continue" });
  run(a.h, SNAPSHOT_EVERY);
  createSaver({ getUi: () => "ui-snap", restoreUi: () => {} }).save();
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

test("each snapshot is saved: a paused action survives without any unload event", () => {
  const { h } = inProcess();
  h.onMessage({ type: "new", seed: "save-paused" });
  const stop = createSaver({ getUi: () => null, restoreUi: () => {} }).start(new EventTarget(), page());
  expect(readSave().save!.log).toEqual([]);
  h.onMessage({ type: "action", reqId: 1, action: { type: "setPrice", pricePerMbps: 300 } });
  expect(h.speed).toBe(0);
  expect(readSave().save!.log).toEqual([{ tick: 0, action: { type: "setPrice", pricePerMbps: 300 } }]);
  run(h, SNAPSHOT_EVERY);
  expect(readSave().save!.state.tick).toBe(SNAPSHOT_EVERY);
  stop();
  h.onMessage({ type: "action", reqId: 2, action: { type: "setPrice", pricePerMbps: 400 } });
  expect(readSave().save!.log).toHaveLength(1);
});

test("pagehide, beforeunload and visibilitychange to hidden save synchronously with the current UI", () => {
  const { h } = inProcess();
  h.onMessage({ type: "new", seed: "save-leave" });
  let ui = "first";
  const win = new EventTarget();
  const doc = page();
  const stop = createSaver({ getUi: () => ui, restoreUi: () => {} }).start(win, doc);
  for (const fire of [
    () => win.dispatchEvent(new Event("pagehide")),
    () => win.dispatchEvent(new Event("beforeunload")),
    () => {
      doc.visibilityState = "hidden";
      doc.dispatchEvent(new Event("visibilitychange"));
    },
  ]) {
    ui = `ui-${Math.random()}`;
    fire();
    expect(readSave().save!.ui).toBe(ui);
  }
  // Becoming visible again does not save.
  ui = "visible";
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(readSave().save!.ui).not.toBe("visible");
  stop();
  localStorage.clear();
  win.dispatchEvent(new Event("pagehide"));
  expect(localStorage.getItem(SAVE_KEY)).toBeNull();
});
