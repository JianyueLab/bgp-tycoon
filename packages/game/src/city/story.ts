/**
 * Chapter 6, second city (spec §12): four months after the previous chapter, the CTO plans a second city, the
 * finance lead sets a budget and sales brings a customer that wants circuits in both cities. The player racks a
 * router there through remote hands, orders a long-haul circuit (two carriers for diversity, optionally), runs OSPF
 * and iBGP across the cities, turns up the second city's upstream, delivers the customer on both legs and chooses
 * hot or cold potato. The chapter ends with a real long-haul cut: the customer must stay reachable throughout.
 * Every step is checked against the simulated network.
 */
import { tx, type Text } from "@bgp-tycoon/i18n";
import { forward, parseIp, parsePrefix, prefixContains, prefixEq, type IpAddr, type NetState } from "@bgp-tycoon/net";
import { firstHost, linkText, dualXcIdOf, newCustomer, xcIdOf } from "../business/customers.ts";
import { openEnquiry } from "../business/sales.ts";
import type { Customer } from "../business/types.ts";
import { addWorkingDays, isWorkingDay } from "../calendar.ts";
import { byCast, CAST } from "../cast.ts";
import { addFault } from "../faults/index.ts";
import { cabledUpstreams, reaches } from "../faults/kinds.ts";
import { TRANSIT } from "../finance/contracts.ts";
import { fromCto, send, type MailDraft } from "../mail.ts";
import type { GameState } from "../state.ts";
import { quotesOf } from "./carrier.ts";
import { allUpstreams, unlockSecondCity } from "./index.ts";
import { upCircuits } from "./longhaul.ts";
import type { CityState, Potato } from "./types.ts";

/** Mornings after the previous chapter ends before chapter 6 starts: four months of open play (M7 balance). */
export const START_DELAY = 112;
/** Working days from the potato step to the long-haul cut, and from a failed cut to the next one. */
export const DRILL_DELAY = 2;
export const RETRY_DELAY = 3;
/** The dual-homed customer's traffic, Mbps, and what it asks for. */
export const DUAL_MBPS = 300;
const DUAL_DAYS = 45;
const DUAL_TERM = 24;

const THREAD = "city-plan";

/** The day the chapter before this one (chapter 5) ended: its post-incident review was graded. Null while it runs. */
export function previousChapterEnd(s: GameState): number | null {
  return s.ch5.step === 8 ? (s.ch5.review?.day ?? null) : null;
}

/** Whether chapter 6 starts this morning. */
export function chapter6Due(s: GameState): boolean {
  const end = previousChapterEnd(s);
  return s.ch6.step === 0 && end !== null && s.day >= end + START_DELAY;
}

/** The datacenter a player device is racked in. */
const siteOf = (s: GameState, dev: string): string | null => {
  const rack = s.dc.devices.find((d) => d.id === dev)?.rack;
  return s.dc.racks.find((r) => r.id === rack)?.dc ?? null;
};
/** Player routers racked in the second city, and at home. */
export const cityRouters = (s: GameState): string[] => s.world.devices.filter((d) => s.city2 !== null && siteOf(s, d.id) === s.city2.names.site).map((d) => d.id);
export const homeRouters = (s: GameState): string[] => s.world.devices.filter((d) => siteOf(s, d.id) === s.names.site).map((d) => d.id);

/** The router the hints suggest for the second city: the border router of its site. */
export const cityRouterId = (city: CityState): string => `br1.${city.names.site}`;

export const dualCustomer = (s: GameState): Customer | undefined => s.business.customers.find((c) => c.id === s.ch6.customer);

/** Step 1: a player router is racked in the remote datacenter with at least one power supply fed. */
export const cityGearUp = (s: GameState): boolean => cityRouters(s).some((id) => s.dc.devices.find((d) => d.id === id)!.psus.some((p) => p !== null));

