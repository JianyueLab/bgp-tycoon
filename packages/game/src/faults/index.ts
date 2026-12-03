/**
 * The fault engine (M5 plan decision 4, spec §11 "Real faults"): a seeded schedule whose frequency and difficulty
 * rise with game time injects real faults into the simulated network; customers report symptoms as service tickets
 * with an SLA; tickets close only when the simulation shows the symptom gone. Faults in someone else's network end
 * when the player raises a ticket with the responsible party (who answers after some working days), when the
 * player routes around them, or when that party finds them on its own, long after the SLA.
 */
import { TextError, tx, type Text } from "@bgp-tycoon/i18n";
import type { NetState } from "@bgp-tycoon/net";
import { customerFrom } from "../business/mails.ts";
import { generatorOn } from "../business/generator.ts";
import { adjustReputation, openTicket, resolveTicket, setWaiting, slaDue, ticketOf } from "../business/tickets.ts";
import type { Customer } from "../business/types.ts";
import { addWorkingDays, isWorkingDay, MONTH_DAYS, streamRand } from "../calendar.ts";
import { byTeam, byUpstream } from "../cast.ts";
import { allUpstreams, type CarrierSpec } from "../city/index.ts";
import { send, type MailDraft } from "../mail.ts";
import { book } from "../physical.ts";
import type { GameState } from "../state.ts";
import type { UpstreamSpec } from "../world/names.ts";
import { FAULT_KINDS, KINDS, symptomPresent, symptomText, type Report } from "./kinds.ts";
import { activeFaults, customerById, halvesText, upstreamOf, worldNet } from "./overlay.ts";
import type { Fault, FaultKind, SupplierTicket } from "./types.ts";
import { attackAdvice } from "../side/m6.ts";

export * from "./types.ts";
export { FAULT_KINDS, KINDS, circuitState, marginalPorts, symptomPresent, type KindSpec, type Report } from "./kinds.ts";
export { faultSynthetic, worldNet } from "./overlay.ts";

/** Working days after open play starts before the first fault, at least and at most. */
export const FIRST_FAULT = [10, 20] as const;
/** Days over which faults go from rare and simple to frequent and hard. */
export const RAMP_DAYS = 6 * MONTH_DAYS;
/** Mean working days between fault draws at the start of open play and once the ramp is complete. */
export const GAP = { start: 20, end: 10 } as const;
/** Faults active at once at the start and at the end of the ramp. */
export const AT_ONCE = { start: 1, end: 2 } as const;
/** What an upstream charges when a ticket turns out to be about nothing on its side. */
export const NFF_FEE = 150;
/** Reputation a customer takes off for being blamed for nothing. */
export const NFF_REPUTATION = -0.01;

/** Difficulty in 0–1 from the schedule's start: decides the gap between faults, how many at once and the tiers drawn. */
export function ramp(s: GameState): number {
  const start = s.faults.start;
  return start === null ? 0 : Math.min(1, Math.max(0, (s.day - start) / RAMP_DAYS));
}

function blank(s: GameState, kind: FaultKind): Fault {
  const self = KINDS[kind].selfFix;
  return {
    id: `F-${s.faults.faults.length + 1}`,
    kind,
    day: s.day,
    state: "active",
    endDay: null,
    ticket: null,
    reporter: null,
    symptom: null,
    upstream: null,
    customer: null,
    victim: null,
    circuit: null,
    cable: null,
    port: null,
    patch: null,
    feed: null,
    value: null,
    actor: null,
    selfFixDay: self === null ? null : addWorkingDays(s.day, self),
  };
}

/**
 * Injects a fault of `kind` now if its targets exist (tests, side stories and the schedule use it); returns it, or
 * null when it cannot happen in this network. Draws from the fault stream unless `rand` is given.
 */
export function injectFault(s: GameState, kind: FaultKind, rand: () => number = streamRand(s.faults.rng)): Fault | null {
  const f = blank(s, kind);
  let net: NetState | null = null;
  if (!KINDS[kind].inject(s, f, rand, () => (net ??= worldNet(s)))) return null;
  s.faults.faults.push(f);
  return f;
}

/**
 * Adds a fault with targets chosen by the caller (side stories: this customer's MTU; chapter 6: this long-haul
 * circuit). Only for kinds outside the player's DC; physical kinds change the DC state and go through `injectFault`.
 */
export function addFault(s: GameState, kind: FaultKind, fields: Partial<Pick<Fault, "upstream" | "customer" | "victim" | "value" | "actor" | "circuit">>): Fault {
  if (KINDS[kind].owner === "player") throw new Error(`${kind} changes the DC state: use injectFault`);
  const f = Object.assign(blank(s, kind), fields);
  s.faults.faults.push(f);
  return f;
}

