import type { Prefix, Router, World } from "@bgp-tycoon/core";
import { CAPACITY_STEP_MBPS, PNI_MBPS, PORT_10G_MBPS, PEERING_MIN_CUSTOMERS, circuitPrice, speedLabel, transitBill, transitRates } from "./balance.ts";
import { reject } from "./errors.ts";
import { checkCapacity, checkCash, money } from "./infra.ts";
import { sessionName, type Change } from "./player-configs.ts";
import { addLog, book, nextId, type GameState } from "./state.ts";
import { addLink, asOf, cityOfRouter, placement, playerRouter, removeLink, resizeLink, routerOf } from "./topology.ts";

/**
 * Commercial actions. Each one edits relations and links with AI networks; `syncConfigs` (run by `applyAction`)
 * then regenerates the AI counterparts' configs, so their side of every session is ready.
 */

/** A router of `asn` in the city of `near`, preferring the same datacenter, then the lowest id. */
function localRouter(w: World, asn: number, near: Router): Router | null {
  const city = cityOfRouter(w, near);
  const own = w.routers.filter((r) => r.asn === asn && cityOfRouter(w, r) === city);
  return own.find((r) => r.datacenter === near.datacenter) ?? own[0] ?? null;
}

function related(w: World, x: number, y: number): boolean {
  return w.relations.some((r) => (r.a === x && r.b === y) || (r.a === y && r.b === x));
}

function dropRelation(w: World, x: number, y: number): void {
  w.relations = w.relations.filter((r) => !((r.a === x && r.b === y) || (r.a === y && r.b === x)));
}

/** The far end of a link from router `mine`, with its addresses. */
function farEnd(w: World, linkId: number, mine: number) {
  const l = w.links[linkId]!;
  const [me, far] = l.a.router === mine ? [l.a, l.b] : [l.b, l.a];
  const iface = routerOf(w, far.router).interfaces.find((i) => i.name === far.iface)!;
  return { iface: me.iface, addr4: iface.v4!.addr, addr6: iface.v6!.addr };
}

/** The AS's blocks and, recursively, its customers' (what it may announce to its providers). */
function coneBlocks(w: World, asn: number, seen = new Set<number>()): Prefix[] {
  if (seen.has(asn)) return [];
  seen.add(asn);
  const as = asOf(w, asn);
  return [...as.blocks4, ...as.blocks6, ...w.relations.filter((r) => r.rel === "p2c" && r.a === asn).flatMap((r) => coneBlocks(w, r.b, seen))];
}

/**
 * Transit from a tier 1 or tier 2 with a router in the city of the player's `router`: a port of `portMbps` (the link
 * capacity) with `commitMbps` committed, billed monthly on the commit plus the 95th-percentile burst (`billing.ts`).
 */
export function orderTransit(s: GameState, a: { provider: number; router: number; portMbps: number; commitMbps: number }): Change[] {
  const w = s.world;
  const as = asOf(w, a.provider);
  if (as.kind !== "tier1" && as.kind !== "tier2") reject(`AS${as.asn} ${as.name} does not sell transit`);
  if (related(w, w.playerAsn, as.asn)) reject(`You already have a relation with AS${as.asn} ${as.name}`);
  const r = playerRouter(w, a.router);
  checkTransit(a.portMbps, a.commitMbps);
  const pr = localRouter(w, as.asn, r) ?? reject(`AS${as.asn} ${as.name} has no router in ${w.cities[cityOfRouter(w, r)]!.name}`);
  const { kind, km } = placement(w, pr, r);
  const circuit = circuitPrice(kind, a.portMbps, km);
  checkCash(s, circuit.setupCents, `the ${kind} circuit to AS${as.asn}`);
  const link = addLink(s, pr.id, r.id, a.portMbps);
  const rates = transitRates(as.kind);
  w.relations.push({ a: as.asn, b: w.playerAsn, rel: "p2c" });
  s.circuits.push({ link: link.id, kind, purpose: "transit", mbps: a.portMbps, km, since: s.day, ...circuit });
  s.contracts.push({
    provider: as.asn, router: r.id, link: link.id, portMbps: a.portMbps, commitMbps: a.commitMbps, ...rates, since: s.day,
    samples: [], commits: [{ from: s.day, commitMbps: a.commitMbps }],
  });
  if (circuit.setupCents > 0) book(s, kind, `Setup: ${kind} to AS${as.asn} for transit`, -circuit.setupCents);
  const commitCents = transitBill(a.commitMbps, rates, 0).commitCents;
  addLog(s, {
    kind: "info",
    text: `Ordered transit from AS${as.asn} ${as.name} on ${r.hostname}: ${a.commitMbps} Mbps commit on a ${speedLabel(a.portMbps)} port (${money(commitCents)}/month, burst ${money(rates.burstRate)}/Mbps)`,
  });
  const end = farEnd(w, link.id, r.id);
  return [{ kind: "session", router: r.id, name: sessionName("provider", as.asn, end.iface), role: "provider", asn: as.asn, ...end, customer: null }];
}

