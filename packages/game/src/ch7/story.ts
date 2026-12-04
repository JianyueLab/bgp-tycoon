/**
 * Chapter 7, the acquisition (spec §13): a few mornings after the previous chapter, the CEO proposes buying a small
 * regional ISP. Due diligence (data room, read-only logins), the report, the offer and its financing are the deal's
 * (`deal/`); the closing hands the network over (`acq/`). The CTO then walks the player through the migration, each
 * step checked on the network: interconnect and BGP between the two ASNs, `local-as` for the customers, the backbone,
 * the prefixes from our AS, and the old AS and the redundant upstream retired. Customers cut off on any morning of
 * the migration lower its grade. The board's final review follows.
 */
import { tx, type Text } from "@bgp-tycoon/i18n";
import type { NetState } from "@bgp-tycoon/net";
import { acqTarget, newAcquisition, transferOwnership, unlockAcquisition } from "../acq/index.ts";
import type { AcqState } from "../acq/types.ts";
import { capexLimit, finalBoardReview } from "../board/index.ts";
import { isWorkingDay } from "../calendar.ts";
import { byCast, CAST } from "../cast.ts";
import { LOAN_RATE, LOAN_SHARE, onClose, startDeal } from "../deal/index.ts";
import { fromCto, send, type MailDraft } from "../mail.ts";
import type { GameState } from "../state.ts";
import { backboneJoined, customersDown, customersMoved, gradeOf, interconnected, prefixGaps, retired } from "./checks.ts";
import { ACQ_LH_PORT } from "./conf.ts";

/** Mornings after the previous chapter closed before the CEO's proposal: seven months of open play (M7 balance). */
export const START_DELAY = 196;
/**
 * Subject key of the mail that closes the chapter before this one. Chapter 7 follows chapter 6 today; to move it
 * after another chapter, change this key (and nothing else).
 */
export const PREVIOUS_CHAPTER_DONE = "mail.ch6.done.subject";

const THREAD = "acquisition";
const MIGRATION = "migration";

const mailDay = (s: GameState, key: string) => s.mail.find((m) => m.subject.key === key)?.day;

/** Whether chapter 7 starts this morning: the previous chapter closed `START_DELAY` mornings ago, on a working day. */
export function chapter7Due(s: GameState): boolean {
  const done = mailDay(s, PREVIOUS_CHAPTER_DONE);
  return s.ch7.step === 0 && done !== undefined && s.day >= done + START_DELAY && isWorkingDay(s.day);
}

const ceo = (s: GameState, subject: Text, body: Text, hint?: string): MailDraft => ({ thread: THREAD, ...(hint && { hint }), subject, ...byCast(s, "ceo", body) });
const cto = (s: GameState, subject: Text, body: Text, hint?: string): MailDraft => ({ thread: MIGRATION, ...(hint && { hint }), subject, ...fromCto(s, body) });

/** Morning: the CEO's proposal, then the seller opens the data room and the finance lead the deal. */
export function ch7Morning(s: GameState): void {
  if (!chapter7Due(s)) return;
  const ch = s.ch7;
  ch.step = 1;
  ch.start = s.day;
  // The target is seeded: the proposal can name it before it is on the network.
  const preview = newAcquisition(s.seed, s.names);
  const n = preview.names;
  send(s, ceo(s, tx("mail.ch7.start.subject", { target: n.name }), tx("mail.ch7.start.body", { target: n.name, city: n.city, asn: n.asn, customers: preview.customers.length, revenue: preview.months.at(-1)!.revenue, cto: CAST.cto.name, finance: CAST.finance.name }), "ch7-diligence"));
  unlockAcquisition(s);
  startDeal(s, acqTarget(s)!);
}

/** The closing: the chapter moves on to the migration (registered with the deal below, after the transfer). */
function closed(s: GameState): void {
  const ch = s.ch7;
  const a = s.acq;
  if (ch.step === 0 || ch.step >= 3 || !a) return;
  ch.step = 3;
  ch.closed = s.day;
  const n = a.names;
  const [edge1, edge2] = a.routers as [AcqState["routers"][0], AcqState["routers"][0]];
  send(
    s,
    cto(
      s,
      tx("mail.ch7.plan.subject", { target: n.name }),
      tx("mail.ch7.plan.body", { target: n.name, dc: n.dc.name, home: s.names.dc.name, city: s.city2?.names.dc.name ?? s.names.dc.name, edge1: edge1.id, edge2: edge2.id, port: ACQ_LH_PORT, old: n.asn, asn: s.registry.asn, customers: a.customers.length }),
      "ch7-interconnect",
    ),
  );
}

