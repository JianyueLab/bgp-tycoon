import { parsePrefix, roaCheck, type Af, type Policy, type Roa, type Rule } from "@bgp-tycoon/net";
import { withBlackholing } from "../ddos/blackhole.ts";
import type { World } from "../state.ts";
import { asSetOrigins, type RegistryState } from "./registry.ts";

/**
 * The ROAs the upstreams' RPKI caches publish (the same set everywhere): the registry's as of the last morning, so a
 * ROA created today counts from tomorrow. Empty before the first publication.
 */
export function publishedRoas(world: World): readonly Roa[] {
  return world.ai.find((d) => d.config.rtrServer)?.config.rtrServer?.roas ?? [];
}

/**
 * Import policy an upstream or route server builds from the player's IRR data for one family:
 * accept exactly the route objects whose origin is in the player's as-set, each only from that origin,
 * and drop the ones the published ROAs make RPKI-invalid. Anything else is rejected.
 */
export function irrImportPolicy(reg: RegistryState, af: Af, roas: readonly Roa[]): Policy {
  const origins = new Set(asSetOrigins(reg));
  const rules: Rule[] = [];
  for (const r of reg.routes) {
    const p = parsePrefix(r.prefix)!;
    if ((typeof p.addr === "number" ? 4 : 6) !== af || !origins.has(r.origin) || roaCheck(roas, p, r.origin) === "invalid") continue;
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
  const roas = publishedRoas(world);
  const policy = { 4: irrImportPolicy(reg, 4, roas), 6: irrImportPolicy(reg, 6, roas) };
  for (const d of world.ai) {
    if ((d.role !== "upstream" && d.role !== "routeserver" && d.role !== "member") || !d.config.bgp) continue;
    for (const s of d.config.bgp.sessions) {
      if (s.peerAs !== reg.asn) continue;
      for (const f of s.families) f.import = d.role === "upstream" ? withBlackholing(policy[f.af], reg, f.af) : policy[f.af];
    }
  }
}
