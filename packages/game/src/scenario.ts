import { tx } from "@bgp-tycoon/i18n";
import { forward, formatIp, parseIp, prefixContains, prefixEq, parsePrefix, type IpAddr, type NetState } from "@bgp-tycoon/net";
import { addWorkingDays } from "./calendar.ts";
import { mistakeFor, resolvePath, type DcAction, type PowerReport } from "./dc/index.ts";
import { finished, m2Finished, maintenanceDone, maintenanceNotice, moveB, provisioning, r2Racked, secondRouter, secondUpstream, send, tracerouteAsk, tracerouteDone } from "./mail.ts";
import type { GameState } from "./state.ts";
import { signTransit } from "./finance/index.ts";
import { connectUpstream, book } from "./physical.ts";
import { REMOTE_HANDS_FEE_USD } from "./dc/index.ts";
import { isCabled } from "./world.ts";
import { rhId, type UpstreamSpec, type WorldNames } from "./world/names.ts";

/** Address families negotiated on Established sessions between the player and upstream `u`. */
function familiesUp(net: NetState, u: UpstreamSpec, dev: string): Set<4 | 6> {
  const out = new Set<4 | 6>();
  for (const s of net.sessions) {
    if (s.dev === dev && s.peerDev === u.id && s.state === "Established") for (const f of s.families) out.add(f.af);
  }
  return out;
}

/** Both families up with `u` on the player's router `dev`. */
export function upstreamUp(net: NetState, u: UpstreamSpec, dev: string): boolean {
  const f = familiesUp(net, u, dev);
  return f.has(4) && f.has(6);
}

/** Upstream `u` has learned both of the player's prefixes from the player. */
export function upstreamReceives(n: WorldNames, net: NetState, u: UpstreamSpec): boolean {
  const rib = net.rib.get(u.id) ?? [];
  return [n.prefix4, n.prefix6].every((p) => {
    const prefix = parsePrefix(p)!;
    return rib.some((r) => r.source === "bgp" && r.bgp?.peerAs === n.asn && prefixEq(r.prefix, prefix));
  });
}

/** The first router forwards the probe towards the second upstream, whose routes carry a higher local-pref than the first's. */
export function prefersB(n: WorldNames, net: NetState): boolean {
  const [r1] = n.routers as [string];
  const [a, b] = n.upstreams as [UpstreamSpec, UpstreamSpec];
  const route = net.fib.get(r1)?.lookup(parseIp(n.probe4)!)?.value;
  if (!route?.bgp) return false;
  const peerDev = (proto: string) => net.sessions.find((s) => s.dev === r1 && s.name === proto)?.peerDev;
  if (peerDev(route.proto) !== b.id) return false;
  const fromA = (net.rib.get(r1) ?? []).filter((r) => r.bgp && prefixEq(r.prefix, route.prefix) && peerDev(r.proto) === a.id);
  return fromA.length > 0 && fromA.every((r) => r.bgp!.localPref < route.bgp!.localPref);
}

/** Advances state-checked steps as far as the network allows; delivers their mail. */
export function checkScenario(state: GameState, net: NetState): void {
  const n = state.names;
  const [r1] = n.routers as [string];
  const [a, b] = n.upstreams as [UpstreamSpec, UpstreamSpec];
  if (state.scenario.step === 2 && upstreamUp(net, a, r1) && upstreamReceives(n, net, a)) {
    state.scenario.step = 3;
    send(state, tracerouteAsk(state));
  }
  if (state.scenario.step === 4 && isCabled(state.world, b) && upstreamUp(net, a, r1) && upstreamUp(net, b, r1) && prefersB(n, net)) {
    state.scenario.step = 5;
    send(state, finished(state));
  }
  if (state.scenario.step === 6 && r2Ready(state)) {
    state.scenario.step = 7;
    send(state, r2Racked(state));
  }
  if (state.scenario.step === 7 && coreUp(n, net)) {
    state.scenario.step = 8;
    send(state, moveB(state, openStoryTicket(state)));
  }
  if (state.scenario.step === 8 && bOnR2(state, net)) {
    state.scenario.step = 9;
    const day = addWorkingDays(state.day, MAINTENANCE_NOTICE_DAYS);
    state.scenario.maintenanceDay = day;
    state.maintenance.push(...n.racks.map((rack) => ({ rack, feed: "A" as const, day })));
    send(state, maintenanceNotice(state, day));
  }
}

const MAINTENANCE_NOTICE_DAYS = 3;

/** Where the datacenter is asked to land the second upstream for the second router: the second panel, port 1. */
export const secondUpstreamPort = (n: WorldNames) => ({ panel: n.panels[1]!, port: 1 });

