import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { MARKET } from "@bgp-tycoon/game";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { m2Done } from "../../../game/src/playkit.ts";
import type { BusinessView, Customer, Enquiry, MailAction, MailView, Quote } from "../rpc.ts";
import { directClient } from "../test/util.ts";
import { Mail } from "./Mail.tsx";
import { draftQuote, monthlyAtDemand } from "./MailActions.tsx";

afterEach(cleanup);
const ui = () => within(document.body);
const market = MARKET.map((m) => ({ ...m }));

const enquiry = (over: Partial<Enquiry> = {}): Enquiry => ({ id: "E-1", customer: "c1", day: 3, demandMbps: 200, requestedDays: 15, requestedTermMonths: 12, state: "open", quote: null, counter: null, dueDay: 17, ...over });
const customer = (over: Partial<Customer> = {}): Customer => ({
  id: "c1", name: "Brightlane Hosting", kind: "hosting", asn: 65011, prefix4: "198.19.1.0/24", prefix6: "2001:db8:c001::/48", demandMbps: 200, device: "cust-c1", contract: "C-3",
  state: "signed", stage: "signed", link4: null, link6: null, peer4: null, peer6: null, filtered: null, misannounce: null, reputationEffect: 0, ...over,
});
const mailOf = (id: string, action: MailAction): MailView => ({ id, thread: `t-${id}`, day: 3, from: "Brightlane Hosting <noc@brightlane.example>", to: "noc", subject: `subject ${id}`, body: "body", read: true, action });

function setup(mail: MailView[], b: BusinessView) {
  const calls: unknown[][] = [];
  const opened: string[] = [];
  const client = {
    businessView: async () => structuredClone(b),
    quote: async (id: string, q: Quote) => (calls.push(["quote", id, q]), { ...b.enquiries[0]!, state: "quoted" as const, quote: q }),
    acceptCounter: async (id: string) => (calls.push(["acceptCounter", id]), { id: "C-3" } as never),
    sendLoa: async (id: string) => void calls.push(["sendLoa", id]),
    renew: async (id: string) => {
      calls.push(["renew", id]);
      throw new Error(`${id} is not up for renewal before day 300`);
    },
  };
  render(<Mail mail={mail} onRead={() => {}} client={client} onOpenTicket={(id) => opened.push(id)} />);
  return { calls, opened };
}
const openThread = (id: string) => act(async () => fireEvent.click(ui().getByText(`subject ${id}`)));

test("a draft quote: the smallest port that carries the demand, half committed at market price", () => {
  const q = draftQuote(enquiry(), market);
  expect(q).toEqual({ portMbps: 1000, commitMbps: 100, commitRate: 6, burstRate: 7.5, termMonths: 12, deliveryDays: 15 });
  expect(draftQuote(enquiry({ demandMbps: 80 }), market).portMbps).toBe(100);
  expect(monthlyAtDemand(enquiry(), q, market)).toEqual({ cost: 1350, market: 1200 });
});

test("quote form: prefilled, editable, sent with the enquiry id; a quoted enquiry shows its state", async () => {
  const { calls } = setup([mailOf("m1", { kind: "quote", enquiry: "E-1" }), mailOf("m2", { kind: "quote", enquiry: "E-2" })], {
    reputation: 0.5, securityMarks: 0, story: 1, customers: [customer({ state: "prospect", stage: null, contract: null })],
    enquiries: [enquiry(), enquiry({ id: "E-2", state: "quoted" })], market,
  });
  await openThread("m1");
  const form = await waitFor(() => ui().getByRole("form", { name: "Quote for E-1" }));
  expect(form.textContent).toContain("they would pay about $1,350 a month; the market price is about $1,200");
  fireEvent.change(within(form).getByLabelText("Commit (Mbps)"), { target: { value: "150" } });
  fireEvent.change(within(form).getByLabelText("Commit rate ($/Mbps)"), { target: { value: "5.5" } });
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Send quote" })));
  expect(calls).toEqual([["quote", "E-1", { portMbps: 1000, commitMbps: 150, commitRate: 5.5, burstRate: 7.5, termMonths: 12, deliveryDays: 15 }]]);
  expect(ui().getByRole("status").textContent).toBe("Quote for E-1 sent. The customer answers next working day.");
  await openThread("m2");
  await waitFor(() => expect(ui().getByText("Enquiry E-2: quote sent; they answer next working day.")).toBeTruthy());
});

test("accept counter-offer, send LOA, open ticket and a refused renewal", async () => {
  const { calls, opened } = setup(
    [mailOf("m1", { kind: "acceptCounter", enquiry: "E-1" }), mailOf("m2", { kind: "sendLoa", contract: "C-3" }), mailOf("m3", { kind: "ticket", ticket: "T-4" }), mailOf("m4", { kind: "renew", contract: "C-3" })],
    { reputation: 0.5, securityMarks: 0, story: 2, customers: [customer()], enquiries: [enquiry({ state: "countered", counter: draftQuote(enquiry(), market) })], market },
  );
  await openThread("m1");
  await act(async () => fireEvent.click(await waitFor(() => ui().getByRole("button", { name: "Accept counter-offer" }))));
  expect(ui().getByRole("status").textContent).toBe("Contract C-3 signed.");
  await openThread("m2");
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "Send LOA to the datacenter" })));
  await openThread("m3");
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "Open ticket T-4" })));
  await openThread("m4");
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "Renew C-3" })));
  expect(ui().getByRole("status").textContent).toBe("C-3 is not up for renewal before day 300");
  expect(calls).toEqual([["acceptCounter", "E-1"], ["sendLoa", "C-3"], ["renew", "C-3"]]);
  expect(opened).toEqual(["T-4"]);
});

test("with the real game: the M3 story's enquiry is quoted from Mail and signed; the LOA goes out from the signed mail", async () => {
  const game = m2Done(1);
  game.endDay();
  const client = directClient(game);
  const r = render(<Mail mail={game.view().mail} onRead={() => {}} client={client} />);
  const rerender = () => r.rerender(<Mail mail={game.view().mail} onRead={() => {}} client={client} />);
  await act(async () => fireEvent.click(ui().getByText(/^Enquiry: 200 Mbps IP transit with BGP/)));
  const form = await waitFor(() => ui().getByRole("form", { name: "Quote for E-1" }));
  // At market price with the commit at the expected peak, the customer accepts.
  fireEvent.change(within(form).getByLabelText("Commit (Mbps)"), { target: { value: "200" } });
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Send quote" })));
  expect(game.businessView().enquiries[0]!.state).toBe("quoted");
  game.endDay();
  rerender();
  await act(async () => fireEvent.click(ui().getByText(/^Signed: 1000 Mbps transit/)));
  await act(async () => fireEvent.click(await waitFor(() => ui().getByRole("button", { name: "Send LOA to the datacenter" }))));
  expect(game.businessView().customers[0]!.stage).toBe("loaSent");
  rerender();
  await waitFor(() => expect(ui().getByText("LOA sent.")).toBeTruthy());
});
