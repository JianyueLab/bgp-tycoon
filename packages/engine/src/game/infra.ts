import { formatIp, type RouterModelId } from "@bgp-tycoon/core";
import { ROUTER_MODELS } from "../world/models.ts";
import {
  circuitPrice, IX_PORT_MONTHLY, METRO_MONTHLY_PER_10G, METRO_SETUP, PNI_MBPS, PORT_SPEEDS_MBPS, RACK_MONTHLY, ROUTER_RESALE_PERCENT,
  routerPowerMonthly, routerPriceCents, ROUTERS_PER_RACK, speedLabel, tenGigUnits,
} from "./balance.ts";
import { reject } from "./errors.ts";
import { sessionName, type Change } from "./player-configs.ts";
import { addLog, book, type GameState } from "./state.ts";
import { addIxMember, addLink, addRouter, cityOfRouter, placement, playerRouter, removeIxMember, removeLink, removeRouter, resizeLink, routerOf } from "./topology.ts";

/**
 * Infrastructure actions. Each validates, then changes the state and returns the structural changes for the player's
 * configs (`syncConfigs`); `applyAction` makes the whole action atomic.
 */

export function money(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** Circuits and transit ports run at one of `PORT_SPEEDS_MBPS`. */
export function checkCapacity(mbps: number): void {
  if (!PORT_SPEEDS_MBPS.includes(mbps)) reject(`Capacity must be one of ${PORT_SPEEDS_MBPS.map(speedLabel).join(", ")}, got ${mbps} Mbps`);
}

/** Throws unless the player can pay a one-off cost now. Recurring costs are billed monthly and never block an order. */
export function checkCash(s: GameState, cents: number, what: string): void {
  if (cents > s.cash) reject(`Not enough cash for ${what}: ${money(cents)} needed, ${money(Math.max(0, s.cash))} available`);
}

function datacenter(s: GameState, id: number) {
  return (Number.isSafeInteger(id) ? s.world.datacenters[id] : undefined) ?? reject(`No datacenter ${id}`);
}

function rackSlots(s: GameState, dc: number): number {
  return s.racks.filter((r) => r.datacenter === dc).length * ROUTERS_PER_RACK;
}

function routersIn(s: GameState, dc: number): number {
  return s.world.routers.filter((r) => r.asn === s.world.playerAsn && r.datacenter === dc).length;
}

/** Non-structural (no network change): returns null. */
export function rentRack(s: GameState, a: { datacenter: number }): null {
  const dc = datacenter(s, a.datacenter);
  s.racks.push({ datacenter: dc.id, since: s.day, monthlyCents: RACK_MONTHLY });
  addLog(s, { kind: "money", text: `Rented a rack in ${dc.name} (${money(RACK_MONTHLY)}/month)` });
  return null;
}

/** Gives back one rack in a datacenter, if the routers there still fit in the remaining racks. Non-structural. */
export function releaseRack(s: GameState, a: { datacenter: number }): null {
  const dc = datacenter(s, a.datacenter);
  const k = s.racks.findIndex((r) => r.datacenter === dc.id);
  if (k < 0) reject(`You have no rack in ${dc.name}`);
  if (routersIn(s, dc.id) > rackSlots(s, dc.id) - ROUTERS_PER_RACK) reject(`The routers in ${dc.name} need that rack; sell one first`);
  s.racks.splice(k, 1);
  addLog(s, { kind: "money", text: `Released a rack in ${dc.name}` });
  return null;
}

export function buyRouter(s: GameState, a: { datacenter: number; model: RouterModelId }): Change[] {
  const dc = datacenter(s, a.datacenter);
  if (!Object.hasOwn(ROUTER_MODELS, a.model)) reject(`Unknown router model ${String(a.model)}`);
  if (routersIn(s, dc.id) >= rackSlots(s, dc.id)) reject(rackSlots(s, dc.id) === 0 ? `Rent a rack in ${dc.name} first` : `Your racks in ${dc.name} are full`);
  const price = routerPriceCents(a.model);
  checkCash(s, price, `a ${a.model} router`);
  const r = addRouter(s, dc.id, a.model);
  s.routers.push({ router: r.id, since: s.day, purchaseCents: price, monthlyCents: routerPowerMonthly(a.model) });
  book(s, "router", `Router ${r.hostname} (${a.model})`, -price);
  addLog(s, { kind: "info", text: `Bought ${r.hostname} (${a.model}) in ${dc.name}` });
  return [{ kind: "router", router: r.id }];
}

/** Sells a router without circuits, IX ports, transit or customers; refunds `ROUTER_RESALE_PERCENT` of its price. */
export function sellRouter(s: GameState, a: { router: number }): Change[] {
  const r = playerRouter(s.world, a.router);
  if (r.interfaces.some((i) => i.name !== "lo")) reject(`${r.hostname} still has interfaces; cancel its circuits, IX ports, transit, peerings and customers first`);
  if (s.routers.length <= 1) reject("You cannot sell your last router");
  const owned = s.routers.find((o) => o.router === r.id)!;
  const refund = Math.round((owned.purchaseCents * ROUTER_RESALE_PERCENT) / 100);
  s.routers = s.routers.filter((o) => o !== owned);
  delete s.drafts[r.id];
  delete s.history[r.id];
  const { hostname, loopback4 } = r;
  removeRouter(s, r.id);
  book(s, "router", `Sold ${hostname}`, refund);
  addLog(s, { kind: "info", text: `Sold ${hostname} for ${money(refund)}` });
  const tag = hostname.split(".").slice(0, 2).join("_");
  return s.world.routers
    .filter((o) => o.asn === s.world.playerAsn && (s.drafts[o.id] ?? o.configs["bird.conf"] ?? "").includes(formatIp(loopback4)))
    .map((o) => ({ kind: "note", router: o.id, title: `${hostname} was sold`, lines: [`Delete protocols ibgp_${tag}_4 and ibgp_${tag}_6.`] }));
}

export function orderCircuit(s: GameState, a: { a: number; b: number; mbps: number }): Change[] {
  const ra = playerRouter(s.world, a.a);
  const rb = playerRouter(s.world, a.b);
  if (ra.id === rb.id) reject("A circuit needs two different routers");
  checkCapacity(a.mbps);
  const { kind, km } = placement(s.world, ra, rb);
  const price = circuitPrice(kind, a.mbps, km);
  checkCash(s, price.setupCents, `the ${kind} circuit setup`);
  const link = addLink(s, ra.id, rb.id, a.mbps);
  s.circuits.push({ link: link.id, kind, purpose: "backbone", mbps: a.mbps, km, since: s.day, ...price });
  if (price.setupCents > 0) book(s, kind, `Setup: ${kind} ${ra.hostname} – ${rb.hostname}`, -price.setupCents);
  addLog(s, { kind: "info", text: `Ordered a ${a.mbps / 1000}G ${kind} circuit ${ra.hostname} ${link.a.iface} – ${rb.hostname} ${link.b.iface} (${money(price.monthlyCents)}/month)` });
  return [{ kind: "backbone", link: link.id }];
}

/**
 * Re-sizes a backbone circuit (link id `circuit`) up or down, at once and without a setup fee; the next bill charges
 * the new monthly price. Above 10G each end needs a free 100G port (the interfaces keep their names).
 */
export function resizeCircuit(s: GameState, a: { circuit: number; mbps: number }): Change[] {
  const c = s.circuits.find((x) => x.link === a.circuit) ?? reject(`Link ${a.circuit} is not one of your circuits`);
  if (c.purpose === "transit") reject(`Link ${a.circuit} carries transit; resize the transit contract instead`);
  if (c.purpose === "peering") reject(`Link ${a.circuit} is a private interconnect; its port is fixed at ${PNI_MBPS / 1000}G`);
  checkCapacity(a.mbps);
  if (a.mbps === c.mbps) reject(`The circuit is already ${a.mbps} Mbps`);
  resizeLink(s, c.link, a.mbps);
  c.mbps = a.mbps;
  c.monthlyCents = circuitPrice(c.kind, a.mbps, c.km).monthlyCents;
  const l = s.world.links[c.link]!;
  const name = (id: number) => routerOf(s.world, id).hostname;
  addLog(s, { kind: "info", text: `Re-sized the circuit ${name(l.a.router)} – ${name(l.b.router)} to ${a.mbps / 1000}G (${money(c.monthlyCents)}/month)` });
  return [];
}

export function cancelCircuit(s: GameState, a: { link: number }): Change[] {
  const c = s.circuits.find((x) => x.link === a.link);
  if (!c) reject(`Link ${a.link} is not one of your circuits`);
  if (c.purpose !== "backbone") reject(`Link ${a.link} carries ${c.purpose}; cancel the ${c.purpose === "transit" ? "transit contract" : "peering"} instead`);
  const link = s.world.links[c.link]!;
  s.circuits = s.circuits.filter((x) => x !== c);
  removeLink(s, link.id);
  const name = (id: number) => routerOf(s.world, id).hostname;
  addLog(s, { kind: "info", text: `Cancelled the circuit ${name(link.a.router)} – ${name(link.b.router)}` });
  return [link.a, link.b].map((end, k) => ({
    kind: "note",
    router: end.router,
    title: `Circuit ${end.iface} to ${name((k === 0 ? link.b : link.a).router)} cancelled`,
    lines: [`Remove interface "${end.iface}" from OSPF; ${end.iface} no longer exists.`],
  }));
}

/** IX port on a router in the IX datacenter, or in another datacenter of the IX city over a metro hop billed with the port. */
export function joinIx(s: GameState, a: { ix: number; router: number; speedMbps: number }): Change[] {
  const ix = (Number.isSafeInteger(a.ix) ? s.world.ixes[a.ix] : undefined) ?? reject(`No IX ${a.ix}`);
  const r = playerRouter(s.world, a.router);
  const port = IX_PORT_MONTHLY[a.speedMbps];
  if (port === undefined) reject(`IX ports are 10000 or 100000 Mbps, got ${a.speedMbps}`);
  if (cityOfRouter(s.world, r) !== ix.city) reject(`${r.hostname} is not in ${s.world.cities[ix.city]!.name}, the city of ${ix.name}`);
  if (s.world.ixMembers.some((m) => m.ix === ix.id && m.router === r.id)) reject(`${r.hostname} already has a port on ${ix.name}`);
  const metro = r.datacenter !== ix.datacenter;
  const setupCents = metro ? METRO_SETUP : 0;
  const monthlyCents = port + (metro ? METRO_MONTHLY_PER_10G * tenGigUnits(a.speedMbps) : 0);
  checkCash(s, setupCents, `the metro hop to ${ix.name}`);
  const m = addIxMember(s, ix.id, r.id, a.speedMbps);
  s.ixPorts.push({ ix: ix.id, router: r.id, iface: m.iface, speedMbps: a.speedMbps, metro, since: s.day, setupCents, monthlyCents });
  if (setupCents > 0) book(s, "metro", `Setup: metro hop ${r.hostname} – ${ix.name}`, -setupCents);
  addLog(s, { kind: "info", text: `Joined ${ix.name} with ${r.hostname} ${m.iface} (${a.speedMbps / 1000}G${metro ? " over a metro hop" : ""}, ${money(monthlyCents)}/month)` });
  const iface = r.interfaces.find((i) => i.name === m.iface)!;
  const changes: Change[] = [{
    kind: "note",
    router: r.id,
    title: `Joined ${ix.name} on ${m.iface}`,
    lines: [`Your addresses on the peering LAN: ${formatIp(iface.v4!.addr)}/${iface.v4!.len} and ${formatIp(iface.v6!.addr)}/${iface.v6!.len}.`, "Request peering to add bilateral sessions."],
  }];
  if (ix.routeServer) {
    const rs = ix.routeServer;
    changes.push({ kind: "session", router: r.id, name: sessionName("rs", rs.asn, m.iface), role: "peer", asn: rs.asn, iface: m.iface, addr4: rs.addr4, addr6: rs.addr6, customer: null });
  }
  return changes;
}

export function leaveIx(s: GameState, a: { ix: number; router: number }): Change[] {
  const p = s.ixPorts.find((x) => x.ix === a.ix && x.router === a.router);
  if (!p) reject(`Router ${a.router} has no port on IX ${a.ix}`);
  const ix = s.world.ixes[p.ix]!;
  const others = s.ixPorts.filter((x) => x.ix === p.ix && x !== p);
  const peers = s.peerings.filter((x) => x.ix === p.ix).map((x) => `AS${x.asn}`);
  if (others.length === 0 && peers.length > 0) reject(`Cancel your peerings over ${ix.name} first (${peers.join(", ")})`);
  s.ixPorts = s.ixPorts.filter((x) => x !== p);
  removeIxMember(s, p.ix, p.router);
  const r = routerOf(s.world, p.router);
  addLog(s, { kind: "info", text: `Left ${ix.name} with ${r.hostname}` });
  const names = [...(ix.routeServer ? [sessionName("rs", ix.routeServer.asn, p.iface)] : []), ...s.peerings.filter((x) => x.ix === p.ix).map((x) => sessionName("peer", x.asn, p.iface))];
  const protos = names.flatMap((n) => [`${n}_4`, `${n}_6`]);
  const lines = protos.length > 0 ? [`Delete protocols ${protos.join(", ")} and their filters; ${p.iface} no longer exists.`] : [`${p.iface} no longer exists.`];
  return [{ kind: "note", router: r.id, title: `Left ${ix.name}`, lines }];
}
