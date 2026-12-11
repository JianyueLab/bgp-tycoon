import { formatIp, type RunningConfig } from "@bgp-tycoon/net";
import type { NetView } from "./netview.ts";

/** How many limit trips of one session are written out: the log keeps only its last 200 lines anyway. */
const MAX_TRIPS_LOGGED = 100;

/**
 * The `/var/log/bird.log` lines of the network's current state, in BIRD 2.15's words: route limits hit (nest/proto.c
 * `channel_notify_limit`, proto/bgp/bgp.c `bgp_shutdown`), OSPF hellos dropped (proto/ospf/hello.c) and filter
 * runtime errors (filter/filter.c).
 * - `state`: lines for limits that warn or block, and filter runtime errors; the game appends those that were not
 *   there at the previous computation.
 * - `events`: lines for each time a limit took a session down since the previous computation (a restart limit
 *   overnight: once per cycle); the game appends them all.
 * - `prints`: the `print`/`printn` entries of the device's filters over the current routes, as `<INFO>` lines; the
 *   game writes them after a reconfiguration (at most 100).
 */
export function birdEvents(cfg: RunningConfig | null, net: NetView): { state: string[]; events: string[]; prints: string[] } {
  const state: string[] = [];
  const events: string[] = [];
  const views = new Map(net.sessions().map((v) => [v.name, v]));
  for (const s of cfg?.bgp?.sessions ?? []) {
    const v = views.get(s.name);
    if (!v) continue;
    for (const f of s.families) {
      const r = v.routes.find((x) => x.af === f.af);
      for (const dir of ["receive", "import", "export"] as const) {
        const lim = f.limits?.[dir];
        if (!lim) continue;
        const hit = `<WARN> Protocol ${s.name} hits route ${dir} limit (${lim.max}), action: ${lim.action}`;
        if (r?.limitHit?.includes(dir)) state.push(hit);
        if (v.limit?.dir !== dir) continue;
        const trip = dir === "export" ? [hit] : [hit, `<WARN> ${s.name}: Route limit exceeded, shutting down`];
        for (let i = 0; i < Math.min(v.limit.fresh, MAX_TRIPS_LOGGED); i++) events.push(...trip);
      }
    }
  }
  // BGP errors (proto/bgp/bgp.c bgp_log_error), while they hold: a stalled UPDATE's hold timer.
  for (const v of views.values()) if (v.holdTimer) state.push(`<RMT> ${v.name}: ${v.info}`);
  // OSPF packets dropped (proto/ospf/hello.c, packet.c): rate-limited too, one line while it holds.
  for (const p of net.ospfProblems?.() ?? []) {
    const name = cfg?.ospf.find((o) => o.version === p.version)?.name ?? `ospf${p.version === 2 ? 1 : 2}`;
    // packet.c LOG_PKT_AUTH for authentication, hello.c LOG_PKT for the area type.
    if (p.kind === "auth") state.push(`<AUTH> ${name}: Authentication failed for nbr ${formatIp(p.nbr)} on ${p.iface} - ${p.desc} (${p.val})`);
    else state.push(`<RMT> ${name}: Bad HELLO packet from nbr ${formatIp(p.nbr)} on ${p.iface} - area type mismatch (${p.opts})`);
  }
  // Filter runtime errors (filter/filter.c): BIRD rate-limits the message, so one line while it holds.
  for (const e of net.filterLog?.().errors ?? []) state.push(`<ERR> ${e}`);
  return { state: [...new Set(state)], events, prints: (net.filterLog?.().prints ?? []).map((p) => `<INFO> ${p}`) };
}
