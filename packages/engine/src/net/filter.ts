import { containsPrefix, type CompiledConfig, type FilterContext, type FilterRef, type RoaResult, type RouteAttrs } from "@bgp-tycoon/core";
import type { Roa } from "./types.ts";

/** Default filter step cap per route evaluation. */
export const MAX_STEPS = 10_000;

/** What a protocol on one router needs to run its filters. */
export interface RouterCtx { id: number; routerId: number; config: CompiledConfig | null; logs: string[]; roas: readonly Roa[]; maxSteps: number }

/** RFC 6811 origin validation against the game's ROAs of the table's family. */
function roaCheck(rc: RouterCtx, table: string, net: RouteAttrs["net"], asn: number): RoaResult {
  const af = rc.config?.roaTables.find((t) => t.name === table)?.af ?? net.af;
  let covered = false;
  for (const r of rc.roas) {
    if (r.prefix.af !== af || !containsPrefix(r.prefix, net)) continue;
    covered = true;
    if (r.asn === asn && asn !== 0 && net.len <= r.maxLen) return "valid";
  }
  return covered ? "invalid" : "unknown";
}

/**
 * Runs a channel filter; `null` when the route is rejected. `print` output and runtime errors (logged as BIRD
 * does) go to `log`, the router's log unless the caller collects them.
 */
export function runFilter(rc: RouterCtx, proto: string, ref: FilterRef, route: RouteAttrs, log: string[] = rc.logs): RouteAttrs | null {
  if (ref.kind === "all") return route;
  if (ref.kind === "none") return null;
  const ctx: FilterContext = {
    protoName: proto,
    roaCheck: (table, net, asn) => roaCheck(rc, table, net, asn),
    log: (m) => log.push(m),
    maxSteps: rc.maxSteps,
  };
  const res = ref.filter.run(route, ctx);
  if (res.error !== undefined) log.push(`${proto}: filter ${ref.filter.name}: ${res.error}`);
  return res.action === "accept" ? res.route : null;
}
