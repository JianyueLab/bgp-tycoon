import { formatIp, parseIp, prefixEq, parsePrefix, type IpAddr, type NetState } from "@bgp-tycoon/net";
import { finished, secondUpstream, send, tracerouteAsk, tracerouteDone, upstreamB } from "./mail.ts";
import type { GameState } from "./state.ts";
import { connectUpstream } from "./physical.ts";
import { isCabled, PLAYER, PROBE4, UPSTREAM_A, UPSTREAM_B, type UpstreamSpec } from "./world.ts";

/** Address families negotiated on Established sessions between the player and upstream `u`. */
function familiesUp(net: NetState, u: UpstreamSpec): Set<4 | 6> {
  const out = new Set<4 | 6>();
  for (const s of net.sessions) {
    if (s.dev === PLAYER.id && s.peerDev === u.id && s.state === "Established") for (const f of s.families) out.add(f.af);
  }
  return out;
}

/** Both families up with `u`. */
export function upstreamUp(net: NetState, u: UpstreamSpec): boolean {
  const f = familiesUp(net, u);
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
}

/** Step 3: a traceroute (or mtr) from the player's router reached upstream A's target. */
export function onTrace(state: GameState, devId: string, dst: IpAddr, reached: boolean): void {
  if (state.scenario.step !== 3 || devId !== PLAYER.id || !reached || formatIp(dst) !== UPSTREAM_A.target4) return;
  state.scenario.step = 4;
  send(state, tracerouteDone(state));
}

/** Morning events: upstream B is cabled the working day after the traceroute. Returns whether the world changed. */
export function morning(state: GameState): boolean {
  if (state.scenario.step < 4 || state.dc.crossConnects.some((x) => x.id === `xc-${UPSTREAM_B.id}`)) return false;
  state.dc = connectUpstream(state.dc, UPSTREAM_B);
  send(state, upstreamB());
  send(state, secondUpstream(state));
  return true;
}
