import { describe, expect, test } from "bun:test";
import { createGame, serialize } from "@bgp-tycoon/engine";
import type { FromWorker, ToWorker } from "./protocol.ts";
import { AUTOSAVE_ID, memoryStore } from "./save/idb.ts";
import { act, connect, draftBases, drafts, followEngineDraft, freshSnapshot, loadGame, newGame, query, selectedRouter, setDraft, snapshot, startAutosave, workerError, world, type WorkerLike } from "./store.ts";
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
    w.onmessage!({ data: { type: "error", message: "Simulation error: boom" } } as MessageEvent<FromWorker>);
    await expect(p).rejects.toThrow("Simulation error: boom");
    expect(workerError.value!.text).toBe("Simulation error: boom");
  });

  test("a loaded save's client state applies once the worker accepts it, and not when the load fails", async () => {
    const w = fakeWorker();
    connect(w);
    newGame("pending-ui", "normal");
    const save = await freshSnapshot();
    setDraft(0, "# current");
    w.postMessage = (m) => void w.sent.push(m); // hold the worker's answer
    loadGame(save, { drafts: { 0: "# saved" } });
    expect(drafts.value).toEqual({ 0: "# current" });
    connect(fakeWorker());
    loadGame("{", { drafts: { 0: "# broken" } });
    expect(workerError.value!.text).toStartWith("Save could not be loaded: ");
    expect(drafts.value).toEqual({ 0: "# current" });
    loadGame(save, { drafts: { 0: "# saved" } });
    expect(drafts.value).toEqual({ 0: "# saved" });
  });

  test("client drafts follow the engine draft: appended snippets join an edited draft", () => {
    connect(fakeWorker());
    newGame("follow", "normal");
    followEngineDraft(1, "base\n");
    expect(drafts.value[1]).toBe("base\n");
    setDraft(1, "base\nmine\n");
    followEngineDraft(1, "base\n# snippet\n");
    expect(drafts.value[1]).toBe("base\nmine\n# snippet\n");
    // Rewritten under an edited draft: the player's text stays.
    followEngineDraft(1, "other\n");
    expect(drafts.value[1]).toBe("base\nmine\n# snippet\n");
    expect(draftBases.value[1]).toBe("other\n");
    // An untouched draft takes the engine text as it is.
    setDraft(1, "other\n");
    followEngineDraft(1, "rewritten\n");
    expect(drafts.value[1]).toBe("rewritten\n");
  });

  test("selling a router moves client drafts and the selection to the shifted router ids", async () => {
    const w = fakeWorker();
    connect(w);
    newGame("remap", "normal");
    const home = world.value!.routers.find((r) => r.asn === world.value!.playerAsn)!;
    expect(await act({ type: "buyRouter", datacenter: home.datacenter, model: "small" })).toEqual({ ok: true });
    expect(await act({ type: "buyRouter", datacenter: home.datacenter, model: "small" })).toEqual({ ok: true });
    const mine = () => world.value!.routers.filter((r) => r.asn === world.value!.playerAsn);
    const [a, b] = mine().filter((r) => r.id !== home.id).sort((x, y) => x.id - y.id);
    setDraft(b!.id, "# b");
    selectedRouter.value = b!.id;
    expect(await act({ type: "sellRouter", router: a!.id })).toEqual({ ok: true });
    const moved = world.value!.routers.find((r) => r.hostname === b!.hostname)!;
    expect(moved.id).toBe(b!.id - 1);
    expect(drafts.value).toEqual({ [moved.id]: "# b" });
    expect(selectedRouter.value).toBe(moved.id);
  });
});
