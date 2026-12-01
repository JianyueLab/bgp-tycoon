import type { Engine } from "./engine.ts";
import { netOf } from "./engine.ts";

/**
 * TEMPORARY stub of Task 5's `customerTrafficStats` (game/traffic.ts), same signature. Integration replaces imports
 * of this file with `./traffic.ts` and deletes it. Stub: a customer delivers everything when a session to its AS is
 * Established, else nothing; latency is ideal.
 */
export function customerTrafficStats(e: Engine): Map<number, { deliveredShare: number; latencyUs: number; idealUs: number }> {
  const s = e.state;
  const net = netOf(e);
  const out = new Map<number, { deliveredShare: number; latencyUs: number; idealUs: number }>();
  for (const c of s.customers) {
    const up = net.sessions.some((x) => x.router === c.router && x.peerRouter !== null && s.world.routers[x.peerRouter]!.asn === c.asn && x.state === "Established");
    out.set(c.id, { deliveredShare: up ? 1 : 0, latencyUs: 1000, idealUs: 1000 });
  }
  return out;
}
