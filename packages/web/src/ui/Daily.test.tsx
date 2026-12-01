import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { render } from "preact";
import { act } from "preact/test-utils";
import { SIM_VERSION, createEngine } from "@bgp-tycoon/sim";
import type { FetchLike } from "../api.ts";
import { snapshot } from "../store.ts";
import { DailySubmit, NICKNAME_KEY } from "./Daily.tsx";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

let root: HTMLElement;
let posted: unknown[];
let fetchFn: FetchLike;
beforeEach(() => {
  localStorage.clear();
  root = document.createElement("div");
  document.body.append(root);
  snapshot.value = { state: createEngine("dseed").state, log: [] };
  posted = [];
  fetchFn = async (input, init) => {
    if (input === "/runs") {
      posted.push(JSON.parse(init!.body as string));
      return Response.json({ date: "2026-12-01", simVersion: SIM_VERSION, score: 4200, hash: "h", endReason: "time", rank: 1 });
    }
    return Response.json({ date: "2026-12-01", simVersion: SIM_VERSION, entries: [{ rank: 1, nickname: "bob", score: 4200, endReason: "time", submittedAt: 0 }] });
  };
});
afterEach(() => {
  render(null, root);
  root.remove();
  snapshot.value = null;
});

const flush = () => act(() => Bun.sleep(0));

function type(value: string): void {
  const input = root.querySelector("input")!;
  input.value = value;
  act(() => void input.dispatchEvent(new Event("input", { bubbles: true })));
}

const submitButton = () => root.querySelector<HTMLButtonElement>("button[type=submit]")!;

test("Submit is disabled until the nickname is valid, with the reason shown", () => {
  render(<DailySubmit date="2026-12-01" fetchFn={fetchFn} />, root);
  expect(submitButton().disabled).toBe(true);
  expect(root.querySelector(".invalid")).toBeNull();
  type("bad<name>");
  expect(submitButton().disabled).toBe(true);
  expect(root.querySelector(".invalid")!.textContent).toContain("letters, digits");
  type("x".repeat(25));
  expect(root.querySelector(".invalid")!.textContent).toContain("24");
  type("   ");
  expect(submitButton().disabled).toBe(true);
  type(" bob ");
  expect(submitButton().disabled).toBe(false);
  expect(root.querySelector(".invalid")).toBeNull();
});

test("the nickname is remembered", () => {
  localStorage.setItem(NICKNAME_KEY, "carol");
  render(<DailySubmit date="2026-12-01" fetchFn={fetchFn} />, root);
  expect(root.querySelector("input")!.value).toBe("carol");
});

test("Submit posts the run and shows the server score, rank and leaderboard", async () => {
  render(<DailySubmit date="2026-12-01" fetchFn={fetchFn} />, root);
  type(" bob ");
  root.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await flush();
  await flush();
  expect(posted).toEqual([{ nickname: "bob", seed: "dseed", simVersion: SIM_VERSION, actions: [], claimedScore: expect.any(Number) }]);
  expect(localStorage.getItem(NICKNAME_KEY)).toBe("bob");
  expect(root.querySelector(".submitted")!.textContent).toContain("rank 1");
  expect(root.querySelector(".leaderboard tr.me")!.textContent).toContain("bob");
});

test("a server refusal is shown and the form stays", async () => {
  const refuse: FetchLike = async () => Response.json({ error: { code: "run_not_finished", message: "Run has not ended" } }, { status: 400 });
  render(<DailySubmit date="2026-12-01" fetchFn={refuse} />, root);
  type("bob");
  root.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await flush();
  expect(root.textContent).toContain("Run has not ended");
  expect(submitButton().disabled).toBe(false);
});
