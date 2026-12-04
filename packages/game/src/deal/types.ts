/**
 * M7 Task 2 (deal and finance): the acquisition target as the deal sees it, and the deal's state stored in
 * `GameState.deal`. Plain JSON. The acquired network's generator (`acq/`) produces a `Target`; chapter 7 hands it to
 * `startDeal`, which keeps its own copy.
 */
import type { Quote } from "../finance/contracts.ts";

/**
 * Every finding the due-diligence form offers, in its order. A target's flaws use some of these kinds; the rest are
 * there to be ruled out (ticking one the target does not have is a false positive).
 */
export const FINDING_KINDS = [
  /** A customer BGP session with no import filter (anything the customer sends is accepted). */
  "no-import-filter",
  /** Static routes to customers or next hops that no longer exist. */
  "stale-static",
  /** The target's prefixes (or some of them) have no ROA. */
  "missing-roa",
  /** One upstream, one session: no transit redundancy. */
  "single-upstream",
  /** A large customer's contract ends within three months. */
  "expiring-contract",
  /** eBGP sessions without a prefix limit. */
  "no-prefix-limit",
  /** IRR route objects missing or pointing at the wrong origin. */
  "stale-irr",
  /** Customers behind on their invoices. */
  "overdue-invoices",
] as const;

export type FindingKind = (typeof FINDING_KINDS)[number];

/** One real problem of the target. */
export interface TargetFlaw {
  /** Unique within the target, e.g. `no-import-filter:cr1:cust4`. */
  id: string;
  kind: FindingKind;
  /** Where it is, as the data room or the router shows it: a hostname, customer name, prefix or contract number. */
  subject: string;
  /** Dollars the flaw takes off a fair price once found. */
  impact: number;
}

/** A customer of the target: its contract moves to the player at closing. */
export interface TargetCustomer {
  /** Unique within the target. */
  id: string;
  name: string;
  asn: number;
  prefix4: string;
  prefix6: string;
  /** The customer's AI router on the network (its traffic bills the contract's burst), or null. */
  device: string | null;
  portMbps: number;
  commitMbps: number;
  /** Dollars per Mbps per billing month. */
  commitRate: number;
  burstRate: number;
  /** Billing months left on its contract at closing (1 or more). */
  monthsLeft: number;
}

/** A supplier contract of the target (its upstream's transit): it moves to the player at closing. */
export interface TargetSupplier {
  name: string;
  /** The supplier's device on the network, or null. */
  device: string | null;
  quote: Quote;
  monthsLeft: number;
}

/** The company for sale, as the data room describes it. */
export interface Target {
  name: string;
  asn: number;
  /** Monthly revenue and costs from the target's financials, dollars. */
  revenue: number;
  costs: number;
  customers: TargetCustomer[];
  suppliers: TargetSupplier[];
  flaws: TargetFlaw[];
}

/** What the due-diligence form sends. */
export interface ReportInput {
  /** Finding kinds the player ticked. */
  findings: FindingKind[];
  /** Free text per ticked kind (not graded). */
  notes: Partial<Record<FindingKind, string>>;
}

/** The graded report: findings against the target's real flaws. */
export interface ReportResult {
  day: number;
  input: ReportInput;
  /** Ticked kinds the target has. */
  truePositives: FindingKind[];
  /** Ticked kinds the target does not have. */
  falsePositives: FindingKind[];
  /** Kinds the target has that were not ticked. */
  missed: FindingKind[];
  /** Dollars the found flaws take off the price. */
  discount: number;
  /** 0–100. */
  score: number;
}

export type Financing = { cash: number; loan: number };

/** One round of negotiation: the player's offer and how the seller answered. */
export interface Round {
  day: number;
  offer: number;
  financing: Financing;
  answer: "accept" | "counter" | "walk";
  /** The seller's counter-offer, when it countered. */
  counter: number | null;
}

/** A bank loan: interest on what is still owed, paid at the start of every billing month; the rest is due at the end of the term. */
export interface Loan {
  /** `L-<n>`. */
  id: string;
  /** Dollars borrowed, and still owed. */
  principal: number;
  balance: number;
  /** Yearly rate, e.g. 0.09. */
  rate: number;
  /** Day borrowed. */
  start: number;
  /** Interest is paid up to (not including) this day. */
  paidTo: number;
  /** Day the balance is repaid, if not earlier. */
  due: number;
  /** Interest paid so far, dollars. */
  interestPaid: number;
  /** Day the balance reached zero. */
  repaid: number | null;
}

/**
 * - `diligence`: the data room is open; the report is due.
 * - `negotiating`: offers go to the seller (up to `MAX_ROUNDS`).
 * - `walked`: the seller broke off; it talks again from `reopenDay`.
 * - `closed`: bought; the customers' contracts are the player's.
 */
export type DealPhase = "diligence" | "negotiating" | "walked" | "closed";

export interface DealState {
  /** Seeded stream for the seller's decisions. */
  rng: { state: number };
  target: Target;
  phase: DealPhase;
  started: number;
  report: ReportResult | null;
  /** The seller's asking price now (its last counter, or the opening ask). */
  ask: number;
  /** The lowest price the seller takes, set when the report is filed; the player never sees it. */
  floor: number | null;
  /** Rounds of the current approach. */
  rounds: Round[];
  /** Times the seller walked away. */
  walks: number;
  reopenDay: number | null;
  /** Price paid and the day, once closed. */
  price: number | null;
  closedDay: number | null;
  /** Contract ids the closing created (customers, then suppliers). */
  contracts: string[];
}