function checkTransit(portMbps: number, commitMbps: number): void {
  checkCapacity(portMbps);
  if (!Number.isSafeInteger(commitMbps) || commitMbps < CAPACITY_STEP_MBPS || commitMbps % CAPACITY_STEP_MBPS !== 0) {
    reject(`The commit must be a positive multiple of ${CAPACITY_STEP_MBPS} Mbps, got ${commitMbps}`);
  }
  if (commitMbps > portMbps) reject(`A ${commitMbps} Mbps commit does not fit a ${speedLabel(portMbps)} port`);
}

/**
 * Changes a transit contract's port, commit or both, at once and without a setup fee. A new port re-sizes the link
 * (the player router needs a port for the new speed) and the circuit's monthly price. A new commit applies from today:
 * the period's commit is billed pro rata by days, the burst from all of the period's samples.
 */
export function resizeTransit(s: GameState, a: { provider: number; portMbps?: number; commitMbps?: number }): Change[] | null {
  const t = s.contracts.find((c) => c.provider === a.provider) ?? reject(`You have no transit from AS${a.provider}`);
  const portMbps = a.portMbps ?? t.portMbps;
  const commitMbps = a.commitMbps ?? t.commitMbps;
  if (portMbps === t.portMbps && commitMbps === t.commitMbps) reject(`Transit from AS${t.provider} is already ${commitMbps} Mbps on a ${speedLabel(portMbps)} port`);
  checkTransit(portMbps, commitMbps);
  const portChanged = portMbps !== t.portMbps;
  if (portChanged) {
    resizeLink(s, t.link, portMbps);
    const c = s.circuits.find((x) => x.link === t.link)!;
    c.mbps = portMbps;
    c.monthlyCents = circuitPrice(c.kind, portMbps, c.km).monthlyCents;
    t.portMbps = portMbps;
  }
  if (commitMbps !== t.commitMbps) {
    const last = t.commits.at(-1)!;
    if (last.from === s.day) last.commitMbps = commitMbps;
    else t.commits.push({ from: s.day, commitMbps });
    t.commitMbps = commitMbps;
  }
  addLog(s, { kind: "info", text: `Transit from AS${t.provider} is now ${commitMbps} Mbps commit on a ${speedLabel(portMbps)} port` });
  return portChanged ? [] : null;
}

export function cancelTransit(s: GameState, a: { provider: number }): Change[] {
  const w = s.world;
  const t = s.contracts.find((c) => c.provider === a.provider);
  if (!t) reject(`You have no transit from AS${a.provider}`);
  const { iface } = farEnd(w, t.link, t.router);
  s.contracts = s.contracts.filter((c) => c !== t);
  s.circuits = s.circuits.filter((c) => c.link !== t.link);
  dropRelation(w, w.playerAsn, t.provider);
  removeLink(s, t.link);
  addLog(s, { kind: "info", text: `Cancelled transit from AS${t.provider}` });
  const name = sessionName("provider", t.provider, iface);
  return [{ kind: "note", router: t.router, title: `Transit from AS${t.provider} cancelled`, lines: [`Delete protocols ${name}_4 and ${name}_6 and their filters; ${iface} no longer exists.`] }];
}

