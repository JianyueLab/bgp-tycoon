import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { BANKRUPTCY_DAYS as GAME_BANKRUPTCY_DAYS, MONTH_DAYS as GAME_MONTH_DAYS } from "@bgp-tycoon/game";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import type { FinanceView } from "../rpc.ts";
import { directClient, testGame, UP } from "../test/util.ts";
import { BANKRUPTCY_DAYS, Finance, monthText, MONTH_DAYS } from "./Finance.tsx";
import { translator } from "../i18n.tsx";

afterEach(cleanup);
const ui = () => within(document.body);
const rows = (name: string) => within(ui().getByRole("table", { name })).getAllByRole("row").slice(1);

test("the desktop's constants match the game's", () => {
  expect([MONTH_DAYS, BANKRUPTCY_DAYS]).toEqual([GAME_MONTH_DAYS, GAME_BANKRUPTCY_DAYS]);
  expect(monthText(translator("en"), 2)).toBe("Month 2 (days 29–56)");
});

test("with the real game: P&L, the first month's supplier bills with their lines, contracts and forecast", async () => {
  const game = testGame();
  for (let i = 0; i < 28; i++) game.endDay();
  const client = directClient(game);
  render(<Finance client={client} view={game.view()} />);
  await waitFor(() => ui().getByRole("table", { name: "Profit and loss" }));
  expect(ui().getByText("Days below zero: 0 / 30")).toBeTruthy();
  expect(rows("Profit and loss").map((r) => r.firstElementChild!.textContent)).toEqual(["Month 2 (days 29–56)", "Month 1 (days 1–28)"]);
  fireEvent.click(ui().getByRole("tab", { name: "Bills" }));
  // Only upstream A is cabled on a new game, and with no router configured it carries nothing.
  expect(rows("Bills").map((r) => r.textContent)).toEqual([`B-11supplier bill${UP.name}0 Mbps-$1,110Details`]);
  await act(async () => fireEvent.click(within(rows("Bills")[0]!).getByRole("button", { name: "Details" })));
  const bill = ui().getByRole("region", { name: "Bill B-1" });
  expect(bill.textContent).toContain(`Bill from ${UP.name} — B-1`);
  expect(bill.querySelector("tr.total")!.textContent).toBe("Total$1,110");
  fireEvent.click(ui().getByRole("tab", { name: "Contracts" }));
  expect(rows("Contracts")[0]!.textContent).toBe(`C-1supplier${UP.name}1000 Mbps600 Mbps$1.85/Mbps$2.50/Mbps0 Mbps12 mo, days 1–336live since day 1`);
  fireEvent.click(ui().getByRole("tab", { name: "Forecast" }));
  expect(rows("Forecast").map((r) => r.firstElementChild!.textContent)).toEqual(["Month 2 (days 29–56)", "Month 3 (days 57–84)", "Month 4 (days 85–112)"]);
  fireEvent.click(ui().getByRole("tab", { name: "Ledger" }));
  expect(rows("Ledger").at(-1)!.textContent).toBe("day 1Opening capital$" + (game.financeView().ledger[0]!.amount).toLocaleString("en-US"));
});

test("below zero: a warning with the mornings left; no bills yet", async () => {
  const view: FinanceView = { contracts: [], bills: [], ledger: [], pnl: [{ month: 1, revenue: 0, costs: 900, net: -900 }], forecast: [], belowZeroDays: 5, gameOver: null, loans: [], noticeable: [] };
  render(<Finance client={{ financeView: async () => view, repayLoan: async () => ({}) as never, giveNotice: async () => ({}) as never }} view={{ day: 9, cash: -400 }} />);
  const warning = await waitFor(() => ui().getByRole("alert"));
  expect(warning.textContent).toBe("Days below zero: 5 / 30 — after 25 more mornings below zero the company is bankrupt.");
  expect(ui().getByText("-$400").classList.contains("negative")).toBe(true);
  fireEvent.click(ui().getByRole("tab", { name: "Bills" }));
  expect(ui().getByText(/No bills yet/)).toBeTruthy();
});
