import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Action, Difficulty, Engine } from "@bgp-tycoon/engine";
import type { FromWorker } from "../protocol.ts";
import type { WorkerLike } from "../store.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

// After the DOM is registered: preact and the components touch `document` on import.
const { render } = await import("preact");
const { formatIp } = await import("@bgp-tycoon/core");
const store = await import("../store.ts");
const { createHandler } = await import("../worker/handler.ts");
const { Layout } = await import("./Layout.tsx");
const { HIGHLIGHT_MS } = await import("./QuestCard.tsx");
const { bottomTab, highlight, mapMode, modal, openMenu } = await import("./uiState.ts");

let engine: () => Engine;
let root: HTMLElement;

function start(seed: string, difficulty: Difficulty): void {
  const w: WorkerLike = { onmessage: null, postMessage: (m) => handler.onMessage(m) };
  const handler = createHandler((m: FromWorker) => w.onmessage?.({ data: m } as MessageEvent<FromWorker>));
  engine = () => handler.engine!;
  store.connect(w);
  store.newGame(seed, difficulty);
  root = document.createElement("div");
  document.body.appendChild(root);
}

afterEach(() => {
  render(null, root);
  root.remove();
  store.selectedRouter.value = null;
  bottomTab.value = "config";
  mapMode.value = "world";
  modal.value = null;
  openMenu.value = null;
  highlight.value = null;
});

const flush = async () => {
  for (let i = 0; i < 3; i++) await Bun.sleep(0);
};

function button(text: string, scope: ParentNode = root): HTMLButtonElement {
  const b = [...scope.querySelectorAll("button")].find((x) => x.textContent?.trim().startsWith(text));
  if (!b) throw new Error(`no button ${text}`);
  return b;
}

async function click(text: string, scope: ParentNode = root): Promise<void> {
  button(text, scope).click();
  await flush();
}

async function act(action: Action): Promise<void> {
  const r = await store.act(action);
  if (!r.ok) throw new Error(r.error);
  await flush();
}

const card = () => root.querySelector(".quest");
const currentTitle = () => card()?.querySelector("li.current b")?.textContent ?? null;
const home = () => engine().state.world.routers[engine().state.routers[0]!.router]!;
const cityOf = (router: { datacenter: number }) => engine().state.world.datacenters[router.datacenter]!.city;