/**
 * Asks AS `asn` to peer, over an IX both are members of or a private interconnect from player router `pni` to the
 * AS's router in that datacenter (cross-connect) or city (metro). The AS accepts by its policy: open always,
 * selective and restrictive once the player has enough customers (`PEERING_MIN_CUSTOMERS`).
 */
export function requestPeering(s: GameState, a: { asn: number; via: { ix: number } | { pni: number } }): Change[] {
  const w = s.world;
  const as = asOf(w, a.asn);
  if (as.asn === w.playerAsn) reject("You cannot peer with yourself");
  if (related(w, w.playerAsn, as.asn)) reject(`You already have a relation with AS${as.asn} ${as.name}`);
  const need = PEERING_MIN_CUSTOMERS[as.policy];
  if (s.customers.length < need) reject(`AS${as.asn} ${as.name} declined: its ${as.policy} policy wants at least ${need} customers (you have ${s.customers.length})`);
  if ("ix" in a.via) {
    const ix = (Number.isSafeInteger(a.via.ix) ? w.ixes[a.via.ix] : undefined) ?? reject(`No IX ${a.via.ix}`);
    const mine = w.ixMembers.filter((m) => m.ix === ix.id && routerOf(w, m.router).asn === w.playerAsn);
    const theirs = w.ixMembers.filter((m) => m.ix === ix.id && routerOf(w, m.router).asn === as.asn);
    if (mine.length === 0) reject(`Join ${ix.name} first`);
    if (theirs.length === 0) reject(`AS${as.asn} ${as.name} is not on ${ix.name}`);
    w.relations.push({ a: w.playerAsn, b: as.asn, rel: "p2p" });
    s.peerings.push({ asn: as.asn, ix: ix.id, link: null, since: s.day });
    addLog(s, { kind: "info", text: `AS${as.asn} ${as.name} accepted peering over ${ix.name}` });
    return mine.flatMap((m) => theirs.map((o): Change => {
      const iface = routerOf(w, o.router).interfaces.find((i) => i.name === o.iface)!;
      return { kind: "session", router: m.router, name: sessionName("peer", as.asn, m.iface), role: "peer", asn: as.asn, iface: m.iface, addr4: iface.v4!.addr, addr6: iface.v6!.addr, customer: null };
    }));
  }
  const r = playerRouter(w, a.via.pni);
  const pr = localRouter(w, as.asn, r) ?? reject(`AS${as.asn} ${as.name} has no router in ${w.cities[cityOfRouter(w, r)]!.name}`);
  const { kind, km } = placement(w, r, pr);
  const circuit = circuitPrice(kind, PNI_MBPS, km);
  checkCash(s, circuit.setupCents, `the ${kind} interconnect to AS${as.asn}`);
  const link = addLink(s, r.id, pr.id, PNI_MBPS);
  w.relations.push({ a: w.playerAsn, b: as.asn, rel: "p2p" });
  s.circuits.push({ link: link.id, kind, purpose: "peering", mbps: PNI_MBPS, km, since: s.day, ...circuit });
  s.peerings.push({ asn: as.asn, ix: null, link: link.id, since: s.day });
  if (circuit.setupCents > 0) book(s, kind, `Setup: ${kind} interconnect to AS${as.asn}`, -circuit.setupCents);
  addLog(s, { kind: "info", text: `AS${as.asn} ${as.name} accepted a private interconnect with ${r.hostname}` });
  const end = farEnd(w, link.id, r.id);
  return [{ kind: "session", router: r.id, name: sessionName("peer", as.asn, end.iface), role: "peer", asn: as.asn, ...end, customer: null }];
}

