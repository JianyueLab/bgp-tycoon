import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { render } from "preact";
import { act } from "preact/test-utils";
import { SIM_VERSION } from "@bgp-tycoon/sim";
import type { FetchLike } from "../api.ts";
import type { ToWorker } from "../protocol.ts";
import { SAVE_KEY, writeSave, type SaveData } from "../save.ts";
import { connect, dailyDate } from "../store.ts";
import { Start } from "./Start.tsx";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

let root: HTMLElement;
let sent: ToWorker[];
beforeEach(() => {
  localStorage.clear();
  root = document.createElement("div");
  document.body.append(root);
  sent = [];
  connect({ onmessage: null, postMessage: (m) => sent.push(m) });
});
afterEach(() => {
  render(null, root);
  root.remove();
});

const fakeSave = (version = SIM_VERSION) =>
  ({ version, seed: "abc", state: { tick: 42 }, log: [], ui: { t: 1 } }) as unknown as SaveData;

function buttons(): HTMLButtonElement[] {
  return [...root.querySelectorAll("button")];
}

const flush = () => act(() => Bun.sleep(0));

function fakeFetch(routes: Record<string, unknown>): FetchLike {
  return async (input) => {
    const path = input.split("?")[0]!;
    return path in routes ? Response.json(routes[path]) : Response.json({ error: { code: "not_found", message: "Not found" } }, { status: 404 });
  };
}

test("no save: no Continue; daily challenge enabled", () => {
  render(<Start />, root);
  expect(buttons().some((b) => b.textContent === "Continue")).toBe(false);
  expect(buttons().find((b) => b.textContent === "Daily challenge")!.disabled).toBe(false);
});

test("Daily challenge starts today's seed and marks the run daily", async () => {
  render(<Start fetchFn={fakeFetch({ "/daily": { date: "2026-12-01", seed: "dseed", simVersion: SIM_VERSION } })} />, root);
  buttons().find((b) => b.textContent === "Daily challenge")!.click();
  await flush();
  expect(sent[0]).toEqual({ type: "new", seed: "dseed" });
  expect(dailyDate.value).toBe("2026-12-01");
});

test("Daily challenge refuses a server on another sim version", async () => {
  render(<Start fetchFn={fakeFetch({ "/daily": { date: "2026-12-01", seed: "dseed", simVersion: "0" } })} />, root);
  buttons().find((b) => b.textContent === "Daily challenge")!.click();
  await flush();
  expect(sent).toEqual([]);
  expect(root.textContent).toContain("Reload the page");
});

test("Leaderboard shows today's board", async () => {
  const entries = [{ rank: 1, nickname: "alice", score: 12_300, endReason: "time", submittedAt: 0 }];
  render(
    <Start fetchFn={fakeFetch({ "/daily": { date: "2026-12-01", seed: "s", simVersion: SIM_VERSION }, "/leaderboard": { date: "2026-12-01", simVersion: SIM_VERSION, entries } })} />,
    root,
  );
  buttons().find((b) => b.textContent === "Leaderboard")!.click();
  await flush();
  await flush();
  expect(root.querySelector(".leaderboard")!.textContent).toContain("alice");
  expect(root.querySelector(".leaderboard")!.textContent).toContain("$123");
});

test("New free play starts with the edited seed and drops the old save", () => {
  writeSave(fakeSave());
  render(<Start />, root);
  const input = root.querySelector("input")!;
  expect(input.value).toMatch(/^[0-9a-z]{8}$/);
  input.value = " my-seed ";
  act(() => void input.dispatchEvent(new Event("input", { bubbles: true })));
  root.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  expect(sent[0]).toEqual({ type: "new", seed: "my-seed" });
  expect(localStorage.getItem(SAVE_KEY)).toBeNull();
});

test("Continue appears for a current save and hands it to onContinue", () => {
  writeSave(fakeSave());
  let got: SaveData | null = null;
  render(<Start onContinue={(s) => (got = s)} />, root);
  expect(root.textContent).toContain("Seed abc");
  buttons().find((b) => b.textContent === "Continue")!.click();
  expect(got!.seed).toBe("abc");
});

test("default Continue loads the save into the worker", () => {
  writeSave(fakeSave());
  render(<Start />, root);
  buttons().find((b) => b.textContent === "Continue")!.click();
  expect(sent[0]!.type).toBe("load");
});

test("an old-version save is discarded with a notice", () => {
  writeSave(fakeSave("0"));
  render(<Start />, root);
  expect(buttons().some((b) => b.textContent === "Continue")).toBe(false);
  expect(root.textContent).toContain("discarded");
  expect(localStorage.getItem(SAVE_KEY)).toBeNull();
});
