/** @jsxImportSource preact */
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Action } from "@bgp-tycoon/sim";
import type { ToWorker } from "../protocol.ts";
import type { WorkerLike } from "../store.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

// Imported after registration so preact sees the DOM.
const { render } = await import("preact");
const store = await import("../store.ts");
const { CityPanel } = await import("./CityPanel.tsx");
const { Peers } = await import("./panels/Peers.tsx");
const { Customers } = await import("./panels/Customers.tsx");
const { toast } = await import("./Toast.tsx");
const { newGame, playedGame } = await import("./model/fixture.ts");
const { cityModel } = await import("./model/city.ts");

let sent: ToWorker[];
let refuse: string | null;
let root: HTMLElement;

beforeEach(() => {
  sent = [];
  refuse = null;
  const fake: WorkerLike = {
    onmessage: null,
    postMessage(m) {
      sent.push(m);
      if (m.type === "action")
        queueMicrotask(() =>
          fake.onmessage?.({
            data: refuse ? { type: "actionResult", reqId: m.reqId, ok: false, error: refuse } : { type: "actionResult", reqId: m.reqId, ok: true },
          } as MessageEvent),
        );
    },
  };
  store.connect(fake);
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  render(null, root);
  root.remove();
  store.selection.value = null;
  toast.value = null;
});

const actions = (): Action[] => sent.flatMap((m) => (m.type === "action" ? [m.action] : []));
const flush = () => new Promise((r) => setTimeout(r, 0));

function button(text: string): HTMLButtonElement {
  const b = [...root.querySelectorAll("button")].find((x) => x.textContent?.startsWith(text));
  if (!b) throw new Error(`no button ${text}`);
  return b as HTMLButtonElement;
}

function select(el: HTMLSelectElement, value: string | number): void {
  el.value = String(value);
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

test("Build PoP is enabled when affordable and disabled when not", async () => {
  const g = newGame();
  const w = g.world;
  const home = w.ases.find((a) => a.asn === w.playerAsn)!.home;
  const city = w.cities.findIndex((_, i) => i !== home);
  store.world.value = w;
  store.view.value = g.view;
  store.selection.value = { kind: "city", id: city };
  render(<CityPanel />, root);
  const m = cityModel(w, g.view, city);
  expect(m.canBuildPop).toBe(true);
  const b = button("Build PoP");
  expect(b.disabled).toBe(false);
  expect(b.textContent).toContain("$");
  b.click();
  expect(actions()).toEqual([{ type: "buildPop", city }]);

  store.view.value = { ...g.view, cash: 0 };
  await flush();
  expect(button("Build PoP").disabled).toBe(true);
});

test("Buy transit form sends buyTransit with the chosen provider, city and capacity", async () => {
  const g = playedGame();
  store.world.value = g.world;
  store.view.value = g.view;
  render(<Peers />, root);
  const form = root.querySelector("form.buy-transit")!;
  const provider = form.querySelector<HTMLSelectElement>('select[aria-label="Provider"]')!;
  const asns = [...provider.options].map((o) => Number(o.value));
  expect(asns.length).toBeGreaterThan(0);
  const pick = asns.at(-1)!;
  select(provider, pick);
  await flush();
  const city = form.querySelector<HTMLSelectElement>('select[aria-label="City"]')!;
  const cityId = Number(city.options[city.options.length - 1]!.value);
  select(city, cityId);
  await flush();
  select(form.querySelector<HTMLSelectElement>('select[aria-label="Capacity"]')!, 5000);
  await flush();
  button("Buy transit").click();
  expect(actions()).toEqual([{ type: "buyTransit", provider: pick, city: cityId, mbps: 5000 }]);
});

test("price input sends setPrice on Enter", () => {
  const g = newGame();
  store.world.value = g.world;
  store.view.value = g.view;
  render(<Customers />, root);
  const input = root.querySelector<HTMLInputElement>('input[aria-label="Price"]')!;
  expect(input.value).toBe(String(g.view.playerPrice));
  input.value = "123";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  expect(actions()).toEqual([{ type: "setPrice", pricePerMbps: 123 }]);
});

test("a refused action shows its error as a toast", async () => {
  const g = playedGame();
  store.world.value = g.world;
  store.view.value = g.view;
  refuse = "Not enough cash";
  render(<Peers />, root);
  button("Cancel").click();
  await flush();
  expect(toast.value?.text).toBe("Not enough cash");
});
