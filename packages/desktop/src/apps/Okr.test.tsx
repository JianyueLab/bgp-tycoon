import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { cleanup, render, waitFor, within } from "@testing-library/react";
import { tx, type MessageKey, type Params } from "@bgp-tycoon/i18n";
import type { OkrView } from "../rpc.ts";
import { Okr } from "./Okr.tsx";

afterEach(cleanup);

const result = (template: string, params: Params, value: number, goal: number, done: boolean, unit = "count") => ({
  template,
  title: tx(`okr.${template}.title` as MessageKey, params),
  params: {},
  value,
  goal,
  done,
  progress: tx(`okr.progress.${unit}` as MessageKey, { value, goal }),
});

const VIEW: OkrView = {
  current: {
    quarter: 3,
    start: 169,
    end: 252,
    results: [
      result("sign-customers", { n: 2 }, 1, 2, false),
      result("sla-breaches", { n: 1 }, 3, 1, false),
      result("cash-floor", { usd: 60_000 }, 66_227, 60_000, true, "usd"),
    ],
    level3Hints: 1,
  },
  history: [{ quarter: 2, start: 85, end: 168, results: [result("dual-fed", { n: 1 }, 1, 1, true), result("cash-floor", { usd: 40_000 }, 38_000, 40_000, false, "usd")], grade: "B", level3Hints: 2, cash: 10_000, reputation: 0.02 }],
  nextQuarterDay: 253,
  level3Total: 5,
};

test("objectives show progress bars; a missed limit shows empty; history lists grades and hints", async () => {
  const r = render(<Okr client={{ okrView: async () => VIEW }} view={{ day: 200 }} />);
  const list = await waitFor(() => r.getByRole("list", { name: "Q3 objectives" }));
  const bars = within(list).getAllByRole("progressbar").map((b) => [b.getAttribute("aria-label"), b.getAttribute("aria-valuenow")]);
  expect(bars).toEqual([
    ["Sign 2 new customers", "50"],
    ["At most 1 customer SLA breach", "0"],
    ["End the quarter with at least $60,000 cash", "100"],
  ]);
  // Values read in their unit, as the game formats them.
  expect([...list.querySelectorAll(".okr-value")].map((v) => v.textContent)).toEqual(["1 / 2", "3 / 1", "$66,227 / $60,000"]);
  expect(r.container.textContent).toContain("Graded on day 253");
  expect(r.container.textContent).toContain("1 of 3 done. 1 reference hint used this quarter (no penalty).");
  expect(r.container.textContent).toContain("5 reference hints used in this game so far.");
  const row = within(r.getByRole("table", { name: "Graded quarters" })).getAllByRole("row")[1]!;
  expect([...row.querySelectorAll("td")].map((c) => c.textContent)).toEqual(["Q2 (days 85–168)", "B", "✓ Add a dual-fed device · ✗ End the quarter with at least $40,000 cash", "$10,000", "+2", "2"]);
});

test("onboarding: no objectives yet", async () => {
  const r = render(<Okr client={{ okrView: async () => ({ current: null, history: [], nextQuarterDay: 85, level3Total: 0 }) }} view={{ day: 3 }} />);
  await waitFor(() => expect(r.container.textContent).toContain("Onboarding: the CTO sets the first objectives on day 85."));
  expect(r.container.textContent).toContain("No graded quarters yet.");
});
