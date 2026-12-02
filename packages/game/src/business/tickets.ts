/** Service tickets: provisioning, fault and security tickets with an SLA in working days (spec §8). */
import { TextError, tx, type Text } from "@bgp-tycoon/i18n";
import { addWorkingDays, isWorkingDay } from "../calendar.ts";
import { addSlaCredit, type Contract } from "../finance/contracts.ts";
import type { GameState } from "../state.ts";
import { customerOf } from "./customers.ts";
import type { Customer, Priority, ServiceTicket, TicketOption, TicketType } from "./types.ts";

/** Reputation changes. */
export const REPUTATION = { resolved: 0.02, breach: -0.05, lateDay: -0.01, live: 0.03, securityMark: -0.1, churn: -0.02 } as const;

export function adjustReputation(s: GameState, c: Customer | null, delta: number): void {
  s.business.reputation = Math.round(Math.min(1, Math.max(0, s.business.reputation + delta)) * 1000) / 1000;
  if (c) c.reputationEffect = Math.round((c.reputationEffect + delta) * 1000) / 1000;
}

export function ticketOf(s: GameState, id: string): ServiceTicket {
  const t = s.business.tickets.find((x) => x.id === id);
  if (!t) throw new TextError(tx("error.ticket.none", { ticket: id }));
  return t;
}

export interface TicketInput {
  type: TicketType;
  priority: Priority;
  subject: Text;
  body: Text;
  customer: Customer | null;
  dueDay: number;
  template?: string;
  options?: Omit<TicketOption, "tried">[];
}

export function openTicket(s: GameState, input: TicketInput): ServiceTicket {
  const t: ServiceTicket = {
    id: `T-${s.business.tickets.length + 1}`,
    type: input.type,
    priority: input.priority,
    subject: input.subject,
    body: input.body,
    customer: input.customer?.id ?? null,
    devices: input.customer?.device ? [input.customer.device] : [],
    opened: s.day,
    dueDay: input.dueDay,
    state: "open",
    breached: false,
    resolvedDay: null,
    template: input.template ?? null,
    options: (input.options ?? []).map((o) => ({ ...o, tried: false })),
    waitUntil: null,
    log: [{ day: s.day, text: tx("ticket.log.opened") }],
  };
  s.business.tickets.push(t);
  return t;
}

/** Provisioning: due on the contract's delivery day; resolved by the simulation once the customer is live. */
export function openProvisioningTicket(s: GameState, c: Customer, contract: Contract): ServiceTicket {
  return openTicket(s, {
    type: "provisioning",
    priority: "normal",
    subject: tx("ticket.provision.subject", { name: c.name, port: contract.portMbps, asn: c.asn }),
    body: tx("ticket.provision.body", { name: c.name, port: contract.portMbps, due: contract.deliveryDue }),
    customer: c,
    dueDay: contract.deliveryDue,
  });
}

export function resolveTicket(s: GameState, t: ServiceTicket, text: Text): void {
  if (t.state === "resolved") return;
  t.state = "resolved";
  t.resolvedDay = s.day;
  t.waitUntil = null;
  t.log.push({ day: s.day, text });
  const c = t.customer ? customerOf(s, t.customer) : null;
  if (!t.breached && t.type !== "provisioning") adjustReputation(s, c, REPUTATION.resolved);
}

/** The ticket waits (on the datacenter, the customer) or is open again. */
export function setWaiting(s: GameState, t: ServiceTicket, waiting: boolean, text: Text): void {
  const next = waiting ? "waiting" : "open";
  if (t.state === "resolved" || t.state === next) return;
  t.state = next;
  t.log.push({ day: s.day, text });
}

/** SLA credit for a breached ticket: 5% of the monthly commit charge, at least $50. */
export const breachCredit = (c: Contract): number => Math.max(50, Math.round(c.commitMbps * c.commitRate * 0.05));

/**
 * Morning: tickets past their SLA breach once (an SLA credit for live customers, reputation). Provisioning
 * tickets are not credited: the contract's late penalty covers them.
 */
export function ticketsMorning(s: GameState): void {
  for (const t of s.business.tickets) {
    if (t.state === "resolved" || t.breached || s.day <= t.dueDay || !isWorkingDay(s.day)) continue;
    t.breached = true;
    t.log.push({ day: s.day, text: tx("ticket.log.breached", { due: t.dueDay }) });
    const c = t.customer ? customerOf(s, t.customer) : null;
    adjustReputation(s, c, REPUTATION.breach);
    const contract = c?.contract ? s.finance.contracts.find((x) => x.id === c.contract) : undefined;
    // Fault tickets earn the customer a credit; a security ticket is about the player's own filter, a provisioning one is covered by the late penalty.
    if (contract && t.type === "fault") addSlaCredit(s, contract.id, breachCredit(contract), tx("credit.ticketBreach", { ticket: t.id }));
  }
}

/** SLA in working days by priority. */
export const SLA_DAYS: Record<Priority, number> = { high: 2, normal: 3, low: 5 };
export const slaDue = (s: GameState, p: Priority): number => addWorkingDays(s.day, SLA_DAYS[p]);
