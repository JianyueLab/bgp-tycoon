/** The business layer: customers, sales, provisioning, tickets, the generator and the M3 story (spec §8). */
import type { Flow, NetState } from "@bgp-tycoon/net";
import type { GameState } from "../state.ts";
import type { UpstreamSpec } from "../world/names.ts";
import { firstHost } from "./customers.ts";
import { faultsMorning } from "./faults.ts";
import { generatorMorning } from "./generator.ts";
import { leaksCheck, leaksMorning } from "./leaks.ts";
import { provisionCheck, provisioningMorning } from "./provisioning.ts";
import { storyCheck, storyMorning } from "./story.ts";
import { chapterCheck } from "../ix/story.ts";
import { MARKET, salesMorning } from "./sales.ts";
import { ticketsMorning } from "./tickets.ts";
import type { BusinessState, Customer, Enquiry, ServiceTicket, StoryStep } from "./types.ts";

export * from "./types.ts";
export { customerOf, customerResources, deviceIdOf, xcIdOf } from "./customers.ts";
export { acceptCounter, decide, marketRate, MARKET, quote, quoteScore, counterOf, penaltyFor, ACCEPT_SCORE, COUNTER_SCORE } from "./sales.ts";
export { customerByContract, customerUp, foreign, importFiltered, sendLoa, unfilteredFamilies } from "./provisioning.ts";
export { misannounce, LEAK_DAYS } from "./leaks.ts";
export { FAULTS, FAULT_CHANCE, openFault, ticketAction, type FaultTemplate, type TicketActionResult } from "./faults.ts";
export { generatorOn, renew, RENEWAL_NOTICE } from "./generator.ts";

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

/** Morning, before the physical state settles: customer answers, provisioning confirmations, leaks, SLA clocks, then the generator. */
export function businessMorning(s: GameState): void {
  storyMorning(s);
  salesMorning(s);
  provisioningMorning(s);
  leaksMorning(s);
  faultsMorning(s);
  ticketsMorning(s);
  generatorMorning(s);
}

/** After the network was recomputed: simulation-checked progress (provisioning, leak tickets, the M3 story and chapter 4). */
export function businessCheck(s: GameState, net: NetState): void {
  provisionCheck(s, net);
  leaksCheck(s, net);
  storyCheck(s, net);
  chapterCheck(s, net);
}

/** Share of a customer's demand that flows towards it (the rest flows from it to the Internet). */
const INBOUND: Record<Customer["kind"], number> = { hosting: 0.2, eyeball: 0.8, enterprise: 0.5, "enterprise-vx": 0.5 };

/**
 * Today's customer traffic for Monitor: the remote Internet behind both upstreams sends to each connected
 * customer, and each customer sends towards the Internet: even-indexed customers towards the first upstream's
 * network, odd-indexed ones towards the second's, so outbound traffic spreads over both. A daily swing of ±15% around the demand
 * keeps the 95th percentile honest. Flows without a route are dropped by the network core.
 */
export function customerFlows(s: GameState): Flow[] {
  const [a, b] = s.names.upstreams as [UpstreamSpec, UpstreamSpec];
  return s.business.customers.flatMap((c, i): Flow[] => {
    if (c.device === null || c.state === "churned" || !s.world.ai.some((d) => d.id === c.device)) return [];
    const swing = 0.85 + (0.3 * ((s.day * 37 + i * 11) % 13)) / 12;
    const mbps = c.demandMbps * swing;
    const inbound = mbps * INBOUND[c.kind];
    const out = i % 2 === 0 ? a : b;
    return [
      { src: a.remote, dst: firstHost(c.prefix4), mbps: inbound / 2 },
      { src: b.remote, dst: firstHost(c.prefix4), mbps: inbound / 2 },
      { src: c.device, dst: firstHost(out.specific4), mbps: mbps - inbound },
    ];
  });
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

/** Tickets as the Tickets app shows them, newest first. Options never say which one is right. */
export function ticketsView(s: GameState): ServiceTicket[] {
  return structuredClone([...s.business.tickets].reverse());
}
