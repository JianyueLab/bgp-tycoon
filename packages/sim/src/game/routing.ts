import { CONGESTION_MS_PER_PERMILLE, GAME_MAX_ROUNDS, HOP_LATENCY_MS } from "../balance.ts";
import type { BgpInput, BgpResult } from "../bgp/compute.ts";
import { idiv } from "../fixed.ts";
import type { GameState } from "./state.ts";

const MAX_HOPS = 16;

/** BGP input for the current state: up links only, world prefixes plus hijack origins. */
export function bgpInputFor(state: GameState): BgpInput {
  const { world } = state;
  return {
    asns: world.ases.map((a) => a.asn),
    links: world.links.filter((l) => state.links[l.id]?.status === "up"),
    origins: [...world.prefixes.map((p) => ({ prefix: p.id, asn: p.owner })), ...state.extraOrigins],
    roas: world.roas,
    policies: state.policies,
    prefixCount: world.prefixes.length,
    maxRounds: GAME_MAX_ROUNDS,
  };
}

export type ForwardOutcome = "delivered" | "dropped" | "hijacked";

export interface ForwardResult {
  outcome: ForwardOutcome;
  asPath: number[];
  links: number[];
}

function originates(state: GameState, asn: number, prefix: number): boolean {
  if (state.world.prefixes[prefix]?.owner === asn) return true;
  return state.extraOrigins.some((o) => o.prefix === prefix && o.asn === asn);
}

/** asn -> index into `routes.asns`. Build once and pass to `forwardWith` when forwarding many flows. */
export function asIndex(routes: BgpResult): Map<number, number> {
  return new Map(routes.asns.map((asn, i) => [asn, i]));
}

/** Hop-by-hop forwarding from `fromAsn` toward `prefix` using best routes. asPath starts with fromAsn. */
export function forward(state: GameState, routes: BgpResult, fromAsn: number, prefix: number): ForwardResult {
  return forwardWith(state, routes, asIndex(routes), fromAsn, prefix);
}

/** `forward` with a prebuilt `asIndex(routes)`. */
export function forwardWith(
  state: GameState,
  routes: BgpResult,
  index: Map<number, number>,
  fromAsn: number,
  prefix: number,
): ForwardResult {
  const asPath = [fromAsn];
  const links: number[] = [];
  const owner = state.world.prefixes[prefix]?.owner ?? -1;
  let cur = fromAsn;
  for (;;) {
    if (originates(state, cur, prefix)) return { outcome: cur === owner ? "delivered" : "hijacked", asPath, links };
    if (links.length >= MAX_HOPS) break;
    const i = index.get(cur) ?? -1;
    const route = i < 0 ? null : (routes.best[i]?.[prefix] ?? null);
    if (!route || route.via < 0 || state.links[route.via]?.status !== "up") break;
    const next = route.from;
    if (asPath.includes(next)) break;
    asPath.push(next);
    links.push(route.via);
    cur = next;
  }
  return { outcome: "dropped", asPath, links };
}

/** latencyMs is fixed-point (×1000) and cumulative. */
export interface TraceHop {
  asn: number;
  link: number;
  city: number;
  latencyMs: number;
}

export function traceroute(
  state: GameState,
  routes: BgpResult,
  loads: number[],
  fromAsn: number,
  prefix: number,
): { outcome: ForwardOutcome; hops: TraceHop[] } {
  const f = forward(state, routes, fromAsn, prefix);
  const hops: TraceHop[] = [];
  let latency = 0;
  f.links.forEach((id, i) => {
    const link = state.world.links[id];
    const cap = link?.capacityMbps ?? 0;
    latency += HOP_LATENCY_MS * 1000;
    if (cap > 0) {
      const util = idiv((loads[id] ?? 0) * 1000, cap);
      if (util > 700) latency += idiv((util - 700) * CONGESTION_MS_PER_PERMILLE, 1);
    }
    hops.push({ asn: f.asPath[i + 1] ?? -1, link: id, city: link?.city ?? -1, latencyMs: latency });
  });
  return { outcome: f.outcome, hops };
}
