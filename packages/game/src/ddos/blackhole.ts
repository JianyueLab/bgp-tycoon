/**
 * RFC 7999 blackholing at the AI upstreams (M6 Task 5). An upstream accepts a host route (/32, /128) inside the
 * player's registered space when it carries the well-known BLACKHOLE community 65535:666, tags it
 * NO_EXPORT and discards traffic for it in its own network, so a flood never reaches the player's port.
 */
import { formatPrefix, parsePrefix, prefixKey, type Af, type NetState, type Policy, type Prefix, type RunningConfig, type Rule } from "@bgp-tycoon/net";
import { asSetOrigins, type RegistryState } from "../registry/registry.ts";
import type { GameState } from "../state.ts";

/** RFC 7999 BLACKHOLE. */
export const BLACKHOLE: [number, number] = [65535, 666];
/** RFC 1997 NO_EXPORT, which an upstream adds to an accepted blackhole route. */
export const NO_EXPORT: [number, number] = [65535, 65281];

/**
 * The rule an upstream puts in front of its IRR-built import filter: a host route inside a route object whose origin
 * is in the player's as-set, when tagged BLACKHOLE. Shorter prefixes with the community fall through to the normal
 * filter: no upstream discards a whole customer network on a community.
 */
export function blackholeRule(reg: RegistryState, af: Af): Rule | null {
  const origins = new Set(asSetOrigins(reg));
  const max = af === 4 ? 32 : 128;
  const set = reg.routes.flatMap((r) => {
    const p = parsePrefix(r.prefix)!;
    return (typeof p.addr === "number" ? 4 : 6) === af && origins.has(r.origin) ? [{ prefix: p, ge: max, le: max }] : [];
  });
  if (set.length === 0) return null;
  return {
    match: [
      { kind: "community", values: [BLACKHOLE], negate: false },
      { kind: "prefix", set, negate: false },
    ],
    actions: [{ kind: "communityAdd", value: NO_EXPORT }],
    terminal: "accept",
  };
}

/** An upstream's import filter for the player: blackhole routes first, then the IRR-built policy. */
export function withBlackholing(policy: Policy, reg: RegistryState, af: Af): Policy {
  const rule = blackholeRule(reg, af);
  if (!rule || policy.kind !== "rules") return policy;
  return { ...policy, rules: [rule, ...policy.rules] };
}

/** Per upstream device: the host routes the player asked it to blackhole (accepted, tagged BLACKHOLE). */
export function blackholed(s: GameState, net: NetState): Map<string, Prefix[]> {
  const out = new Map<string, Prefix[]>();
  for (const d of s.world.ai) {
    if (d.role !== "upstream") continue;
    const seen = new Map<string, Prefix>();
    for (const r of net.rib.get(d.id) ?? []) {
      // Only host routes came in through the blackhole rule; a shorter prefix with the community is a normal route.
      if (r.source !== "bgp" || r.bgp?.peerAs !== s.names.asn || r.prefix.len !== (typeof r.prefix.addr === "number" ? 32 : 128)) continue;
      if (r.bgp.communities.some(([a, b]) => a === BLACKHOLE[0] && b === BLACKHOLE[1])) seen.set(prefixKey(r.prefix), r.prefix);
    }
    if (seen.size > 0) out.set(d.id, [...seen.values()]);
  }
  return out;
}

/** `configs` with each upstream discarding the prefixes it was asked to blackhole (a static discard route wins over BGP). */
export function discarding(configs: Record<string, RunningConfig | null>, holes: Map<string, Prefix[]>): Record<string, RunningConfig | null> {
  const out = { ...configs };
  for (const [id, nets] of holes) {
    const cfg = out[id];
    if (cfg) out[id] = { ...cfg, statics: [...cfg.statics, ...nets.map((net) => ({ net, via: null, blackhole: true }))] };
  }
  return out;
}

/** The blackholed prefixes of upstream `id` as text (tests, mails). */
export const blackholedText = (s: GameState, net: NetState, id: string): string[] => (blackholed(s, net).get(id) ?? []).map(formatPrefix);
