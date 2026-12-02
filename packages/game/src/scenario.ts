import { tx } from "@bgp-tycoon/i18n";
import { forward, formatIp, parseIp, prefixContains, prefixEq, parsePrefix, type IpAddr, type NetState } from "@bgp-tycoon/net";
import { addWorkingDays } from "./calendar.ts";
import { mistakeFor, resolvePath, type DcAction, type PowerReport } from "./dc/index.ts";
import { finished, m2Finished, maintenanceDone, maintenanceNotice, moveB, r2Racked, secondRouter, secondUpstream, send, tracerouteAsk, tracerouteDone, upstreamB } from "./mail.ts";
import type { GameState } from "./state.ts";
import { signTransit } from "./finance/index.ts";
import { connectUpstream, book } from "./physical.ts";
import { REMOTE_HANDS_FEE_USD } from "./dc/index.ts";
import { isCabled, PLAYER, PROBE4, UPSTREAM_A, UPSTREAM_B, type UpstreamSpec } from "./world.ts";

/** Address families negotiated on Established sessions between the player and upstream `u`. */
function familiesUp(net: NetState, u: UpstreamSpec, dev: string): Set<4 | 6> {
  const out = new Set<4 | 6>();
  for (const s of net.sessions) {
    if (s.dev === dev && s.peerDev === u.id && s.state === "Established") for (const f of s.families) out.add(f.af);
  }
  return out;
}

/** Both families up with `u` (on the player's router `dev`). */
export function upstreamUp(net: NetState, u: UpstreamSpec, dev: string = PLAYER.id): boolean {
  const f = familiesUp(net, u, dev);
  return f.has(4) && f.has(6);
}

/** Upstream `u` has learned both of the player's prefixes from the player. */
export function upstreamReceives(net: NetState, u: UpstreamSpec): boolean {
  const rib = net.rib.get(u.id) ?? [];
  return [PLAYER.prefix4, PLAYER.prefix6].every((p) => {
    const prefix = parsePrefix(p)!;
    return rib.some((r) => r.source === "bgp" && r.bgp?.peerAs === PLAYER.asn && prefixEq(r.prefix, prefix));
  });
}

/** The player's router forwards `PROBE4` towards B, and B's routes carry a higher local-pref than A's. */
export function prefersB(net: NetState): boolean {
  const fib = net.fib.get(PLAYER.id);
  const route = fib?.lookup(parseIp(PROBE4)!)?.value;
  if (!route?.bgp) return false;
  const peerDev = (proto: string) => net.sessions.find((s) => s.dev === PLAYER.id && s.name === proto)?.peerDev;
  if (peerDev(route.proto) !== UPSTREAM_B.id) return false;
  const fromA = (net.rib.get(PLAYER.id) ?? []).filter((r) => r.bgp && prefixEq(r.prefix, route.prefix) && peerDev(r.proto) === UPSTREAM_A.id);
  return fromA.length > 0 && fromA.every((r) => r.bgp!.localPref < route.bgp!.localPref);
}

/** Advances state-checked steps (2 and 4) as far as the network allows; delivers their mail. */
export function checkScenario(state: GameState, net: NetState): void {
  if (state.scenario.step === 2 && upstreamUp(net, UPSTREAM_A) && upstreamReceives(net, UPSTREAM_A)) {
    state.scenario.step = 3;
    send(state, tracerouteAsk(state));
  }
  if (state.scenario.step === 4 && isCabled(state.world, UPSTREAM_B) && upstreamUp(net, UPSTREAM_A) && upstreamUp(net, UPSTREAM_B) && prefersB(net)) {
    state.scenario.step = 5;
    send(state, finished(state));
  }
  if (state.scenario.step === 6 && r2Ready(state)) {
    state.scenario.step = 7;
    send(state, r2Racked(state));
  }
  if (state.scenario.step === 7 && coreUp(net)) {
    state.scenario.step = 8;
    send(state, moveB(state, openStoryTicket(state)));
  }
  if (state.scenario.step === 8 && bOnR2(state, net)) {
    state.scenario.step = 9;
    const day = addWorkingDays(state.day, MAINTENANCE_NOTICE_DAYS);
    state.scenario.maintenanceDay = day;
    state.maintenance.push(...MAINTENANCE_RACKS.map((rack) => ({ rack, feed: "A" as const, day })));
    send(state, maintenanceNotice(day));
  }
}

export const R2 = "r2";
const MAINTENANCE_NOTICE_DAYS = 3;
const MAINTENANCE_RACKS = ["rack1", "rack2"];
/** Where the datacenter is asked to land upstream B for r2. */
export const B_ON_R2 = { panel: "p2", port: 1 } as const;
const loopbacks = parsePrefix(PLAYER.prefix4)!;

