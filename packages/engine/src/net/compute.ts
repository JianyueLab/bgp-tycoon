import { formatPrefix, type CompiledConfig, type RouteAttrs, type World } from "@bgp-tycoon/core";
import { connectedOf, localRoutes } from "./connected.ts";
import { bestNonBgp, buildFib, tablesOf, type TableRow } from "./fib.ts";
import { MAX_STEPS, type RouterCtx } from "./filter.ts";
import { buildIgp } from "./igp.ts";
import { Topology } from "./l2.ts";
import { computeOspf } from "./ospf.ts";
import { computeSessions } from "./sessions.ts";
import type { NetOptions, NetState, RouterNet } from "./types.ts";

/** Groups non-BGP routes by prefix, in route order. */
function rowsOf(routes: readonly RouteAttrs[]): TableRow[] {
  const rows = new Map<string, TableRow>();
  for (const r of routes) {
    const key = formatPrefix(r.net);
    let row = rows.get(key);
    if (!row) rows.set(key, (row = { prefix: r.net, routes: [], best: null }));
    row.routes.push({ route: r, from: null });
  }
  for (const row of rows.values()) row.best = bestNonBgp(row.routes.map((x) => x.route));
  return [...rows.values()];
}

/**
 * Converged network state of a world: `configs` is indexed by router id, `null` for a router without a valid
 * config (it only knows its connected networks). Pipeline: L2 → connected/direct/static → OSPF → tables → FIB.
 */
export function computeNetwork(world: World, configs: readonly (CompiledConfig | null)[], opts: NetOptions = {}): NetState {
  const t0 = performance.now();
  const topo = new Topology(world, opts.ixDown ?? []);
  const rcs: RouterCtx[] = world.routers.map((r) => {
    const config = configs[r.id] ?? null;
    return { id: r.id, routerId: config?.routerId || (r.loopback4.v as number), config, logs: [], roas: opts.roas ?? [], maxSteps: opts.maxSteps ?? MAX_STEPS };
  });
  for (const rc of rcs) {
    for (const p of rc.config?.protocols ?? []) {
      const channels = p.kind === "direct" || p.kind === "bgp" ? p.channels : p.kind === "static" || p.kind === "ospf" ? [p.channel] : [];
      for (const ch of channels) {
        if (ch.table !== null && ch.table !== "master4" && ch.table !== "master6") rc.logs.push(`${p.name}: table ${ch.table}: only master tables are supported, using master${ch.af}`);
      }
    }
  }
  const conn = world.routers.map((r) => connectedOf(topo, r.id));
  const local = rcs.map((rc) => localRoutes(rc, conn[rc.id]!));
  const ospf = computeOspf(topo, rcs, local);
  const nonBgp = rcs.map((rc) => [...local[rc.id]!, ...ospf.routes[rc.id]!]);
  const igps = rcs.map((rc) => buildIgp(rc.id, conn[rc.id]!, nonBgp[rc.id]!));
  const sessions = computeSessions(topo, rcs, igps);
  const rows = rcs.map((rc) => rowsOf(nonBgp[rc.id]!));
  const routers: RouterNet[] = rcs.map((rc) => ({
    router: rc.id,
    routerId: rc.routerId,
    tables: tablesOf(rows[rc.id]!),
    fib: buildFib(conn[rc.id]!, rows[rc.id]!),
    ospf: ospf.neighbors[rc.id]!,
    logs: rc.logs,
  }));
  return { routers, sessions: sessions.states, oscillating: [], computeMs: performance.now() - t0, topo };
}
