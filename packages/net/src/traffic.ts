import type { NetState } from "./compute.ts";
import { forward, type Outcome } from "./forward.ts";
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

/**
 * Routes flows along their forwarding paths and sums per-direction loads. A link direction offered more
 * than its capacity carries a proportional share of each flow, and the reduced rate is what the next
 * link is offered. Shares are iterated to a fixed point (at most `SHARE_ROUNDS` rounds).
 */
export function routeFlows(net: NetState, flows: Flow[]): Traffic {
  const links: LinkLoad[] = net.l2.topology.links.map((l, i) => ({ link: i, aToB: 0, bToA: 0, offeredAToB: 0, offeredBToA: 0, capacity: l.mbps }));
  // Each link direction is a slot: 2 * link + (aToB ? 0 : 1).
  const paths = flows.map((f) => {
    const t = forward(net, f.src, f.dst);
    const slots = t.hops.flatMap((h) => [...(h.link === null ? [] : [2 * h.link + (h.aToB ? 0 : 1)]), ...(h.bridged ? [2 * h.bridged.link + (h.bridged.aToB ? 0 : 1)] : [])]);
    return { t, slots };
  });
  const capacity = links.flatMap((l) => [l.capacity, l.capacity]);
  let share = capacity.map(() => 1);
  let offered = capacity.map(() => 0);
  for (let round = 0; round < SHARE_ROUNDS; round++) {
    offered = capacity.map(() => 0);
    flows.forEach((f, i) => {
      let rate = f.mbps;
      for (const s of paths[i]!.slots) {
        offered[s]! += rate;
        rate *= share[s]!;
      }
    });
    const next = offered.map((o, s) => (o > capacity[s]! ? capacity[s]! / o : 1));
    const settled = next.every((x, s) => Math.abs(x - share[s]!) < 1e-12);
    share = next;
    if (settled) break;
  }
  const carried = capacity.map(() => 0);
  const results = flows.map((f, i): FlowResult => {
    const { t, slots } = paths[i]!;
    let rate = f.mbps;
    for (const s of slots) {
      rate *= share[s]!;
      carried[s]! += rate;
    }
    return { outcome: t.outcome, at: t.hops.at(-1)!.dev, delivered: t.outcome === "delivered" ? rate : 0 };
  });
  for (const l of links) {
    l.aToB = carried[2 * l.link]!;
    l.bToA = carried[2 * l.link + 1]!;
    l.offeredAToB = offered[2 * l.link]!;
    l.offeredBToA = offered[2 * l.link + 1]!;
  }
  return { links, flows: results };
}
