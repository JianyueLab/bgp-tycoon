import { computeBgp, type BgpLimitMemory, type BgpResult, type SessionState } from "./bgp.ts";
import type { Policy } from "./config.ts";
import { buildFib, selectRoutes, type Fib } from "./fib.ts";
import { cloneAttrs, emptyAttrs, FILTER_LOG_CAP, newFilterLog, policyRoute, type FilterLog } from "./filter.ts";
import { afOf, comparePrefix, prefixKey, prefixOf, type IpAddr } from "./ip.ts";
import { computeL2, connectedIface, connectedRoutes, staticRoutes, type Configs, type IfaceState, type L2 } from "./l2.ts";
import { Lpm } from "./lpm.ts";
import { computeOspf, type OspfIfaceState, type OspfLsdb, type OspfNeighbor, type OspfProblem } from "./ospf.ts";
import { runPolicy } from "./policy.ts";
import { hopsOf, MAX_PATHS, PREFERENCE, unionHops, withHops, type EcmpHop, type Route } from "./route.ts";
import { computeRpki, type RoaDb, type RpkiCarry, type RpkiSessionState } from "./rpki.ts";
import type { Topology } from "./topology.ts";

/** A route in a device's kernel table (`ip route`), with `proto` and `metric` as iproute2 shows them. */
export interface KernelRoute {
  route: Route;
  proto: "kernel" | "static" | "bird";
  metric: number;
}

/** BIRD's kernel protocol `metric` default. */
export const BIRD_KERNEL_METRIC = 32;
const PROTO_ORDER: Record<KernelRoute["proto"], number> = { kernel: 0, static: 1, bird: 2 };
const ALL: Policy = { kind: "all" };

/** The kernel's own routes: installed while their interface has carrier and holds the gateway's network. */
function kernelStatics(l2: L2, dev: string): KernelRoute[] {
  const out: KernelRoute[] = [];
  const resolve = (via: IpAddr | null, name: string | null): IfaceState | undefined => {
    if (via === null) return l2.ifaces.get(dev)?.find((i) => i.name === name && i.oper);
    const iface = connectedIface(l2, dev, via);
    return iface && name !== null && iface.name !== name ? undefined : iface;
  };
  for (const k of l2.configs[dev]?.kernelRoutes ?? []) {
    const hops: EcmpHop[] = [];
    for (const h of k.nexthops ?? [{ via: k.via, dev: k.dev, weight: 1 }]) {
      const iface = resolve(h.via, h.dev);
      if (iface) hops.push({ iface: iface.name, via: h.via, weight: h.weight });
    }
    if (hops.length === 0) continue;
    const route: Route = { prefix: prefixOf(k.net.addr, k.net.len), source: "static", proto: "kernel", ...(k.nexthops ? withHops(hops, MAX_PATHS) : { nexthop: { kind: "iface", iface: hops[0]!.iface, via: hops[0]!.via } }), metric: k.metric, pref: PREFERENCE.static, best: true, ospf: null, bgp: null };
    out.push({ route, proto: "static", metric: k.metric });
  }
  return out;
}

/** BIRD's `bgp_rte_mergable`: equal local-pref, AS-path length, origin and MED, the same kind of session, the same IGP metric. */
function mergeable(a: Route, b: Route): boolean {
  const x = a.bgp!;
  const y = b.bgp!;
  return x.localPref === y.localPref && x.asPath.length === y.asPath.length && x.origin === y.origin && x.med === y.med && x.ebgp === y.ebgp && x.igpMetric === y.igpMetric;
}

/**
 * A device's kernel table from its routes (`best` marks BIRD's choice): its connected routes, the BIRD routes its
 * kernel protocols export (every best route on a device without BIRD's `kernel` setting) and the kernel's own routes,
 * by prefix, then metric. With `merge paths`, a BGP best route carries the next hops of the BGP routes equal to it.
 */
