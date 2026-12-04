/** Contracts with customers and suppliers (M3 plan decision 3). */
import { TextError, tx, type Text } from "@bgp-tycoon/i18n";
import { addWorkingDays, MONTH_DAYS } from "../calendar.ts";
import type { GameState } from "../state.ts";
import type { UpstreamSpec } from "../world/names.ts";

export type Party = "customer" | "supplier";

/** What a quote form (or a supplier's price list) offers. Rates are dollars per Mbps per billing month. */
export interface Quote {
  portMbps: number;
  commitMbps: number;
  commitRate: number;
  burstRate: number;
  termMonths: number;
  /** Working days from signing to delivery. */
  deliveryDays: number;
}

/** A credit owed to a customer, paid on its next invoice. */
export interface SlaCredit {
  day: number;
  amount: number;
  reason: Text;
}

export interface Contract {
  /** `C-<n>`. */
  id: string;
  party: Party;
  /** Display name of the customer or supplier. */
  counterparty: string;
  /** The far-end device whose link to the player carries the contract's traffic, once it exists. */
  device: string | null;
  portMbps: number;
  commitMbps: number;
  commitRate: number;
  burstRate: number;
  termMonths: number;
  /** Signing day and last day of the term. */
  start: number;
  end: number;
  deliveryDue: number;
  /** Dollars per working day delivered late (customers). */
  penaltyPerDay: number;
  /** First billed day: the day the service was delivered; null until then. */
  live: number | null;
  /** Credits not yet invoiced. */
  credits: SlaCredit[];
  /** Days the customer's link was down while live (SLA). */
  outageDays: number[];
  /** Working days delivered late so far. */
  lateDays: number;
  /** M7: the day the player gave notice on a supplier contract: it is not renewed and ends on `end`. */
  notice: number | null;
}

export interface ContractInput {
  party: Party;
  counterparty: string;
  device: string | null;
  quote: Quote;
  penaltyPerDay?: number;
}

/** What is wrong with a quote, or null. */
export function quoteProblem(q: Quote): Text | null {
  const int = (n: number) => Number.isInteger(n);
  if (!int(q.portMbps) || q.portMbps <= 0) return tx("error.quote.port");
  if (!int(q.commitMbps) || q.commitMbps < 0 || q.commitMbps > q.portMbps) return tx("error.quote.commit");
  if (!Number.isFinite(q.commitRate) || q.commitRate < 0 || !Number.isFinite(q.burstRate) || q.burstRate < 0) return tx("error.quote.rates");
  if (!int(q.termMonths) || q.termMonths < 1) return tx("error.quote.term");
  if (!int(q.deliveryDays) || q.deliveryDays < 0) return tx("error.quote.delivery");
  return null;
}

/** Signs a contract from a quote today. Billing starts with `startBilling` once the service is delivered. */
export function signContract(s: GameState, input: ContractInput): Contract {
  const problem = quoteProblem(input.quote);
  if (problem) throw new TextError(tx("error.quote.bad", { problem }));
  const { deliveryDays, ...q } = input.quote;
  const penalty = input.penaltyPerDay ?? 0;
  if (!Number.isFinite(penalty) || penalty < 0) throw new TextError(tx("error.contract.penalty"));
  const c: Contract = {
    id: `C-${s.finance.contracts.length + 1}`,
    party: input.party,
    counterparty: input.counterparty,
    device: input.device,
    ...q,
    start: s.day,
    end: s.day + q.termMonths * MONTH_DAYS - 1,
    deliveryDue: addWorkingDays(s.day, deliveryDays),
    penaltyPerDay: penalty,
    live: null,
    credits: [],
    outageDays: [],
    lateDays: 0,
    notice: null,
  };
  s.finance.contracts.push(c);
  return c;
}

export function contractOf(s: GameState, id: string): Contract {
  const c = s.finance.contracts.find((x) => x.id === id);
  if (!c) throw new TextError(tx("error.contract.none", { id }));
  return c;
}

/** Starts billing on `day` (today by default); a contract already billing keeps its start. */
export function startBilling(s: GameState, id: string, day: number = s.day): void {
  const c = contractOf(s, id);
  c.live ??= day;
}

/** Queues a credit for the customer's next invoice. */
export function addSlaCredit(s: GameState, id: string, amount: number, reason: Text): void {
  if (!Number.isFinite(amount) || amount <= 0) throw new TextError(tx("error.contract.credit"));
  contractOf(s, id).credits.push({ day: s.day, amount: Math.round(amount), reason });
}

export function contractStatus(c: Contract, day: number): "pending" | "live" | "ended" {
  if (day > c.end) return "ended";
  return c.live === null ? "pending" : "live";
}

/** Transit price lists of M1's upstreams: 600 Mbps commits, so a few customers fit before bursting. */
export const TRANSIT: Record<UpstreamSpec["label"], Quote> = {
  A: { portMbps: 1000, commitMbps: 600, commitRate: 1.85, burstRate: 2.5, termMonths: 12, deliveryDays: 0 },
  B: { portMbps: 1000, commitMbps: 600, commitRate: 2.55, burstRate: 3.5, termMonths: 12, deliveryDays: 0 },
  /** M6: the second city's upstream (`city/`). */
  C: { portMbps: 1000, commitMbps: 600, commitRate: 2.1, burstRate: 2.9, termMonths: 12, deliveryDays: 0 },
};

/** Signs upstream `u`'s transit contract and starts billing: called when the upstream is cabled. */
export function signTransit(s: GameState, u: UpstreamSpec): Contract {
  const c = signContract(s, { party: "supplier", counterparty: u.name, device: u.id, quote: TRANSIT[u.label] });
  startBilling(s, c.id);
  return c;
}
