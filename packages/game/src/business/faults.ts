/**
 * Fault tickets (M3 plan decision 5): templates with a symptom, 2–4 handling options, the right one, the SLA cost
 * of the wrong ones and a troubleshooting hint for each. The template decides the outcome; checking the hints in
 * the terminal and Monitor is optional. Texts are catalogue keys `fault.<id>.{subject,symptom,fixed}` and
 * `fault.<id>.<option>.{label,hint}`, filled with the template's `params`.
 */
import { TextError, tx, type MessageKey, type Params, type Text } from "@bgp-tycoon/i18n";
import { addWorkingDays, streamRand } from "../calendar.ts";
import { send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { customerOf } from "./customers.ts";
import { customerFrom } from "./mails.ts";
import { openTicket, resolveTicket, slaDue, ticketOf } from "./tickets.ts";
import type { Customer, CustomerKind, Priority, ServiceTicket } from "./types.ts";

export interface FaultOption {
  id: string;
  correct: boolean;
  /** Working days lost when this (wrong) option is tried: the customer reports back after them. */
  cost: number;
}

export interface FaultTemplate {
  id: string;
  priority: Priority;
  kinds: readonly CustomerKind[];
  /** Params of every text of the template for this customer. */
  params: (c: Customer, s: GameState) => Params;
  options: readonly FaultOption[];
  /** Whether the symptom can happen to this customer now (default: always). */
  applies?: (s: GameState, c: Customer) => boolean;
}

const wrong = (id: string, cost = 1): FaultOption => ({ id, correct: false, cost });
const right = (id: string): FaultOption => ({ id, correct: true, cost: 0 });
const none = (): Params => ({});
const attacked = (c: Customer) => c.prefix4.replace("0/24", "10");

export const FAULTS: Readonly<Record<string, FaultTemplate>> = {
  "peak-loss": { id: "peak-loss", priority: "high", kinds: ["hosting", "eyeball", "enterprise"], params: (c) => ({ prefix4: c.prefix4 }), options: [right("rebalance"), wrong("restart"), wrong("theirs", 2)] },
  "remote-unreachable": {
    id: "remote-unreachable",
    priority: "normal",
    kinds: ["hosting", "eyeball", "enterprise"],
    params: (_, s) => ({ target: s.names.upstreams[1]!.target4, specific: s.names.upstreams[1]!.specific4, upstream: s.names.upstreams[1]!.name }),
    options: [right("upstream"), wrong("static", 2), wrong("filter")],
  },
  "new-prefix": { id: "new-prefix", priority: "normal", kinds: ["hosting", "enterprise"], params: (c) => ({ prefix4: c.prefix4 }), options: [right("irr"), wrong("open"), wrong("static", 2)] },
  "rpki-invalid": { id: "rpki-invalid", priority: "normal", kinds: ["hosting", "eyeball"], params: (c) => ({ prefix4: c.prefix4 }), options: [right("roa"), wrong("more", 2), wrong("ignore")] },
  flapping: { id: "flapping", priority: "high", kinds: ["hosting", "eyeball", "enterprise"], params: none, options: [right("optic"), wrong("timers", 1), wrong("reset")] },
  mtu: { id: "mtu", priority: "normal", kinds: ["hosting", "enterprise"], params: none, options: [right("mtu"), wrong("bandwidth", 2), wrong("dns")] },
  latency: { id: "latency", priority: "low", kinds: ["eyeball", "enterprise"], params: (_, s) => ({ upstream: s.names.upstreams[0]!.name }), options: [right("explain"), wrong("prepend", 1), wrong("credit")] },
  ddos: { id: "ddos", priority: "high", kinds: ["hosting", "enterprise"], params: (c) => ({ addr: attacked(c) }), options: [right("blackhole"), wrong("shut", 2), wrong("upgrade", 1)] },
  invoice: {
    id: "invoice",
    priority: "low",
    kinds: ["hosting", "eyeball", "enterprise"],
    params: none,
    applies: (s, c) => s.finance.bills.filter((b) => b.contract === c.contract).at(-1)?.lines.some((l) => l.label.key === "bill.line.burst") ?? false,
    options: [right("p95"), wrong("refund", 1), wrong("lower", 1)],
  },
  "default-only": { id: "default-only", priority: "low", kinds: ["enterprise", "eyeball"], params: none, options: [right("default"), wrong("none", 2), wrong("upgrade")] },
};

/** A template's text: `part` is `subject`, `symptom`, `fixed` or `<option>.label` / `<option>.hint`. */
export const faultText = (s: GameState, f: FaultTemplate, c: Customer, part: string): Text => tx(`fault.${f.id}.${part}` as MessageKey, f.params(c, s));

/** Monthly chance of a fault ticket per live customer, by kind. */
export const FAULT_CHANCE: Record<CustomerKind, number> = { hosting: 0.5, eyeball: 0.6, enterprise: 0.4, "enterprise-vx": 0.4 };

const thread = (c: Customer) => `customer-${c.id}`;

/** Fisher–Yates with a seeded source, so the right option is not always in the same place. */
function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Opens a fault ticket from a template for a customer and mails its symptom. */
export function openFault(s: GameState, c: Customer, templateId: string): ServiceTicket {
  const f = FAULTS[templateId];
  if (!f) throw new Error(`no fault template ${templateId}`);
  const subject = faultText(s, f, c, "subject");
  const symptom = faultText(s, f, c, "symptom");
  const t = openTicket(s, {
    type: "fault",
    priority: f.priority,
    subject: tx("ticket.fault.subject", { name: c.name, subject }),
    body: symptom,
    customer: c,
    dueDay: slaDue(s, f.priority),
    template: f.id,
    options: shuffled(f.options, streamRand(s.business.rng.faults)).map(({ id }) => ({ id, label: faultText(s, f, c, `${id}.label`), hint: faultText(s, f, c, `${id}.hint`) })),
  });
  send(s, { thread: thread(c), from: customerFrom(s, c), subject: tx("mail.fault.subject", { ticket: t.id, subject }), body: tx("mail.fault.body", { symptom, ticket: t.id, name: c.name }), action: { kind: "ticket", ticket: t.id } });
  return t;
}

export interface TicketActionResult {
  correct: boolean;
  text: Text;
}

/** Takes a handling option on an open fault ticket: the right one resolves it, a wrong one costs SLA time. */
export function ticketAction(s: GameState, ticketId: string, optionId: string): TicketActionResult {
  const t = ticketOf(s, ticketId);
  if (t.type !== "fault" || !t.template) throw new TextError(tx("error.ticket.noOptions", { ticket: ticketId }));
  if (t.state === "resolved") throw new TextError(tx("error.ticket.resolved", { ticket: ticketId }));
  if (t.state === "waiting") throw new TextError(tx("error.ticket.waiting", { ticket: ticketId }));
  const o = t.options.find((x) => x.id === optionId);
  const template = FAULTS[t.template]!;
  const f = template.options.find((x) => x.id === optionId);
  if (!o || !f) throw new TextError(tx("error.ticket.noOption", { ticket: ticketId, option: optionId }));
  if (o.tried) throw new TextError(tx("error.ticket.tried", { option: optionId }));
  o.tried = true;
  const c = customerOf(s, t.customer!);
  const subject = faultText(s, template, c, "subject");
  if (f.correct) {
    const text = faultText(s, template, c, "fixed");
    resolveTicket(s, t, tx("ticket.log.fixed", { option: o.label }));
    send(s, { thread: thread(c), from: customerFrom(s, c), subject: tx("mail.fault.fixedSubject", { ticket: t.id, subject }), body: tx("mail.fault.fixedBody", { text, name: c.name }) });
    return { correct: true, text };
  }
  t.state = "waiting";
  t.waitUntil = addWorkingDays(s.day, f.cost);
  t.log.push({ day: s.day, text: tx("ticket.log.waiting", { option: o.label, day: t.waitUntil }) });
  return { correct: false, text: tx("ticket.result.wrong", { option: o.label, name: c.name, day: t.waitUntil }) };
}

/** Morning: customers report back on wrong options (the ticket opens again). */
export function faultsMorning(s: GameState): void {
  for (const t of s.business.tickets) {
    if (t.state !== "waiting" || t.waitUntil === null || t.waitUntil > s.day || !t.template) continue;
    t.state = "open";
    t.waitUntil = null;
    t.log.push({ day: s.day, text: tx("ticket.log.stillBroken") });
    const c = customerOf(s, t.customer!);
    send(s, {
      thread: thread(c),
      from: customerFrom(s, c),
      subject: tx("mail.fault.brokenSubject", { ticket: t.id, subject: faultText(s, FAULTS[t.template]!, c, "subject") }),
      body: tx("mail.fault.brokenBody", { name: c.name }),
      action: { kind: "ticket", ticket: t.id },
    });
  }
}
