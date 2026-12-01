import { describe, expect, test } from "bun:test";
import { createGame, serialize } from "@bgp-tycoon/engine";
import type { FromWorker, ToWorker } from "./protocol.ts";
import { AUTOSAVE_ID, memoryStore } from "./save/idb.ts";
import { act, connect, query, snapshot, startAutosave, workerError, type WorkerLike } from "./store.ts";
import { createHandler } from "./worker/handler.ts";

/** A worker running the real handler in-process. */
function fakeWorker(): WorkerLike & { sent: ToWorker[] } {
  const w: WorkerLike & { sent: ToWorker[] } = {
    sent: [],
    onmessage: null,
    postMessage(m) {
      w.sent.push(m);
      handler.onMessage(m);
    },
  };
  const handler = createHandler((m: FromWorker) => w.onmessage?.({ data: m } as MessageEvent<FromWorker>));
  return w;
}

describe("v2 store", () => {
  test("act and query resolve with the worker's answers; snapshots autosave", async () => {
    const w = fakeWorker();
    connect(w);
    const saves = memoryStore();
    const stop = startAutosave(saves);
    w.postMessage({ type: "new", seed: "v2-store", difficulty: "easy" });
    expect(snapshot.value).toContain('"seed":"v2-store"');

    expect(await act({ type: "declineOffer", offer: 999 })).toMatchObject({ ok: false, diagnostics: [] });
    expect(await query({ kind: "config", router: -1 })).toBeNull();
    expect(typeof (await query({ kind: "terminal", router: 0, command: "show protocols" }))).toBe("string");
    expect(w.sent.map((m) => m.type)).toEqual(["new", "action", "query", "query"]);

    await Promise.resolve();
    const list = await saves.list();
    expect(list.map((m) => m.id)).toEqual([AUTOSAVE_ID]);
    stop();
  });

  test("a worker error fails pending requests", async () => {
    const w: WorkerLike = { onmessage: null, postMessage() {} };
    connect(w);
    const p = act({ type: "declineOffer", offer: 1 });
    w.onmessage!({ data: { type: "error", message: "boom" } } as MessageEvent<FromWorker>);
    await expect(p).rejects.toThrow("Simulation error: boom");
    expect(workerError.value!.text).toBe("Simulation error: boom");
  });
});