/** Step 6: the second router racked in another rack than the first, fed from A and B, and lit to it through a patch panel. */
function r2Ready(s: GameState): boolean {
  const [id1, id2] = s.names.routers as [string, string];
  const r1 = s.dc.devices.find((d) => d.id === id1);
  const r2 = s.dc.devices.find((d) => d.id === id2);
  if (!r1 || !r2?.rack || r2.rack === r1.rack || !(r2.psus.includes("A") && r2.psus.includes("B"))) return false;
  return s.world.topology.links.some((l) => {
    if (!l.up || !((l.a.dev === id1 && l.b.dev === id2) || (l.a.dev === id2 && l.b.dev === id1))) return false;
    return (resolvePath(s.dc, l.a.dev, l.a.iface)?.hops ?? 0) > 0;
  });
}

/** Step 7: OSPF full between the two routers and an Established iBGP session between their loopbacks, both ways. */
function coreUp(n: WorldNames, net: NetState): boolean {
  const [r1, r2] = n.routers as [string, string];
  const loopbacks = parsePrefix(n.prefix4)!;
  const ospf = (a: string, b: string) => net.ospfNeighbors.some((x) => x.dev === a && x.neighbor === b && x.state === "Full");
  const ibgp = (a: string, b: string) => net.sessions.some((x) => x.dev === a && x.peerDev === b && !x.ebgp && x.state === "Established" && prefixContains(loopbacks, x.peer));
  return ospf(r1, r2) && ospf(r2, r1) && ibgp(r1, r2) && ibgp(r2, r1);
}

/**
 * The datacenter's cross-connect move for the second upstream. Story-deterministic: the first one lands one
 * panel port over (spec §7 M2 step 4); its mail still says done. Returns the due day.
 */
function openStoryTicket(s: GameState): number {
  const action: DcAction = { kind: "crossConnect", xc: s.names.upstreams[1]!.xc, panelPort: secondUpstreamPort(s.names) };
  const ticket = { id: rhId(s.names, s.tickets.length + 1, s.day), action, dueDay: addWorkingDays(s.day, 1), done: false, wrong: mistakeFor(s.dc, action, 0) };
  s.tickets.push(ticket);
  book(s, tx("ledger.remoteHands", { ticket: ticket.id, dc: s.names.dc.name }), -REMOTE_HANDS_FEE_USD);
  return ticket.dueDay;
}

/** Step 8: the second upstream up on the second router in both families, gone from the first, and the first reaches the Internet via both. */
function bOnR2(s: GameState, net: NetState): boolean {
  const [r1, r2] = s.names.routers as [string, string];
  const b = s.names.upstreams[1]!;
  if (!upstreamUp(net, b, r2) || familiesUp(net, b, r1).size > 0) return false;
  const path = forward(net, r1, parseIp(s.names.probe4)!).hops.map((h) => h.dev);
  return path[1] === r2 && path[2] === b.id && !isCabled(s.world, b, r1);
}

/** After power settles each day: records player devices dark on the maintenance day. */
export function onPower(state: GameState, power: PowerReport): void {
  if (state.scenario.step !== 9 || state.day !== state.scenario.maintenanceDay) return;
  state.scenario.hit = state.world.devices.map((d) => d.id).filter((id) => !power.powered.has(id));
}

/** Step 3: a traceroute (or mtr) from the first router reached the first upstream's target. */
export function onTrace(state: GameState, devId: string, dst: IpAddr, reached: boolean): void {
  if (state.scenario.step !== 3 || devId !== state.names.routers[0] || !reached || formatIp(dst) !== state.names.upstreams[0]!.target4) return;
  state.scenario.step = 4;
  send(state, tracerouteDone(state));
}

/** Morning events: the second upstream is cabled the working day after the traceroute. Returns whether the world changed. */
export function morning(state: GameState): boolean {
  if (state.scenario.step === 5) {
    state.scenario.step = 6;
    send(state, secondRouter(state));
    return false;
  }
  if (state.scenario.step === 9 && state.scenario.maintenanceDay !== null && state.day > state.scenario.maintenanceDay) {
    state.scenario.step = 10;
    send(state, maintenanceDone(state));
    send(state, m2Finished(state, state.scenario.hit));
    return false;
  }
  const b = state.names.upstreams[1]!;
  if (state.scenario.step < 4 || state.dc.crossConnects.some((x) => x.id === b.xc)) return false;
  state.dc = connectUpstream(state.names, state.dc, b);
  signTransit(state, b);
  send(state, provisioning(state, b));
  send(state, secondUpstream(state));
  return true;
}