// Registered once, when the module loads: the transfer first, so the chapter sees the routers as the player's.
onClose(transferOwnership);
onClose(closed);

/** After a network change and each morning: chapter 7 steps checked against the simulation. */
export function ch7Check(s: GameState, net: NetState): void {
  const ch = s.ch7;
  const a = s.acq;
  if (ch.step === 0 || ch.step === 8 || !a) return;
  const n = a.names;
  if (ch.step === 1 && s.deal?.report) {
    ch.step = 2;
    const limit = capexLimit(s);
    send(s, ceo(s, tx("mail.ch7.offer.subject", { target: n.name }), tx("mail.ch7.offer.body", { target: n.name, limit: limit === null ? "none" : "some", amount: limit ?? 0, share: Math.round(LOAN_SHARE * 100), rate: Math.round(LOAN_RATE * 1000) / 10, finance: CAST.finance.name }), "ch7-offer"));
  }
  if (ch.step === 3 && interconnected(s, a, net)) {
    ch.step = 4;
    ch.done.interconnect = s.day;
    send(s, cto(s, tx("mail.ch7.localAs.subject", { target: n.name }), tx("mail.ch7.localAs.body", { old: n.asn, asn: s.registry.asn, routers: a.routers.map((r) => r.id), customers: a.customers.length }), "ch7-local-as"));
  }
  if (ch.step === 4 && customersMoved(s, a, net)) {
    ch.step = 5;
    ch.done.localAs = s.day;
    send(s, cto(s, tx("mail.ch7.backbone.subject", { target: n.name }), tx("mail.ch7.backbone.body", { routers: a.routers.map((r) => r.id), asn: s.registry.asn }), "ch7-backbone"));
  }
  if (ch.step === 5 && backboneJoined(s, a, net)) {
    ch.step = 6;
    ch.done.backbone = s.day;
    send(s, cto(s, tx("mail.ch7.prefixes.subject", { target: n.name }), tx("mail.ch7.prefixes.body", { prefix4: n.prefix4, prefix6: n.prefix6, old: n.asn, asn: s.registry.asn, upstream: a.upstream.spec.name, customers: a.customers.length }), "ch7-prefixes"));
  }
  if (ch.step === 6 && prefixGaps(s, a, net).length === 0) {
    ch.step = 7;
    ch.done.prefixes = s.day;
    const transit = s.finance.contracts.find((k) => s.deal?.contracts.includes(k.id) && k.device === a.upstream.spec.id);
    send(s, cto(s, tx("mail.ch7.retire.subject", { target: n.name, old: n.asn }), tx("mail.ch7.retire.body", { old: n.asn, upstream: a.upstream.spec.name, contract: transit?.id ?? "", end: transit?.end ?? 0 }), "ch7-retire"));
  }
  if (ch.step === 7 && retired(s, a)) finish(s, a);
}

/** The migration is done: graded by its outages; the CEO thanks the team and the board's final review is set. */
function finish(s: GameState, a: AcqState): void {
  const ch = s.ch7;
  ch.step = 8;
  ch.done.retired = s.day;
  ch.grade = gradeOf(ch.outages.length);
  const n = a.names;
  const hit = new Set(ch.outages.map((o) => o.customer)).size;
  send(s, cto(s, tx("mail.ch7.done.subject", { target: n.name }), tx("mail.ch7.done.body", { target: n.name, grade: ch.grade, outages: ch.outages.length, hit, customers: a.customers.length, days: s.day - (ch.closed ?? s.day) })));
  const day = finalBoardReview(s);
  // After an earlier ending the board holds no final review, and the CEO has none to announce.
  if (day !== null) send(s, ceo(s, tx("mail.ch7.ceoDone.subject", { target: n.name }), tx("mail.ch7.ceoDone.body", { target: n.name, grade: ch.grade, day, finance: CAST.finance.name })));
}

/**
 * Morning, once the network is computed: during the migration, every target customer without a route to the
 * Internet and back is an outage for the grade; the CTO lists them.
 */
export function ch7Sla(s: GameState, net: NetState): void {
  const ch = s.ch7;
  const a = s.acq;
  if (ch.step < 3 || ch.step === 8 || !a || ch.sampled === s.day) return;
  ch.sampled = s.day;
  const down = customersDown(s, a, net);
  if (down.length === 0) return;
  ch.outages.push(...down.map((customer) => ({ day: s.day, customer })));
  const names = down.map((id) => a.customers.find((c) => c.id === id)!.name);
  send(s, cto(s, tx("mail.ch7.down.subject", { target: a.names.name, n: down.length }), tx("mail.ch7.down.body", { n: down.length, names, total: ch.outages.length })));
}
