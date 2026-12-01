import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { LogEntry } from "@bgp-tycoon/sim";
import type { FromWorker, ToWorker, View } from "../protocol.ts";
import { connect, pauseReason, speed, view, world, type WorkerLike } from "../store.ts";
import { newGame as fixtureGame, playedGame } from "./model/fixture.ts";
import { profitHistory, recordProfit, startUiTracking, restoreUi, setTutorialFlag, tutorialUi, uiSnapshot } from "./uiState.ts";
import { chartBars, CHART_H } from "./bottom/Report.tsx";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

const { render } = await import("preact");
const { act: flush } = await import("preact/test-utils");
const { Explainer } = await import("./Explainer.tsx");
const { Log } = await import("./bottom/Log.tsx");
const { Report } = await import("./bottom/Report.tsx");
const { Tutorial, TutorialHint } = await import("./bottom/Tutorial.tsx");
const { EndScreen } = await import("./EndScreen.tsx");

function fakeWorker() {
  const sent: ToWorker[] = [];
  const w: WorkerLike & { sent: ToWorker[]; reply(m: FromWorker): void } = {
    sent,
    onmessage: null,
    postMessage: (m) => void sent.push(m),
    reply(m) {
      this.onmessage?.({ data: m } as MessageEvent<FromWorker>);
    },
  };
  return w;
}

// Unmounted after each test: a mounted component stays subscribed to the store signals and would
// re-render into later test files after happy-dom is unregistered.
const roots: HTMLElement[] = [];
function mount(node: preact.ComponentChild): HTMLElement {
  const root = document.createElement("div");
  document.body.append(root);
  roots.push(root);
  flush(() => render(node, root));
  return root;
}
afterEach(() => {
  for (const root of roots.splice(0)) {
    render(null, root);
    root.remove();
  }
});

let w: ReturnType<typeof fakeWorker>;
let stop: (() => void) | null = null;
beforeEach(() => {
  stop?.();
  document.body.innerHTML = "";
  w = fakeWorker();
  connect(w);
  pauseReason.value = null;
  view.value = null;
  world.value = null;
  restoreUi(undefined);
  stop = startUiTracking();
});
afterAll(() => stop?.());

const g = fixtureGame("p4t4");
function push(v: View) {
  flush(() => {
    w.reply({ type: "world", world: g.world });
    w.reply({ type: "view", view: v });
  });
}

test("explainer opens on a pause message and closing it leaves speed 0", () => {
  const root = mount(<Explainer />);
  expect(root.querySelector(".explainer")).toBeNull();
  const reason: LogEntry = { tick: 40, kind: "event", text: "Fibre cut", explain: "A cable was cut, so routes moved." };
  flush(() => {
    w.reply({ type: "pause", reason });
    w.reply({ type: "view", view: { ...g.view, speed: 0 } });
  });
  expect(root.querySelector(".explainer")?.textContent).toContain("A cable was cut");
  const sentBefore = w.sent.length;
  flush(() => (root.querySelector("button") as HTMLButtonElement).click());
  expect(root.querySelector(".explainer")).toBeNull();
  expect(speed.value).toBe(0);
  expect(w.sent.length).toBe(sentBefore);
});

test("log is newest first and Why? reopens the explainer", () => {
  const log: LogEntry[] = [
    { tick: 1, kind: "info", text: "first" },
    { tick: 2, kind: "warning", text: "second", explain: "because" },
  ];
  push({ ...g.view, log });
  const root = mount(
    <>
      <Log />
      <Explainer />
    </>,
  );
  const items = root.querySelectorAll(".log li");
  expect(items[0]!.textContent).toContain("second");
  expect(items[1]!.querySelector("button")).toBeNull();
  flush(() => (items[0]!.querySelector("button") as HTMLButtonElement).click());
  expect(pauseReason.value?.text).toBe("second");
  expect(root.querySelector(".explainer")?.textContent).toContain("because");
});