/** Applies the router's applied config plus the snippets appended since, uncommented. */
async function applySnippets(): Promise<void> {
  const h = home();
  const applied = h.configs["bird.conf"] ?? "";
  const draft = engine().state.drafts[h.id]!;
  await act({ type: "applyConfig", router: h.id, text: applied + draft.slice(applied.length).replace(/^# ?/gm, "") });
}

async function terminal(command: string): Promise<string> {
  const input = root.querySelector<HTMLInputElement>(".term-input")!;
  input.value = command;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await flush();
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await flush();
  return [...root.querySelectorAll(".term-entry .term-text")].at(-1)?.textContent ?? "";
}

/** Clicks the quest card's Show me and waits for the highlight, which lands after the switched view has rendered. */
async function showMe(): Promise<void> {
  await click("Show me", card()!);
  await Bun.sleep(50);
}

describe("quest card", () => {
  test("Normal: advances through all nine steps as the player does them", async () => {
    start("orient-ui", "normal");
    render(<Layout />, root);
    await flush();
    expect(card()?.querySelector("h2")?.textContent).toBe("Orientation 0/9");
    expect(currentTitle()).toBe("Select your router");
    expect(card()?.textContent).toContain("Everything you configure lives on a router");

    // 1. Pick the router in the panel.
    await click(home().hostname, root.querySelector(".side")!);
    expect(currentTitle()).toBe("Apply a config");

    // 2. Apply the starter draft.
    await act({ type: "applyConfig", router: home().id, text: engine().state.drafts[home().id]! });
    expect(currentTitle()).toBe("Order transit");

    // 3. Order transit from a provider in the home city.
    const w = engine().state.world;
    const provider = w.ases.find((a) => a.kind === "tier1" && w.routers.some((r) => r.asn === a.asn && cityOf(r) === cityOf(home())))!;
    await act({ type: "orderTransit", provider: provider.asn, router: home().id, portMbps: 10_000, commitMbps: 1000 });
    expect(currentTitle()).toBe("Configure the transit session");

    // 4. Uncomment the transit snippet and apply.
    await applySnippets();
    expect(currentTitle()).toBe("Check the session is up");

    // 5. show protocols in the terminal.
    await click("Terminal", root.querySelector(".tab-bar")!);
    expect(await terminal("show protocols")).toContain("Established");
    expect(currentTitle()).toBe("Look up a route");

    // 6. A lookup with no route does not count; one with a route does.
    await terminal("show route for 203.0.113.1");
    expect(currentTitle()).toBe("Look up a route");
    const target = formatIp({ af: 4, v: Number(provider.blocks4[0]!.v) + 1 });
    expect(await terminal(`sh ro for ${target}`)).toContain("Table master4");
    expect(currentTitle()).toBe("Sign a customer");

    // 7. Accept a customer offer.
    const s = engine().state;
    const eyeball = s.world.routers.find((r) => r.asn !== s.world.playerAsn && s.world.ases.find((a) => a.asn === r.asn)?.kind === "eyeball" && cityOf(r) === cityOf(home()))!;
    const offer = { id: s.nextId++, asn: eyeball.asn, city: cityOf(home()), mbps: 500, sessionType: "full" as const, centsPerMbps: 200, created: s.day, expires: s.day + 30 };
    s.offers.push(offer);
    await act({ type: "acceptOffer", offer: offer.id, router: home().id });
    expect(currentTitle()).toBe("Filter the customer");

    // 8. Uncomment the customer snippet (prefix-filtered import) and apply.
    await applySnippets();
    expect(currentTitle()).toBe("Read the bills and the score");

    // 9. Bills, then Score.
    await click("Bills", root.querySelector(".tab-bar")!);
    expect(currentTitle()).toBe("Read the bills and the score");
    await click("Score", root.querySelector(".tab-bar")!);
    expect(card()?.querySelector("h2")?.textContent).toBe("Orientation 9/9");
    expect(card()?.textContent).toContain("All done");
    expect(store.uiState().orientation?.done).toHaveLength(9);
  });

  test("Easy: an applied config also needs the Config tab opened; Show me opens it", async () => {
    start("orient-easy", "easy");
    render(<Layout />, root);
    await flush();
    await click(home().hostname, root.querySelector(".side")!);
    expect(currentTitle()).toBe("Apply a config");
    expect(card()?.textContent).toContain("Easy writes and applies it for you");
    await click("Show me", card()!);
    expect(currentTitle()).toBe("Order transit");
  });

  test("Show me switches the view and highlights the target controls for a while", async () => {
    start("orient-show", "normal");
    render(<Layout />, root);
    await flush();
    bottomTab.value = "log";
    await showMe();
    expect(mapMode.value).toBe("network");
    expect(root.querySelector('[data-orient="map"]')?.classList.contains("orient-hl")).toBe(true);
    expect(root.querySelector('[data-orient="map-toggle"]')?.classList.contains("orient-hl")).toBe(true);

    await click(home().hostname, root.querySelector(".side")!);
    await showMe();
    expect(bottomTab.peek()).toBe("config");
    expect(root.querySelector('[data-orient="config-apply"]')?.classList.contains("orient-hl")).toBe(true);
    expect(root.querySelector('[data-orient="map"]')?.classList.contains("orient-hl")).toBe(false);

    await act({ type: "applyConfig", router: home().id, text: engine().state.drafts[home().id]! });
    await showMe();
    expect(openMenu.value).toBe("build");
    expect(root.querySelector('[data-orient="build-transit"]')?.classList.contains("orient-hl")).toBe(true);
    await Bun.sleep(HIGHLIGHT_MS + 50);
    expect(root.querySelectorAll(".orient-hl")).toHaveLength(0);
  }, 10_000);

  test("collapses, hides, and the Help menu reopens, skips and resets it; Hard starts hidden", async () => {
    start("orient-hard", "hard");
    render(<Layout />, root);
    await flush();
    expect(card()).toBeNull();
    await click("Help");
    await click("Show orientation", root.querySelector(".help-menu")!);
    expect(card()).not.toBeNull();
    await click("▾", card()!);
    expect(card()?.querySelector(".quest-body")).toBeNull();
    await click("▸", card()!);
    expect(currentTitle()).toBe("Select your router");
    await click("×", card()!);
    expect(card()).toBeNull();
    await click("Help");
    await click("Skip orientation", root.querySelector(".help-menu")!);
    expect(card()).toBeNull();
    expect(store.orientation.value?.done).toHaveLength(9);
    await click("Help");
    await click("Reset orientation", root.querySelector(".help-menu")!);
    expect(store.orientation.value).toEqual({ done: [], flags: [], hidden: false });
    expect(currentTitle()).toBe("Select your router");
  });
});

describe("help", () => {
  test("opens the manual from the Help menu and switches sections", async () => {
    start("orient-help", "normal");
    render(<Layout />, root);
    await flush();
    await click("Help");
    await click("Manual", root.querySelector(".help-menu")!);
    const dialog = () => root.querySelector('[role="dialog"][aria-label="Help"]');
    expect(dialog()).not.toBeNull();
    const sections = [...dialog()!.querySelectorAll(".help-nav button")].map((b) => b.textContent);
    expect(sections).toEqual(["Interface", "Economy and billing", "BIRD syntax", "Terminal commands", "Events", "Glossary"]);
    await click("Economy and billing", dialog()!);
    const economy = dialog()!.querySelector(".help-body")!.textContent ?? "";
    expect(economy).toContain("95th percentile: 1.4 Gbps");
    expect(economy).toContain("Commit: 1000 Mbps × $0.60 = $600");
    expect(economy).toContain("Burst: (1400 − 1000) Mbps × $0.75 = $300");
    expect(economy).toContain("Bill: $900");
    await click("BIRD syntax", dialog()!);
    expect(dialog()!.textContent).toContain("RFC 8212");
    await click("Terminal commands", dialog()!);
    expect(dialog()!.textContent).toContain("show ospf neighbors");
    await click("Events", dialog()!);
    expect(dialog()!.textContent).toContain("Hijack");
    await click("Glossary", dialog()!);
    expect(dialog()!.querySelectorAll(".help-glossary dt")).toHaveLength(25);
    await click("Close", dialog()!);
    expect(dialog()).toBeNull();
  });
});

describe("glossary tooltips", () => {
  test("a term is dotted-underlined and shows its one-line explanation on hover and focus", async () => {
    start("orient-tip", "normal");
    render(<Layout />, root);
    await flush();
    await click("Help");
    await click("Manual", root.querySelector(".help-menu")!);
    const term = root.querySelector<HTMLElement>('.gloss[data-term="established"]')!;
    expect(term.textContent).toBe("Established");
    expect(term.tabIndex).toBe(0);
    term.dispatchEvent(new MouseEvent("mouseenter"));
    await flush();
    const tip = root.querySelector('[role="tooltip"]');
    expect(tip?.textContent).toBe("Established: The BGP session is up and the two routers are exchanging routes.");
    expect(term.getAttribute("aria-describedby")).toBe(tip?.id ?? "missing");
    term.dispatchEvent(new MouseEvent("mouseleave"));
    await flush();
    expect(root.querySelector('[role="tooltip"]')).toBeNull();
    term.dispatchEvent(new FocusEvent("focus"));
    await flush();
    expect(root.querySelector('[role="tooltip"]')?.textContent).toContain("Established");
  });
});
