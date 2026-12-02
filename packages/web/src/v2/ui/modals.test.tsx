import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Action, Engine } from "@bgp-tycoon/engine";
import type { FromWorker, ToWorker } from "../protocol.ts";
import type { WorkerLike } from "../store.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

// Imported after registration so preact sees the DOM.
const { render } = await import("preact");
const { circuitPrice, IX_PORT_MONTHLY, PNI_MBPS, RACK_MONTHLY, routerPowerMonthly, routerPriceCents, transitPrice, placement } = await import("@bgp-tycoon/engine");
const { money } = await import("../../format.ts");
const store = await import("../store.ts");
const { createHandler } = await import("../worker/handler.ts");
const { BuildMenu, BuildModal } = await import("./BuildMenu.tsx");
const { modal } = await import("./uiState.ts");
const { ixQuote, localRouter, related, transitQuote } = await import("./quote.ts");

/** Its home city has an IX in another datacenter, so joining needs a metro hop. */
const SEED = "v2-ui";

let sent: ToWorker[];
let engine: () => Engine;
let root: HTMLElement;

/** A worker running the real handler in-process, recording what the UI sends. */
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
  store.newGame(SEED, "normal");
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  render(null, root);
  root.remove();
  modal.value = null;
});

const flush = () => Bun.sleep(0);
const actions = (): Action[] => sent.flatMap((m) => (m.type === "action" ? [m.action] : []));
const playerIds = () => engine().state.routers.map((o) => o.router);
const homeDc = () => engine().state.world.routers[playerIds()[0]!]!.datacenter;

function button(text: string): HTMLButtonElement {
  const b = [...root.querySelectorAll("button")].find((x) => x.textContent?.trim().startsWith(text));
  if (!b) throw new Error(`no button ${text}`);
  return b;
}

function field(name: string): HTMLSelectElement | HTMLInputElement {
  const el = root.querySelector(`[name="${name}"]`);
  if (!el) throw new Error(`no field ${name}`);
  return el as HTMLSelectElement | HTMLInputElement;
}

async function setField(name: string, value: string | number): Promise<void> {
  const el = field(name);
  el.value = String(value);
  el.dispatchEvent(new Event(el.tagName === "INPUT" ? "input" : "change", { bubbles: true }));
  await flush();
}

async function open(id: NonNullable<typeof modal.value>): Promise<void> {
  render(<BuildModal />, root);
  modal.value = id;
  await flush();
}

const cost = () => root.querySelector(".cost")?.textContent ?? "";

/** Confirms the modal; it closes when the action applied. */
async function confirm(label: string): Promise<void> {
  button(label).click();
  await flush();
  await flush();
}

async function act(action: Action): Promise<void> {
  const r = await store.act(action);
  if (!r.ok) throw new Error(r.error);
}

