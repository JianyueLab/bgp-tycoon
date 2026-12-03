import type { LimitDir, Match, Policy, RunningConfig } from "@bgp-tycoon/net";
import type { NetView } from "./netview.ts";

/** `roa_check` matches of a policy that fail at runtime against a routing table, with their lines. */
const badRoaLines = (p: Policy): number[] =>
  p.kind !== "rules" ? [] : p.rules.flatMap((r) => r.match.filter((m): m is Match & { kind: "roa" } => m.kind === "roa" && m.badTable === true).map((m) => m.line ?? 0));

/**
 * The `/var/log/bird.log` lines the network's current state makes BIRD write, in BIRD 2.15's words: route limits hit
 * (nest/proto.c `channel_notify_limit`, proto/bgp/bgp.c `bgp_shutdown`) and filter runtime errors (filter/filter.c).
 * The game appends the lines that were not there at the previous computation.
 */
export function birdEvents(cfg: RunningConfig | null, net: NetView): string[] {
  const out: string[] = [];
  const views = new Map(net.sessions().map((v) => [v.name, v]));
  for (const s of cfg?.bgp?.sessions ?? []) {
    const v = views.get(s.name);
    if (!v) continue;
    for (const f of s.families) {
      const r = v.routes.find((x) => x.af === f.af);
      const hits: LimitDir[] = [...(r?.limitHit ?? []), ...(v.limit ? [v.limit.dir] : [])];
      for (const dir of ["receive", "import", "export"] as const) {
        const lim = f.limits?.[dir];
        if (!lim || !hits.includes(dir)) continue;
        out.push(`<WARN> Protocol ${s.name} hits route ${dir} limit (${lim.max}), action: ${lim.action}`);
        if (v.limit?.dir === dir && dir !== "export") out.push(`<WARN> ${s.name}: Route limit exceeded, shutting down`);
      }
      // Each route reaching the check is an error; BIRD rate-limits the message.
      if ((r?.filtered ?? 0) > 0) for (const line of badRoaLines(f.import)) out.push(`<ERR> filters, line ${line}: Table type must be either ROA4 or ROA6`);
      if (v.state === "Established") for (const line of badRoaLines(f.export)) out.push(`<ERR> filters, line ${line}: Table type must be either ROA4 or ROA6`);
    }
  }
  return [...new Set(out)];
}
