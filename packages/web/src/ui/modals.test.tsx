import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Action, Engine } from "@bgp-tycoon/engine";
import type { FromWorker, ToWorker } from "../protocol.ts";
import type { WorkerLike } from "../store.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

// Imported after registration so preact sees the DOM.
const { render } = await import("preact");
const { circuitPrice, IX_PORT_MONTHLY, PNI_MBPS, RACK_MONTHLY, routerPowerMonthly, routerPriceCents, transitRates, placement } = await import("@bgp-tycoon/engine");
const { money, rate } = await import("../format.ts");
const store = await import("../store.ts");
const { createHandler } = await import("../worker/handler.ts");
const { BuildMenu, BuildModal } = await import("./BuildMenu.tsx");
const { modal, openResize } = await import("./uiState.ts");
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

  test("Order circuit: kind and price from placement, speed applied", async () => {
    await act({ type: "buyRouter", datacenter: homeDc(), model: "small" });
    sent = [];
    await open("circuit");
    const [a, b] = playerIds();
    const p = circuitPrice("xconnect", 10_000, 0);
    expect(cost()).toContain(`Setup ${money(p.setupCents)}`);
    expect(cost()).toContain(`Monthly ${money(p.monthlyCents)}`);
    expect(cost()).toContain("xconnect");
    await setField("mbps", 1000);
    await confirm("Order");
    expect(actions()).toEqual([{ type: "orderCircuit", a: a!, b: b!, mbps: 1000 }]);
    expect(engine().state.circuits).toHaveLength(1);
  });

  test("Order circuit offers the speeds both ends have a port for", async () => {
    await act({ type: "buyRouter", datacenter: homeDc(), model: "small" });
    await open("circuit");
    const speeds = () => [...(field("mbps") as HTMLSelectElement).options].map((o) => o.textContent);
    // A small router has only 10G ports.
    expect(speeds()).toEqual(["1G", "10G"]);
    engine().state.cash = 100_000_000;
    await act({ type: "buyRouter", datacenter: homeDc(), model: "large" });
    await setField("b", playerIds()[2]!);
    // Home is a medium router: fast ports up to 100G.
    expect(speeds()).toEqual(["1G", "10G", "25G", "40G", "100G"]);
  });

  test("speeds need a free port: full fast ports leave 10G; a resize counts its own port as free", async () => {
    engine().state.cash = 100_000_000;
    await act({ type: "buyRouter", datacenter: homeDc(), model: "large" });
    const [home, big] = playerIds();
    // Home is a medium router: its four 100G ports carry 40G circuits.
    for (let k = 0; k < 4; k++) await act({ type: "orderCircuit", a: home!, b: big!, mbps: 40_000 });
    await open("circuit");
    const speeds = () => [...(field("mbps") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(speeds()).toEqual(["1G", "10G"]);
    openResize({ kind: "circuit", link: engine().state.circuits[0]!.link });
    await flush();
    expect(speeds()).toEqual(["1G", "10G", "25G", "40G", "100G"]);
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

  test("Order transit: port, commit and its cost, burst rate and estimate, for the chosen provider", async () => {
    const w = engine().state.world;
    const home = w.routers[playerIds()[0]!]!;
    await open("transit");
    const options = [...(field("provider") as HTMLSelectElement).options].map((o) => Number(o.value));
    expect(options.length).toBeGreaterThan(0);
    const provider = w.ases.find((a) => a.asn === options.at(-1))!;
    await setField("provider", provider.asn);
    await setField("commit", 2000);
    const q = transitQuote(w, provider, home, 10_000, 2000)!;
    const rates = transitRates(provider.kind as "tier1" | "tier2");
    const pr = localRouter(w, provider.asn, home)!;
    const circuit = circuitPrice(placement(w, pr, home).kind, 10_000, placement(w, pr, home).km);
    expect(q.monthly).toBe(2000 * rates.commitRate + circuit.monthlyCents);
    expect(cost()).toContain(`Setup ${money(q.setup)}`);
    expect(cost()).toContain(`Monthly ${money(q.monthly)}`);
    const terms = root.querySelector(".transit-terms")!.textContent!;
    expect(terms).toContain("Port 10G");
    expect(terms).toContain(`Commit 2 Gbps at ${rate(rates.commitRate)}/Mbps = ${money(2000 * rates.commitRate)}/month`);
    expect(terms).toContain(`Burst ${rate(rates.burstRate)}/Mbps`);
    expect(root.querySelector(".transit-estimate")!.textContent).toContain(`95th percentile of 0 Mbps: ${money(q.monthly)}`);
    await confirm("Order");
    expect(actions()).toEqual([{ type: "orderTransit", provider: provider.asn, router: home.id, portMbps: 10_000, commitMbps: 2000 }]);
    expect(engine().state.contracts).toHaveLength(1);
  });

  test("Order transit refuses a commit above the port", async () => {
    await open("transit");
    await setField("port", 1000);
    await setField("commit", 2000);
    expect(root.textContent).toContain("at most the 1G port");
    expect(button("Order").disabled).toBe(true);
  });

  test("Resize transit from the transit list: new port and commit, new price, applied at once", async () => {
    const w = engine().state.world;
    const home = w.routers[playerIds()[0]!]!;
    const city = w.datacenters[home.datacenter]!.city;
    const provider = w.ases.find((x) => (x.kind === "tier1" || x.kind === "tier2") && w.routers.some((r) => r.asn === x.asn && w.datacenters[r.datacenter]!.city === city))!;
    await act({ type: "orderTransit", provider: provider.asn, router: home.id, portMbps: 10_000, commitMbps: 1000 });
    sent = [];
    await open("transit");
    expect(root.querySelector("table.transit")!.textContent).toContain("1 Gbps commit / 10G port");
    button("Resize").click();
    await flush();
    expect(modal.value).toBe("resize");
    expect(root.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe(`Resize transit from AS${provider.asn}`);
    expect(button("Resize").disabled).toBe(true);
    await setField("port", 100_000);
    await setField("commit", 5000);
    const q = transitQuote(engine().state.world, provider, home, 100_000, 5000)!;
    expect(cost()).toContain(`Setup ${money(0)}`);
    expect(cost()).toContain(`Monthly ${money(q.monthly)}`);
    await confirm("Resize");
    expect(actions()).toEqual([{ type: "resizeTransit", provider: provider.asn, portMbps: 100_000, commitMbps: 5000 }]);
    expect(engine().state.contracts[0]).toMatchObject({ portMbps: 100_000, commitMbps: 5000 });
    expect(modal.value).toBeNull();
  });

  test("Resize circuit from the circuit list: speed and the new monthly price", async () => {
    const far = engine().state.world.datacenters.find((d) => d.city !== engine().state.world.datacenters[homeDc()]!.city)!;
    await act({ type: "rentRack", datacenter: far.id });
    await act({ type: "buyRouter", datacenter: far.id, model: "medium" });
    const [a, b] = playerIds();
    await act({ type: "orderCircuit", a: a!, b: b!, mbps: 10_000 });
    const link = engine().state.circuits[0]!.link;
    sent = [];
    await open("circuit");
    button("Resize").click();
    await flush();
    expect(root.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe("Resize circuit");
    await setField("mbps", 40_000);
    const km = engine().state.circuits[0]!.km;
    expect(cost()).toContain(`Monthly ${money(circuitPrice("longhaul", 40_000, km).monthlyCents)}`);
    await confirm("Resize");
    expect(actions()).toEqual([{ type: "resizeCircuit", circuit: link, mbps: 40_000 }]);
    expect(engine().state.world.links[link]!.capacityMbps).toBe(40_000);
  });

  test("a refused resize shows the engine's reason and keeps the modal open", async () => {
    await act({ type: "buyRouter", datacenter: homeDc(), model: "small" });
    const [a, b] = playerIds();
    await act({ type: "orderCircuit", a: a!, b: b!, mbps: 10_000 });
    // Ask for a speed the small router has no port for, bypassing the choices.
    render(<BuildModal />, root);
    openResize({ kind: "circuit", link: engine().state.circuits[0]!.link });
    await flush();
    const select = field("mbps") as HTMLSelectElement;
    // The small end has only 10G ports.
    expect([...select.options].map((o) => o.textContent)).toEqual(["1G", "10G"]);
    select.appendChild(Object.assign(document.createElement("option"), { value: "25000", textContent: "25G" }));
    await setField("mbps", 25_000);
    await confirm("Resize");
    expect(root.querySelector('[role="alert"]')!.textContent).toMatch(/no free 100G port/);
    expect(modal.value).toBe("resize");
    expect(engine().state.circuits[0]!.mbps).toBe(10_000);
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
