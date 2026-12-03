/** Customer traffic the business layer puts on the network (spec §8), with the traffic active faults add or choke. */
import type { Flow } from "@bgp-tycoon/net";
import { upCircuits } from "../city/index.ts";
import { faultFlows } from "../faults/overlay.ts";
import type { GameState } from "../state.ts";
import { isCabled } from "../world.ts";
import type { UpstreamSpec } from "../world/names.ts";
import { firstHost } from "./customers.ts";
import type { Customer } from "./types.ts";

/** Share of a customer's demand that flows towards it (the rest flows from it to the Internet). */
const INBOUND: Record<Customer["kind"], number> = { hosting: 0.2, eyeball: 0.8, enterprise: 0.5, "enterprise-vx": 0.5 };

/**
 * Today's customer traffic for Monitor: the remote Internet behind both upstreams sends to each connected
 * customer, and each customer sends towards the Internet: even-indexed customers towards the first upstream's
 * network, odd-indexed ones towards the second's, so outbound traffic spreads over both. A daily swing of ±15% around the demand
 * keeps the 95th percentile honest. Flows without a route are dropped by the network core. Active faults then add
 * floods and surges and choke customers behind mismatched MTUs (M5).
 *
 * M6: a customer in the second city exchanges its traffic with the second city's upstream while that upstream is
 * cabled and the backbone is up; otherwise it is hauled from the home upstreams. A customer dual-homed across both
 * cities gets a third of its inbound traffic from each upstream (the second city's once cabled).
 */
export function customerFlows(s: GameState): Flow[] {
  const [a, b] = s.names.upstreams as [UpstreamSpec, UpstreamSpec];
  const c2 = s.city2?.upstream;
  const cityUp = c2 !== undefined && isCabled(s.world, c2);
  const local = cityUp && upCircuits(s).length > 0;
  const flows = s.business.customers.flatMap((c, i): Flow[] => {
    if (c.device === null || c.state === "churned" || !s.world.ai.some((d) => d.id === c.device)) return [];
    const swing = 0.85 + (0.3 * ((s.day * 37 + i * 11) % 13)) / 12;
    const mbps = c.demandMbps * swing;
    const inbound = mbps * INBOUND[c.kind];
    const to = firstHost(c.prefix4);
    if (local && c.site === s.city2!.names.site) return [{ src: c2!.remote, dst: to, mbps: inbound }, { src: c.device, dst: firstHost(c2!.specific4), mbps: mbps - inbound }];
    const from = c.dual && cityUp ? [a, b, c2!] : [a, b];
    const out = i % 2 === 0 ? a : b;
    return [...from.map((u) => ({ src: u.remote, dst: to, mbps: inbound / from.length })), { src: c.device, dst: firstHost(out.specific4), mbps: mbps - inbound }];
  });
  return faultFlows(s, flows);
}
