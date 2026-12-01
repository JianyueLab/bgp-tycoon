import { forward } from "./forward.ts";
import type { Flow, FlowResult, ForwardResult, Hop, NetState, PortLoad, TrafficResult } from "./types.ts";

/** Latency of crossing an IX LAN: inside one datacenter, like a cross-connect. */
export const IX_LATENCY_US = 50;
/** Utilisation above which a segment adds queueing delay: 2 ms per 10 points over (decision 12). */
const CONGESTION_FROM = 0.7;
const CONGESTION_MS_PER_UNIT = 20;

/** Ports a hop crosses on an IX: the sender's and the receiver's. */
function ixPorts(net: NetState, prev: number, h: Hop): [string, string] {
  const out = net.topo.world.routers[prev]!.interfaces.find((i) => i.ix === h.ix)!.name;
  return [`${prev}:${out}`, `${h.router}:${h.iface}`];
}

/**
 * Forwards every flow and loads what it crosses, both directions summed (decision 12, as v1): links by id and
 * IX ports. Flows that are dropped (no route, blackhole, loop, down) still load everything they crossed before
 * being dropped; a looping flow loads each link or port once. A delivered flow keeps the worst capacity/load
 * ratio on its path (at most 1); everything else is dropped, so delivered + dropped = offered. Latency of a
 * delivered flow: link latencies plus `IX_LATENCY_US` per IX crossing, plus 2 ms per 10 points of utilisation
 * above 70% on each segment.
 */
export function routeFlows(net: NetState, flows: readonly Flow[]): TrafficResult {
  const world = net.topo.world;
  const linkLoads = new Array<number>(world.links.length).fill(0);
  const ports = new Map<string, number>();
  const paths: ForwardResult[] = flows.map((f) => forward(net, f.src, f.dst));
  paths.forEach((p, k) => {
    const mbps = flows[k]!.mbps;
    const links = new Set<number>();
    const crossed = new Set<string>();
    let prev = flows[k]!.src;
    for (const h of p.hops) {
      if (h.link !== null) links.add(h.link);
      else for (const key of ixPorts(net, prev, h)) crossed.add(key);
      prev = h.router;
    }
    for (const l of links) linkLoads[l]! += mbps;
    for (const key of crossed) ports.set(key, (ports.get(key) ?? 0) + mbps);
  });

  const portCap = (key: string) => {
    const [r, name] = key.split(":");
    return world.routers[Number(r)]!.interfaces.find((i) => i.name === name)!.speedMbps;
  };
  /** Utilisation of each segment a path crosses, with its base latency. */
  const segments = (src: number, hops: readonly Hop[]): { util: number; us: number }[] => {
    let prev = src;
    return hops.map((h) => {
      let seg: { util: number; us: number };
      if (h.link !== null) {
        const l = world.links[h.link]!;
        seg = { util: linkLoads[h.link]! / l.capacityMbps, us: l.latencyUs };
      } else {
        const util = Math.max(...ixPorts(net, prev, h).map((key) => ports.get(key)! / portCap(key)));
        seg = { util, us: IX_LATENCY_US };
      }
      prev = h.router;
      return seg;
    });
  };

  let offeredMbps = 0;
  let deliveredMbps = 0;
  const results: FlowResult[] = paths.map((p, k) => {
    const f = flows[k]!;
    offeredMbps += f.mbps;
    if (p.outcome !== "delivered") return { outcome: p.outcome, hops: p.hops, offeredMbps: f.mbps, deliveredMbps: 0, latencyMs: 0 };
    const segs = segments(f.src, p.hops);
    const fraction = Math.min(1, ...segs.map((s) => (s.util > 0 ? 1 / s.util : 1)));
    const latencyMs = segs.reduce((ms, s) => ms + s.us / 1000 + Math.max(0, s.util - CONGESTION_FROM) * CONGESTION_MS_PER_UNIT, 0);
    deliveredMbps += f.mbps * fraction;
    return { outcome: p.outcome, hops: p.hops, offeredMbps: f.mbps, deliveredMbps: f.mbps * fraction, latencyMs };
  });

  const portLoads: PortLoad[] = [...ports.entries()].map(([key, mbps]) => {
    const [r, iface] = key.split(":") as [string, string];
    const router = Number(r);
    const ix = world.routers[router]!.interfaces.find((i) => i.name === iface)!.ix!;
    return { ix, router, iface, mbps, capacityMbps: portCap(key) };
  }).sort((a, b) => a.ix - b.ix || a.router - b.router || a.iface.localeCompare(b.iface));
  return { linkLoads, portLoads, flows: results, offeredMbps, deliveredMbps, droppedMbps: offeredMbps - deliveredMbps };
}
