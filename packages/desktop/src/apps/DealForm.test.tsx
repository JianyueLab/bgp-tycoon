import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { createGame, encodeState, newState, startDeal, type Target } from "@bgp-tycoon/game";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { directClient } from "../test/util.ts";
import { DealForm } from "./DealForm.tsx";
import { Finance } from "./Finance.tsx";

afterEach(cleanup);
const ui = () => within(document.body);

const TARGET: Target = {
  name: "Kestrel Online",
  asn: 64777,
  revenue: 12_000,
  costs: 7_000,
  customers: [{ id: "k1", name: "Ferngate Hosting", asn: 65101, prefix4: "198.18.10.0/24", prefix6: "2001:db8:a10::/48", device: null, portMbps: 1000, commitMbps: 300, commitRate: 6, burstRate: 7.5, monthsLeft: 10 }],
  suppliers: [],
  flaws: [
    { id: "missing-roa", kind: "missing-roa", subject: "198.18.10.0/24", impact: 8_000 },
    { id: "single-upstream", kind: "single-upstream", subject: "Northline Transit", impact: 10_000 },
  ],
};

/** The real game on day 30 with the deal open and $500,000 in cash. */
function game() {
  const s = newState(1);
  s.day = 30;
  s.cash = 500_000;
  startDeal(s, TARGET);
  const g = createGame();
  g.load(encodeState(s));
  return g;
}

test("report, offer at the asking price with a loan, then the loan in Finance, repaid", async () => {
  const g = game();
  const client = directClient(g);
  const r = render(<DealForm client={client} stamp={0} />);
  const valuation = await waitFor(() => ui().getByRole("table", { name: "Valuation" }));
  expect(within(valuation).getAllByRole("row").map((x) => x.textContent)).toEqual(["Margin a month$5,000", "Valuation (36 months of margin)$180,000", `Their asking price$${g.dealView()!.ask.toLocaleString("en-US")}`]);
  const report = ui().getByRole("form", { name: "Due-diligence report" });
  fireEvent.click(within(report).getByLabelText("Prefixes without a ROA"));
  fireEvent.click(within(report).getByLabelText("Stale static routes"));
  // Notes follow the findings' order on the form: stale static routes come before ROAs.
  fireEvent.change(within(report).getAllByLabelText("Note")[1]!, { target: { value: "no ROA for 198.18.10.0/24" } });
  await act(async () => fireEvent.click(within(report).getByRole("button", { name: "File the report" })));
  expect(client.calls.find((c) => c.method === "submitReport")!.args).toEqual([{ findings: ["missing-roa", "stale-static"], notes: { "missing-roa": "no ROA for 198.18.10.0/24" } }]);
  await waitFor(() => ui().getByRole("form", { name: "Offer" }));
  expect(ui().getByText(/Report filed: 1 findings hold up, 1 do not/)).toBeTruthy();
  expect(within(ui().getByRole("table", { name: "Valuation" })).getByText("Fair price for us").nextElementSibling!.textContent).toBe("$172,000");

  const ask = g.dealView()!.ask;
  const offer = ui().getByRole("form", { name: "Offer" });
  fireEvent.change(within(offer).getByLabelText("Bank loan"), { target: { value: "100000" } });
  await act(async () => fireEvent.click(within(offer).getByRole("button", { name: `Offer their price, $${ask.toLocaleString("en-US")}` })));
  expect(client.calls.find((c) => c.method === "makeOffer")!.args).toEqual([ask, { cash: ask - 100_000, loan: 100_000 }]);
  await waitFor(() => ui().getByText(`Bought on day 30 for $${ask.toLocaleString("en-US")}.`));
  r.unmount();

  render(<Finance client={client} view={g.view()} />);
  await waitFor(() => ui().getByRole("tab", { name: "Loans" }));
  fireEvent.click(ui().getByRole("tab", { name: "Loans" }));
  const row = within(ui().getByRole("table", { name: "Loans" })).getAllByRole("row")[1]!;
  expect(row.textContent).toContain("L-1$100,000$100,0009% a yearday 1038$0");
  fireEvent.change(within(row).getByLabelText("Amount to repay on L-1"), { target: { value: "40000" } });
  await act(async () => fireEvent.click(within(row).getByRole("button", { name: "Repay" })));
  expect(g.financeView().loans[0]!.balance).toBe(60_000);
  expect(ui().getByText(/Repaid \$40,000 of L-1/)).toBeTruthy();
});

test("a refused offer shows the game's reason", async () => {
  const g = game();
  g.submitReport({ findings: [], notes: {} });
  const client = directClient(g);
  render(<DealForm client={client} stamp={0} />);
  const offer = await waitFor(() => ui().getByRole("form", { name: "Offer" }));
  fireEvent.change(within(offer).getByLabelText("Price"), { target: { value: "900000" } });
  await act(async () => fireEvent.click(within(offer).getByRole("button", { name: "Send the offer" })));
  expect(within(offer).getByRole("status").textContent).toBe("not enough cash: $500,000 available");
});

test("no deal yet", async () => {
  const g = createGame();
  g.newGame(1);
  render(<DealForm client={directClient(g)} stamp={0} />);
  await waitFor(() => ui().getByText("No acquisition is under way."));
});
