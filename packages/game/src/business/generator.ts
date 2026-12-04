/**
 * The seeded event generator of open play (M3 plan decision 8): enquiries ~1/week scaled by reputation, renewals
 * 30 days before a contract ends, supplier maintenance and IX invitations ~1/month, datacenter power maintenance,
 * yearly RIR reminders, and per live customer (without an import filter) route leaks. Real faults have their own
 * schedule (`faults/`). Streams: `business` for everything but leaks, which draw from `faults`.
 */
import { TextError, tx } from "@bgp-tycoon/i18n";
import { addWorkingDays, isWorkingDay, MONTH_DAYS, streamRand } from "../calendar.ts";
import { contractOf, type Contract } from "../finance/contracts.ts";
import { send } from "../mail.ts";
import { book } from "../physical.ts";
import type { GameState } from "../state.ts";
import { isCabled } from "../world.ts";
import { byCast, byTeam, byUpstream, domainFor, teamFrom } from "../cast.ts";
import { newCustomer, refreshCustomer } from "./customers.ts";
import { misannounce } from "./leaks.ts";
import { customerFrom } from "./mails.ts";
import { customerByContract } from "./provisioning.ts";
import { openEnquiry } from "./sales.ts";
import { adjustReputation, REPUTATION, resolveTicket } from "./tickets.ts";
import type { CustomerKind } from "./types.ts";

/** Working days per month, for monthly chances. */
const WORKING_DAYS = 20;
/** Days before a contract's end that its renewal comes up. */
export const RENEWAL_NOTICE = 30;
/** A year is twelve billing months. */
export const YEAR_DAYS = 12 * MONTH_DAYS;
export const RIR_ANNUAL_FEE = 500;
/** At most this many enquiries wait for an answer at once. */
const MAX_OPEN_ENQUIRIES = 3;
/** Monthly chance of a route leak by a live customer whose import filter is missing. */
export const LEAK_CHANCE = 1;

const KINDS: readonly CustomerKind[] = ["hosting", "eyeball", "enterprise"];
const DEMAND: Record<CustomerKind, [number, number]> = { hosting: [100, 400], eyeball: [200, 500], enterprise: [50, 150], "enterprise-vx": [50, 150] };

/** Whether open play's generator runs: once the M3 story's first customer is live. */
export const generatorOn = (s: GameState): boolean => s.business.story >= 3;

/** Mail action: renews a customer contract coming up for renewal, for another full term. */
export function renew(s: GameState, contractId: string): Contract {
  const k = contractOf(s, contractId);
  if (k.party !== "customer") throw new TextError(tx("error.renew.supplier", { contract: contractId }));
  const c = customerByContract(s, contractId);
  if (c.state === "churned" || s.day > k.end) throw new TextError(tx("error.renew.ended", { contract: contractId }));
  if (s.day < renewalDay(k)) throw new TextError(tx("error.renew.early", { contract: contractId, day: renewalDay(k) }));
  k.end += k.termMonths * MONTH_DAYS;
  send(s, { thread: `customer-${c.id}`, from: customerFrom(s, c), subject: tx("mail.renewed.subject", { contract: k.id, end: k.end }), body: tx("mail.renewed.body", { months: k.termMonths, name: c.name }) });
  return k;
}

/** The day a contract's renewal comes up: 30 days before its end, or its start for a term shorter than that. */
export const renewalDay = (k: Contract): number => Math.max(k.start, k.end - RENEWAL_NOTICE);

/** Whether the customer already asked to renew this term (a short term comes up before it is even delivered). */
const askedToRenew = (s: GameState, k: Contract): boolean => s.mail.some((m) => m.action?.kind === "renew" && m.action.contract === k.id && m.day >= renewalDay(k));