function kernelOf(l2: L2, dev: string, routes: readonly Route[], log?: FilterLog): KernelRoute[] {
  const cfg = l2.configs[dev];
  const out: KernelRoute[] = [];
  const merging = cfg?.kernel !== undefined && (cfg.kernel[4]?.mergePaths !== undefined || cfg.kernel[6]?.mergePaths !== undefined);
  const bgpByPrefix = new Map<string, Route[]>();
  if (merging) {
    for (const r of routes) {
      if (r.source !== "bgp" || r.bgp?.igpMetric == null || r.nexthop.kind !== "iface") continue;
      const key = prefixKey(r.prefix);
      const list = bgpByPrefix.get(key);
      if (list) list.push(r);
      else bgpByPrefix.set(key, [r]);
    }
  }
  for (const r of routes) {
    if (!r.best) continue;
    const af = afOf(r.prefix.addr);
    if (r.source === "direct") {
      out.push({ route: r, proto: "kernel", metric: af === 4 ? 0 : 256 });
      continue;
    }
    const ch = cfg?.kernel === undefined ? { export: ALL } : cfg.kernel[af];
    if (!ch || !runPolicy(ch.export, policyRoute(r, r.bgp ? cloneAttrs(r.bgp) : emptyAttrs()), undefined, log)) continue;
    let route = r;
    const limit = "mergePaths" in ch ? ch.mergePaths : undefined;
    if (limit !== undefined && r.source === "bgp") {
      let hops = hopsOf(r);
      for (const o of bgpByPrefix.get(prefixKey(r.prefix)) ?? []) if (o !== r && mergeable(r, o)) hops = unionHops(hops, hopsOf(o));
      if (hops.length > 1) route = { ...r, ...withHops(hops, limit) };
    }
    out.push({ route, proto: "bird", metric: BIRD_KERNEL_METRIC });
  }
  out.push(...kernelStatics(l2, dev));
  return out.sort((a, b) => comparePrefix(a.route.prefix, b.route.prefix) || a.metric - b.metric);
}

/** The FIB: per prefix the kernel route with the lowest metric (ties: connected, then static, then BIRD). */
export function fibOf(kernel: readonly KernelRoute[]): Fib {
  const chosen = new Map<string, KernelRoute>();
  for (const k of kernel) {
    const key = prefixKey(k.route.prefix);
    const cur = chosen.get(key);
    if (!cur || k.metric < cur.metric || (k.metric === cur.metric && PROTO_ORDER[k.proto] < PROTO_ORDER[cur.proto])) chosen.set(key, k);
  }
  const fib: Fib = new Lpm();
  for (const k of chosen.values()) fib.set(k.route.prefix, k.route);
  return fib;
}

/** Network state derived from a topology and running configs. Not serialisable (holds tries); recompute instead. */
export interface NetState {
  l2: L2;
  /** Per device, same as `l2.ifaces`. */
  ifaceState: Map<string, IfaceState[]>;
  ospfNeighbors: OspfNeighbor[];
  /** OSPF interfaces of every device. */
  ospfIfaces: OspfIfaceState[];
  /** Per device, version and area: the link-state database it holds. */
  ospfLsdb: OspfLsdb[];
  /** Why OSPF neighbours form no adjacency (area type, authentication), as each side's BIRD logs it. */
  ospfProblems: OspfProblem[];
  sessions: SessionState[];
  /** Per device: every route, ordered by prefix then preference; `best` marks the FIB entry. */
  rib: Map<string, Route[]>;
  /** Per device: the kernel table (`ip route`); `fib` holds its winners. */
  kernel: Map<string, KernelRoute[]>;
  /** Per device: the forwarding table, from `kernel`. */
  fib: Map<string, Fib>;
  /** BGP did not converge within the round cap. */
  oscillating: boolean;
  /** M6: RPKI-to-router sessions of every device. */
  rpki: RpkiSessionState[];
  /** M6: per device with ROA tables, their contents. */
  roa: Map<string, RoaDb>;
  /** M6: per device, BGP routes its import policies rejected. */
  filtered: Map<string, Route[]>;
  /** Per device, the `print` output and runtime errors of its program filters over the converged routes. */
  filterLog: Map<string, FilterLog>;
}

/** Inputs that carry over from earlier computations. */
export interface NetMemory {
  /** ROAs routers still hold from caches they synchronised with before. */
  rpkiCarry?: readonly RpkiCarry[];
  /** What route limits did to BGP sessions before: which stay down, and their flap counts. */
  bgpLimits?: readonly BgpLimitMemory[];
}

