import type { Action, AsPathPattern, LargeCommunity, Match, Policy } from "./config.ts";
import { prefixRangeMatches, type Prefix } from "./ip.ts";
import type { BgpAttrs, RouteSource } from "./route.ts";
import { roaState, type RoaDb } from "./rpki.ts";

/** A route as seen by a policy. `attrs` is updated in place by actions. */
export interface PolicyRoute {
  prefix: Prefix;
  source: RouteSource;
  attrs: BgpAttrs;
}

/** Whole-path match: `asn` one AS, `one` any single AS, `any` any run (possibly empty). */
export function matchAsPath(pattern: AsPathPattern, path: readonly number[]): boolean {
  const go = (pi: number, ai: number): boolean => {
    if (pi === pattern.length) return ai === path.length;
    const t = pattern[pi]!;
    if (t.kind === "any") {
      for (let k = ai; k <= path.length; k++) if (go(pi + 1, k)) return true;
      return false;
    }
    if (ai === path.length) return false;
    return (t.kind === "one" || path[ai] === t.asn) && go(pi + 1, ai + 1);
  };
  return go(0, 0);
}

function matches(m: Match, r: PolicyRoute, roa: RoaDb | undefined): boolean {
  switch (m.kind) {
    case "prefix":
      return m.set.some((range) => prefixRangeMatches(range, r.prefix)) !== m.negate;
    case "asPath":
      return matchAsPath(m.pattern, r.attrs.asPath) !== m.negate;
    case "community":
      return m.values.some(([a, b]) => r.attrs.communities.some(([x, y]) => x === a && y === b)) !== m.negate;
    case "largeCommunity":
      return m.values.some((p) => r.attrs.largeCommunities.some((c) => p.every((v, i) => v === null || v === c[i]))) !== m.negate;
    case "source":
      return r.source === m.source;
    case "roa":
      return m.states.includes(roaState(roa, m.tables, r.prefix, m.origin ?? r.attrs.asPath.at(-1) ?? m.emptyOrigin ?? 0)) !== m.negate;
  }
}

const sameLarge = (a: LargeCommunity, b: LargeCommunity): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

function apply(a: Action, attrs: BgpAttrs): void {
  switch (a.kind) {
    case "localPref":
      attrs.localPref = a.value;
      return;
    case "med":
      attrs.med = a.value;
      return;
    case "prepend":
      attrs.asPath = [...new Array<number>(a.count).fill(a.asn), ...attrs.asPath];
      return;
    case "communityAdd":
      if (!attrs.communities.some(([x, y]) => x === a.value[0] && y === a.value[1])) attrs.communities = [...attrs.communities, [a.value[0], a.value[1]]];
      return;
    case "communityDelete":
      attrs.communities = attrs.communities.filter(([x, y]) => x !== a.value[0] || y !== a.value[1]);
      return;
    case "largeCommunityAdd":
      if (!attrs.largeCommunities.some((c) => sameLarge(c, a.value))) attrs.largeCommunities = [...attrs.largeCommunities, [...a.value]];
      return;
    case "largeCommunityDelete":
      attrs.largeCommunities = attrs.largeCommunities.filter((c) => !sameLarge(c, a.value));
      return;
  }
}

/**
 * Runs a policy; returns whether the route is accepted. Actions of matching rules modify `r.attrs`. `roa`: the device's
 * ROA tables, for `roa` matches.
 */
export function runPolicy(policy: Policy, r: PolicyRoute, roa?: RoaDb): boolean {
  if (policy.kind !== "rules") return policy.kind === "all";
  for (const rule of policy.rules) {
    let hit = true;
    for (const m of rule.match) {
      // BIRD's roa_check(table) on a route without an AS path, or against a table that is not a ROA table, is a
      // runtime error: the filter rejects the route.
      if (m.kind === "roa" && (m.badTable || (m.needsPath && r.source !== "bgp"))) return false;
      if (!matches(m, r, roa)) {
        hit = false;
        break;
      }
    }
    if (!hit) continue;
    for (const a of rule.actions) apply(a, r.attrs);
    if (rule.terminal) return rule.terminal === "accept";
  }
  return policy.default === "accept";
}
