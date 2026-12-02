import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Action, Engine } from "@bgp-tycoon/engine";
import type { FromWorker, ToWorker } from "../protocol.ts";
import type { WorkerLike } from "../store.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

const { render } = await import("preact");
const { formatIp } = await import("@bgp-tycoon/core");
const store = await import("../store.ts");
const { createHandler } = await import("../worker/handler.ts");
const { RouterPanel } = await import("./RouterPanel.tsx");
const { TopBar } = await import("./TopBar.tsx");
const { Layout } = await import("./Layout.tsx");
const { bindViewKeys, bottomTab, mapMode, modal } = await import("./uiState.ts");

let sent: ToWorker[];
let engine: () => Engine;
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
  engine = () => handler.engine!;
  store.connect(w);
  store.newGame("v2-ui", "normal");
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  render(null, root);
  root.remove();
  store.selectedRouter.value = null;
  bottomTab.value = "config";
  mapMode.value = "world";
  modal.value = null;
});

const flush = () => Bun.sleep(0);
const actions = (): Action[] => sent.flatMap((m) => (m.type === "action" ? [m.action] : []));
const playerIds = () => engine().state.routers.map((o) => o.router);

function button(text: string): HTMLButtonElement {
  const b = [...root.querySelectorAll("button")].find((x) => x.textContent?.trim().startsWith(text));
  if (!b) throw new Error(`no button ${text}`);
  return b;
}

async function act(action: Action): Promise<void> {
  const r = await store.act(action);
  if (!r.ok) throw new Error(r.error);
}

describe("router panel", () => {
  test("lists routers until one is picked", async () => {
    render(<RouterPanel />, root);
    const home = engine().state.world.routers[playerIds()[0]!]!;
    button(home.hostname).click();
    await flush();
    expect(store.selectedRouter.value).toBe(home.id);
    expect(root.querySelector("h2")?.textContent).toBe(home.hostname);
  });

  test("shows model, place, ports, interfaces with addresses, counterpart and load, and sessions", async () => {
    const s0 = engine().state;
    const homeDc = s0.world.routers[playerIds()[0]!]!.datacenter;
    await act({ type: "buyRouter", datacenter: homeDc, model: "small" });
    const [a, b] = playerIds();
    await act({ type: "orderCircuit", a: a!, b: b!, mbps: 1000 });
    const w = engine().state.world;
    const ra = w.routers[a!]!;
    store.selectedRouter.value = a!;
    render(<RouterPanel />, root);
    await flush();
    const text = root.textContent ?? "";
    const dc = w.datacenters[ra.datacenter]!;
    expect(text).toContain(`${ra.model} · ${dc.name}, ${w.cities[dc.city]!.name}`);
    expect(text).toMatch(/ports 1\/\d+/);
    const eth = ra.interfaces.find((i) => i.name !== "lo")!;
    const row = [...root.querySelectorAll("table.ifaces tbody tr")].find((r) => r.firstElementChild?.textContent === eth.name)!;
    expect(row.textContent).toContain(`${formatIp(eth.v4!.addr)}/${eth.v4!.len}`);
    expect(row.textContent).toContain(w.routers[b!]!.hostname);
    expect(row.textContent).toContain("%");
    expect(root.querySelector("table.ifaces")?.textContent).toContain("loopback");
    // Normal difficulty: the starting config has no BGP sessions yet.
    expect(text).toContain("No BGP sessions configured.");
  });

  test("lists BGP sessions with peer and state after transit is configured (Easy writes the config)", async () => {
    store.newGame("v2-ui", "easy");
    const w = engine().state.world;
    const home = w.routers[playerIds()[0]!]!;
    const city = w.datacenters[home.datacenter]!.city;
    const provider = w.ases.find((x) => (x.kind === "tier1" || x.kind === "tier2") && w.routers.some((r) => r.asn === x.asn && w.datacenters[r.datacenter]!.city === city))!;
    await act({ type: "orderTransit", provider: provider.asn, router: home.id, portMbps: 1000, commitMbps: 500 });
    store.selectedRouter.value = home.id;
    render(<RouterPanel />, root);
    await flush();
    const rows = [...root.querySelectorAll("table.sessions tbody tr")];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]!.textContent).toContain(`AS${provider.asn}`);
    const views = store.view.value!.sessions.filter((x) => x.router === home.id);
    expect(rows[0]!.textContent).toContain(views[0]!.state);
  });

  test("transit and circuit rows: terms, load, the running 95th percentile, and Resize opens the modal", async () => {
    const w = engine().state.world;
    const home = w.routers[playerIds()[0]!]!;
    const city = w.datacenters[home.datacenter]!.city;
    const provider = w.ases.find((x) => (x.kind === "tier1" || x.kind === "tier2") && w.routers.some((r) => r.asn === x.asn && w.datacenters[r.datacenter]!.city === city))!;
    await act({ type: "orderTransit", provider: provider.asn, router: home.id, portMbps: 10_000, commitMbps: 1000 });
    await act({ type: "buyRouter", datacenter: home.datacenter, model: "small" });
    await act({ type: "orderCircuit", a: home.id, b: playerIds()[1]!, mbps: 1000 });
    // Thirty days of samples with one spike: the spike is not the 95th percentile.
    engine().state.contracts[0]!.samples = [...new Array<number>(29).fill(1200), 9000];
    store.setSpeed(0);
    store.selectedRouter.value = home.id;
    render(<Layout />, root);
    await flush();
    const transit = root.querySelector(".router-panel table.transit tbody tr")!.textContent!;
    expect(transit).toContain(`AS${provider.asn}`);
    expect(transit).toContain("1 Gbps commit / 10G port");
    expect(transit).toContain("1.2 Gbps");
    const circuit = root.querySelector(".router-panel table.circuits tbody tr")!.textContent!;
    expect(circuit).toContain("1G");
    const resize = [...root.querySelectorAll(".router-panel table.transit button")].find((b) => b.textContent === "Resize") as HTMLButtonElement;
    resize.click();
    await flush();
    expect(modal.value).toBe("resize");
    expect(root.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe(`Resize transit from AS${provider.asn}`);
    expect(root.querySelector(".transit-estimate")!.textContent).toContain("95th percentile of 1.2 Gbps");
  });

  test("Open config / Open terminal switch the bottom tab; Sell needs a confirm", async () => {
    const homeDc = engine().state.world.routers[playerIds()[0]!]!.datacenter;
    await act({ type: "buyRouter", datacenter: homeDc, model: "small" });
    const second = playerIds()[1]!;
    store.selectedRouter.value = second;
    render(<RouterPanel />, root);
    await flush();
    button("Open terminal").click();
    expect(bottomTab.value).toBe("terminal");
    button("Open config").click();
    expect(bottomTab.value).toBe("config");
    sent = [];
    button("Sell").click();
    await flush();
    expect(actions()).toEqual([]);
    button("Confirm sell").click();
    await flush();
    await flush();
    expect(actions()).toEqual([{ type: "sellRouter", router: second }]);
    expect(playerIds()).toHaveLength(1);
    expect(store.selectedRouter.value).toBeNull();
  });

  test("the last router cannot be sold", async () => {
    store.selectedRouter.value = playerIds()[0]!;
    render(<RouterPanel />, root);
    await flush();
    expect(button("Sell").disabled).toBe(true);
  });
});

