import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Engine } from "@bgp-tycoon/engine";
import type { FromWorker, ToWorker } from "../protocol.ts";
import type { WorkerLike } from "../store.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

// After the DOM is registered: preact and the components touch `document` on import.
const { render } = await import("preact");
const { act } = await import("preact/test-utils");
const { money } = await import("../format.ts");
const { AUTOSAVE_ID, autosave, exportSave, memoryStore, metaOf } = await import("../save/idb.ts");
const store = await import("../store.ts");
const { createHandler } = await import("../worker/handler.ts");
const { Start } = await import("./Start.tsx");
const { SaveGame } = await import("./modals/SaveGame.tsx");
const { Log } = await import("./bottom/Log.tsx");
const { Bills } = await import("./bottom/Bills.tsx");
const { Score } = await import("./bottom/Score.tsx");
const { modal } = await import("./uiState.ts");

let sent: ToWorker[];
let engine: () => Engine | null;
let root: HTMLElement;

beforeEach(() => {
  sent = [];
  const w: WorkerLike = {
    onmessage: null,
    postMessage(m) {
      sent.push(m);
      handler.onMessage(m);
    },
  };
  const handler = createHandler((m: FromWorker) => w.onmessage?.({ data: m } as MessageEvent<FromWorker>));
  engine = () => handler.engine;
  store.connect(w);
  store.saves.value = memoryStore();
  store.world.value = null;
  store.view.value = null;
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  render(null, root);
  root.remove();
  modal.value = null;
});

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => void (await Promise.resolve()));
}

async function mount(node: preact.ComponentChild): Promise<void> {
  await act(() => render(node, root));
  await settle();
}

function button(label: string, scope: ParentNode = root): HTMLButtonElement {
  const b = [...scope.querySelectorAll("button")].find((x) => x.textContent?.trim() === label);
  if (!b) throw new Error(`no button ${label}`);
  return b;
}

async function click(label: string, scope: ParentNode = root): Promise<void> {
  await act(() => button(label, scope).click());
  await settle();
}

const row = (id: string) => root.querySelector(`tr[data-slot="${id}"]`)!;

describe("start screen", () => {
  test("new game with seed and difficulty; each difficulty has a description", async () => {
    await mount(<Start />);
    const labels = [...root.querySelectorAll(".difficulty")].map((l) => l.textContent ?? "");
    expect(labels).toHaveLength(3);
    expect(labels[0]).toStartWith(" Easy");
    for (const l of labels) expect(l.length).toBeGreaterThan(30);
    const seed = root.querySelector<HTMLInputElement>('input[name="seed"]')!;
    seed.value = "my-seed";
    await act(() => void seed.dispatchEvent(new Event("input", { bubbles: true })));
    await act(() => root.querySelector<HTMLInputElement>('input[value="hard"]')!.click());
    await click("Start");
    expect(sent.at(-1)).toEqual({ type: "new", seed: "my-seed", difficulty: "hard" });
  });

  test("lists the autosave and three slots with day, cash, score and difficulty", async () => {
    store.newGame("slots", "normal");
    const save = await store.freshSnapshot();
    const s = store.saves.value!;
    await autosave(s, save);
    await s.put({ meta: metaOf("slot2", "Slot 2", save), save });
    await mount(<Start />);
    expect([...root.querySelectorAll("tr[data-slot]")].map((r) => r.getAttribute("data-slot"))).toEqual([AUTOSAVE_ID, "slot1", "slot2", "slot3"]);
    const text = row("slot2").textContent ?? "";
    expect(text).toContain("Day 0");
    expect(text).toContain(money(25_000_000));
    expect(text).toContain("Score 1000");
    expect(text).toContain("Normal");
    expect(row("slot1").textContent).toContain("Empty");
    expect(() => button("Continue", row("slot1"))).toThrow();
  });

  test("Continue loads the save with its client state", async () => {
    store.newGame("continue", "normal");
    const save = await store.freshSnapshot();
    await store.saves.value!.put({ meta: metaOf("slot1", "Slot 1", save), save, ui: { drafts: { 3: "# mine" } } });
    store.drafts.value = {};
    await mount(<Start />);
    await click("Continue", row("slot1"));
    expect(sent.at(-1)).toEqual({ type: "load", save });
    expect(store.drafts.value).toEqual({ 3: "# mine" });
  });

  test("Delete asks first", async () => {
    store.newGame("delete", "easy");
    const save = await store.freshSnapshot();
    await store.saves.value!.put({ meta: metaOf("slot3", "Slot 3", save), save });
    await mount(<Start />);
    await click("Delete", row("slot3"));
    await click("Keep", row("slot3"));
    expect(await store.saves.value!.get("slot3")).not.toBeNull();
    await click("Delete", row("slot3"));
    await click("Really delete", row("slot3"));
    expect(await store.saves.value!.get("slot3")).toBeNull();
    expect(row("slot3").textContent).toContain("Empty");
  });

  test("Import writes an exported file into the slot; a bad file shows an error", async () => {
    store.newGame("import", "hard");
    const save = await store.freshSnapshot();
    const text = exportSave({ meta: metaOf("x", "Mine", save), save, ui: { drafts: { 1: "x" } } });
    await mount(<Start />);
    const input = row("slot2").querySelector<HTMLInputElement>('input[type="file"]')!;
    const choose = async (content: string) => {
      Object.defineProperty(input, "files", { configurable: true, value: [new File([content], "save.json")] });
      await act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
      await settle();
    };
    await choose(text);
    const rec = (await store.saves.value!.get("slot2"))!;
    expect(rec.save).toBe(save);
    expect(rec.meta.name).toBe("Slot 2");
    expect(rec.ui).toEqual({ drafts: { 1: "x" } });
    expect(row("slot2").textContent).toContain("Hard");
    await choose("{}");
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("Import failed");
  });

  test("Export downloads the slot as JSON", async () => {
    store.newGame("export", "easy");
    const save = await store.freshSnapshot();
    await store.saves.value!.put({ meta: metaOf("slot1", "Slot 1", save), save });
    const blobs: Blob[] = [];
    const orig = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = (b: Blob) => (blobs.push(b), "blob:test");
    URL.revokeObjectURL = () => {};
    try {
      await mount(<Start />);
      await click("Export", row("slot1"));
    } finally {
      URL.createObjectURL = orig.create;
      URL.revokeObjectURL = orig.revoke;
    }
    expect(blobs).toHaveLength(1);
    expect(JSON.parse(await blobs[0]!.text()).format).toBe("bgp-tycoon-save");
  });
});