/**
 * Step 3: a long-haul circuit is up, a home router and a second-city router are OSPF neighbours (Full), and an iBGP
 * session between a home router and a second-city router is Established.
 */
export function backboneUp(s: GameState, net: NetState): boolean {
  const home = new Set(homeRouters(s));
  const city = new Set(cityRouters(s));
  const ospf = net.ospfNeighbors.some((x) => x.state === "Full" && home.has(x.dev) && city.has(x.neighbor));
  const ibgp = net.sessions.some((x) => x.state === "Established" && !x.ebgp && home.has(x.dev) && x.peerDev !== null && city.has(x.peerDev));
  return upCircuits(s).length > 0 && ospf && ibgp;
}

/** Step 4: a second-city router has an Established session with the city's upstream, which reaches our prefix. */
export function cityUpstreamUp(s: GameState, net: NetState): boolean {
  const u = s.city2?.upstream;
  if (!u) return false;
  const city = new Set(cityRouters(s));
  const session = net.sessions.some((x) => x.state === "Established" && city.has(x.dev) && x.peerDev === u.id);
  return session && reaches(net, u.remote, firstHost(s.names.prefix4));
}

/** Whether one of `routers` has an Established session with the customer and its IPv4 prefix from it. */
function legUp(net: NetState, routers: readonly string[], c: Customer): boolean {
  const p = parsePrefix(c.prefix4)!;
  return routers.some(
    (id) =>
      net.sessions.some((x) => x.dev === id && x.peerDev === c.device && x.state === "Established") &&
      (net.rib.get(id) ?? []).some((r) => r.source === "bgp" && r.bgp?.ebgp === true && r.bgp.peerAs === c.asn && prefixEq(r.prefix, p)),
  );
}

/** Step 5: the dual-homed customer is live with a session and its prefix on a router in each city. */
export function dualUp(s: GameState, net: NetState): boolean {
  const c = dualCustomer(s);
  return c !== undefined && c.state === "live" && legUp(net, homeRouters(s), c) && legUp(net, cityRouters(s), c);
}

/** The city (home or second) of the upstream a trace from `dev` towards `dst` leaves through, if any. */
function exitOf(s: GameState, net: NetState, dev: string, dst: IpAddr): "home" | "city" | null {
  const ups = new Set(allUpstreams(s).map((u) => u.id));
  const hop = forward(net, dev, dst).hops.find((h) => ups.has(h.dev));
  return hop ? (hop.dev === s.city2?.upstream.id ? "city" : "home") : null;
}

/**
 * Which leg the dual-homed customer's router sends `dst`'s traffic into, when MED decides it: its best route for
 * `dst` carries a MED, and the route from its other leg a higher one. Null otherwise.
 */
function customerEntry(net: NetState, c: Customer, dst: IpAddr): "home" | "city" | null {
  const routes = (net.rib.get(c.device!) ?? []).filter((r) => r.source === "bgp" && r.bgp !== null && prefixContains(r.prefix, dst));
  if (routes.length === 0) return null;
  const len = Math.max(...routes.map((r) => r.prefix.len));
  const cands = routes.filter((r) => r.prefix.len === len);
  const best = cands.find((r) => r.best);
  const med = best?.bgp?.med ?? null;
  const others = cands.filter((r) => r !== best);
  if (!best || med === null || others.length === 0 || others.some((r) => r.bgp!.med === null || r.bgp!.med <= med)) return null;
  return best.proto === "transit4b" ? "city" : best.proto === "transit4" ? "home" : null;
}

/** Whether upstream `id` is out today for reasons of its own: its maintenance day, or an active fault (not the cut). */
const upstreamOut = (s: GameState, id: string): boolean =>
  s.business.supplierMaintenance.some((m) => m.upstream === id && m.day === s.day) || s.faults.faults.some((f) => f.state === "active" && f.upstream === id && f.kind !== "longhaul-cut");

