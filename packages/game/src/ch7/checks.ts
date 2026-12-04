/**
 * Chapter 7's migration steps, checked against the simulated network: sessions, adjacencies and what the upstreams
 * see. None of them reads a configuration file.
 */
import { parsePrefix, prefixEq, type NetState, type Route } from "@bgp-tycoon/net";
import { acqCustomerUp, routerAs } from "../acq/index.ts";
import type { AcqState } from "../acq/types.ts";
import { allUpstreams } from "../city/index.ts";
import type { GameState } from "../state.ts";
import type { Ch7Grade } from "./types.ts";

/** The acquired routers' ids. */
const acquired = (a: AcqState): Set<string> => new Set(a.routers.map((r) => r.id));
/** The player's routers other than the acquired ones. */
const ownRouters = (s: GameState, a: AcqState): Set<string> => {
  const acq = acquired(a);
  return new Set(s.world.devices.filter((d) => !acq.has(d.id)).map((d) => d.id));
};

/** Step 3: a BGP session between one of our routers and an acquired one is Established (across the interconnect). */
export function interconnected(s: GameState, a: AcqState, net: NetState): boolean {
  const acq = acquired(a);
  const own = ownRouters(s, a);
  return net.sessions.some((x) => x.state === "Established" && own.has(x.dev) && x.peerDev !== null && acq.has(x.peerDev));
}

/**
 * Step 4: every acquired router runs our AS, and every target customer's session is Established with the old AS on
 * the acquired router's side (`local-as`): the customer changed nothing.
 */
export function customersMoved(s: GameState, a: AcqState, net: NetState): boolean {
  const acq = acquired(a);
  if (!a.routers.every((r) => routerAs(s, r.id) === s.registry.asn)) return false;
  return a.customers.every((c) => net.sessions.some((x) => x.state === "Established" && acq.has(x.dev) && x.peerDev === c.device && x.localAs === a.names.asn));
}

/**
 * Step 5: an acquired router is an OSPF neighbour (Full) of one of ours, and every acquired router has an
 * Established iBGP session with one of ours.
 */
export function backboneJoined(s: GameState, a: AcqState, net: NetState): boolean {
  const acq = acquired(a);
  const own = ownRouters(s, a);
  const ospf = net.ospfNeighbors.some((x) => x.state === "Full" && acq.has(x.dev) && own.has(x.neighbor));
  return ospf && a.routers.every((r) => net.sessions.some((x) => x.dev === r.id && x.state === "Established" && !x.ebgp && x.peerDev !== null && own.has(x.peerDev)));
}

/** What still stands between step 6 and done; empty when done. */
export type PrefixGap = "roa" | "route" | "announce" | "customers" | "oldAs";

/** BGP routes to exactly `prefix` in device `dev`'s table. */
const routesTo = (net: NetState, dev: string, prefix: string): Route[] => {
  const p = parsePrefix(prefix)!;
  return (net.rib.get(dev) ?? []).filter((r) => r.bgp !== null && prefixEq(r.prefix, p));
};

/**
 * Step 6:
 * - the RIR has ROAs and route objects for the target's prefixes with our AS as origin, and none naming the old AS;
 * - an upstream of ours learns the target's prefixes from us, originated by us, and its customers' prefixes through us;
 * - no upstream (the target's own included) has a route to any of them through the old AS.
 */
export function prefixGaps(s: GameState, a: AcqState, net: NetState): PrefixGap[] {
  const me = s.registry.asn;
  const old = a.names.asn;
  const own = [a.names.prefix4, a.names.prefix6];
  const covered = (p: string) => s.registry.roas.some((r) => r.prefix === p && r.asn === me && r.maxLen >= parsePrefix(p)!.len);
  const gaps: PrefixGap[] = [];
  if (!own.every(covered) || s.registry.roas.some((r) => r.asn === old)) gaps.push("roa");
  if (!own.every((p) => s.registry.routes.some((r) => r.prefix === p && r.origin === me)) || s.registry.routes.some((r) => r.origin === old)) gaps.push("route");
  const ours = allUpstreams(s).map((u) => u.id);
  const fromUs = (prefix: string, origin: number) => ours.some((u) => routesTo(net, u, prefix).some((r) => r.bgp!.asPath[0] === me && r.bgp!.asPath.at(-1) === origin));
  if (!own.every((p) => fromUs(p, me))) gaps.push("announce");
  if (!a.customers.every((c) => fromUs(c.prefix4, c.asn) && fromUs(c.prefix6, c.asn))) gaps.push("customers");
  const prefixes = [...own, ...a.customers.flatMap((c) => [c.prefix4, c.prefix6])];
  if ([...ours, a.upstream.spec.id].some((u) => prefixes.some((p) => routesTo(net, u, p).some((r) => r.bgp!.asPath.includes(old))))) gaps.push("oldAs");
  return gaps;
}

/** Step 7: the old AS is back with the RIR, and the target's upstream contract is given notice (or has ended). */
export function retired(s: GameState, a: AcqState): boolean {
  const ids = new Set(s.deal?.contracts ?? []);
  const transit = s.finance.contracts.find((k) => ids.has(k.id) && k.party === "supplier" && k.device === a.upstream.spec.id);
  return a.asnReturned !== null && transit !== undefined && (transit.notice !== null || s.day > transit.end);
}

/** Target customers cut off from the Internet now. */
export const customersDown = (s: GameState, a: AcqState, net: NetState): string[] => a.customers.filter((c) => !acqCustomerUp(s, net, c.id)).map((c) => c.id);

/** Customer-mornings cut off during the migration for each grade, at most. */
export const GRADE_OUTAGES: Readonly<Record<Exclude<Ch7Grade, "D">, number>> = { A: 0, B: 3, C: 10 };

export function gradeOf(outages: number): Ch7Grade {
  return outages <= GRADE_OUTAGES.A ? "A" : outages <= GRADE_OUTAGES.B ? "B" : outages <= GRADE_OUTAGES.C ? "C" : "D";
}
