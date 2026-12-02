import { expect, test } from "bun:test";
import { MemorySaveStore } from "./save.ts";

test("memory save store: put/get/list/delete", async () => {
  const s = new MemorySaveStore();
  await s.put({ slot: "b", savedAt: 2, day: 3, data: "{}", layout: "{}" });
  await s.put({ slot: "a", savedAt: 1, day: 1, data: "x", layout: "y" });
  expect(await s.list()).toEqual([{ slot: "a", savedAt: 1, day: 1 }, { slot: "b", savedAt: 2, day: 3 }]);
  expect((await s.get("a"))?.data).toBe("x");
  await s.delete("a");
  expect(await s.get("a")).toBeNull();
  expect((await s.list()).map((m) => m.slot)).toEqual(["b"]);
});