/**
 * Step 6, the traffic engineering in force, by real path selection towards the probe address (reachable through
 * every upstream):
 * - hot potato: every router leaves through an upstream in its own city (local-pref no longer pulls the second
 *   city's traffic home);
 * - cold potato: every router leaves through the same city's upstreams, hauling the other city's traffic over the
 *   backbone, and the dual-homed customer is steered by MED into the leg in that city.
 * Not judged while an upstream is out: path selection around it is not the player's choice.
 */
export function potatoOf(s: GameState, net: NetState): Potato | null {
  if (cabledUpstreams(s).some((u) => upstreamOut(s, u.id))) return null;
  const probe = parseIp(s.names.probe4)!;
  const rows = [...homeRouters(s).map((d) => ({ at: "home" as const, exit: exitOf(s, net, d, probe) })), ...cityRouters(s).map((d) => ({ at: "city" as const, exit: exitOf(s, net, d, probe) }))].filter((r) => r.exit !== null);
  if (!rows.some((r) => r.at === "home") || !rows.some((r) => r.at === "city")) return null;
  if (rows.every((r) => r.exit === r.at)) return "hot";
  const exit = rows[0]!.exit;
  const c = dualCustomer(s);
  if (!c?.device || !rows.every((r) => r.exit === exit)) return null;
  return customerEntry(net, c, probe) === exit ? "cold" : null;
}

/**
 * During the cut: the dual-homed customer reaches, and is reached from, the Internet of every upstream that is
 * working today: its link up and not out (a maintenance day or a random outage is not the drill's).
 */
export function dualReachable(s: GameState, net: NetState): boolean {
  const c = dualCustomer(s);
  const linkUp = (id: string) => s.world.topology.links.some((l) => l.up && l.b.dev === id && s.world.devices.some((d) => d.id === l.a.dev));
  const ups = cabledUpstreams(s).filter((u) => linkUp(u.id) && !upstreamOut(s, u.id));
  if (!c?.device || ups.length === 0) return false;
  return ups.every((u) => reaches(net, u.remote, firstHost(c.prefix4)) && reaches(net, c.device!, parseIp(u.target4)!));
}

const cto = (s: GameState, subject: Text, body: Text, hint?: string): MailDraft => ({ thread: THREAD, ...(hint && { hint }), subject, ...fromCto(s, body) });

function carrierRows(city: CityState): Text[] {
  return city.carriers.map((k) => {
    const q = quotesOf(city, k)[0]!;
    return tx("mail.ch6.circuit.row", { carrier: k.name, short: k.short, km: q.km, rtt: q.rttMs, monthly: q.monthly, days: q.leadDays });
  });
}

/** The finance lead's budget: the city's transit commit and two 10G circuits, the dearest and the cheapest. */
function budgetMail(s: GameState, city: CityState): MailDraft {
  const monthly = city.carriers.map((k) => quotesOf(city, k)[0]!.monthly);
  const transit = Math.round(TRANSIT.C.commitMbps * TRANSIT.C.commitRate);
  const cheap = Math.min(...monthly);
  const dear = Math.max(...monthly);
  return {
    thread: "city-finance",
    subject: tx("mail.ch6.budget.subject", { city: city.names.city }),
    ...byCast(s, "finance", tx("mail.ch6.budget.body", { city: city.names.city, transit, upstream: city.upstream.name, cheap, dear, budget: transit + cheap + dear, cto: CAST.cto.name })),
  };
}

/** Sales' lead: a customer that wants a circuit in each city; its enquiry follows. */
function leadMail(s: GameState, city: CityState, c: Customer): MailDraft {
  return {
    thread: "city-sales",
    subject: tx("mail.ch6.lead.subject", { name: c.name }),
    ...byCast(s, "sales", tx("mail.ch6.lead.body", { name: c.name, home: s.names.dc.name, city: city.names.city, dc: city.names.dc.name, mbps: c.demandMbps })),
  };
}