export function cancelPeering(s: GameState, a: { asn: number }): Change[] {
  const w = s.world;
  const p = s.peerings.find((x) => x.asn === a.asn);
  if (!p) reject(`You do not peer with AS${a.asn}`);
  const routers = p.link !== null
    ? [{ router: w.links[p.link]!.a.router, iface: w.links[p.link]!.a.iface }]
    : w.ixMembers.filter((m) => m.ix === p.ix && routerOf(w, m.router).asn === w.playerAsn);
  s.peerings = s.peerings.filter((x) => x !== p);
  dropRelation(w, w.playerAsn, p.asn);
  if (p.link !== null) {
    s.circuits = s.circuits.filter((c) => c.link !== p.link);
    removeLink(s, p.link);
  }
  addLog(s, { kind: "info", text: `Stopped peering with AS${p.asn}` });
  return routers.map((m) => {
    const name = sessionName("peer", p.asn, m.iface);
    return { kind: "note", router: m.router, title: `Peering with AS${p.asn} cancelled`, lines: [`Delete protocols ${name}_4 and ${name}_6 and their filters.`] };
  });
}

/** Wires a customer: a link from player `router` (in the offer's city) to the customer's router there and a `p2c` relation. */
export function acceptOffer(s: GameState, a: { offer: number; router: number }): Change[] {
  const w = s.world;
  const o = s.offers.find((x) => x.id === a.offer);
  if (!o || o.expires < s.day) reject(`Offer ${a.offer} is not open`);
  const r = playerRouter(w, a.router);
  if (cityOfRouter(w, r) !== o.city) reject(`${r.hostname} is not in ${w.cities[o.city]!.name}, where AS${o.asn} wants service`);
  if (related(w, w.playerAsn, o.asn)) reject(`You already have a relation with AS${o.asn}`);
  const cr = localRouter(w, o.asn, r) ?? reject(`AS${o.asn} has no router in ${w.cities[o.city]!.name}`);
  const link = addLink(s, r.id, cr.id, o.mbps <= PORT_10G_MBPS ? PORT_10G_MBPS : 100_000);
  w.relations.push({ a: w.playerAsn, b: o.asn, rel: "p2c" });
  const id = nextId(s);
  s.customers.push({
    id, asn: o.asn, city: o.city, router: r.id, link: link.id, mbps: o.mbps, sessionType: o.sessionType, centsPerMbps: o.centsPerMbps,
    since: s.day, monthlyCents: o.mbps * o.centsPerMbps, badDays: 0,
  });
  s.offers = s.offers.filter((x) => x !== o);
  addLog(s, { kind: "info", text: `AS${o.asn} ${asOf(w, o.asn).name} is now a customer on ${r.hostname} (${o.mbps} Mbps, ${o.sessionType} routes, ${money(o.mbps * o.centsPerMbps)}/month)` });
  const end = farEnd(w, link.id, r.id);
  return [{ kind: "session", router: r.id, name: sessionName("customer", o.asn, end.iface), role: "customer", asn: o.asn, ...end, customer: { blocks: coneBlocks(w, o.asn), sessionType: o.sessionType } }];
}

export function declineOffer(s: GameState, a: { offer: number }): null {
  const o = s.offers.find((x) => x.id === a.offer);
  if (!o) reject(`No offer ${a.offer}`);
  s.offers = s.offers.filter((x) => x !== o);
  return null;
}

/**
 * Disconnects a customer (churn, Task 7): drops the relation, link and record. The caller runs `syncConfigs` with the
 * returned changes so the customer's router and the player's configs follow.
 */
export function removeCustomer(s: GameState, id: number): Change[] {
  const w = s.world;
  const c = s.customers.find((x) => x.id === id) ?? reject(`No customer ${id}`);
  const { iface } = farEnd(w, c.link, c.router);
  s.customers = s.customers.filter((x) => x !== c);
  dropRelation(w, w.playerAsn, c.asn);
  removeLink(s, c.link);
  const name = sessionName("customer", c.asn, iface);
  return [{ kind: "note", router: c.router, title: `Customer AS${c.asn} left`, lines: [`Delete protocols ${name}_4 and ${name}_6 and their filters; ${iface} no longer exists.`] }];
}