describe("top bar and layout", () => {
  test("shows day, cash, score; speed buttons and the map toggle work", async () => {
    render(<TopBar />, root);
    await flush();
    expect(root.textContent).toContain("Day 0");
    expect(root.textContent).toContain("$250,000");
    button("▶▶").click();
    expect(sent.at(-1)).toEqual({ type: "speed", speed: 2 });
    await flush();
    expect(button("▶▶").getAttribute("aria-pressed")).toBe("true");
    button("World").click();
    expect(mapMode.value).toBe("network");
    await flush();
    expect(button("My network")).toBeTruthy();
    store.setSpeed(0);
  });

  test("Tab toggles the map view, but not while typing or in a modal; Escape closes the modal", () => {
    const unbind = bindViewKeys(window);
    const key = (target: EventTarget, k: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    key(window, "Tab");
    expect(mapMode.value).toBe("network");
    const input = document.createElement("textarea");
    document.body.appendChild(input);
    key(input, "Tab");
    expect(mapMode.value).toBe("network");
    input.remove();
    modal.value = "rack";
    key(window, "Tab");
    expect(mapMode.value).toBe("network");
    key(window, "Escape");
    expect(modal.value).toBeNull();
    key(window, "Tab");
    expect(mapMode.value).toBe("world");
    unbind();
  });

  test("layout has the five bottom tabs and switches between them", async () => {
    render(<Layout />, root);
    await flush();
    const tabs = [...root.querySelectorAll('.tabs.bottom [role="tab"]')].map((t) => t.textContent);
    expect(tabs).toEqual(["Config", "Terminal", "Log", "Bills", "Score"]);
    button("Log").click();
    await flush();
    expect(bottomTab.value).toBe("log");
    expect(root.querySelector('[role="tabpanel"]')?.textContent).toContain("Nothing has happened yet.");
  });
});
