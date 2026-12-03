import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import type { View } from "../rpc.ts";
import { directClient, testGame, type DirectClient } from "../test/util.ts";
import { Calendar } from "./Calendar.tsx";

afterEach(cleanup);

/** Calendar on the real game, re-rendered with every pushed view as the desktop does. */
function Harness({ client, nav }: { client: DirectClient; nav?: string }) {
  const [view, setView] = useState<View | null>(null);
  useEffect(() => {
    const off = client.onView(setView);
    void client.view().then(setView);
    return off;
  }, [client]);
  return <Calendar client={client} view={view} nav={nav} />;
}

function setup() {
  const game = testGame();
  const client = directClient(game);
  const r = render(<Harness client={client} />);
  const grid = () => r.getByRole("table", { name: /^Month \d+$/ });
  const cell = (day: number) => within(grid()).getByRole("button", { name: new RegExp(`^Day ${day}(,|$)`) });
  return { ...r, game, client, grid, cell, details: (day: number) => r.getByRole("region", { name: `Day ${day}` }) };
}

test("a month is four Monday-first weeks; today is selected with its details; weekends are marked", async () => {
  const { getByText, getByRole, grid, cell, details } = setup();
  await waitFor(() => getByText("Month 1 · Q1 · days 1–28"));
  expect([...grid().querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  expect(within(grid()).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("button").map((b) => b.querySelector(".cal-num")!.textContent))[1]).toEqual(["8", "9", "10", "11", "12", "13", "14"]);
  expect(cell(1).getAttribute("aria-pressed")).toBe("true");
  expect(cell(1).className).toContain("today");
  expect(cell(6).className).toContain("weekend");
  expect(details(1).textContent).toContain("Working day · today");
  expect((getByRole("button", { name: "Previous month" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(cell(6));
  expect(details(6).textContent).toContain("Weekend");
});

test("next month shows the bill day; its details list the bills; Today returns", async () => {
  const { getByText, getByRole, cell, details } = setup();
  await waitFor(() => getByText("Month 1 · Q1 · days 1–28"));
  fireEvent.click(getByRole("button", { name: "Next month" }));
  await waitFor(() => getByText("Month 2 · Q1 · days 29–56"));
  expect(cell(29).getAttribute("aria-label")).toBe("Day 29, 1 item");
  expect(within(cell(29)).getByText("Bill day")).toBeDefined();
  // Today is not in this month: the first day is shown.
  expect(details(29).textContent).toContain("1 invoice or bill for month 1");
  fireEvent.click(getByRole("button", { name: "Next month" }));
  await waitFor(() => getByText("Month 3 · Q1 · days 57–84"));
  fireEvent.click(cell(84));
  expect(details(84).textContent).toContain("Quarter end");
  expect(details(84).textContent).toContain("Q1 ends; the CTO grades it and sets objectives on day 85");
  fireEvent.click(getByRole("button", { name: "Today" }));
  await waitFor(() => getByText("Month 1 · Q1 · days 1–28"));
  expect(cell(1).getAttribute("aria-pressed")).toBe("true");
});

test("reminders: added on a day, shown in its cell, saved in the game, deleted; past days take none", async () => {
  const { getByText, getByRole, cell, details, game, client } = setup();
  await waitFor(() => getByText("Month 1 · Q1 · days 1–28"));
  fireEvent.click(cell(3));
  const form = within(details(3)).getByRole("form", { name: "Add reminder" });
  fireEvent.change(within(form).getByLabelText("Note"), { target: { value: "check the transit bill" } });
  fireEvent.click(within(form).getByRole("button", { name: "Add reminder" }));
  await waitFor(() => getByText("Reminder added for day 3."));
  await waitFor(() => expect(cell(3).getAttribute("aria-label")).toBe("Day 3, 1 item"));
  expect(within(cell(3)).getByText("Reminder")).toBeDefined();
  expect(game.calendarView().reminders).toEqual([{ id: "R-1", day: 3, note: "check the transit bill" }]);
  fireEvent.click(within(details(3)).getByRole("button", { name: "Delete reminder: check the transit bill" }));
  await waitFor(() => expect(cell(3).getAttribute("aria-label")).toBe("Day 3"));
  expect(game.calendarView().reminders).toEqual([]);
  // An empty note cannot be sent; a past day offers no form.
  expect((within(details(3)).getByRole("button", { name: "Add reminder" }) as HTMLButtonElement).disabled).toBe(true);
  await client.endDay();
  await client.endDay();
  fireEvent.click(getByRole("button", { name: "Today" }));
  fireEvent.click(cell(1));
  await waitFor(() => expect(details(1).textContent).toContain("Reminders can only be set for today or later."));
  expect(within(details(1)).queryByRole("form")).toBeNull();
});

test("a game error is shown at the form", async () => {
  const { getByText, cell, details, client } = setup();
  await waitFor(() => getByText("Month 1 · Q1 · days 1–28"));
  fireEvent.click(cell(2));
  const form = within(details(2)).getByRole("form", { name: "Add reminder" });
  fireEvent.change(within(form).getByLabelText("Note"), { target: { value: "x".repeat(200) } });
  fireEvent.click(within(form).getByRole("button", { name: "Add reminder" }));
  await waitFor(() => getByText("a reminder note can be at most 120 characters"));
  expect(client.calls.filter((c) => c.method === "addReminder")).toHaveLength(1);
});

test("a new nav shows today's month with today selected", async () => {
  const game = testGame();
  const client = directClient(game);
  const r = render(<Harness client={client} nav="1" />);
  await waitFor(() => r.getByText("Month 1 · Q1 · days 1–28"));
  fireEvent.click(r.getByRole("button", { name: "Next month" }));
  await waitFor(() => r.getByText("Month 2 · Q1 · days 29–56"));
  r.rerender(<Harness client={client} nav="2" />);
  await waitFor(() => r.getByText("Month 1 · Q1 · days 1–28"));
});
