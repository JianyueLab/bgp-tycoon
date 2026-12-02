import { comparePrefix, formatPrefix, prefixEquals, prefixOf, type Af, type IpAddr, type OspfIface, type Prefix, type Protocol, type RouteAttrs } from "@bgp-tycoon/core";
import { baseRoute, matchAny } from "./connected.ts";
import { runFilter, type RouterCtx } from "./filter.ts";
import type { Topology } from "./l2.ts";
import type { OspfNeighbor } from "./types.ts";

type OspfProto = Extract<Protocol, { kind: "ospf" }>;

/** One OSPF protocol on one router. */
interface Instance { idx: number; router: number; routerId: number; proto: OspfProto; af: Af; areas: number[] }
/** Directed adjacency: from `from` out of `iface` to the neighbour whose interface address is `nh`. */
interface Edge { to: number; cost: number; iface: string; nh: IpAddr; neighborId: number }
interface Stub { node: number; prefix: Prefix; cost: number; iface: string }
interface Area { edges: Map<number, Edge[]>; stubs: Stub[]; externals: { node: number; prefix: Prefix }[] }
/** SPF label: distance and the first hop on the path (null for the root). */
interface Label { d: number; fh: Edge | null }

export interface OspfResult { routes: RouteAttrs[][]; neighbors: OspfNeighbor[][] }

/** First clause matching an interface: areas in order, clauses in order. */
function clauseFor(p: OspfProto, iface: string): { area: number; c: OspfIface } | null {
  for (const a of p.areas) for (const c of a.interfaces) if (matchAny(c.patterns, iface)) return { area: a.id, c };
  return null;
}

/** Does label `a` beat `b`: lower distance, then the root itself, then the lower first-hop router id (decision 5, no ECMP). */
function better(a: Label, b: Label): boolean {
  if (a.d !== b.d) return a.d < b.d;
  if ((a.fh === null) !== (b.fh === null)) return a.fh === null;
  return a.fh !== null && b.fh !== null && a.fh.neighborId < b.fh.neighborId;
}

/** `net`: both interface prefixes for OSPFv2 (they must be equal), null for v3, which runs on link-locals. */
function mismatch(a: { area: number; c: OspfIface }, b: { area: number; c: OspfIface }, net: [Prefix, Prefix] | null): string {
  if (a.area !== b.area) return "area mismatch";
  if (net && !prefixEquals(net[0], net[1])) return "network mismatch";
  if (a.c.type !== b.c.type) return "network type mismatch";
  if (a.c.hello !== b.c.hello) return "hello interval mismatch";
  if (a.c.dead !== b.c.dead) return "dead interval mismatch";
  return "";
}

/**
 * OSPF v2 and v3 (decision 5): adjacencies over up interfaces matched by a non-stub clause on both ends with
 * equal area, type, hello and dead; one LSDB per (version, area) of router links and stub networks; SPF from
 * every instance. Direct and static routes accepted by an instance's export filter become external routes,
 * which lose to intra-area routes. Routes pass the channel import filter.
 */
