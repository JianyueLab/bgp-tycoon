import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { MARKET } from "@bgp-tycoon/game";
import { tx } from "@bgp-tycoon/i18n";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { m2Done } from "../../../game/src/playkit.ts";
import type { BusinessView, Contract, Customer, Enquiry, FinanceView, MailAction, MailView, Quote, ReviewInput, ReviewView, SideStory, SupplierTicketView } from "../rpc.ts";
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
const mailOf = (id: string, action: MailAction): MailView => ({ id, thread: `t-${id}`, day: 3, from: tx("sender.named", { name: "Brightlane Hosting", address: "noc@brightlane.example" }), to: "noc", subject: tx("common.verbatim", { text: `subject ${id}` }), body: tx("common.verbatim", { text: "body" }), read: true, action });

/** C-3 runs days 1–30, so a renewal request from day 3 belongs to its current term. */
const contract = { id: "C-3", start: 1, end: 30 } as Contract;

function setup(mail: MailView[], b: BusinessView, contracts: Contract[] = [contract]) {
  const calls: unknown[][] = [];
  const opened: string[] = [];
  const raised: SupplierTicketView[] = [];
  const stories: SideStory[] = [
    { id: "slow-internet", state: "active", day: 3, deadline: 11, endDay: null, step: 0, customer: "c1", fault: "F-1", device: null, prefix: null, choice: null },
    { id: "competitor-undercut", state: "active", day: 3, deadline: 8, endDay: null, step: 0, customer: "c1", fault: null, device: null, prefix: null, choice: null },
  ];
  const opt = (id: string) => ({ id, label: tx("common.verbatim", { text: `option ${id}` }) });
  const review: ReviewView = { open: true, days: { first: 2, last: 6 }, rows: [opt("hijackStart")], causes: [opt("hijack"), opt("fibre")], actions: [opt("roa")], improvements: [opt("keepRov")], result: null };
  const client = {
    businessView: async () => structuredClone(b),
    financeView: async () => ({ contracts: structuredClone(contracts) }) as FinanceView,
    quote: async (id: string, q: Quote) => (calls.push(["quote", id, q]), { ...b.enquiries[0]!, state: "quoted" as const, quote: q }),
    acceptCounter: async (id: string) => (calls.push(["acceptCounter", id]), { id: "C-3" } as never),
    sendLoa: async (id: string) => void calls.push(["sendLoa", id]),
    renew: async (id: string) => {
      calls.push(["renew", id]);
      throw new Error(`${id} is not up for renewal before day 300`);
    },
    supplierParties: async () => [{ id: "bit", name: "Bastion IP Transit" }],
    ticketsView: async () => [],
    supplierTickets: async () => structuredClone(raised),
    raiseSupplierTicket: async (party: string, ticket: string | null, note: string) => {
      calls.push(["raiseSupplierTicket", party, ticket, note]);
      const st = { id: "BIT-0001", party, day: 3, ticket, note, state: "open" as const, answerDay: 5 };
      raised.push(st);
      return st;
    },
    sideStories: async () => structuredClone(stories),
    declineSideStory: async (id: string) => {
      calls.push(["declineSideStory", id]);
      stories.find((x) => x.id === id)!.state = "declined";
    },
    chooseSideStory: async (id: string, choice: string) => {
      calls.push(["chooseSideStory", id, choice]);
      Object.assign(stories.find((x) => x.id === id)!, { state: "done", choice });
    },
    reviewView: async () => structuredClone(review),
    submitReview: async (input: ReviewInput) => {
      calls.push(["submitReview", input]);
      const result = { day: 6, input, points: { cause: 30, timeline: 30, actions: 20, improvements: 20 }, score: 100, grade: "A" as const, wrong: { causes: [], timeline: [], actions: [], improvements: [] } };
      Object.assign(review, { open: false, result });
      return result;
    },
    dealView: async () => null,
    submitReport: async () => {
      throw new Error("no deal");
    },
    makeOffer: async () => {
      throw new Error("no deal");
    },
    requestCapex: async () => {
      throw new Error("no deal");
    },
  };
  const r = render(<Mail mail={mail} onRead={() => {}} client={client} onOpenTicket={(id) => opened.push(id)} />);
  /** Re-renders with a fresh mail list, as a view push does. */
  const refresh = () => act(async () => r.rerender(<Mail mail={[...mail]} onRead={() => {}} client={client} onOpenTicket={(id) => opened.push(id)} />));
  return { calls, opened, refresh };
}
const openThread = (id: string) => act(async () => fireEvent.click(ui().getByText(`subject ${id}`)));
const biz = (over: Partial<BusinessView>): BusinessView => ({ reputation: 0.5, securityMarks: 0, story: 2, customers: [customer()], enquiries: [enquiry()], market, ...over });

