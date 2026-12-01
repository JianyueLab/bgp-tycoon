import type { CompiledConfig, World } from "@bgp-tycoon/core";
import { computeBgp } from "./bgp.ts";
import { connectedOf, localRoutes } from "./connected.ts";
import { buildFib, tablesOf } from "./fib.ts";
import { MAX_STEPS, type RouterCtx } from "./filter.ts";
import { buildIgp } from "./igp.ts";
import { Topology } from "./l2.ts";
import { computeOspf } from "./ospf.ts";
import { computeSessions } from "./sessions.ts";
import type { NetOptions, NetState, RouterNet, SessionState } from "./types.ts";

/** Log lines kept per router; the rest is summarised in one line. */
export const MAX_LOGS = 200;

/**
 * Converged network state of a world: `configs` is indexed by router id, `null` for a router without a valid
 * config (it only knows its connected networks). Pipeline: L2 → connected/direct/static → OSPF → IGP →
 * BGP sessions → BGP → tables and FIB.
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
  const bgp = computeBgp(topo, rcs, igps, nonBgp, sessions.links);
  const states: SessionState[] = sessions.states.map((s, i) => {
    const c = bgp.counts.get(i);
    return c ? { ...s, routesImported: c.imported, routesExported: c.exported } : s;
  });
  // `import limit` (BIRD proto/bgp/bgp.c `bgp_shutdown`): the limited end shuts down; its peer gets a Cease notification.
  for (const [state, li] of bgp.limited) {
    const link = sessions.links[li]!;
    const peer = link.a.state === state ? (link.b.kind === "router" ? link.b.state : null) : link.a.state;
    states[state] = { ...states[state]!, state: "Idle", info: "Automatic shutdown: Route limit exceeded", families: [] };
    if (peer !== null) states[peer] = { ...states[peer]!, state: "Active", info: "Received: Maximum number of prefixes reached", families: [] };
  }
  const routers: RouterNet[] = rcs.map((rc) => ({
    router: rc.id,
    routerId: rc.routerId,
    tables: tablesOf(bgp.rows[rc.id]!),
    fib: buildFib(conn[rc.id]!, bgp.rows[rc.id]!),
    ospf: ospf.neighbors[rc.id]!,
    logs: rc.logs.length > MAX_LOGS ? [...rc.logs.slice(0, MAX_LOGS), `… ${rc.logs.length - MAX_LOGS} more`] : rc.logs,
  }));
  return { routers, sessions: states, oscillating: bgp.oscillating, computeMs: performance.now() - t0, topo };
}
