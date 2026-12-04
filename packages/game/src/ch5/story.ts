/**
 * Chapter 5, the big incident (spec §12), after chapter 4: a bad actor originates more-specifics of a customer's
 * prefix through a careless upstream, and at the same time a network multihomed to both upstreams leaks its full
 * table to that upstream. Both are real changes in the simulated network. The CTO walks the player through
 * confirming the hijack, ROAs, RPKI and ROV, tickets with the upstream and import limits; optionally the player
 * announces the more-specifics too (and must withdraw them). A post-incident review closes the chapter (`review.ts`).
 */
import { tx, type Text } from "@bgp-tycoon/i18n";
import { formatIp, parsePrefix, prefixContains, type IpAddr, type NetState } from "@bgp-tycoon/net";
import { firstHost } from "../business/customers.ts";
import type { Customer } from "../business/types.ts";
import { isWorkingDay, streamRand } from "../calendar.ts";
import { byUpstream } from "../cast.ts";
import { addFault } from "../faults/index.ts";
import { cabledUpstreams, liveCustomers, reaches } from "../faults/kinds.ts";
import { customerById, FULL_TABLE_LEAK, halvesText, upstreamOf, worldNet } from "../faults/overlay.ts";
import { fromCto, send, type MailDraft } from "../mail.ts";
import { rtrAddress, RTR_PORT } from "../rpki/index.ts";
import type { GameState } from "../state.ts";
import { BAD_ACTORS, type UpstreamSpec } from "../world/names.ts";
import { isExcludedAsn } from "../world/exclusions.ts";
import { competing, limitGap, roasMissing, rovGap } from "./checks.ts";
import type { Ch5Actor, Ch5State, Ch5Time } from "./types.ts";

/** Mornings after the previous chapter closed before the incident: two months of open play (M7 balance). */
export const START_DELAY = 56;
/**
 * Subject key of the mail that closes the chapter before this one. Chapter 5 follows chapter 4 today; to move it
 * after another chapter, change this key (and nothing else).
 */
export const PREVIOUS_CHAPTER_DONE = "mail.ch4.done.subject";

/** Multihomed enterprise networks whose route optimiser leaks (fictional). */
export const LEAKERS: readonly string[] = ["Corvid Freight", "Saltmarsh Analytics", "Larkspur Retail Group", "Bramblecote Insurance", "Fenwick Logistics"];

const THREAD = "incident";
const mailDay = (s: GameState, key: string) => s.mail.find((m) => m.subject.key === key)?.day;
const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
/** A time as mail shows it: `day 51, 18:42`. */
export const timeText = (t: Ch5Time): Text => tx("mail.ch5.time", { day: t.day, time: hhmm(t.minute) });

const cto = (s: GameState, subject: Text, body: Text, hint?: string): MailDraft => ({ thread: THREAD, ...(hint && { hint }), subject, ...fromCto(s, body) });

/** Who is in the incident: the careless upstream, the leaker's other provider, the victim customer and the two actors. */
export interface IncidentCast {
  u: UpstreamSpec;
  v: UpstreamSpec;
  c: Customer;
  hijacker: Ch5Actor;
  leaker: Ch5Actor;
}

/** The incident's parties, once it started. */
export function cast5(s: GameState): IncidentCast | null {
  const x = s.ch5;
  const u = upstreamOf(s, x.upstream);
  const v = upstreamOf(s, x.other);
  const c = customerById(s, x.victim);
  return u && v && c && x.hijacker && x.leaker ? { u, v, c, hijacker: x.hijacker, leaker: x.leaker } : null;
}

/** Whether chapter 5 starts this morning: the previous chapter closed `START_DELAY` mornings ago, on a working day. */
export function chapter5Due(s: GameState): boolean {
  const done = mailDay(s, PREVIOUS_CHAPTER_DONE);
  return s.ch5.step === 0 && done !== undefined && s.day >= done + START_DELAY && isWorkingDay(s.day) && cabledUpstreams(s).length >= 2 && liveCustomers(s).length > 0;
}

function pickAsn(s: GameState, rand: () => number, taken: Set<number>): number {
  const used = new Set([s.names.asn, ...s.names.upstreams.map((u) => u.asn), ...s.names.customers.map((c) => c.asn), ...s.names.ix.members.map((m) => m.asn), ...s.names.ix.joiners.map((m) => m.asn), s.names.ix.rsAsn, ...taken]);
  for (;;) {
    const asn = 140_000 + Math.floor(rand() * 9_000);
    if (!used.has(asn) && !isExcludedAsn(asn)) return asn;
  }
}

/** Routes the player's routers learn from upstream `u` (both families, all sessions with it). */
function fromUpstream(s: GameState, net: NetState, u: UpstreamSpec): number {
  return net.sessions.filter((x) => s.world.devices.some((d) => d.id === x.dev) && x.peerDev === u.id).reduce((t, x) => t + x.families.reduce((n, f) => n + f.imported, 0), 0);
}