describe("save game modal", () => {
  test("saves the current game and drafts to a slot", async () => {
    store.newGame("save-modal", "normal");
    store.drafts.value = { 7: "# draft" };
    modal.value = "save";
    await mount(<SaveGame />);
    const slot2 = [...root.querySelectorAll(".slots tr")][1]!;
    await click("Save here", slot2);
    const rec = (await store.saves.value!.get("slot2"))!;
    expect(rec.meta).toMatchObject({ id: "slot2", name: "Slot 2", seed: "save-modal", difficulty: "normal", day: 0 });
    expect(rec.ui).toEqual({ drafts: { 7: "# draft" }, bases: {}, orientation: { done: [], flags: [], hidden: false } });
    expect(root.textContent).toContain("Saved to Slot 2.");
    expect(button("Overwrite", slot2)).toBeTruthy();
  });
});

describe("log, bills, score", () => {
  test("log is newest first; Why? opens the explanation", async () => {
    store.newGame("log", "normal");
    const s = engine()!.state;
    s.log.push({ day: 1, kind: "info", text: "first" }, { day: 2, kind: "alert", text: "Peer down", explain: "Its session went Idle because ..." });
    store.send({ type: "speed", speed: 0 });
    await mount(<Log />);
    const items = [...root.querySelectorAll(".log > li")];
    expect(items[0]!.textContent).toContain("Peer down");
    expect(items[0]!.className).toBe("alert");
    expect(root.querySelector(".explain")).toBeNull();
    await click("Why?");
    expect(root.querySelector(".explain")?.textContent).toBe("Its session went Idle because ...");
    expect(items.find((i) => i.textContent?.includes("first"))?.querySelector("button")).toBeNull();
  });

  test("bills itemise the month and chart profit per month", async () => {
    store.newGame("bills", "normal");
    const s = engine()!.state;
    s.ledger.push({ day: 3, category: "customer", text: "Customer AS64512", cents: 123_400 });
    store.send({ type: "speed", speed: 0 });
    await mount(<Bills />);
    expect(root.querySelector("h3")?.textContent).toBe("Month 1 so far");
    const rows = [...root.querySelectorAll(".ledger tbody tr")];
    expect(rows.length).toBe(s.ledger.filter((l) => l.day <= 30).length);
    expect(root.textContent).toContain("Customer AS64512");
    expect(root.querySelector(".ledger tfoot")?.textContent).toContain(money(123_400));
    expect(root.querySelectorAll(".profit-chart .month")).toHaveLength(1);
    expect(root.querySelector(".profit-chart .month")?.getAttribute("title")).toContain("Month 1 (so far)");
  });

  test("score shows five weighted components and the daily trend", async () => {
    store.newGame("score", "easy");
    await mount(<Score />);
    expect(root.textContent).toContain("The components start after the first day.");
    const s = engine()!.state;
    for (let d = 0; d < 3; d++) s.scoreHistory.push({ day: d, availability: 1000, latency: 900, stability: 600, security: 300, financial: 1000, total: 800 });
    await act(() => store.send({ type: "speed", speed: 0 }));
    await settle();
    const rows = [...root.querySelectorAll(".score-table tr")].map((r) => r.firstElementChild?.textContent);
    expect(rows).toEqual(["Availability", "Latency", "Stability", "Security", "Financial", "Today"]);
    expect(root.textContent).toContain("×0.3");
    expect(root.querySelectorAll(".score-table .fill.hot")).toHaveLength(1);
    expect(root.querySelectorAll(".trend .bar-v")).toHaveLength(3);
  });
});
