import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { TextError, tx } from "@bgp-tycoon/i18n";
import type { BoardMeeting, BoardView, CapexRequest, EndingStats } from "../rpc.ts";
import { Board } from "./Board.tsx";

afterEach(cleanup);

const STATS: EndingStats = { day: 400, cash: 52_000, revenue: 84_000, marginPct: 12, uptimePct: 99.82, breaches: 3, securityMarks: 1, customers: 9, reputationPct: 61, grades: ["B", "C", "C", "B"], meetings: 1, mood: "concerned" };

const MEETING: BoardMeeting = {
  day: 339, final: false, warning: true, marks: { securityMarks: 1, breaches: 3 },
  months: { from: 1, to: 12 }, revenue: 84_000, prevRevenue: 0, growthPct: null, marginPct: -4, from: 1, to: 338, uptimePct: 97.5, breaches: 3, securityMarks: 1,
  grades: ["B", "C", "C"], okrPoints: 1.3, reputationPct: 35, ratings: { growth: "good", margin: "poor", uptime: "poor", security: "fair", okr: "fair", reputation: "poor" }, score: -2, mood: "concerned",
};

const VIEW: BoardView = { mood: "concerned", capexLimit: 15_000, warning: true, nextMeeting: { day: 675, final: false }, meetings: [MEETING], requests: [], ending: null, freePlay: false, stats: STATS };

test("status, meetings with ratings, the record; the capex form shows the board's refusal, then the request sent", async () => {
  const request: CapexRequest = { id: "BR-1", day: 400, purpose: "order", amount: 20_000, reason: "routers", answerDay: 403, state: "pending", denied: null, expires: null, used: null };
  const sent: [number, string][] = [];
  const client = {
    boardView: async () => VIEW,
    requestCapex: async (amount: number, reason: string) => {
      sent.push([amount, reason]);
      if (amount <= 15_000) throw new TextError(tx("error.board.belowLimit", { amount, limit: 15_000 }));
      return request;
    },
  };
  const r = render(<Board client={client} view={{ day: 400 }} />);
  await waitFor(() => r.getByText("Mood after the last meeting: concerned"));
  r.getByText("Capex limit: $15,000. Larger equipment orders need an approved capex request.");
  r.getByText("The last meeting issued a formal warning: a second one in a row replaces the CEO.");
  r.getByText("Next meeting on day 675; the board pack arrives a week before.");
  const row = within(r.getByRole("table", { name: "Meetings" })).getAllByRole("row")[1]!;
  expect([...row.querySelectorAll("td")].map((c) => c.textContent)).toEqual(["339", "— (good)", "-4% (poor)", "97.5% (poor)", "1 (fair)", "1.3 (fair)", "35% (poor)", "Concerned · formal warning"]);
  expect(within(r.getByRole("table", { name: "Your record" })).getByText("99.82%")).toBeTruthy();
  const form = r.getByRole("form", { name: "Capex request" });
  const [amount, reason] = [within(form).getByLabelText("Amount (USD)"), within(form).getByLabelText("What it is for")];
  fireEvent.change(amount, { target: { value: "12000" } });
  fireEvent.change(reason, { target: { value: "routers" } });
  await act(async () => fireEvent.submit(form));
  expect(within(form).getByRole("status").textContent).toBe("$12,000 is within the capex limit of $15,000: no approval is needed");
  fireEvent.change(amount, { target: { value: "20000" } });
  await act(async () => fireEvent.submit(form));
  expect(within(form).getByRole("status").textContent).toBe("Request BR-1 sent; the board answers on day 403.");
  expect(sent).toEqual([[12_000, "routers"], [20_000, "routers"]]);
});

test("without a limit there is no form; after an ending the status says how it ended", async () => {
  const ended: BoardView = { ...VIEW, capexLimit: null, nextMeeting: null, ending: { kind: "acquired", day: 700, buyer: "Hollow Transit", stats: STATS }, freePlay: true };
  const r = render(<Board client={{ boardView: async () => ended, requestCapex: async () => Promise.reject(new Error("unused")) }} view={{ day: 720 }} />);
  await waitFor(() => r.getByText("Ending on day 700: acquired by Hollow Transit. You are playing on in free play."));
  r.getByText("With no capex limit, no request is needed.");
  expect(r.queryByRole("form")).toBeNull();
});
