/** The business layer: customers, sales, provisioning, tickets, the generator and the M3 story (spec §8). */
import type { NetState } from "@bgp-tycoon/net";
import { faultsCheck, faultsMorning } from "../faults/index.ts";
import { sideCheck, sideMorning } from "../side/index.ts";
import type { GameState } from "../state.ts";
import { generatorMorning } from "./generator.ts";
import { leaksCheck, leaksMorning } from "./leaks.ts";
import { provisionCheck, provisioningMorning } from "./provisioning.ts";
import { storyCheck, storyMorning } from "./story.ts";
import { chapterCheck } from "../ix/story.ts";
import { chapter6Check } from "../city/story.ts";
import { ch5Check } from "../ch5/story.ts";
import { ch7Check } from "../ch7/story.ts";
import { MARKET, salesMorning } from "./sales.ts";
import { ticketsMorning } from "./tickets.ts";
import type { BusinessState, Customer, Enquiry, ServiceTicket, StoryStep } from "./types.ts";

export * from "./types.ts";
export { customerOf, customerResources, deviceIdOf, xcIdOf } from "./customers.ts";
export { acceptCounter, decide, marketRate, MARKET, quote, quoteScore, counterOf, penaltyFor, ACCEPT_SCORE, COUNTER_SCORE } from "./sales.ts";
export { customerByContract, customerUp, foreign, importFiltered, sendLoa, unfilteredFamilies } from "./provisioning.ts";
export { misannounce, LEAK_DAYS } from "./leaks.ts";
export { generatorOn, renew, RENEWAL_NOTICE } from "./generator.ts";
export { customerFlows } from "./flows.ts";

export function newBusiness(seed: number): BusinessState {
  return {
    rng: { business: { state: (seed ^ 0x42495a00) >>> 0 }, faults: { state: (seed ^ 0x46415500) >>> 0 } },
    reputation: 0.5,
    securityMarks: 0,
    customers: [],
    enquiries: [],
    tickets: [],
    supplierMaintenance: [],
    story: 0,
    storyCustomer: null,
  };
}

/** Morning, before the physical state settles: customer answers, provisioning confirmations, leaks, faults and supplier answers, SLA clocks, then the generator. */
export function businessMorning(s: GameState): void {
  storyMorning(s);
  salesMorning(s);
  provisioningMorning(s);
  leaksMorning(s);
  faultsMorning(s);
  sideMorning(s);
  ticketsMorning(s);
  generatorMorning(s);
}

/** After the network was recomputed: simulation-checked progress (provisioning, leak and fault tickets, side stories, the M3 story and chapter 4). */
export function businessCheck(s: GameState, net: NetState): void {
  provisionCheck(s, net);
  leaksCheck(s, net);
  faultsCheck(s, net);
  sideCheck(s, net);
  storyCheck(s, net);
  chapterCheck(s, net);
  chapter6Check(s, net);
  ch5Check(s, net);
  ch7Check(s, net);
}

/** What the desktop shows of the business: reputation, customers, enquiries and the market price table. */
export interface BusinessView {
  reputation: number;
  securityMarks: number;
  /** M3 story step (0 not started … 5 done). */
  story: StoryStep;
  customers: Customer[];
  enquiries: Enquiry[];
  market: { maxCommitMbps: number | null; rate: number }[];
}

export function businessView(s: GameState): BusinessView {
  const b = s.business;
  return structuredClone({ reputation: b.reputation, securityMarks: b.securityMarks, story: b.story, customers: b.customers, enquiries: b.enquiries, market: MARKET.map((m) => ({ ...m })) });
}

/** Tickets as the Tickets app shows them, newest first. Fault tickets carry the symptom only, never the cause. */
export function ticketsView(s: GameState): ServiceTicket[] {
  return structuredClone([...s.business.tickets].reverse());
}