describe("build modals", () => {
  test("the Build menu opens each modal", async () => {
    render(
      <>
        <BuildMenu />
        <BuildModal />
      </>,
      root,
    );
    button("Build").click();
    await flush();
    button("Buy router").click();
    await flush();
    expect(modal.value).toBe("router");
    expect(root.querySelector('[role="dialog"]')?.getAttribute("aria-label")).toBe("Buy router");
    expect(root.querySelector('[role="menu"]')).toBeNull();
  });

  test("Rent rack: the chosen datacenter, $0 setup and the rack rent", async () => {
    await open("rack");
    expect(cost()).toContain(`Setup ${money(0)}`);
    expect(cost()).toContain(`Monthly ${money(RACK_MONTHLY)}`);
    const w = engine().state.world;
    const city = w.datacenters.find((d) => w.datacenters.filter((x) => x.city === d.city).length > 1)!.city;
    await setField("city", city);
    const dc = w.datacenters.filter((d) => d.city === city)[1]!;
    await setField("datacenter", dc.id);
    await confirm("Rent");
    expect(actions()).toEqual([{ type: "rentRack", datacenter: dc.id }]);
    expect(modal.value).toBeNull();
    expect(engine().state.racks.some((r) => r.datacenter === dc.id)).toBe(true);
  });

  test("Buy router: price as setup, power as monthly, per model", async () => {
    await open("router");
    expect(cost()).toContain(`Setup ${money(routerPriceCents("small"))}`);
    expect(cost()).toContain(`Monthly ${money(routerPowerMonthly("small"))}`);
    await setField("model", "medium");
    expect(cost()).toContain(`Setup ${money(routerPriceCents("medium"))}`);
    expect(cost()).toContain(`Monthly ${money(routerPowerMonthly("medium"))}`);
    await confirm("Buy");
    expect(actions()).toEqual([{ type: "buyRouter", datacenter: homeDc(), model: "medium" }]);
    expect(playerIds()).toHaveLength(2);
  });

  test("Buy router without rack space says so and cannot confirm", async () => {
    for (let i = 0; i < 3; i++) await act({ type: "buyRouter", datacenter: homeDc(), model: "small" });
    sent = [];
    await open("router");
    expect(root.textContent).toContain("rent a rack first");
    expect(button("Buy").disabled).toBe(true);
  });

  test("Order circuit: kind and price from placement, capacity applied", async () => {
    await act({ type: "buyRouter", datacenter: homeDc(), model: "small" });
    sent = [];
    await open("circuit");
    const [a, b] = playerIds();
    const p = circuitPrice("xconnect", 10_000, 0);
    expect(cost()).toContain(`Setup ${money(p.setupCents)}`);
    expect(cost()).toContain(`Monthly ${money(p.monthlyCents)}`);
    expect(cost()).toContain("xconnect");
    await setField("mbps", 5000);
    await confirm("Order");
    expect(actions()).toEqual([{ type: "orderCircuit", a: a!, b: b!, mbps: 5000 }]);
    expect(engine().state.circuits).toHaveLength(1);
  });

  test("Order circuit refuses a capacity off the 100 Mbps grid", async () => {
    await act({ type: "buyRouter", datacenter: homeDc(), model: "small" });
    await open("circuit");
    await setField("mbps", 150);
    expect(root.textContent).toContain("steps of 100");
    expect(button("Order").disabled).toBe(true);
  });

  test("Join IX: port price, metro hop when needed", async () => {
    const w = engine().state.world;
    const home = w.routers[playerIds()[0]!]!;
    const ix = w.ixes.find((x) => x.city === w.datacenters[home.datacenter]!.city);
    if (!ix) throw new Error(`seed ${SEED}: home city has no IX`);
    await open("ix");
    const q = ixQuote(w, ix.id, home, 10_000);
    expect(cost()).toContain(`Setup ${money(q.setup)}`);
    expect(cost()).toContain(`Monthly ${money(q.monthly)}`);
    expect(q.metro).toBe(true);
    expect(q.monthly).toBeGreaterThan(IX_PORT_MONTHLY[10_000]!);
    expect(cost()).toContain("metro hop");
    await setField("speed", 100_000);
    expect(cost()).toContain(`Monthly ${money(ixQuote(w, ix.id, home, 100_000).monthly)}`);
    await confirm("Join");
    expect(actions()).toEqual([{ type: "joinIx", ix: ix.id, router: home.id, speedMbps: 100_000 }]);
    expect(engine().state.ixPorts).toHaveLength(1);
  });

  test("Order transit: commit price plus the circuit, for the chosen provider", async () => {
    const w = engine().state.world;
    const home = w.routers[playerIds()[0]!]!;
    await open("transit");
    const options = [...(field("provider") as HTMLSelectElement).options].map((o) => Number(o.value));
    expect(options.length).toBeGreaterThan(0);
    const provider = w.ases.find((a) => a.asn === options.at(-1))!;
    await setField("provider", provider.asn);
    await setField("mbps", 2000);
    const q = transitQuote(w, provider, home, 2000)!;
    const kind = provider.kind as "tier1" | "tier2";
    const pr = localRouter(w, provider.asn, home)!;
    const circuit = circuitPrice(placement(w, pr, home).kind, 2000, placement(w, pr, home).km);
    expect(q.monthly).toBe(transitPrice(kind, 2000).monthlyCents + circuit.monthlyCents);
    expect(cost()).toContain(`Setup ${money(q.setup)}`);
    expect(cost()).toContain(`Monthly ${money(q.monthly)}`);
    expect(cost()).toContain(`${transitPrice(kind, 2000).commitMbps} Mbps commit`);
    await confirm("Order");
    expect(actions()).toEqual([{ type: "orderTransit", provider: provider.asn, router: home.id, mbps: 2000 }]);
    expect(engine().state.contracts).toHaveLength(1);
  });

  test("Request peering: a private interconnect shows the 10G circuit price", async () => {
    const w = engine().state.world;
    const home = w.routers[playerIds()[0]!]!;
    await open("peering");
    const asn = Number(field("asn").value);
    await setField("via", `pni${home.id}`);
    const pr = localRouter(w, asn, home)!;
    const pl = placement(w, home, pr);
    const p = circuitPrice(pl.kind, PNI_MBPS, pl.km);
    expect(cost()).toContain(`Setup ${money(p.setupCents)}`);
    expect(cost()).toContain(`Monthly ${money(p.monthlyCents)}`);
    const as = w.ases.find((a) => a.asn === asn)!;
    expect(root.textContent).toContain(as.policy === "open" ? "accepts everyone" : "customers");
    await confirm("Request");
    expect(actions()).toEqual([{ type: "requestPeering", asn, via: { pni: home.id } }]);
  });

  test("Request peering over a shared IX costs nothing extra", async () => {
    const w = engine().state.world;
    const home = w.routers[playerIds()[0]!]!;
    const ix = w.ixes.find((x) => x.city === w.datacenters[home.datacenter]!.city)!;
    await act({ type: "joinIx", ix: ix.id, router: home.id, speedMbps: 10_000 });
    sent = [];
    const after = engine().state.world;
    const peerable = (a: number) => a !== after.playerAsn && after.ases.some((x) => x.asn === a) && !related(after, a, after.playerAsn);
    const asn = after.ixMembers.map((m) => after.routers[m.router]!.asn).find(peerable)!;
    await open("peering");
    await setField("asn", asn);
    await setField("via", `ix${ix.id}`);
    expect(cost()).toContain(`Setup ${money(0)}`);
    expect(cost()).toContain(`Monthly ${money(0)}`);
    button("Request").click();
    await flush();
    expect(actions()).toEqual([{ type: "requestPeering", asn, via: { ix: ix.id } }]);
  });

  test("Offers: accept onto the chosen router, decline, monthly revenue shown", async () => {
    const s = engine().state;
    const w = s.world;
    const home = w.routers[playerIds()[0]!]!;
    const city = w.datacenters[home.datacenter]!.city;
    const customer = w.ases.find((a) => (a.kind === "eyeball" || a.kind === "hosting") && localRouter(w, a.asn, home) && !related(w, a.asn, w.playerAsn))!;
    const other = w.ases.find((a) => a.asn !== customer.asn && a.kind !== "player")!;
    s.offers.push(
      { id: 900, asn: customer.asn, city, mbps: 500, sessionType: "default", centsPerMbps: 200, created: 0, expires: 30 },
      { id: 901, asn: other.asn, city, mbps: 300, sessionType: "full", centsPerMbps: 300, created: 0, expires: 30 },
    );
    store.setSpeed(0); // posts a fresh view with the offers
    await open("offers");
    expect(root.textContent).toContain(`+${money(500 * 200)}/mo`);
    const rows = root.querySelectorAll("table.offers tr");
    expect(rows).toHaveLength(2);
    (rows[0]!.querySelector("button")! as HTMLButtonElement).click();
    await flush();
    await flush();
    expect(actions()).toEqual([{ type: "acceptOffer", offer: 900, router: home.id }]);
    expect(engine().state.customers.map((c) => c.asn)).toEqual([customer.asn]);
    const left = root.querySelectorAll("table.offers tr");
    expect(left).toHaveLength(1);
    button("Decline").click();
    await flush();
    await flush();
    expect(actions().at(-1)).toEqual({ type: "declineOffer", offer: 901 });
    expect(root.textContent).toContain("No open offers");
  });

  test("a refused action stays open and shows the reason", async () => {
    await open("router");
    engine().state.cash = 0;
    await confirm("Buy");
    expect(modal.value).toBe("router");
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("Not enough cash");
  });
});
