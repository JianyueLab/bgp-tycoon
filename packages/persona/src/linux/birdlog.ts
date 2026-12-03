import type { Match, Policy, RunningConfig } from "@bgp-tycoon/net";
import type { NetView } from "./netview.ts";

/** `roa_check` matches of a policy that fail at runtime against a routing table, with their lines. */
const badRoaLines = (p: Policy): number[] =>
  p.kind !== "rules" ? [] : p.rules.flatMap((r) => r.match.filter((m): m is Match & { kind: "roa" } => m.kind === "roa" && m.badTable === true).map((m) => m.line ?? 0));

/** How many limit trips of one session are written out: the log keeps only its last 200 lines anyway. */
const MAX_TRIPS_LOGGED = 100;

/**
 * The `/var/log/bird.log` lines of the network's current state, in BIRD 2.15's words: route limits hit (nest/proto.c
 * `channel_notify_limit`, proto/bgp/bgp.c `bgp_shutdown`) and filter runtime errors (filter/filter.c).
 * - `state`: lines for limits that warn or block, and runtime errors; the game appends those that were not there at
 *   the previous computation.
 * - `events`: lines for each time a limit took a session down since the previous computation (a restart limit
 *   overnight: once per cycle); the game appends them all.
 */
export function birdEvents(cfg: RunningConfig | null, net: NetView): { state: string[]; events: string[] } {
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
      // Each route reaching the check is an error; BIRD rate-limits the message.
      if ((r?.filtered ?? 0) > 0) for (const line of badRoaLines(f.import)) state.push(`<ERR> filters, line ${line}: Table type must be either ROA4 or ROA6`);
      if (v.state === "Established") for (const line of badRoaLines(f.export)) state.push(`<ERR> filters, line ${line}: Table type must be either ROA4 or ROA6`);
    }
  }
  return { state: [...new Set(state)], events };
}