/** Transit contracts renew automatically: they run from day 1, before open play starts. */
function supplierRenewals(s: GameState): void {
  for (const k of s.finance.contracts) {
    if (k.party !== "supplier" || k.live === null || k.notice !== null || s.day !== renewalDay(k)) continue;
    k.end += k.termMonths * MONTH_DAYS;
    send(s, {
      thread: `renewal-${k.id}`,
      from: teamFrom(s.names.upstreams.find((u) => u.id === k.device) ?? { name: k.counterparty, domain: domainFor(k.counterparty) }, "billing"),
      subject: tx("mail.supplierRenewed.subject", { contract: k.id, end: k.end }),
      body: tx("mail.supplierRenewed.body", { contract: k.id, months: k.termMonths, name: k.counterparty }),
    });
  }
}

/** Months a customer contract bought with a company (M7) runs on for each time it comes up for renewal. */
export const BOUGHT_RENEWAL_MONTHS = 12;

function customerRenewals(s: GameState): void {
  const bought = new Set(s.deal?.contracts ?? []);
  for (const k of s.finance.contracts) {
    if (k.party !== "customer" || k.live === null) continue;
    // A customer bought with a company renews on its old terms, as their contracts with the seller said.
    if (bought.has(k.id)) {
      if (s.day >= renewalDay(k) && s.day <= k.end) k.end += BOUGHT_RENEWAL_MONTHS * MONTH_DAYS;
      continue;
    }
    const c = customerByContract(s, k.id);
    if (c.state === "churned") continue;
    // M6 side story 4: a customer the player let go to a competitor (or did not answer) does not ask to renew.
    const lost = s.side.stories.some((st) => st.id === "competitor-undercut" && st.customer === c.id && st.state !== "done");
    if (s.day >= renewalDay(k) && s.day <= k.end && !askedToRenew(s, k) && !lost) {
      send(s, {
        thread: `customer-${c.id}`,
        from: customerFrom(s, c),
        subject: tx("mail.renewal.subject", { contract: k.id }),
        body: tx("mail.renewal.body", { contract: k.id, end: k.end, months: k.termMonths, name: c.name }),
        action: { kind: "renew", contract: k.id },
      });
    } else if (s.day > k.end) {
      c.state = "churned";
      refreshCustomer(s, c);
      adjustReputation(s, c, REPUTATION.churn);
      for (const t of s.business.tickets) if (t.customer === c.id && t.state !== "resolved") resolveTicket(s, t, tx("ticket.log.left"));
      send(s, { thread: `customer-${c.id}`, from: customerFrom(s, c), subject: tx("mail.goodbye.subject", { contract: k.id }), body: tx("mail.goodbye.body", { name: c.name }) });
    }
  }
}

/** Upstream ports are down on their maintenance day. */
function applySupplierMaintenance(s: GameState): void {
  s.business.supplierMaintenance = s.business.supplierMaintenance.filter((m) => m.day >= s.day);
  for (const u of s.names.upstreams) {
    const iface = s.world.ai.find((d) => d.id === u.id)?.config.interfaces.find((i) => i.name === "eth1");
    if (iface) iface.up = !s.business.supplierMaintenance.some((m) => m.upstream === u.id && m.day === s.day);
  }
}

/**
 * The kind of a new prospect from its drawn kind: the first enterprise runs vendor-x (M4 plan decision 5). The draw
 * itself is unchanged, so the business stream does not shift.
 */
export function enquiryKind(s: GameState, drawn: CustomerKind): CustomerKind {
  return drawn === "enterprise" && !s.business.customers.some((c) => c.kind === "enterprise-vx") ? "enterprise-vx" : drawn;
}