/** The incident: both faults go into the network, with the times the upstream's RFO will state. */
function startIncident(s: GameState): void {
  const rand = streamRand({ state: (s.seed ^ 0x43483535) >>> 0 });
  const before = worldNet(s);
  const ups = cabledUpstreams(s);
  const u = ups[Math.floor(rand() * ups.length)]!;
  const v = ups.find((x) => x !== u)!;
  const victims = liveCustomers(s).filter((c) => ups.every((x) => reaches(before, x.remote, firstHost(c.prefix4))));
  const pool = victims.length > 0 ? victims : liveCustomers(s);
  const c = pool[Math.floor(rand() * pool.length)]!;
  const hijackAsn = pickAsn(s, rand, new Set());
  const hijacker = { name: BAD_ACTORS[Math.floor(rand() * BAD_ACTORS.length)]!, asn: hijackAsn };
  const leaker = { name: LEAKERS[Math.floor(rand() * LEAKERS.length)]!, asn: pickAsn(s, rand, new Set([hijackAsn])) };
  const hijack = addFault(s, "remote-hijack", { upstream: u.id, customer: c.id, actor: hijacker });
  const leak = addFault(s, "route-leak", { upstream: u.id, victim: v.id, value: FULL_TABLE_LEAK, actor: leaker });
  // The upstream fixes them when told; it does not notice by itself.
  hijack.selfFixDay = null;
  leak.selfFixDay = null;
  // Last evening: the hijack first, the leak a little later.
  const start = 17 * 60 + Math.floor(rand() * 240);
  const yesterday = s.day - 1;
  Object.assign(s.ch5, {
    step: 1,
    start: yesterday,
    upstream: u.id,
    other: v.id,
    victim: c.id,
    hijacker,
    leaker,
    hijack: hijack.id,
    leak: leak.id,
    times: { hijackStart: { day: yesterday, minute: start }, leakStart: { day: yesterday, minute: start + 20 + Math.floor(rand() * 60) }, hijackEnd: null, leakEnd: null },
  } satisfies Partial<Ch5State>);
  const after = worldNet(s);
  const t = s.ch5.times!;
  send(
    s,
    cto(
      s,
      tx("mail.ch5.start.subject", { name: c.name }),
      tx("mail.ch5.start.body", {
        name: c.name,
        prefix: c.prefix4,
        dropped: timeText({ day: yesterday, minute: t.hijackStart.minute + 9 }),
        called: timeText({ day: yesterday, minute: t.hijackStart.minute + 31 }),
        jumped: timeText({ day: yesterday, minute: t.leakStart.minute + 4 }),
        upstream: u.name,
        before: fromUpstream(s, before, u),
        after: fromUpstream(s, after, u),
        addr: formatIp(firstHost(c.prefix4)),
      }),
      "ch5-confirm",
    ),
  );
}

/** When a fault ended, as the upstream's NOC logged it: during its morning shift on the day it answered. */
function endTime(s: GameState, faultId: string | null, salt: number): Ch5Time | null {
  const f = s.faults.faults.find((x) => x.id === faultId);
  if (!f || f.state === "active" || f.endDay === null) return null;
  const rand = streamRand({ state: (s.seed ^ (0x52464f00 + salt)) >>> 0 });
  return { day: f.endDay, minute: 7 * 60 + 5 + Math.floor(rand() * 85) };
}

/** The upstream's reason for outage, the working day after both problems were fixed. */
function rfoMail(s: GameState): MailDraft {
  const p = cast5(s)!;
  const t = s.ch5.times!;
  const body = tx("mail.ch5.rfo.body", {
    company: s.company,
    hijacker: p.hijacker.name,
    hijackerAsn: p.hijacker.asn,
    halves: halvesText(p.c.prefix4),
    prefix: p.c.prefix4,
    leaker: p.leaker.name,
    leakerAsn: p.leaker.asn,
    other: p.v.name,
    hijackStart: timeText(t.hijackStart),
    hijackEnd: timeText(t.hijackEnd!),
    leakStart: timeText(t.leakStart),
    leakEnd: timeText(t.leakEnd!),
    upstream: p.u.name,
  });
  return { thread: `${THREAD}-rfo`, subject: tx("mail.ch5.rfo.subject", { short: p.u.short, name: p.c.name }), ...byUpstream(s, p.u, "upstreamNoc", body) };
}

/** Morning: the incident may start; ends of the faults are logged; the RFO follows the last fix by a working day. */
export function ch5Morning(s: GameState): void {
  if (chapter5Due(s)) startIncident(s);
  const x = s.ch5;
  if (x.step === 0 || !x.times) return;
  x.times.hijackEnd ??= endTime(s, x.hijack, 1);
  x.times.leakEnd ??= endTime(s, x.leak, 2);
  const { hijackEnd, leakEnd } = x.times;
  if (!x.rfo && hijackEnd && leakEnd && s.day > Math.max(hijackEnd.day, leakEnd.day) && isWorkingDay(s.day)) {
    x.rfo = true;
    send(s, rfoMail(s));
  }
}

