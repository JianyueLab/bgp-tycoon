/** Enquiries, quotes and the customer's decision (M3 plan decision 2). */
import { TextError, tx } from "@bgp-tycoon/i18n";
import { addWorkingDays, streamRand } from "../calendar.ts";
import { quoteProblem, signContract, type Contract, type Quote } from "../finance/contracts.ts";
import type { GameState } from "../state.ts";
import { customerOf, deviceIdOf } from "./customers.ts";
import { enquiryMail, signedMail, answerMail } from "./mails.ts";
import { send } from "../mail.ts";
import { openProvisioningTicket } from "./tickets.ts";
import type { Customer, Enquiry } from "./types.ts";

/** Market commit price, dollars per Mbps per month, by commit band (the first band whose limit holds). */
export const MARKET: readonly { maxCommitMbps: number | null; rate: number }[] = [
  { maxCommitMbps: 100, rate: 8 },
  { maxCommitMbps: 500, rate: 6 },
  { maxCommitMbps: 1000, rate: 4.5 },
  { maxCommitMbps: null, rate: 3.5 },
];

export function marketRate(mbps: number): number {
  return MARKET.find((b) => b.maxCommitMbps === null || mbps <= b.maxCommitMbps)!.rate;
}

export const ACCEPT_SCORE = 0.6;
export const COUNTER_SCORE = 0.4;
/** Seeded noise added to every decision score: ±0.05. */
export const NOISE = 0.05;
/** Working days a prospect waits for a quote (or an answer to its counter) before going elsewhere. */
export const ENQUIRY_DAYS = 10;

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/**
 * How much the customer likes a quote, before noise: half price (the monthly cost at its expected use against the
 * market), a quarter reputation, a quarter delivery time; −0.1 for a term other than asked (longer ties it in,
 * shorter means renegotiating soon). A port too small for its demand scores 0.
 */
export function quoteScore(e: Pick<Enquiry, "demandMbps" | "requestedDays" | "requestedTermMonths">, q: Quote, reputation: number): number {
  if (q.portMbps < e.demandMbps) return 0;
  const cost = q.commitMbps * q.commitRate + Math.max(0, e.demandMbps - q.commitMbps) * q.burstRate;
  const ratio = cost / (e.demandMbps * marketRate(Math.max(q.commitMbps, e.demandMbps)));
  const price = clamp((1.3 - ratio) / 0.6);
  const delivery = q.deliveryDays <= e.requestedDays ? 1 : clamp(1 - (q.deliveryDays - e.requestedDays) / e.requestedDays);
  return 0.5 * price + 0.25 * clamp(reputation) + 0.25 * delivery - (q.termMonths !== e.requestedTermMonths ? 0.1 : 0);
}

export type Decision = "accept" | "counter" | "decline";

/** Accept from 0.6, counter (once) from 0.4, otherwise decline. */
export function decide(score: number, mayCounter: boolean): Decision {
  if (score >= ACCEPT_SCORE) return "accept";
  return score >= COUNTER_SCORE && mayCounter ? "counter" : "decline";
}

const cents = (x: number) => Math.round(x * 100) / 100;
/** The customer's counter-offer: both rates 10% lower. */
export const counterOf = (q: Quote): Quote => ({ ...q, commitRate: cents(q.commitRate * 0.9), burstRate: cents(q.burstRate * 0.9) });

/** Late-delivery penalty per working day: a fortieth of the monthly commit charge, at least $25. */
export const penaltyFor = (q: Quote): number => Math.max(25, Math.round((q.commitMbps * q.commitRate) / 40));

export function enquiryOf(s: GameState, id: string): Enquiry {
  const e = s.business.enquiries.find((x) => x.id === id);
  if (!e) throw new TextError(tx("error.sales.noEnquiry", { id }));
  return e;
}

/** A prospect's enquiry arrives today by mail. */
export function openEnquiry(s: GameState, c: Customer, opts: { requestedDays: number; requestedTermMonths: number }): Enquiry {
  const e: Enquiry = {
    id: `E-${s.business.enquiries.length + 1}`,
    customer: c.id,
    day: s.day,
    demandMbps: c.demandMbps,
    requestedDays: opts.requestedDays,
    requestedTermMonths: opts.requestedTermMonths,
    state: "open",
    quote: null,
    counter: null,
    dueDay: addWorkingDays(s.day, ENQUIRY_DAYS),
  };
  s.business.enquiries.push(e);
  send(s, enquiryMail(s, c, e));
  return e;
}

/** Sends a quote; the customer answers by mail the next working day. */
export function quote(s: GameState, id: string, q: Quote): Enquiry {
  const e = enquiryOf(s, id);
  if (e.state !== "open" && e.state !== "countered") throw new TextError(tx("error.sales.noQuote", { id, state: e.state }));
  const problem = quoteProblem(q);
  if (problem) throw new TextError(tx("error.quote.bad", { problem }));
  e.quote = { ...q };
  e.state = "quoted";
  e.dueDay = addWorkingDays(s.day, 1);
  customerOf(s, e.customer).state = "quoted";
  return e;
}

/** Signs the contract for an accepted quote and opens provisioning. */
function sign(s: GameState, e: Enquiry, q: Quote): Contract {
  const c = customerOf(s, e.customer);
  const contract = signContract(s, { party: "customer", counterparty: c.name, device: deviceIdOf(c), quote: q, penaltyPerDay: penaltyFor(q) });
  e.state = "accepted";
  c.contract = contract.id;
  c.device = deviceIdOf(c);
  c.state = "signed";
  c.stage = "signed";
  const ticket = openProvisioningTicket(s, c, contract);
  send(s, signedMail(s, c, contract, ticket.id));
  return contract;
}

/** Accepts the customer's counter-offer: signs at once. */
export function acceptCounter(s: GameState, id: string): Contract {
  const e = enquiryOf(s, id);
  if (e.state !== "countered" || !e.counter) throw new TextError(tx("error.sales.noCounter", { id }));
  return sign(s, e, e.counter);
}

/** Morning: answers to quotes due today, and enquiries left unanswered too long. */
export function salesMorning(s: GameState): void {
  for (const e of s.business.enquiries) {
    const c = customerOf(s, e.customer);
    if (e.state === "quoted" && e.dueDay <= s.day) {
      const noise = (streamRand(s.business.rng.business)() * 2 - 1) * NOISE;
      const d = decide(quoteScore(e, e.quote!, s.business.reputation) + noise, e.counter === null);
      if (d === "accept") sign(s, e, e.quote!);
      else if (d === "counter") {
        e.state = "countered";
        e.counter = counterOf(e.quote!);
        e.dueDay = addWorkingDays(s.day, ENQUIRY_DAYS);
        c.state = "prospect";
        send(s, answerMail(s, c, e, "counter"));
      } else {
        e.state = "declined";
        c.state = "churned";
        send(s, answerMail(s, c, e, "decline"));
      }
    } else if ((e.state === "open" || e.state === "countered") && s.day > e.dueDay) {
      e.state = "expired";
      c.state = "churned";
      send(s, answerMail(s, c, e, "expired"));
    }
  }
}