/** The dual-homed customer: a new enterprise prospect at home with a second circuit in the second city. */
function dualLead(s: GameState, city: CityState): Customer {
  const c = newCustomer(s, "enterprise", DUAL_MBPS, 0.37);
  delete c.site;
  c.dual = city.names.site;
  s.ch6.customer = c.id;
  return c;
}

/** Morning: the chapter starts; a lost lead comes back; the cut happens on its day. Before the DC state settles. */
export function chapter6Morning(s: GameState): void {
  const ch = s.ch6;
  if (chapter6Due(s)) {
    ch.step = 1;
    const city = unlockSecondCity(s);
    const c = dualLead(s, city);
    send(s, budgetMail(s, city));
    send(s, leadMail(s, city, c));
    openEnquiry(s, c, { requestedDays: DUAL_DAYS, requestedTermMonths: DUAL_TERM });
    const n = city.names;
    send(s, cto(s, tx("mail.ch6.start.subject", { city: n.city }), tx("mail.ch6.start.body", { city: n.city, km: n.distanceKm, dc: n.dc.name, racks: n.racks, router: cityRouterId(city), finance: CAST.finance.name, sales: CAST.sales.name, name: c.name }), "city-gear"));
    return;
  }
  if (ch.step === 0 || ch.step === 8) return;
  const c = dualCustomer(s);
  // A lost enquiry (declined or left to expire) comes back after a few days: the customer still wants both cities.
  const e = c && s.business.enquiries.findLast((x) => x.customer === c.id);
  if (c && e && c.contract === null && c.state === "churned" && isWorkingDay(s.day) && s.day >= addWorkingDays(e.dueDay, RETRY_DELAY)) {
    c.state = "prospect";
    send(s, { thread: "city-sales", subject: tx("mail.ch6.relead.subject", { name: c.name }), ...byCast(s, "sales", tx("mail.ch6.relead.body", { name: c.name })) });
    openEnquiry(s, c, { requestedDays: DUAL_DAYS, requestedTermMonths: DUAL_TERM });
  }
  if (ch.step === 7 && ch.drill === null && ch.drillDay !== null && s.day >= ch.drillDay && isWorkingDay(s.day)) cut(s);
}

/** The cut: a fibre cut on the busiest-looking circuit (the first one up); the CTO mails what to watch. */
function cut(s: GameState): void {
  const ch = s.ch6;
  const circuit = upCircuits(s)[0];
  if (!circuit) {
    ch.drillDay = addWorkingDays(s.day, 1);
    return;
  }
  const f = addFault(s, "longhaul-cut", { circuit: circuit.id, upstream: circuit.carrier });
  ch.drill = { day: s.day, fault: f.id, circuit: circuit.id, ok: true, backbone: true };
  ch.drillDay = null;
  const carrier = s.city2!.carriers.find((k) => k.short === circuit.carrier)!;
  send(s, cto(s, tx("mail.ch6.cut.subject", { circuit: circuit.id }), tx("mail.ch6.cut.body", { circuit: circuit.id, carrier: carrier.name, short: carrier.short, name: dualCustomer(s)?.name ?? "" }), "city-drill"));
}

