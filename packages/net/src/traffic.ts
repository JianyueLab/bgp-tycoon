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

/**
 * Routes flows along their forwarding paths and sums per-direction loads. A link direction offered more
 * than its capacity carries a proportional share of each flow; the reduced rate continues downstream.
 */
export function routeFlows(net: NetState, flows: Flow[]): Traffic {
  const links: LinkLoad[] = net.l2.topology.links.map((l, i) => ({ link: i, aToB: 0, bToA: 0, offeredAToB: 0, offeredBToA: 0, capacity: l.mbps }));
  const paths = flows.map((f) => {
    const t = forward(net, f.src, f.dst);
    return { t, segs: t.hops.filter((h) => h.link !== null).map((h) => ({ load: links[h.link!]!, aToB: h.aToB })) };
  });
  flows.forEach((f, i) => {
    for (const s of paths[i]!.segs) {
      if (s.aToB) s.load.offeredAToB += f.mbps;
      else s.load.offeredBToA += f.mbps;
    }
  });
  const share = (offered: number, capacity: number) => (offered > capacity ? capacity / offered : 1);
  const results = flows.map((f, i): FlowResult => {
    const { t, segs } = paths[i]!;
    let rate = f.mbps;
    for (const s of segs) {
      rate = Math.min(rate, f.mbps * share(s.aToB ? s.load.offeredAToB : s.load.offeredBToA, s.load.capacity));
      if (s.aToB) s.load.aToB += rate;
      else s.load.bToA += rate;
    }
    return { outcome: t.outcome, at: t.hops.at(-1)!.dev, delivered: t.outcome === "delivered" ? rate : 0 };
  });
  return { links, flows: results };
}