/** Fisher–Yates with a seeded source. */
function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The schedule: once open play runs, a fault every few working days, more often, more at once and harder over time.
 * Called during the working day, after Monitor's morning sample: a fault fixed the same day never reaches a graph.
 * Returns whether a fault struck (the caller settles the DC state and recomputes the network).
 */
export function faultsStrike(s: GameState): boolean {
  const fs = s.faults;
  if (!generatorOn(s) || !isWorkingDay(s.day)) return false;
  const rand = streamRand(fs.rng);
  if (fs.start === null || fs.nextDay === null) {
    fs.start = s.day;
    fs.nextDay = addWorkingDays(s.day, FIRST_FAULT[0] + Math.floor(rand() * (FIRST_FAULT[1] - FIRST_FAULT[0] + 1)));
    return false;
  }
  if (s.day < fs.nextDay) return false;
  const r = ramp(s);
  fs.nextDay = addWorkingDays(s.day, Math.max(2, Math.round((GAP.start + (GAP.end - GAP.start) * r) * (0.6 + 0.8 * rand()))));
  if (activeFaults(s).length >= AT_ONCE.start + Math.round((AT_ONCE.end - AT_ONCE.start) * r)) return false;
  const tier = r < 1 / 3 ? 1 : r < 2 / 3 ? 2 : 3;
  // A long-haul cut needs a second city; left out before, so the draws of a one-city game stay as they were.
  const kinds = FAULT_KINDS.filter((k) => KINDS[k].tier <= tier && (k !== "longhaul-cut" || s.city2 !== null));
  return shuffled(kinds, rand).some((kind) => injectFault(s, kind, rand) !== null);
}

/** Who a supplier ticket goes to: an upstream, a long-haul carrier or a customer, with its display name. */
interface Party {
  name: string;
  upstream: UpstreamSpec | null;
  carrier: CarrierSpec | null;
  customer: Customer | null;
}

function partyOf(s: GameState, party: string): Party | null {
  const u = upstreamOf(s, party);
  if (u) return { name: u.name, upstream: u, carrier: null, customer: null };
  const k = s.city2?.carriers.find((x) => x.short === party);
  if (k) return { name: k.name, upstream: null, carrier: k, customer: null };
  const c = customerById(s, party);
  return c && c.device !== null && c.state !== "churned" ? { name: c.name, upstream: null, carrier: null, customer: c } : null;
}

/** Display name of a supplier ticket's party (an upstream, carrier or customer, even one that has gone). */
export const partyName = (s: GameState, party: string): string => partyOf(s, party)?.name ?? s.business.customers.find((c) => c.id === party)?.name ?? party;

/** A party's mail: the upstream's NOC, the carrier's NOC, or the customer's. */
function partyMail(s: GameState, p: Party, thread: string, subject: Text, body: Text, party: string): MailDraft {
  const signed = p.upstream
    ? byUpstream(s, p.upstream, "upstreamNoc", body)
    : p.carrier
      ? byTeam(p.carrier, "noc", body)
      : { from: customerFrom(s, p.customer!), body: tx("mail.supplierTicket.customerSigned", { body, name: p.name }) };
  return { thread, subject, ...signed, action: { kind: "supplierTicket", party } };
}

/** What the responsible party found, for its mail (only faults outside the player's network have a party). */
function causeText(s: GameState, f: Fault): Text {
  const c = customerById(s, f.customer);
  const victim = customerById(s, f.victim);
  const leaked = upstreamOf(s, f.victim);
  const kind = f.kind as Exclude<FaultKind, "optic-degrade" | "patch-unplugged" | "optic-failed" | "pdu-trip">;
  return tx(`fault.cause.${kind}`, {
    asn: f.value ?? 0,
    mtu: f.value ?? 0,
    prefix: victim?.prefix4 ?? c?.prefix4 ?? "",
    halves: halvesText(leaked?.specific4 ?? c?.prefix4 ?? victim?.prefix4 ?? s.names.prefix4),
    actor: f.actor?.name ?? "",
    actorAsn: f.actor?.asn ?? 0,
    mbps: f.value ?? 0,
    company: s.company,
    circuit: f.circuit ?? "",
  });
}

/** Whether a party can fix fault `f`: the upstream it sits in or arrives through, or the customer whose router has it. */
function canFix(f: Fault, party: string): boolean {
  if (f.state !== "active") return false;
  switch (KINDS[f.kind].owner) {
    case "player":
      return false;
    case "customer":
      return f.customer === party;
    case "supplier":
    case "internet":
      return f.upstream === party;
  }
}

function end(s: GameState, f: Fault, state: "fixed" | "expired"): void {
  f.state = state;
  f.endDay = s.day;
}