export function computeOspf(topo: Topology, rcs: readonly RouterCtx[], local: readonly RouteAttrs[][]): OspfResult {
  const instances: Instance[] = [];
  const byRouter: Instance[][] = rcs.map(() => []);
  for (const rc of rcs) {
    for (const p of rc.config?.protocols ?? []) {
      if (p.kind !== "ospf") continue;
      const inst: Instance = { idx: instances.length, router: rc.id, routerId: rc.routerId, proto: p, af: p.version === 2 ? 4 : 6, areas: [] };
      instances.push(inst);
      byRouter[rc.id]!.push(inst);
    }
  }
  const areas = new Map<string, Area>();
  const area = (inst: Instance, id: number): Area => {
    const key = `${inst.proto.version}:${id}`;
    let a = areas.get(key);
    if (!a) {
      a = { edges: new Map(), stubs: [], externals: [] };
      areas.set(key, a);
    }
    if (!inst.areas.includes(id)) inst.areas.push(id);
    return a;
  };
  const neighbors: OspfNeighbor[][] = rcs.map(() => []);

  for (const inst of instances) {
    const v = inst.proto.version;
    for (const i of topo.upIfaces(inst.router)) {
      const m = clauseFor(inst.proto, i.name);
      if (!m) continue;
      const a = area(inst, m.area);
      const addr = v === 2 ? i.v4 : i.v6;
      if (addr) a.stubs.push({ node: inst.idx, prefix: prefixOf(addr.addr, addr.len), cost: m.c.cost, iface: i.name });
      if (m.c.stub) continue;
      for (const n of topo.neighbors(inst.router, i.name)) {
        const peer = byRouter[n.router]!.find((q) => q.proto.version === v && clauseFor(q.proto, n.iface) !== null);
        if (!peer) continue;
        const pm = clauseFor(peer.proto, n.iface)!;
        const pi = topo.iface(n.router, n.iface)!;
        // A stub (passive) interface sends no hellos; v2 needs IPv4 on both ends, v3 link-locals.
        const nh = v === 2 ? pi.v4?.addr : pi.ll6;
        if (pm.c.stub || !nh || !(v === 2 ? i.v4 : i.ll6)) continue;
        const reason = mismatch(m, pm, v === 2 ? [prefixOf(i.v4!.addr, i.v4!.len), prefixOf(pi.v4!.addr, pi.v4!.len)] : null);
        neighbors[inst.router]!.push({ router: inst.router, proto: inst.proto.name, version: v, area: m.area, cost: m.c.cost, iface: i.name, neighborRouter: n.router, neighborId: peer.routerId, state: reason ? "Down" : "Full", reason });
        if (reason) continue;
        let list = a.edges.get(inst.idx);
        if (!list) a.edges.set(inst.idx, (list = []));
        list.push({ to: peer.idx, cost: m.c.cost, iface: i.name, nh, neighborId: peer.routerId });
      }
    }
    const rc = rcs[inst.router]!;
    if (inst.areas.length > 1) rc.logs.push(`${inst.proto.name}: router is in ${inst.areas.length} areas; inter-area routes are not supported, each area is computed separately`);
    for (const r of local[inst.router]!) {
      if (r.net.af !== inst.af || r.source === "bgp") continue;
      if (!runFilter(rc, inst.proto.name, inst.proto.channel.export, r)) continue;
      for (const id of inst.areas) area(inst, id).externals.push({ node: inst.idx, prefix: r.net });
    }
  }

  const routes: RouteAttrs[][] = rcs.map(() => []);
  for (const inst of instances) {
    const best = new Map<string, { prefix: Prefix; label: Label; iface: string | null; external: boolean }>();
    for (const id of inst.areas) {
      const a = areas.get(`${inst.proto.version}:${id}`)!;
      const dist = spf(a, inst.idx);
      const offer = (prefix: Prefix, label: Label, iface: string | null, external: boolean) => {
        const key = formatPrefix(prefix);
        const cur = best.get(key);
        if (!cur || (cur.external && !external) || (cur.external === external && better(label, cur.label))) best.set(key, { prefix, label, iface, external });
      };
      for (const s of a.stubs) {
        const l = dist.get(s.node);
        if (l) offer(s.prefix, { d: l.d + s.cost, fh: l.fh }, l.fh?.iface ?? s.iface, false);
      }
      for (const e of a.externals) {
        const l = dist.get(e.node);
        if (l && l.fh) offer(e.prefix, l, l.fh.iface, true);
      }
    }
    const rc = rcs[inst.router]!;
    const sorted = [...best.values()].sort((x, y) => comparePrefix(x.prefix, y.prefix));
    for (const b of sorted) {
      const route: RouteAttrs = { ...baseRoute(b.prefix, "ospf", inst.proto.name), nextHop: b.label.fh?.nh ?? null, iface: b.iface, igpMetric: b.label.d };
      const r = runFilter(rc, inst.proto.name, inst.proto.channel.import, route);
      if (r) routes[inst.router]!.push(r);
    }
  }
  return { routes, neighbors };
}

/** Dijkstra from `root` over one area; ties broken by `better`. */
function spf(a: Area, root: number): Map<number, Label> {
  const done = new Map<number, Label>();
  const open = new Map<number, Label>([[root, { d: 0, fh: null }]]);
  while (open.size > 0) {
    let pick = -1;
    let label: Label | null = null;
    for (const [n, l] of open) if (label === null || better(l, label) || (!better(label, l) && n < pick)) [pick, label] = [n, l];
    open.delete(pick);
    done.set(pick, label!);
    for (const e of a.edges.get(pick) ?? []) {
      if (done.has(e.to)) continue;
      const cand: Label = { d: label!.d + e.cost, fh: label!.fh ?? e };
      const cur = open.get(e.to);
      if (!cur || better(cand, cur)) open.set(e.to, cand);
    }
  }
  return done;
}
