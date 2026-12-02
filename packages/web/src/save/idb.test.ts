import { describe, expect, test } from "bun:test";
import { createGame, serialize } from "@bgp-tycoon/engine";
import { AUTOSAVE_ID, autosave, exportSave, importSave, memoryStore, metaOf, SLOTS } from "./idb.ts";

const save = serialize(createGame("v2-saves", "normal"));

describe("SaveStore (memory)", () => {
  test("put, list newest first, get, delete", async () => {
    const store = memoryStore();
    expect(await store.list()).toEqual([]);
    await store.put({ meta: metaOf("a", "First", save, 100), save });
    await store.put({ meta: metaOf("b", "Second", save, 200), save });
    const list = await store.list();
    expect(list.map((m) => m.id)).toEqual(["b", "a"]);
    expect(list[0]).toEqual({ id: "b", name: "Second", seed: "v2-saves", difficulty: "normal", day: 0, cash: 25_000_000, score: 1000, savedAt: 200 });
    expect((await store.get("a"))!.save).toBe(save);
    expect(await store.get("missing")).toBeNull();
    await store.delete("a");
    expect((await store.list()).map((m) => m.id)).toEqual(["b"]);
  });

  test("autosave writes and replaces one slot", async () => {
    const store = memoryStore();
    await autosave(store, save);
    await autosave(store, save);
    const list = await store.list();
    expect(list).toHaveLength(1);
    expect(list[0]!.id).toBe(AUTOSAVE_ID);
    expect(list[0]!.name).toBe("Autosave");
  });

  test("three manual slots besides the autosave", () => {
    expect(SLOTS.map((s) => s.id)).toEqual(["slot1", "slot2", "slot3"]);
    expect(SLOTS.map((s) => s.id)).not.toContain(AUTOSAVE_ID);
  });
});

describe("export / import", () => {
  test("round trip keeps the save byte-identical", () => {
    const text = exportSave({ meta: metaOf("x", "My net", save), save });
    expect(JSON.parse(text).format).toBe("bgp-tycoon-save");
    const r = importSave(text, "y");
    expect(r.save).toBe(save);
    expect(r.meta.id).toBe("y");
    expect(r.meta.name).toBe("My net");
  });

  test("import keeps only integer-keyed string drafts and bases", () => {
    const file = JSON.parse(exportSave({ meta: metaOf("x", "My net", save), save }));
    file.ui = { drafts: { 0: "ok", "1.5": "x", "-1": "x", a: "x", 2: 5, "03": "x" }, bases: ["nope"], evil: { x: 1 } };
    expect(importSave(JSON.stringify(file), "y").ui).toEqual({ drafts: { 0: "ok" } });
    file.ui = { drafts: "nope" };
    expect(importSave(JSON.stringify(file), "y").ui).toBeUndefined();
    file.ui = 7;
    expect(importSave(JSON.stringify(file), "y").ui).toBeUndefined();
  });

  test("import rebuilds orientation progress: valid step indexes and string flags only", () => {
    const file = JSON.parse(exportSave({ meta: metaOf("x", "My net", save), save }));
    file.ui = { orientation: { done: [0, 1, 1, 9, -1, 2.5, "3"], flags: ["select", 4, null, "select"], hidden: "yes", evil: 1 } };
    expect(importSave(JSON.stringify(file), "y").ui).toEqual({ orientation: { done: [0, 1], flags: ["select"], hidden: false } });
    file.ui = { orientation: { done: [8], flags: [], hidden: true } };
    expect(importSave(JSON.stringify(file), "y").ui).toEqual({ orientation: { done: [8], flags: [], hidden: true } });
    file.ui = { orientation: [1, 2] };
    expect(importSave(JSON.stringify(file), "y").ui).toBeUndefined();
  });

  test("rejects foreign or broken files", () => {
    expect(() => importSave("{}", "y")).toThrow(/not a bgp-tycoon save/);
    expect(() => importSave("nope", "y")).toThrow();
    const bad = JSON.stringify({ format: "bgp-tycoon-save", version: 1, name: "x", state: { version: 99 } });
    expect(() => importSave(bad, "y")).toThrow(/version/);
  });
});