test("a draft quote: the smallest port that carries the demand, all of it committed at market price", () => {
  const q = draftQuote(enquiry(), market);
  expect(q).toEqual({ portMbps: 1000, commitMbps: 200, commitRate: 6, burstRate: 7.5, termMonths: 12, deliveryDays: 15 });
  expect(draftQuote(enquiry({ demandMbps: 80 }), market)).toMatchObject({ portMbps: 100, commitRate: 8 });
  expect(monthlyAtDemand(enquiry(), { ...q, commitMbps: 100 }, market)).toEqual({ cost: 1350, market: 1200 });
});

test("quote form: prefilled, editable, sent with the enquiry id; a quoted enquiry shows its state", async () => {
  const { calls } = setup(
    [mailOf("m1", { kind: "quote", enquiry: "E-1" }), mailOf("m2", { kind: "quote", enquiry: "E-2" })],
    biz({ story: 1, customers: [customer({ state: "prospect", stage: null, contract: null })], enquiries: [enquiry(), enquiry({ id: "E-2", state: "quoted" })] }),
  );
  await openThread("m1");
  const form = await waitFor(() => ui().getByRole("form", { name: "Quote for E-1" }));
  expect(form.textContent).toContain("they would pay about $1,200 a month; the market price is about $1,200");
  fireEvent.change(within(form).getByLabelText("Commit (Mbps)"), { target: { value: "150" } });
  fireEvent.change(within(form).getByLabelText("Commit rate ($/Mbps)"), { target: { value: "5.5" } });
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Send quote" })));
  expect(calls).toEqual([["quote", "E-1", { portMbps: 1000, commitMbps: 150, commitRate: 5.5, burstRate: 7.5, termMonths: 12, deliveryDays: 15 }]]);
  expect(ui().getByRole("status").textContent).toBe("Quote for E-1 sent. The customer answers next working day.");
  await openThread("m2");
  await waitFor(() => expect(ui().getByText("Enquiry E-2: quote sent; they answer next working day.")).toBeTruthy());
});

test("the quote form starts again from the counter-offer when the customer counters", async () => {
  const b = biz({ story: 1, customers: [customer({ state: "prospect", stage: null, contract: null })] });
  const { refresh } = setup([mailOf("m1", { kind: "quote", enquiry: "E-1" })], b);
  await openThread("m1");
  await waitFor(() => expect((ui().getByLabelText("Commit rate ($/Mbps)") as HTMLInputElement).value).toBe("6"));
  b.enquiries[0] = enquiry({ state: "countered", counter: { ...draftQuote(enquiry(), market), commitRate: 5.4, burstRate: 6.75 } });
  await refresh();
  await waitFor(() => expect((ui().getByLabelText("Commit rate ($/Mbps)") as HTMLInputElement).value).toBe("5.4"));
});

