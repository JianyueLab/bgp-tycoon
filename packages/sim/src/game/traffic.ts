import { DDOS_MULTIPLIER, DEMAND_DIV } from "../balance.ts";
import type { BgpResult } from "../bgp/compute.ts";
import { idiv } from "../fixed.ts";
import { asIndex, forwardWith, type ForwardOutcome } from "./routing.ts";
import type { GameState } from "./state.ts";

export interface TrafficResult {
  /** Mbps per link id (offered load). */
  loads: number[];
  /** Total Mbps delivered. */
  delivered: number;
  dropped: number;
  hijacked: number;
  /** Total offered Mbps sourced or sunk by each AS, indexed like world.ases. DDoS traffic excluded. */
  asTraffic: number[];
}

interface Flow {
  mbps: number;
  outcome: ForwardOutcome;
  links: number[];
}

/**
 * Offered traffic for the current state (decision 7) and its delivery (decision 8).
 * Pass 1 forwards every flow and sums per-link loads; pass 2 scales each delivered
 * flow by the worst capacity/load ratio on its path. Every offered Mbps ends up in
 * exactly one of delivered, dropped, hijacked.
 */
export function computeTraffic(state: GameState, routes: BgpResult): TrafficResult {
  const { world } = state;
  const n = world.ases.length;
  const index = asIndex(routes);
  // Own prefix of each AS: lowest prefix id it owns, -1 when none.
  const prefixOf = new Array<number>(n).fill(-1);
  const posOf = new Map(world.ases.map((a, i) => [a.asn, i]));
  for (const p of world.prefixes) {
    const i = posOf.get(p.owner);
    if (i !== undefined && prefixOf[i] === -1) prefixOf[i] = p.id;
  }

  const loads = new Array<number>(world.links.length).fill(0);
  const asTraffic = new Array<number>(n).fill(0);
  const flows: Flow[] = [];
  let dropped = 0;

  const send = (from: number, to: number, mbps: number): void => {
    const prefix = prefixOf[to] ?? -1;
    const fromAsn = world.ases[from]?.asn ?? -1;
    if (mbps <= 0) return;
    if (prefix < 0) {
      dropped += mbps;
      return;
    }
    const f = forwardWith(state, routes, index, fromAsn, prefix);
    for (const id of f.links) loads[id] = (loads[id] ?? 0) + mbps;
    flows.push({ mbps, outcome: f.outcome, links: f.links });
  };

  const div = 1000 * DEMAND_DIV;
  for (let c = 0; c < n; c++) {
    const cs = state.contentSize[c] ?? 0;
    if (cs <= 0) continue;
    for (let e = 0; e < n; e++) {
      const es = state.eyeballSize[e] ?? 0;
      if (es <= 0 || e === c) continue;
      const down = idiv(cs * es * state.demandMul, div);
      const up = idiv(down, 8);
      asTraffic[c] = (asTraffic[c] ?? 0) + down + up;
      asTraffic[e] = (asTraffic[e] ?? 0) + down + up;
      send(c, e, down);
      send(e, c, up);
    }
  }

  // DDoS: DDOS_MULTIPLIER × the target's normal traffic, spread evenly over every AS with contentSize > 0 (tier2s included).
  const sources: number[] = [];
  for (let i = 0; i < n; i++) if ((state.contentSize[i] ?? 0) > 0) sources.push(i);
  for (const ev of state.events) {
    if (ev.kind !== "ddos") continue;
    const target = posOf.get(ev.asn);
    if (target === undefined) continue;
    const attackers = sources.filter((s) => s !== target);
    if (attackers.length === 0) continue;
    const each = idiv((asTraffic[target] ?? 0) * DDOS_MULTIPLIER, attackers.length);
    if (state.blackholed.includes(ev.asn)) {
      dropped += each * attackers.length;
      continue;
    }
    for (const s of attackers) send(s, target, each);
  }

  let delivered = 0;
  let hijacked = 0;
  for (const f of flows) {
    if (f.outcome === "dropped") {
      dropped += f.mbps;
      continue;
    }
    if (f.outcome === "hijacked") {
      hijacked += f.mbps;
      continue;
    }
    // Worst capacity/load ratio: compare cap_a/load_a < cap_b/load_b by cross-multiplying.
    let cap = 1;
    let load = 1;
    for (const id of f.links) {
      const c = world.links[id]?.capacityMbps ?? 0;
      const l = loads[id] ?? 0;
      if (l > c && c * load < cap * l) {
        cap = c;
        load = l;
      }
    }
    const got = idiv(f.mbps * cap, load);
    delivered += got;
    dropped += f.mbps - got;
  }

  return { loads, delivered, dropped, hijacked, asTraffic };
}
