/**
 * Long-haul circuits on the network (M6 Task 3). A circuit is two cross-connects, one in each datacenter, with `to`
 * `lh:<circuit>:a` and `lh:<circuit>:b`. Once the carrier has handed it over, the router ports patched to the two
 * cross-connects form one link with the circuit's speed and latency. It is up while both ends are lit, both optics
 * match the carrier's handoff (LR at the circuit's speed) and the fibre is not cut.
 */
import type { Link, LinkEnd } from "@bgp-tycoon/net";
import { OPTICS, portLinkState, resolvePath, type DcState, type LinkState } from "../dc/index.ts";
import type { GameState } from "../state.ts";
import type { Circuit, CircuitRoute, CircuitSpeed } from "./types.ts";

/**
 * Whether circuit `c` is cut: by hand (`setCircuitCut`), or by an active `longhaul-cut` fault, which the carrier
 * repairs after its SLA once ticketed, or later on by itself (the fault's self-fix day).
 */
export const circuitCut = (s: GameState, c: Circuit): boolean => c.cut || s.faults.faults.some((f) => f.state === "active" && f.kind === "longhaul-cut" && f.circuit === c.id);

const LH = "lh:";
export const CIRCUIT_GBPS: Record<CircuitSpeed, number> = { "10G": 10, "100G": 100 };

/** The cross-connect `to` of a circuit's A end or B end. */
export const lhTo = (id: string, end: "a" | "b"): string => `${LH}${id}:${end}`;
export const isLongHaulTo = (to: string): boolean => to.startsWith(LH);
/** The circuit and end behind a long-haul `to`, or null. */
export function circuitOf(s: GameState, to: string): { circuit: Circuit; end: "a" | "b" } | null {
  if (!isLongHaulTo(to) || !s.city2) return null;
  const end = to.endsWith(":a") ? "a" : to.endsWith(":b") ? "b" : null;
  const circuit = s.city2.circuits.find((c) => lhTo(c.id, "a") === to || lhTo(c.id, "b") === to);
  return circuit && end ? { circuit, end } : null;
}

/** Whether the optic in a router port fits the carrier's handoff: LR at the circuit's speed. */
function handoffOk(dc: DcState, end: LinkEnd, c: Circuit): boolean {
  const optic = dc.devices.find((d) => d.id === end.dev)?.ports.find((p) => p.name === end.iface)?.optic;
  return optic !== null && optic !== undefined && OPTICS[optic].family === "LR" && OPTICS[optic].gbps === CIRCUIT_GBPS[c.speed];
}

/** The router port patched (through panels) to cross-connect `to`, if any. */
function portOn(dc: DcState, to: string): LinkEnd | null {
  for (const d of dc.devices)
    for (const p of d.ports) {
      const path = resolvePath(dc, d.id, p.name);
      if (path?.far.kind === "xc" && path.far.to === to) return { dev: d.id, iface: p.name };
    }
  return null;
}

/** The router ports patched to a circuit's A and B ends, where patched. */
export const circuitPorts = (s: GameState, c: Circuit): { a: LinkEnd | null; b: LinkEnd | null } => ({ a: portOn(s.dc, lhTo(c.id, "a")), b: portOn(s.dc, lhTo(c.id, "b")) });

const sameEnd = (x: LinkEnd, y: LinkEnd) => x.dev === y.dev && x.iface === y.iface;

/** Whether circuit `c` is an up link of the settled topology (handed over, patched at both ends, lit, not cut). */
export function circuitUp(s: GameState, c: Circuit): boolean {
  const { a, b } = circuitPorts(s, c);
  return a !== null && b !== null && s.world.topology.links.some((l) => l.up && ((sameEnd(l.a, a) && sameEnd(l.b, b)) || (sameEnd(l.a, b) && sameEnd(l.b, a))));
}

/** Up long-haul circuits on `route`: by default the backbone between the home and the second city. */
export const upCircuits = (s: GameState, route: CircuitRoute = "city"): Circuit[] => (s.city2?.circuits ?? []).filter((c) => c.route === route && circuitUp(s, c));

/**
 * Links of handed-over circuits, from the per-end link states that `linkStates` keyed `<dev>:<port>|lh:…`. An end
 * that is not patched yet leaves the circuit off the network.
 */
export function longHaulLinks(s: GameState, states: ReadonlyMap<string, LinkState>): Link[] {
  if (!s.city2) return [];
  const halves = new Map<string, { end: LinkEnd; up: boolean }>();
  for (const [key, st] of states) {
    const [p, q] = key.split("|") as [string, string];
    const far = isLongHaulTo(p) ? p : isLongHaulTo(q) ? q : null;
    if (!far) continue;
    const near = far === p ? q : p;
    const i = near.lastIndexOf(":");
    halves.set(far, { end: { dev: near.slice(0, i), iface: near.slice(i + 1) }, up: st.up });
  }
  return s.city2.circuits.flatMap((c): Link[] => {
    const a = halves.get(lhTo(c.id, "a"));
    const b = halves.get(lhTo(c.id, "b"));
    if (c.delivered === null || !a || !b) return [];
    const up = a.up && b.up && !circuitCut(s, c) && handoffOk(s.dc, a.end, c) && handoffOk(s.dc, b.end, c);
    return [{ a: a.end, b: b.end, mbps: CIRCUIT_GBPS[c.speed] * 1000, latencyUs: c.latencyUs, up }];
  });
}

/**
 * Whether light arrives at the end of cross-connect `to` (DCIM's received power): the circuit is handed over and not
 * cut, and the far end's router port is patched, powered, up and fitted with the right optic.
 */
export function longHaulLit(s: GameState, to: string, powered: ReadonlySet<string>): boolean {
  const hit = circuitOf(s, to);
  if (!hit || hit.circuit.delivered === null || circuitCut(s, hit.circuit)) return false;
  const far = portOn(s.dc, lhTo(hit.circuit.id, hit.end === "a" ? "b" : "a"));
  return far !== null && handoffOk(s.dc, far, hit.circuit) && portLinkState(s.dc, far.dev, far.iface, { powered }).up;
}
