/** Customer traffic the business layer puts on the network (spec §8), with the traffic active faults add or choke. */
import type { Flow } from "@bgp-tycoon/net";
import { faultFlows } from "../faults/overlay.ts";
import type { GameState } from "../state.ts";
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
 */
export function customerFlows(s: GameState): Flow[] {
  const [a, b] = s.names.upstreams as [UpstreamSpec, UpstreamSpec];
  const flows = s.business.customers.flatMap((c, i): Flow[] => {
    if (c.device === null || c.state === "churned" || !s.world.ai.some((d) => d.id === c.device)) return [];
    const swing = 0.85 + (0.3 * ((s.day * 37 + i * 11) % 13)) / 12;
    const mbps = c.demandMbps * swing;
    const inbound = mbps * INBOUND[c.kind];
    const out = i % 2 === 0 ? a : b;
    return [
      { src: a.remote, dst: firstHost(c.prefix4), mbps: inbound / 2 },
      { src: b.remote, dst: firstHost(c.prefix4), mbps: inbound / 2 },
      { src: c.device, dst: firstHost(out.specific4), mbps: mbps - inbound },
    ];
  });
  return faultFlows(s, flows);
}
