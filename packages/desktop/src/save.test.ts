import { expect, test } from "bun:test";
import { createClient, serve, type Port } from "./rpc.ts";
import { loadSlot, MemorySaveStore, saveSlot } from "./save.ts";
import { createStubGame } from "./stub-game.ts";
import { initialWm, wmReducer } from "./wm/state.ts";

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
  const ch = new MessageChannel();
  serve(ch.port1 as unknown as Port, createStubGame());
  const client = createClient(ch.port2 as unknown as Port);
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
  ch.port1.close();
  ch.port2.close();
});