/** Morning: supplier answers due today; the responsible party fixes what it was told about. */
function answers(s: GameState): void {
  for (const st of s.faults.supplierTickets) {
    if (st.state !== "open" || st.answerDay > s.day) continue;
    const p = partyOf(s, st.party);
    const f = s.faults.faults.find((x) => x.id === st.fault);
    const service = st.ticket ? s.business.tickets.find((t) => t.id === st.ticket) : undefined;
    if (f && p) {
      st.state = "fixed";
      if (f.state === "active") end(s, f, "fixed");
      if (service) {
        service.waitUntil = null;
        setWaiting(s, service, false, tx("ticket.log.supplierFixed", { party: p.name, id: st.id }));
      }
      send(s, partyMail(s, p, `supplier-${st.id}`, tx("mail.supplierTicket.fixedSubject", { id: st.id }), tx("mail.supplierTicket.fixedBody", { id: st.id, cause: causeText(s, f) }), st.party));
      continue;
    }
    // M6 side story 6: an upstream carrying an attack sees it and says what it offers; no charge.
    const advice = p?.upstream ? attackAdvice(s, st.party, st.id) : null;
    if (p && advice) {
      st.state = "advised";
      if (service) {
        service.waitUntil = null;
        setWaiting(s, service, false, tx("ticket.log.supplierAdvised", { party: p.name, id: st.id }));
      }
      send(s, partyMail(s, p, `supplier-${st.id}`, tx("mail.supplierTicket.advisedSubject", { id: st.id }), advice, st.party));
      continue;
    }
    st.state = "noFault";
    if (service) {
      service.waitUntil = null;
      setWaiting(s, service, false, tx("ticket.log.supplierNff", { party: p?.name ?? st.party, id: st.id }));
    }
    if (!p) continue;
    if (p.customer) adjustReputation(s, p.customer, NFF_REPUTATION);
    else book(s, tx("ledger.nffFee", { party: p.name, id: st.id }), -NFF_FEE);
    const body = p.customer ? tx("mail.supplierTicket.nffCustomerBody", { id: st.id }) : tx("mail.supplierTicket.nffBody", { id: st.id, fee: NFF_FEE });
    send(s, partyMail(s, p, `supplier-${st.id}`, tx("mail.supplierTicket.nffSubject", { id: st.id }), body, st.party));
  }
}

/** Morning: degrading patches lose more light, parties answer supplier tickets and find their own faults late. */
export function faultsMorning(s: GameState): void {
  for (const f of activeFaults(s)) {
    if (f.kind === "optic-degrade") {
      const cable = s.dc.cables.find((c) => c.id === f.cable && c.lossDb !== undefined);
      if (cable) cable.lossDb = Math.round((cable.lossDb! + f.value!) * 10) / 10;
    }
    // A fault about a customer that left goes with it (the player's own faults stay until repaired).
    if (KINDS[f.kind].owner !== "player" && [f.customer, f.victim, f.reporter].some((id) => id !== null && customerById(s, id)?.state === "churned")) end(s, f, "expired");
  }
  answers(s);
  for (const f of activeFaults(s)) {
    if (f.selfFixDay === null || s.day < f.selfFixDay) continue;
    end(s, f, "expired");
    const party = KINDS[f.kind].owner === "customer" ? f.customer : KINDS[f.kind].owner === "supplier" ? f.upstream : null;
    const p = party === null ? null : partyOf(s, party);
    const service = f.ticket ? s.business.tickets.find((t) => t.id === f.ticket) : undefined;
    if (p && service && service.state !== "resolved") service.log.push({ day: s.day, text: tx("ticket.log.partyFixed", { party: p.name }) });
    if (p && party) send(s, partyMail(s, p, `rfo-${f.id}`, tx("mail.partyFixed.subject"), tx("mail.partyFixed.body", { cause: causeText(s, f) }), party));
  }
}

/** The report a ticket was opened from. */
function reportOf(s: GameState, f: Fault): Report | null {
  const c = customerById(s, f.reporter);
  return c && f.symptom ? { customer: c, symptom: f.symptom.kind, upstream: upstreamOf(s, f.symptom.upstream) ?? null } : null;
}