/** Step 6: r2 racked in another rack than r1, fed from A and B, and lit to r1 through a patch panel. */
function r2Ready(s: GameState): boolean {
  const r1 = s.dc.devices.find((d) => d.id === PLAYER.id);
  const r2 = s.dc.devices.find((d) => d.id === R2);
  if (!r1 || !r2?.rack || r2.rack === r1.rack || !(r2.psus.includes("A") && r2.psus.includes("B"))) return false;
  return s.world.topology.links.some((l) => {
    if (!l.up || !((l.a.dev === PLAYER.id && l.b.dev === R2) || (l.a.dev === R2 && l.b.dev === PLAYER.id))) return false;
    return (resolvePath(s.dc, l.a.dev, l.a.iface)?.hops ?? 0) > 0;
  });
}

/** Step 7: OSPF full between r1 and r2 and an Established iBGP session between their loopbacks, both ways. */
function coreUp(net: NetState): boolean {
  const ospf = (a: string, b: string) => net.ospfNeighbors.some((n) => n.dev === a && n.neighbor === b && n.state === "Full");
  const ibgp = (a: string, b: string) => net.sessions.some((x) => x.dev === a && x.peerDev === b && !x.ebgp && x.state === "Established" && prefixContains(loopbacks, x.peer));
  return ospf(PLAYER.id, R2) && ospf(R2, PLAYER.id) && ibgp(PLAYER.id, R2) && ibgp(R2, PLAYER.id);
}

/**
 * The datacenter's cross-connect move for upstream B. Story-deterministic: the first one lands one
 * panel port over (spec §7 M2 step 4); its mail still says done. Returns the due day.
 */
function openStoryTicket(s: GameState): number {
  const action: DcAction = { kind: "crossConnect", xc: `xc-${UPSTREAM_B.id}`, panelPort: { ...B_ON_R2 } };
  const ticket = { id: `rh${s.tickets.length + 1}`, action, dueDay: addWorkingDays(s.day, 1), done: false, wrong: mistakeFor(s.dc, action, 0) };
  s.tickets.push(ticket);
  book(s, tx("ledger.remoteHands", { ticket: ticket.id, dc: "City1 Datacenter" }), -REMOTE_HANDS_FEE_USD);
  return ticket.dueDay;
}

/** Step 8: B up on r2 in both families, gone from r1, and r1 reaches the Internet via r2 and B. */
function bOnR2(s: GameState, net: NetState): boolean {
  if (!upstreamUp(net, UPSTREAM_B, R2) || familiesUp(net, UPSTREAM_B, PLAYER.id).size > 0) return false;
  const path = forward(net, PLAYER.id, parseIp(PROBE4)!).hops.map((h) => h.dev);
  return path[1] === R2 && path[2] === UPSTREAM_B.id && !isCabled(s.world, UPSTREAM_B, PLAYER.id);
}

/** After power settles each day: records player devices dark on the maintenance day. */
export function onPower(state: GameState, power: PowerReport): void {
  if (state.scenario.step !== 9 || state.day !== state.scenario.maintenanceDay) return;
  state.scenario.hit = state.world.devices.map((d) => d.id).filter((id) => !power.powered.has(id));
}

/** Step 3: a traceroute (or mtr) from the player's router reached upstream A's target. */
export function onTrace(state: GameState, devId: string, dst: IpAddr, reached: boolean): void {
  if (state.scenario.step !== 3 || devId !== PLAYER.id || !reached || formatIp(dst) !== UPSTREAM_A.target4) return;
  state.scenario.step = 4;
  send(state, tracerouteDone(state));
}

/** Morning events: upstream B is cabled the working day after the traceroute. Returns whether the world changed. */
export function morning(state: GameState): boolean {
  if (state.scenario.step === 5) {
    state.scenario.step = 6;
    send(state, secondRouter(state));
    return false;
  }
  if (state.scenario.step === 9 && state.scenario.maintenanceDay !== null && state.day > state.scenario.maintenanceDay) {
    state.scenario.step = 10;
    send(state, maintenanceDone());
    send(state, m2Finished(state, state.scenario.hit));
    return false;
  }
  if (state.scenario.step < 4 || state.dc.crossConnects.some((x) => x.id === `xc-${UPSTREAM_B.id}`)) return false;
  state.dc = connectUpstream(state.dc, UPSTREAM_B);
  signTransit(state, UPSTREAM_B);
  send(state, upstreamB());
  send(state, secondUpstream(state));
  return true;
}