test("accept counter-offer, send LOA, open ticket and a refused renewal", async () => {
  const { calls, opened } = setup(
    [mailOf("m1", { kind: "acceptCounter", enquiry: "E-1" }), mailOf("m2", { kind: "sendLoa", contract: "C-3" }), mailOf("m3", { kind: "ticket", ticket: "T-4" }), mailOf("m4", { kind: "renew", contract: "C-3" })],
    biz({ enquiries: [enquiry({ state: "countered", counter: draftQuote(enquiry(), market) })] }),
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

test("Renew is gone once the contract was renewed or the customer left", async () => {
  setup([mailOf("m1", { kind: "renew", contract: "C-3" })], biz({ customers: [customer({ state: "live", stage: "live" })] }), [{ ...contract, end: 58 }]);
  await openThread("m1");
  await waitFor(() => expect(ui().getByText("Renewed until day 58.")).toBeTruthy());
  expect(ui().queryByRole("button", { name: "Renew C-3" })).toBeNull();
  cleanup();
  setup([mailOf("m1", { kind: "renew", contract: "C-3" })], biz({ customers: [customer({ state: "churned", stage: "live" })] }));
  await openThread("m1");
  await waitFor(() => expect(ui().getByText("C-3 has ended.")).toBeTruthy());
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

test("a party's mail raises a supplier ticket with it, then says when they answer; a side story's mail declines it, then says how it ended", async () => {
  const { calls } = setup([mailOf("m1", { kind: "supplierTicket", party: "bit" }), mailOf("m2", { kind: "sideStory", story: "slow-internet" })], biz({ story: 5 }));
  await openThread("m1");
  const form = await waitFor(() => ui().getByRole("form", { name: "Raise a ticket with Bastion IP Transit" }));
  fireEvent.change(within(form).getByRole("textbox"), { target: { value: "Our prefix is missing from your looking glass." } });
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Raise ticket with Bastion IP Transit" })));
  expect(calls).toContainEqual(["raiseSupplierTicket", "bit", null, "Our prefix is missing from your looking glass."]);
  // One open ticket per party: the form gives way to the answer day.
  await waitFor(() => expect(ui().getByText("BIT-0001 is open with Bastion IP Transit; they answer by day 5.")).toBeTruthy());
  expect(ui().queryByRole("form", { name: "Raise a ticket with Bastion IP Transit" })).toBeNull();
  await openThread("m2");
  await act(async () => fireEvent.click(await waitFor(() => ui().getByRole("button", { name: "Decline" }))));
  expect(calls).toContainEqual(["declineSideStory", "slow-internet"]);
  expect(ui().getByRole("status").textContent).toBe("Declined. Nobody will follow it up.");
  await waitFor(() => expect(ui().getByText("Declined.")).toBeTruthy());
  expect(ui().queryByRole("button", { name: "Decline" })).toBeNull();
});

test("a renewal under threat offers match, improve and let go; an answer sends it and the mail says it is done", async () => {
  const { calls } = setup([mailOf("m1", { kind: "sideStory", story: "competitor-undercut" })], biz({ story: 5 }));
  await openThread("m1");
  await waitFor(() => ui().getByRole("button", { name: "Let them go" }));
  expect(ui().queryByRole("button", { name: "Decline" })).toBeNull();
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "Improve the terms" })));
  expect(calls).toContainEqual(["chooseSideStory", "competitor-undercut", "improve"]);
  expect(ui().getByRole("status").textContent).toBe("Sent. They will answer by mail.");
  await waitFor(() => expect(ui().getByText("Done.")).toBeTruthy());
  expect(ui().queryByRole("button", { name: "Match the price" })).toBeNull();
});

test("the review request's form: causes, a timeline with day and time pickers, actions and improvements; sent once, then its grade", async () => {
  const { calls, refresh } = setup([mailOf("m1", { kind: "review" })], biz({ story: 5 }));
  await openThread("m1");
  const form = await waitFor(() => ui().getByRole("form", { name: "Post-incident review" }));
  fireEvent.click(within(form).getByLabelText("option hijack"));
  fireEvent.change(within(form).getByLabelText("Day"), { target: { value: "5" } });
  fireEvent.change(within(form).getByLabelText("Time"), { target: { value: "18:42" } });
  fireEvent.click(within(form).getByLabelText("option roa"));
  fireEvent.click(within(form).getByLabelText("option keepRov"));
  fireEvent.change(within(form).getByLabelText("Summary (not graded)"), { target: { value: "Hijack via the upstream." } });
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Send the review" })));
  expect(calls).toContainEqual(["submitReview", { causes: ["hijack"], timeline: { hijackStart: { day: 5, minute: 18 * 60 + 42 } }, actions: ["roa"], improvements: ["keepRov"], summary: "Hijack via the upstream." }]);
  // Sent: the form gives way to the grade it got.
  await refresh();
  await waitFor(() => expect(ui().queryByRole("form", { name: "Post-incident review" })).toBeNull());
  expect(ui().getByText("Review sent: grade A, 100 of 100.")).toBeTruthy();
});