test("tutorial hint advances when its condition is met", () => {
  const fresh = fixtureGame("p4t4");
  push(fresh.view);
  const root = mount(
    <>
      <TutorialHint />
      <Tutorial />
    </>,
  );
  expect(root.querySelector(".tutorial-hint")?.textContent).toContain("Step 1/8");
  const played = playedGame("p4t4");
  flush(() => {
    w.reply({ type: "world", world: played.world });
    w.reply({ type: "view", view: played.view });
  });
  expect(tutorialUi.value.done).toEqual([0, 1, 2, 3]);
  expect(root.querySelector(".tutorial-hint")?.textContent).toContain("Step 5/8");
  // Done steps stay done after the condition stops holding.
  push(fresh.view);
  expect(root.querySelector(".tutorial-hint")?.textContent).toContain("Step 5/8");
  flush(() => (root.querySelector(".tutorial input") as HTMLInputElement).click());
  expect(tutorialUi.value.hidden).toBe(true);
  expect(root.querySelector(".tutorial-hint")).toBeNull();
});

test("profit history records each report once and round-trips through the snapshot", () => {
  push({ ...g.view, lastReport: { tick: 30, revenue: 5, transit: 1, ixFees: 0, rent: 1, profit: 3 } });
  push({ ...g.view, lastReport: { tick: 30, revenue: 5, transit: 1, ixFees: 0, rent: 1, profit: 3 } });
  push({ ...g.view, lastReport: { tick: 60, revenue: 1, transit: 4, ixFees: 0, rent: 1, profit: -4 } });
  expect(profitHistory.value).toEqual([
    { tick: 30, profit: 3 },
    { tick: 60, profit: -4 },
  ]);
  setTutorialFlag("traceroute", true);
  const snap = uiSnapshot();
  restoreUi(undefined);
  expect(profitHistory.value).toEqual([]);
  restoreUi(JSON.parse(JSON.stringify(snap)));
  expect(uiSnapshot()).toEqual(snap);
  expect(recordProfit(profitHistory.value, null)).toBeNull();
});

test("chart keeps the last 12 months in whole pixels", () => {
  const h = Array.from({ length: 15 }, (_, i) => ({ tick: (i + 1) * 30, profit: i % 2 ? -100 * i : 100 * i }));
  const bars = chartBars(h);
  expect(bars.length).toBe(12);
  for (const b of bars) {
    expect(Number.isInteger(b.y) && Number.isInteger(b.h)).toBe(true);
    expect(b.y >= 0 && b.y + b.h <= CHART_H).toBe(true);
  }
  expect(bars[11]!.positive).toBe(true);
  expect(bars[10]!.positive).toBe(false);
});

test("report shows last month and net worth", () => {
  push({ ...g.view, netWorth: 123_400, lastReport: { tick: 30, revenue: 50_000, transit: 10_000, ixFees: 0, rent: 5_000, profit: 35_000 } });
  const root = mount(<Report />);
  const text = root.textContent ?? "";
  expect(text).toContain("$500");
  expect(text).toContain("-$100");
  expect(text).toContain("$350");
  expect(text).toContain("$1,234");
  expect(root.querySelector("canvas")).not.toBeNull();
});

test("end screen shows results and New game starts a fresh game", () => {
  push({ ...g.view, lastReport: { tick: 30, revenue: 0, transit: 0, ixFees: 0, rent: 0, profit: 700 } });
  push({ ...g.view, lastReport: { tick: 60, revenue: 0, transit: 0, ixFees: 0, rent: 0, profit: 200 } });
  const root = mount(<EndScreen />);
  expect(root.querySelector(".end-screen")).toBeNull();
  push({ ...g.view, ended: true, endReason: "bankrupt", netWorth: -5_000 });
  expect(root.querySelector(".reason")?.textContent).toBe("Bankrupt.");
  expect(root.querySelector(".net-worth")?.textContent).toBe("-$50");
  expect(root.querySelector(".months")?.textContent).toBe("2");
  expect(root.querySelector(".best")?.textContent).toBe("$7");
  flush(() => (root.querySelector("button") as HTMLButtonElement).click());
  expect(w.sent.some((m) => m.type === "new")).toBe(true);
  expect(profitHistory.value).toEqual([]);
});
