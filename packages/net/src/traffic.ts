import type { NetState } from "./compute.ts";
import { forward, splitFrom, type Outcome } from "./forward.ts";
import type { IpAddr } from "./ip.ts";

export interface Flow {
  /** Source device id. */
  src: string;
  dst: IpAddr;
  mbps: number;
}

export interface LinkLoad {
  link: number;
  /** Carried load from `a` to `b` and back, in Mbps. */
  aToB: number;
  bToA: number;
  /** Offered load before capacity limits. */
  offeredAToB: number;
  offeredBToA: number;
  capacity: number;
  /** Mbps lost to an MTU mismatch: large frames the smaller end drops (absent: none). */
  lostAToB?: number;
  lostBToA?: number;
}

export interface FlowResult {
  outcome: Outcome;
  /** Device where the flow ended (delivered or dropped). */
  at: string;
  /** Mbps reaching the destination; 0 unless delivered. */
  delivered: number;
}

export interface Traffic {
  /** One entry per topology link, in order. */
  links: LinkLoad[];
  flows: FlowResult[];
}

/** Rounds of the share computation; paths in a loop-free network settle within their hop count. */
const SHARE_ROUNDS = 64;

/** Share of traffic in frames too large for a smaller MTU: lost on a link direction towards a smaller MTU. */
export const LARGE_PACKET_SHARE = 0.7;

/**
 * Routes flows along their forwarding paths and sums per-direction loads. A flow splits over the next hops of
 * multipath routes by weight (ECMP), each part following its own path. A link direction offered more than its
 * capacity carries a proportional share of each flow, and the reduced rate is what the next link is offered. Shares
 * are iterated to a fixed point (at most `SHARE_ROUNDS` rounds).
 */
export function routeFlows(net: NetState, flows: Flow[]): Traffic {
  const links: LinkLoad[] = net.l2.topology.links.map((l, i) => ({ link: i, aToB: 0, bToA: 0, offeredAToB: 0, offeredBToA: 0, capacity: l.mbps }));
  // Each link direction is a slot: 2 * link + (aToB ? 0 : 1). Each flow is one part per path it splits into.
  const splits = flows.map((f) => splitFrom(net.l2, net.fib, f.src, f.dst));
  const parts = flows.flatMap((f, flow) =>
    splits[flow]!.map(({ trace, share }) => ({
      flow,
      mbps: f.mbps * share,
      delivered: trace.outcome === "delivered",
      slots: trace.hops.flatMap((h) => [...(h.link === null ? [] : [2 * h.link + (h.aToB ? 0 : 1)]), ...(h.bridged ? [2 * h.bridged.link + (h.bridged.aToB ? 0 : 1)] : [])]),
    })),
  );
  const capacity = links.flatMap((l) => [l.capacity, l.capacity]);
  // A direction whose sender has the larger MTU keeps only the small frames (a switch's ports are not compared).
  const mtuOf = (end: { dev: string; iface: string }): number | null => (net.l2.bridges.has(end.dev) ? null : (net.l2.ifaces.get(end.dev)?.find((i) => i.name === end.iface)?.mtu ?? null));
  const keep = net.l2.topology.links.flatMap((l) => {
    const a = mtuOf(l.a);
    const b = mtuOf(l.b);
    if (a === null || b === null) return [1, 1];
    return [a > b ? 1 - LARGE_PACKET_SHARE : 1, b > a ? 1 - LARGE_PACKET_SHARE : 1];
  });
  let share = capacity.map(() => 1);
  let offered = capacity.map(() => 0);
  for (let round = 0; round < SHARE_ROUNDS; round++) {
    offered = capacity.map(() => 0);
    for (const p of parts) {
      let rate = p.mbps;
      for (const s of p.slots) {
        offered[s]! += rate;
        rate *= share[s]! * keep[s]!;
      }
    }
    const next = offered.map((o, s) => (o > capacity[s]! ? capacity[s]! / o : 1));
    const settled = next.every((x, s) => Math.abs(x - share[s]!) < 1e-12);
    share = next;
    if (settled) break;
  }
  const carried = capacity.map(() => 0);
  const lost = capacity.map(() => 0);
  const delivered = flows.map(() => 0);
  for (const p of parts) {
    let rate = p.mbps;
    for (const s of p.slots) {
      rate *= share[s]!;
      lost[s]! += rate * (1 - keep[s]!);
      rate *= keep[s]!;
      carried[s]! += rate;
    }
    if (p.delivered) delivered[p.flow]! += rate;
  }
  // A flow's outcome is that of the path a single packet of it takes (`forward`, hashed at multipath routes).
  const results = flows.map((f, i): FlowResult => {
    const t = splits[i]!.length === 1 ? splits[i]![0]!.trace : forward(net, f.src, f.dst);
    return { outcome: t.outcome, at: t.hops.at(-1)!.dev, delivered: delivered[i]! };
  });
  for (const l of links) {
    l.aToB = carried[2 * l.link]!;
    l.bToA = carried[2 * l.link + 1]!;
    l.offeredAToB = offered[2 * l.link]!;
    l.offeredBToA = offered[2 * l.link + 1]!;
    if (lost[2 * l.link]! > 0) l.lostAToB = lost[2 * l.link]!;
    if (lost[2 * l.link + 1]! > 0) l.lostBToA = lost[2 * l.link + 1]!;
  }
  return { links, flows: results };
}