/**
 * Routing in phases: interfaces, OSPF, BGP, then RPKI. RPKI caches are reached over the full FIBs, so BGP first runs
 * with the ROAs routers still hold from earlier syncs, and runs again with the caches' ROAs. A cache not reached yet
 * is retried, as BIRD's retry timer does, after each routing pass that brought new ROAs: one reachable only over a
 * route that validation accepts once another cache's ROAs arrive still comes up. An established cache stays up even
 * if validation then withdraws the route to it, as the router keeps the ROAs until they expire.
 */
export function computeNet(topology: Topology, configs: Configs, memory: NetMemory = {}): NetState {
  const l2 = computeL2(topology, configs);
  const ospf = computeOspf(l2);
  const igpRoutes = new Map<string, Route[]>();
  const igpFibs = new Map<string, Fib>();
  /** BGP's TCP sessions reach their neighbours through the kernel, which holds what BIRD exported to it. */
  const igpKernel = new Map<string, Fib>();
  for (const dev of l2.ifaces.keys()) {
    const routes = selectRoutes([...connectedRoutes(l2, dev), ...staticRoutes(l2, dev), ...(ospf.routes.get(dev) ?? [])]);
    igpRoutes.set(dev, routes);
    igpFibs.set(dev, buildFib(routes));
    igpKernel.set(dev, fibOf(kernelOf(l2, dev, routes)));
  }
  const tables = (bgp: BgpResult) => {
    const rib = new Map<string, Route[]>();
    const kernel = new Map<string, KernelRoute[]>();
    const fib = new Map<string, Fib>();
    const filterLog = new Map(bgp.filterLog);
    for (const dev of l2.ifaces.keys()) {
      const routes = selectRoutes([...igpRoutes.get(dev)!, ...(bgp.routes.get(dev) ?? [])]);
      const log = newFilterLog();
      const k = kernelOf(l2, dev, routes, log);
      rib.set(dev, routes);
      kernel.set(dev, k);
      fib.set(dev, fibOf(k));
      if (log.prints.length === 0 && log.errors.length === 0) continue;
      const b = filterLog.get(dev);
      filterLog.set(dev, b ? { prints: [...b.prints, ...log.prints].slice(0, FILTER_LOG_CAP), errors: [...b.errors, ...log.errors].slice(0, FILTER_LOG_CAP) } : log);
    }
    return { rib, kernel, fib, filterLog };
  };
  const carried = memory.rpkiCarry?.length ? computeRpki(l2, new Map(), memory.rpkiCarry).dbs : undefined;
  let bgp = computeBgp(l2, igpFibs, igpRoutes, carried, memory.bgpLimits, undefined, igpKernel);
  let t = tables(bgp);
  let rpki = computeRpki(l2, t.fib, memory.rpkiCarry);
  if (carried || [...rpki.dbs.values()].some((db) => [...db.values()].some((t) => t.roas.length > 0))) {
    // Each pass that connects another cache brings its ROAs; there are only so many caches, so this ends.
    for (;;) {
      bgp = computeBgp(l2, igpFibs, igpRoutes, rpki.dbs, memory.bgpLimits, undefined, igpKernel);
      t = tables(bgp);
      const up = new Map(rpki.sessions.filter((s) => s.server !== null).map((s) => [`${s.dev}\0${s.name}`, s.server!]));
      const next = computeRpki(l2, t.fib, memory.rpkiCarry, up);
      const more = next.sessions.filter((s) => s.server !== null).length > up.size;
      rpki = next;
      if (!more) break;
    }
  }
  return { l2, ifaceState: l2.ifaces, ospfNeighbors: ospf.neighbors, ospfIfaces: ospf.ifaces, ospfLsdb: ospf.lsdb, ospfProblems: ospf.problems, sessions: bgp.sessions, rib: t.rib, kernel: t.kernel, fib: t.fib, oscillating: bgp.oscillating, rpki: rpki.sessions, roa: rpki.dbs, filtered: bgp.filtered, filterLog: t.filterLog };
}
