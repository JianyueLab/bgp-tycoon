import { afOf, prefixKey, prefixOf, type IpAddr, type Prefix } from "./ip.ts";
import type { IfaceState, L2 } from "./l2.ts";
import { PREFERENCE, type Route } from "./route.ts";

export interface OspfNeighbor {
  dev: string;
  version: 2 | 3;
  iface: string;
  area: number;
  /** Neighbour device id. */
  neighbor: string;
  routerId: number;
  /** Neighbour's interface address (v3: its global address, if any). */
  addr: IpAddr | null;
  /** `ExStart` when the interface MTUs differ: the adjacency never forms. */
  state: "Full" | "ExStart";
}

export interface OspfResult {
  neighbors: OspfNeighbor[];
  /** OSPF routes per device (one per prefix). */
  routes: Map<string, Route[]>;
}

interface Enabled {
  iface: IfaceState;
  area: number;
  cost: number;
  passive: boolean;
}

interface Edge {
  to: string;
  cost: number;
  iface: string;
  via: IpAddr | null;
}

interface Stub {
  prefix: Prefix;
  cost: number;
  area: number;
}

/**
 * OSPF; v2 carries IPv4, v3 IPv6. M1 limitation: all areas form one SPF graph (adjacencies only within an
 * area) with no ABR or backbone rules; `inter` only labels prefixes from areas this router is not in.
 */
export function computeOspf(l2: L2): OspfResult {
  const neighbors: OspfNeighbor[] = [];
  const routes = new Map<string, Route[]>();
  for (const dev of l2.ifaces.keys()) routes.set(dev, []);
  for (const version of [2, 3] as const) runVersion(l2, version, neighbors, routes);
  return { neighbors, routes };
}

function runVersion(l2: L2, version: 2 | 3, neighbors: OspfNeighbor[], routes: Map<string, Route[]>): void {
  const af = version === 2 ? 4 : 6;
  const devs = [...l2.ifaces.keys()];
  const enabled = new Map<string, Map<string, Enabled>>();
  const routerId = new Map<string, number>();
  for (const dev of devs) {
    const cfg = l2.configs[dev];
    const map = new Map<string, Enabled>();
    for (const inst of cfg?.ospf ?? []) {
      if (inst.version !== version) continue;
      for (const area of inst.areas) {
        for (const oi of area.ifaces) {
          const iface = l2.ifaces.get(dev)!.find((i) => i.name === oi.name);
          if (iface?.oper && !map.has(oi.name)) map.set(oi.name, { iface, area: area.id, cost: oi.cost, passive: oi.passive });
        }
      }
    }
    enabled.set(dev, map);
    routerId.set(dev, cfg?.routerId ?? 0);
  }

  const famAddrs = (i: IfaceState) => i.addrs.filter((a) => afOf(a.addr) === af);
  const edges = new Map<string, Edge[]>(devs.map((d) => [d, []]));
  const stubs = new Map<string, Stub[]>();
  for (const dev of devs) {
    const own: Stub[] = [];
    for (const e of enabled.get(dev)!.values()) {
      for (const a of famAddrs(e.iface)) own.push({ prefix: prefixOf(a.addr, a.len), cost: e.cost, area: e.area });
      if (e.passive || !e.iface.peer) continue;
      const far = enabled.get(e.iface.peer.dev)?.get(e.iface.peer.iface);
      if (!far || far.passive || far.area !== e.area) continue;
      let addr: IpAddr | null = null;
      if (version === 2) {
        const shared = famAddrs(far.iface).find((b) => famAddrs(e.iface).some((a) => a.len === b.len && prefixOf(a.addr, a.len).addr === prefixOf(b.addr, b.len).addr));
        if (!shared) continue;
        addr = shared.addr;
      } else {
        addr = famAddrs(far.iface)[0]?.addr ?? null;
      }
      const full = e.iface.mtu === far.iface.mtu;
      neighbors.push({ dev, version, iface: e.iface.name, area: e.area, neighbor: e.iface.peer.dev, routerId: routerId.get(e.iface.peer.dev)!, addr, state: full ? "Full" : "ExStart" });
      if (full) edges.get(dev)!.push({ to: e.iface.peer.dev, cost: e.cost, iface: e.iface.name, via: addr });
    }
    stubs.set(dev, own);
  }

  for (const src of devs) {
    if (enabled.get(src)!.size === 0) continue;
    const srcAreas = new Set([...enabled.get(src)!.values()].map((e) => e.area));
    const ownKeys = new Set(stubs.get(src)!.map((s) => prefixKey(s.prefix)));
    // Dijkstra; ties keep the first path found, scanning nodes in device order.
    const dist = new Map<string, number>([[src, 0]]);
    const first = new Map<string, { iface: string; via: IpAddr | null }>();
    const done = new Set<string>();
    for (;;) {
      let cur: string | null = null;
      for (const d of devs) if (!done.has(d) && dist.has(d) && (cur === null || dist.get(d)! < dist.get(cur)!)) cur = d;
      if (cur === null) break;
      done.add(cur);
      for (const e of edges.get(cur)!) {
        const nd = dist.get(cur)! + e.cost;
        if (done.has(e.to) || (dist.has(e.to) && dist.get(e.to)! <= nd)) continue;
        dist.set(e.to, nd);
        first.set(e.to, cur === src ? { iface: e.iface, via: e.via } : first.get(cur)!);
      }
    }
    const best = new Map<string, Route>();
    for (const [r, d] of dist) {
      if (r === src) continue;
      for (const s of stubs.get(r)!) {
        const key = prefixKey(s.prefix);
        if (ownKeys.has(key)) continue;
        const metric = d + s.cost;
        const prev = best.get(key);
        if (prev && (prev.metric < metric || (prev.metric === metric && prev.ospf!.router <= routerId.get(r)!))) continue;
        const hop = first.get(r)!;
        best.set(key, {
          prefix: s.prefix,
          source: "ospf",
          proto: `ospf${version}`,
          nexthop: { kind: "iface", iface: hop.iface, via: hop.via },
          metric,
          pref: PREFERENCE.ospf,
          best: false,
          ospf: { version, area: s.area, type: srcAreas.has(s.area) ? "intra" : "inter", router: routerId.get(r)! },
          bgp: null,
        });
      }
    }
    routes.get(src)!.push(...best.values());
  }
}