function events(s: GameState): void {
  const b = s.business;
  const rand = streamRand(b.rng.business);
  // Draw a fixed number of values every working day so one event does not shift the others.
  const [enq, kindR, demandR, daysR, termR, nameR, maintR, upR, ixR, ixPick, dcR] = Array.from({ length: 11 }, rand);
  if (enq! < 0.2 * (0.5 + b.reputation) && b.enquiries.filter((e) => e.state === "open" || e.state === "countered" || e.state === "quoted").length < MAX_OPEN_ENQUIRIES) {
    const kind = enquiryKind(s, KINDS[Math.floor(kindR! * KINDS.length)]!);
    const [lo, hi] = DEMAND[kind];
    const demand = Math.round((lo + demandR! * (hi - lo)) / 50) * 50;
    openEnquiry(s, newCustomer(s, kind, demand, nameR!), { requestedDays: 10 + Math.floor(daysR! * 11), requestedTermMonths: termR! < 0.6 ? 12 : 24 });
  }
  const cabled = s.names.upstreams.filter((u) => isCabled(s.world, u));
  if (maintR! < 1 / WORKING_DAYS && cabled.length > 0 && b.supplierMaintenance.length === 0) {
    const u = cabled[Math.floor(upR! * cabled.length)]!;
    const day = addWorkingDays(s.day, 5);
    b.supplierMaintenance.push({ upstream: u.id, day });
    send(s, {
      thread: `maintenance-${u.id}-${day}`,
      subject: tx("mail.supplierMaintenance.subject", { day }),
      ...byUpstream(s, u, "upstreamNoc", tx("mail.supplierMaintenance.body", { day })),
    });
  }
  if (ixR! < 1 / WORKING_DAYS) {
    const joiners = s.names.ix.joiners;
    const name = joiners[Math.floor(ixPick! * joiners.length)]!.name;
    send(s, {
      thread: `ix-${s.day}`,
      subject: tx("mail.peering.subject", { name }),
      ...byTeam({ name, domain: domainFor(name) }, "peering", tx("mail.peering.body", { name, company: s.company, ix: `${s.names.ix.name} (${s.names.ix.short})` })),
    });
  }
  const racks = [...new Set(s.dc.devices.filter((d) => s.world.devices.some((x) => x.id === d.id)).map((d) => d.rack!))].sort();
  if (dcR! < 0.5 / WORKING_DAYS && racks.length > 0 && !s.maintenance.some((m) => m.day >= s.day)) {
    const feed = Math.floor(s.day / 7) % 2 === 0 ? ("B" as const) : ("A" as const);
    const day = addWorkingDays(s.day, 5);
    s.maintenance.push(...racks.map((rack) => ({ rack, feed, day })));
    send(s, { thread: `pdu-maintenance-${day}`, subject: tx("mail.pduMaintenance.subject", { feed, day }), ...byCast(s, "dcDuty", tx("mail.pduMaintenance.body", { feed, day, racks })) });
  }
}

/** Per live customer each working day: a leak chance without an import filter. */
function customerEvents(s: GameState): void {
  const rand = streamRand(s.business.rng.faults);
  for (const c of s.business.customers) {
    if (c.state !== "live" || c.stage !== "live") continue;
    const leakR = rand();
    if (c.filtered === false && leakR < LEAK_CHANCE / WORKING_DAYS) misannounce(s, c);
  }
}

function rirReminder(s: GameState): void {
  if (s.day % YEAR_DAYS !== 0) return;
  const reg = s.registry;
  const without = reg.allocations.filter((a) => !reg.roas.some((r) => r.holder === "self" && r.prefix === a.prefix)).map((a) => a.prefix);
  book(s, tx("ledger.rirFee"), -RIR_ANNUAL_FEE);
  send(s, {
    thread: `rir-annual-${s.day}`,
    subject: tx("mail.rirAnnual.subject"),
    ...byCast(s, "hostmaster", tx("mail.rirAnnual.body", { fee: RIR_ANNUAL_FEE, without, n: without.length })),
  });
}

/** Morning part of the generator; before open play starts only upstream maintenance and transit renewals run. */
export function generatorMorning(s: GameState): void {
  applySupplierMaintenance(s);
  supplierRenewals(s);
  if (!generatorOn(s)) return;
  customerRenewals(s);
  rirReminder(s);
  if (!isWorkingDay(s.day)) return;
  events(s);
  customerEvents(s);
}