const faultActive = (s: GameState, id: string | null): boolean => s.faults.faults.some((f) => f.id === id && f.state === "active");
const ticketed = (s: GameState, id: string | null): boolean => !faultActive(s, id) || s.faults.supplierTickets.some((t) => t.fault === id);

/** Terminal hook: a traceroute from a player router into the victim's prefix while the hijack runs confirms it. */
export function ch5Trace(s: GameState, dst: IpAddr): void {
  const p = cast5(s);
  if (s.ch5.step !== 1 || !p || !faultActive(s, s.ch5.hijack) || !prefixContains(parsePrefix(p.c.prefix4)!, dst)) return;
  confirm(s, p);
}

/** Step 1 done: the hijack is confirmed (by a traceroute, or by its end, which the upstream's fix proves). */
function confirm(s: GameState, p: IncidentCast): void {
  s.ch5.done.confirm = s.day;
  s.ch5.step = 2;
  const own = s.registry.allocations.map((a) => a.prefix);
  send(
    s,
    cto(
      s,
      tx("mail.ch5.confirmed.subject", { name: p.c.name }),
      tx("mail.ch5.confirmed.body", {
        name: p.c.name,
        halves: halvesText(p.c.prefix4),
        upstream: p.u.name,
        hijacker: p.hijacker.name,
        hijackerAsn: p.hijacker.asn,
        leaker: p.leaker.name,
        leakerAsn: p.leaker.asn,
        other: p.v.name,
        own,
        customers: liveCustomers(s).map((c) => c.name),
      }),
      "ch5-roa",
    ),
  );
  send(s, cto(s, tx("mail.ch5.compete.subject", { prefix: p.c.prefix4 }), tx("mail.ch5.compete.body", { halves: halvesText(p.c.prefix4), name: p.c.name, upstream: p.u.short }), "ch5-compete"));
}

/** Every session between a player router and the careless upstream is down. */
function upstreamCut(s: GameState, net: NetState, u: UpstreamSpec): boolean {
  const mine = net.sessions.filter((x) => s.world.devices.some((d) => d.id === x.dev) && x.peerAs === u.asn);
  return mine.length > 0 && mine.every((x) => x.state !== "Established");
}

/** After a network change and each morning: chapter 5 steps checked against the simulation. */
export function ch5Check(s: GameState, net: NetState): void {
  const x = s.ch5;
  const p = cast5(s);
  if (x.step === 0 || x.step === 8 || !p) return;
  // The hijack ended before anyone traced it (an early ticket, or the victim left): nothing left to trace.
  if (x.step === 1 && !faultActive(s, x.hijack)) confirm(s, p);
  // Our own more-specifics, at any point until the review.
  if (competing(s, net)) {
    x.competed ??= s.day;
    x.withdrawn = null;
  } else if (x.competed !== null) x.withdrawn ??= s.day;
  if (x.step <= 6 && (faultActive(s, x.hijack) || faultActive(s, x.leak)) && upstreamCut(s, net, p.u)) x.shutUpstream ??= s.day;

  if (x.step === 2 && roasMissing(s).length === 0) {
    x.done.roa = s.day;
    x.step = 3;
    const caches = cabledUpstreams(s).map((u) => tx("mail.ch5.cache", { name: u.name, v4: rtrAddress(u).v4, v6: rtrAddress(u).v6, port: RTR_PORT }));
    send(s, cto(s, tx("mail.ch5.rov.subject"), tx("mail.ch5.rov.body", { caches, port: RTR_PORT, name: p.c.name }), "ch5-rov"));
  }
  if (x.step === 3 && rovGap(s, net) === null) {
    x.done.rov = s.day;
    x.step = 4;
    send(s, cto(s, tx("mail.ch5.ticket.subject", { short: p.u.short }), tx("mail.ch5.ticket.body", { upstream: p.u.name, short: p.u.short, name: p.c.name }), "ch5-ticket"));
  }
  if (x.step === 4 && ticketed(s, x.hijack) && ticketed(s, x.leak)) {
    x.done.ticket = s.day;
    x.step = 5;
    send(s, cto(s, tx("mail.ch5.limits.subject"), tx("mail.ch5.limits.body", { leaker: p.leaker.name, upstream: p.u.short }), "ch5-limits"));
  }
  if (x.step === 5 && limitGap(s, net) === null) {
    x.done.limits = s.day;
    x.step = 6;
  }
  if (x.step === 6 && !faultActive(s, x.hijack) && !faultActive(s, x.leak) && x.rfo) {
    if (x.competed !== null && x.withdrawn === null) {
      if (!s.mail.some((m) => m.subject.key === "mail.ch5.withdraw.subject")) send(s, cto(s, tx("mail.ch5.withdraw.subject", { prefix: p.c.prefix4 }), tx("mail.ch5.withdraw.body", { halves: halvesText(p.c.prefix4), name: p.c.name }), "ch5-compete"));
    } else {
      x.step = 7;
      send(s, { ...cto(s, tx("mail.ch5.review.subject", { name: p.c.name }), tx("mail.ch5.review.body", { upstream: p.u.short }), "ch5-review"), action: { kind: "review" } });
    }
  }
}
