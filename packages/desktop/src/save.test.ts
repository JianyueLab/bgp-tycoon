import { expect, test } from "bun:test";
import { createGame } from "@bgp-tycoon/game";
import { createClient, serve, type Port } from "./rpc.ts";
import { AUTOSAVE, boot, loadSlot, MemorySaveStore, saveSlot } from "./save.ts";
import { initialWm, wmReducer } from "./wm/state.ts";

function harness() {
  const ch = new MessageChannel();
  serve(ch.port1 as unknown as Port, createGame());
  const client = createClient(ch.port2 as unknown as Port);
  return { client, close: () => (ch.port1.close(), ch.port2.close()) };
}

const settings = { scale: 1, fontSize: 14 };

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
  await saveSlot(client, store, "one", wm, { scale: 1.5, fontSize: 18 }, 123);
  expect(await store.list()).toEqual([{ slot: "one", savedAt: 123, day: 2 }]);
  await client.endDay();
  const restored = await loadSlot(client, store, "one");
  expect((await client.view()).day).toBe(2);
  expect(restored).toEqual({ layout: wm, settings: { scale: 1.5, fontSize: 18 } });
  await expect(loadSlot(client, store, "missing")).rejects.toThrow("no save");
  close();
});

test("boot: a new game without an autosave, the autosave and its layout when there is one", async () => {
  const store = new MemorySaveStore();
  const first = harness();
  expect(await boot(first.client, store, 9)).toBeNull();
  expect((await first.client.view()).day).toBe(1);
  await first.client.endDay();
  const wm = wmReducer(initialWm, { type: "open", app: "mail", title: "Mail" });
  await saveSlot(first.client, store, AUTOSAVE, wm, settings);
  first.close();

  const second = harness();
  expect(await boot(second.client, store, 10)).toEqual(wm);
  expect((await second.client.view()).day).toBe(2);
  second.close();
});

test("boot: an autosave that no longer loads starts a new game", async () => {
  const store = new MemorySaveStore();
  await store.put({ slot: AUTOSAVE, savedAt: 1, day: 4, data: "{not a save", layout: "{}", settings });
  const { client, close } = harness();
  const original = console.error;
  console.error = () => {};
  expect(await boot(client, store, 3)).toBeNull();
  console.error = original;
  expect((await client.view()).day).toBe(1);
  close();
});
