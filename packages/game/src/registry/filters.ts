import { parsePrefix, type Af, type Policy, type Rule } from "@bgp-tycoon/net";
import { withBlackholing } from "../ddos/blackhole.ts";
import type { World } from "../state.ts";
import { asSetOrigins, rov, type RegistryState } from "./registry.ts";

/**
 * Import policy an upstream or route server builds from the player's IRR data for one family:
 * accept exactly the route objects whose origin is in the player's as-set, each only from that origin,
 * and drop the RPKI-invalid ones. Anything else is rejected.
 */
export function irrImportPolicy(reg: RegistryState, af: Af): Policy {
  const origins = new Set(asSetOrigins(reg));
  const rules: Rule[] = [];
  for (const r of reg.routes) {
    const p = parsePrefix(r.prefix)!;
    if ((typeof p.addr === "number" ? 4 : 6) !== af || !origins.has(r.origin) || rov(reg, r.prefix, r.origin) === "invalid") continue;
    rules.push({
      match: [
        { kind: "prefix", set: [{ prefix: p, ge: p.len, le: p.len }], negate: false },
        { kind: "asPath", pattern: [{ kind: "any" }, { kind: "asn", asn: r.origin }], negate: false },
      ],
      actions: [],
      terminal: "accept",
    });
  }
  return { kind: "rules", rules, default: "reject" };
}

/**
 * Rewrites the import filters of every upstream, route-server and IX member session facing the player; upstreams
 * also accept the player's blackhole requests (RFC 7999).
 */
export function regenerateFilters(world: World, reg: RegistryState): void {
  const policy = { 4: irrImportPolicy(reg, 4), 6: irrImportPolicy(reg, 6) };
  for (const d of world.ai) {
    if ((d.role !== "upstream" && d.role !== "routeserver" && d.role !== "member") || !d.config.bgp) continue;
    for (const s of d.config.bgp.sessions) {
      if (s.peerAs !== reg.asn) continue;
      for (const f of s.families) f.import = d.role === "upstream" ? withBlackholing(policy[f.af], reg, f.af) : policy[f.af];
    }
  }
}
