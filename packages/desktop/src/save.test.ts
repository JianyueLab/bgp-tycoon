import { expect, test } from "bun:test";
import { createGame } from "@bgp-tycoon/game";
import { createClient, serve, type Port } from "./rpc.ts";
import { AUTOSAVE, boot, loadSlot, MemorySaveStore, openSaveStore, saveSlot, type SaveRecord } from "./save.ts";
import { initialWm, wmReducer } from "./wm/state.ts";

function harness() {
  const ch = new MessageChannel();
  serve(ch.port1 as unknown as Port, createGame());
  const client = createClient(ch.port2 as unknown as Port);
  return { client, close: () => (ch.port1.close(), ch.port2.close()) };
}

const settings = { scale: 1, fontSize: 14, tourDone: false, confirmEndDay: true };

test("memory save store: put/get/list/delete", async () => {
  const s = new MemorySaveStore();
  await s.put({ slot: "b", savedAt: 2, day: 3, data: "{}", layout: "{}", settings });
  await s.put({ slot: "a", savedAt: 1, day: 1, data: "x", layout: "y", settings });
  expect(await s.list()).toEqual([{ slot: "a", savedAt: 1, day: 1 }, { slot: "b", savedAt: 2, day: 3 }]);
  expect((await s.get("a"))?.data).toBe("x");
  await s.delete("a");
  expect(await s.get("a")).toBeNull();
  expect((await s.list()).map((m) => m.slot)).toEqual(["b"]);
});

test("save and load a slot: game, layout and settings", async () => {
  const { client, close } = harness();
  const store = new MemorySaveStore();
  const wm = wmReducer(initialWm, { type: "open", app: "settings", title: "Settings" });
  await client.newGame(1);
  await client.endDay();
  await saveSlot(client, store, "one", wm, { scale: 1.5, fontSize: 18, tourDone: true, confirmEndDay: true }, 123);
  expect(await store.list()).toEqual([{ slot: "one", savedAt: 123, day: 2 }]);
  await client.endDay();
  const restored = await loadSlot(client, store, "one");
  expect((await client.view()).day).toBe(2);
  expect(restored).toEqual({ layout: wm, settings: { scale: 1.5, fontSize: 18, tourDone: true, confirmEndDay: true } });
  await expect(loadSlot(client, store, "missing")).rejects.toThrow("no save");
  close();
});

test("a damaged slot is refused before the game is touched", async () => {
  const { client, close } = harness();
  const store = new MemorySaveStore();
  await client.newGame(1);
  await client.endDay();
  const damaged = [{ data: 7 }, { layout: null }, { settings: "big" }].map((d, i) => ({ slot: `bad${i}`, savedAt: 1, day: 1, data: "{}", layout: "{}", settings, ...d }));
  for (const r of damaged) await store.put(r as unknown as SaveRecord);
  for (const r of damaged) await expect(loadSlot(client, store, r.slot)).rejects.toThrow(`save in slot ${r.slot} is damaged`);
  expect((await client.view()).day).toBe(2);
  close();
});

test("boot: a new game without an autosave, the autosave and its layout when there is one", async () => {
  const store = new MemorySaveStore();
  const first = harness();
  expect(await boot(first.client, store, 9)).toEqual({ layout: null, notice: null });
  expect((await first.client.view()).day).toBe(1);
  await first.client.endDay();
  const wm = wmReducer(initialWm, { type: "open", app: "mail", title: "Mail" });
  await saveSlot(first.client, store, AUTOSAVE, wm, settings);
  first.close();

  const second = harness();
  expect(await boot(second.client, store, 10)).toEqual({ layout: wm, notice: null });
  expect((await second.client.view()).day).toBe(2);
  second.close();
});

test("boot: an autosave that no longer loads is kept under another slot, reported, and a new game starts", async () => {
  const store = new MemorySaveStore();
  const broken = { slot: AUTOSAVE, savedAt: 1, day: 4, data: "{not a save", layout: "{}", settings };
  await store.put(broken);
  const { client, close } = harness();
  const original = console.error;
  console.error = () => {};
  const res = await boot(client, store, 3, 1234);
  console.error = original;
  expect(res.layout).toBeNull();
  expect(res.notice).toEqual({ key: "notice.autosaveKept", params: { reason: "not a bgp-tycoon save", slot: "autosave-broken-1234" } });
  expect(await store.get("autosave-broken-1234")).toEqual({ ...broken, slot: "autosave-broken-1234" });
  expect((await client.view()).day).toBe(1);
  close();
});

test("without IndexedDB saves fall back to memory", async () => {
  const { store, persistent } = openSaveStore(undefined);
  expect(persistent).toBe(false);
  expect(store).toBeInstanceOf(MemorySaveStore);
  await store.put({ slot: "a", savedAt: 1, day: 1, data: "x", layout: "y", settings });
  expect((await store.get("a"))?.data).toBe("x");
});