/** After a network change and each morning: chapter 6 steps checked against the simulation. */
export function chapter6Check(s: GameState, net: NetState): void {
  const ch = s.ch6;
  const city = s.city2;
  if (ch.step === 0 || ch.step === 8 || !city) return;
  const n = city.names;
  if (ch.step === 1 && cityGearUp(s)) {
    ch.step = 2;
    send(s, cto(s, tx("mail.ch6.circuit.subject", { city: n.city }), tx("mail.ch6.circuit.body", { router: cityRouters(s)[0]!, dc: n.dc.name, rows: carrierRows(city) }), "city-circuit"));
  }
  if (ch.step === 2 && city.circuits.length > 0) {
    ch.step = 3;
    const c = city.circuits[0]!;
    send(s, cto(s, tx("mail.ch6.core.subject", { city: n.city }), tx("mail.ch6.core.body", { circuit: c.id, due: c.dueDay, xcA: c.xcA, xcB: c.xcB, router: cityRouters(s)[0] ?? cityRouterId(city) }), "city-core"));
  }
  if (ch.step === 3 && backboneUp(s, net)) {
    ch.step = 4;
    const u = city.upstream;
    send(s, cto(s, tx("mail.ch6.upstream.subject", { upstream: u.short }), tx("mail.ch6.upstream.body", { upstream: u.name, xc: u.xc, panel: n.panels[0]!, router: cityRouters(s)[0]!, asn: u.asn }), "city-upstream"));
  }
  if (ch.step === 4 && cityUpstreamUp(s, net)) {
    ch.step = 5;
    const c = dualCustomer(s)!;
    const a = linkText(c, "a");
    const b = linkText(c, "b");
    send(
      s,
      cto(
        s,
        tx("mail.ch6.dual.subject", { name: c.name }),
        tx("mail.ch6.dual.body", { name: c.name, asn: c.asn, home: s.names.dc.name, dc: n.dc.name, xcA: xcIdOf(s.names, c), xcB: dualXcIdOf(s.names, c), oursA: a.ours4, peerA: a.peer4, oursB: b.ours4, peerB: b.peer4 }),
        "city-dual",
      ),
    );
  }
  if (ch.step === 5 && dualUp(s, net)) {
    ch.step = 6;
    send(s, cto(s, tx("mail.ch6.potato.subject"), tx("mail.ch6.potato.body", { name: dualCustomer(s)!.name, upstream: city.upstream.short, city: n.city }), "city-potato"));
  }
  if (ch.step === 6) {
    const p = potatoOf(s, net);
    if (p) {
      ch.step = 7;
      ch.potato = p;
      ch.drillDay = addWorkingDays(s.day, DRILL_DELAY);
      send(s, cto(s, tx("mail.ch6.drill.subject"), tx("mail.ch6.drill.body", { potato: p, circuits: upCircuits(s).length, name: dualCustomer(s)!.name }), "city-drill"));
    }
  }
  if (ch.step === 7 && ch.drill) drillCheck(s, net);
}

/** While the cut lasts, every check grades it; once the carrier has spliced the fibre, the outcome is mailed. */
function drillCheck(s: GameState, net: NetState): void {
  const ch = s.ch6;
  const d = ch.drill!;
  const f = s.faults.faults.find((x) => x.id === d.fault);
  const c = dualCustomer(s);
  if (f?.state === "active") {
    const breached = s.business.tickets.some((t) => t.customer === c?.id && t.breached && t.opened >= d.day);
    if (!dualReachable(s, net) || breached) d.ok = false;
    if (!upCircuits(s).some((x) => x.id !== d.circuit)) d.backbone = false;
    return;
  }
  const name = c?.name ?? "";
  if (d.ok) {
    ch.step = 8;
    send(s, cto(s, tx("mail.ch6.done.subject", { city: s.city2!.names.city }), tx("mail.ch6.done.body", { name, mode: d.backbone ? "backbone" : "fallback", potato: ch.potato ?? "hot", finance: CAST.finance.name })));
    send(s, { thread: "city-finance", subject: tx("mail.ch6.finance.subject", { city: s.city2!.names.city }), ...byCast(s, "finance", tx("mail.ch6.finance.body", { name, circuits: s.city2!.circuits.length, mode: d.backbone ? "backbone" : "fallback" })) });
    return;
  }
  ch.drill = null;
  ch.drillDay = addWorkingDays(s.day, RETRY_DELAY);
  send(s, cto(s, tx("mail.ch6.failed.subject", { name }), tx("mail.ch6.failed.body", { name, day: ch.drillDay }), "city-drill"));
}