/** A customer reports the symptom: a fault ticket with the SLA of the fault's priority, and their mail. */
function openFaultTicket(s: GameState, f: Fault, r: Report): void {
  const c = r.customer;
  const { subject, body } = symptomText(s, f, r);
  const priority = KINDS[f.kind].priority;
  const t = openTicket(s, { type: "fault", priority, subject: tx("ticket.fault.subject", { name: c.name, subject }), body, customer: c, dueDay: slaDue(s, priority), fault: f.id });
  f.ticket = t.id;
  f.reporter = c.id;
  f.symptom = { kind: r.symptom, upstream: r.upstream?.id ?? null };
  // A report is its own conversation (like a supplier ticket's), not a reply in the customer's sales thread.
  send(s, { thread: `fault-${t.id}`, from: customerFrom(s, c), subject: tx("mail.fault.subject", { ticket: t.id, subject }), body: tx("mail.fault.body", { symptom: body, ticket: t.id, name: c.name }), action: { kind: "ticket", ticket: t.id } });
}

/**
 * After every network change: repaired player faults end, newly noticed symptoms open tickets, and tickets whose
 * symptom the simulation no longer shows close (whoever fixed it, and however).
 */
export function faultsCheck(s: GameState, net: NetState): void {
  for (const f of s.faults.faults) {
    const spec = KINDS[f.kind];
    if (f.state === "active" && spec.repaired?.(s, f)) {
      spec.keep?.(s, f);
      end(s, f, "fixed");
    }
    // A running side story's mail already is the report: no second one as a fault ticket.
    if (f.state === "active" && f.ticket === null && !s.side.stories.some((st) => st.state === "active" && st.fault === f.id)) {
      const r = spec.report(s, net, f);
      if (r) openFaultTicket(s, f, r);
    }
    const t = f.ticket ? ticketOf(s, f.ticket) : null;
    const r = reportOf(s, f);
    if (!t || t.state === "resolved" || !r || symptomPresent(s, net, f, r)) continue;
    resolveTicket(s, t, tx("ticket.log.symptomGone"));
    const subject = symptomText(s, f, r).subject;
    send(s, { thread: `fault-${t.id}`, from: customerFrom(s, r.customer), subject: tx("mail.fault.fixedSubject", { ticket: t.id, subject }), body: tx("mail.fault.fixedBody", { text: tx("fault.fixed"), name: r.customer.name }) });
  }
}

/** A supplier ticket as the desktop sees it: whether the party found anything shows only in its answer. */
export type SupplierTicketView = Omit<SupplierTicket, "fault">;

export function supplierTicketsView(s: GameState): SupplierTicketView[] {
  return s.faults.supplierTickets.map(({ fault: _, ...t }) => structuredClone(t)).reverse();
}

/** Who a supplier ticket can go to: the upstreams (the second city's too), the long-haul carriers, then every connected customer. */
export function supplierParties(s: GameState): { id: string; name: string }[] {
  return [...allUpstreams(s).map((u) => u.id), ...(s.city2?.carriers.map((k) => k.short) ?? []), ...s.business.customers.map((c) => c.id)].flatMap((id) => {
    const p = partyOf(s, id);
    return p ? [{ id, name: p.name }] : [];
  });
}

/** The longest note a supplier ticket keeps. */
export const NOTE_MAX = 500;

/**
 * Raises a ticket with an upstream or customer about a problem on their side, optionally for one of the player's
 * service tickets. The party answers by mail: after its fix time when it finds a fault of its own, else the next
 * working day with "no fault found" (an upstream charges `NFF_FEE`, a customer thinks less of the player).
 */
export function raiseSupplierTicket(s: GameState, party: string, ticket: string | null, note: string): SupplierTicketView {
  const p = partyOf(s, party);
  if (!p) throw new TextError(tx("error.supplierTicket.party", { party }));
  const service = ticket === null ? null : ticketOf(s, ticket);
  const open = s.faults.supplierTickets.find((x) => x.party === party && x.state === "open");
  if (open) throw new TextError(tx("error.supplierTicket.open", { party: p.name, id: open.id }));
  const f = activeFaults(s).find((x) => canFix(x, party));
  const st: SupplierTicket = {
    id: `${p.upstream ? p.upstream.short : party.toUpperCase()}-${String(s.faults.supplierTickets.length + 1).padStart(4, "0")}`,
    party,
    day: s.day,
    ticket,
    note: note.trim().slice(0, NOTE_MAX),
    state: "open",
    answerDay: addWorkingDays(s.day, f ? KINDS[f.kind].answerDays : 1),
    fault: f?.id ?? null,
  };
  s.faults.supplierTickets.push(st);
  if (service && service.state !== "resolved") {
    setWaiting(s, service, true, tx("ticket.log.supplierRaised", { id: st.id, party: p.name, day: st.answerDay }));
    service.waitUntil = st.answerDay;
  }
  send(s, partyMail(s, p, `supplier-${st.id}`, tx("mail.supplierTicket.ackSubject", { id: st.id }), tx("mail.supplierTicket.ackBody", { id: st.id, note: st.note, day: st.answerDay }), party));
  const { fault: _, ...view } = st;
  return structuredClone(view);
}
