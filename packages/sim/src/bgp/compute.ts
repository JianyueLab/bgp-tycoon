import type { Link, Roa } from "../types.ts";
import { LOCAL_PREF, sessionKey, type Policies } from "./policy.ts";

/** Who a neighbour is, seen from the local AS. */
export type Neighbor = "customer" | "peer" | "provider";

export interface Origin {
  prefix: number;
  asn: number;
}

export interface Route {
  prefix: number;
  /** AS path as received: neighbour first, origin last. Empty when originated locally. */
  path: number[];
  /** Link the route was learned over; -1 when originated locally. */
  via: number;
  /** Neighbour ASN; the local ASN when originated. */
  from: number;
  rel: Neighbor | "self";
  localPref: number;
  med: number;
}

export interface BgpInput {
  /** Every AS in the topology, any order. */
  asns: number[];
  links: Link[];
  origins: Origin[];
  roas: Roa[];
  policies: Policies;
  /** Number of prefix ids; valid ids are 0..prefixCount-1. */
  prefixCount: number;
  /** Round cap; defaults to 4 * asCount + 4. */
  maxRounds?: number;
}

/** Derived data: recompute from World and Policies; never store it in game state that is cloned, hashed or saved. */
export interface BgpResult {
  /** Ascending. `best[i]` and `candidates[i]` belong to `asns[i]`. */
  asns: number[];
  /** best[asIndex][prefix] */
  best: (Route | null)[][];
  /** candidates[asIndex][prefix], most preferred first. */
  candidates: Route[][][];
  rounds: number;
  converged: boolean;
}

interface Adjacency {
  link: Link;
  neighbor: number;
  rel: Neighbor;
}

/** Compare two routes; negative when `a` is preferred. Total order, deterministic. */
export function compareRoutes(a: Route, b: Route): number {
  if ((a.rel === "self") !== (b.rel === "self")) return a.rel === "self" ? -1 : 1;
  if (a.localPref !== b.localPref) return b.localPref - a.localPref;
  if (a.path.length !== b.path.length) return a.path.length - b.path.length;
  if (a.from === b.from && a.med !== b.med) return a.med - b.med;
  if (a.from !== b.from) return a.from - b.from;
  return a.via - b.via;
}

/** Gao-Rexford: routes from customers (or originated) go to everyone; others only to customers. */
function exportAllowed(learnedFrom: Neighbor | "self", to: Neighbor, leaks: boolean): boolean {
  return leaks || learnedFrom === "self" || learnedFrom === "customer" || to === "customer";
}

function sameRoute(a: Route | null, b: Route | null): boolean {
  if (a === null || b === null) return a === b;
  return a.via === b.via && a.localPref === b.localPref && a.med === b.med && a.path.length === b.path.length && a.path.every((x, i) => x === b.path[i]);
}

export function computeRoutes(input: BgpInput): BgpResult {
  const asns = [...new Set(input.asns)].sort((a, b) => a - b);
  const index = new Map(asns.map((asn, i) => [asn, i] as const));
  const idx = (asn: number): number => {
    const i = index.get(asn);
    if (i === undefined) throw new RangeError(`bgp: unknown asn ${asn}`);
    return i;
  };

  const adj: Adjacency[][] = asns.map(() => []);
  for (const link of [...input.links].sort((a, b) => a.id - b.id)) {
    const relA: Neighbor = link.rel === "p2p" ? "peer" : "customer";
    const relB: Neighbor = link.rel === "p2p" ? "peer" : "provider";
    adj[idx(link.a)]?.push({ link, neighbor: link.b, rel: relA });
    adj[idx(link.b)]?.push({ link, neighbor: link.a, rel: relB });
  }

  const originated: boolean[][] = asns.map(() => new Array<boolean>(input.prefixCount).fill(false));
  for (const o of input.origins) {
    const row = originated[idx(o.asn)];
    if (row && o.prefix >= 0 && o.prefix < input.prefixCount) row[o.prefix] = true;
  }
  const roaOrigin = new Map(input.roas.map((r) => [r.prefix, r.asn] as const));

  let best: (Route | null)[][] = asns.map(() => new Array<Route | null>(input.prefixCount).fill(null));
  let candidates: Route[][][] = asns.map(() => []);
  const cap = input.maxRounds ?? 4 * asns.length + 4;
  let rounds = 0;
  let converged = false;

  while (rounds < cap) {
    rounds++;
    const nextBest: (Route | null)[][] = [];
    const nextCand: Route[][][] = [];
    let changed = false;
    for (let i = 0; i < asns.length; i++) {
      const self = asns[i] as number;
      const rov = input.policies.ases[self]?.rov === true;
      const rowBest: (Route | null)[] = [];
      const rowCand: Route[][] = [];
      for (let p = 0; p < input.prefixCount; p++) {
        const cands: Route[] = [];
        if (originated[i]?.[p]) {
          cands.push({ prefix: p, path: [], via: -1, from: self, rel: "self", localPref: LOCAL_PREF.customer, med: 0 });
        }
        for (const a of adj[i] ?? []) {
          const n = idx(a.neighbor);
          const theirs = best[n]?.[p] ?? null;
          if (theirs === null) continue;
          const toUs = a.rel === "customer" ? "provider" : a.rel === "provider" ? "customer" : "peer";
          if (!exportAllowed(theirs.rel, toUs, input.policies.ases[a.neighbor]?.leaks === true)) continue;
          if (theirs.path.includes(self)) continue;
          const out = input.policies.sessions[sessionKey(a.neighbor, a.link.id)] ?? {};
          const path = [...new Array<number>(1 + (out.prepend ?? 0)).fill(a.neighbor), ...theirs.path];
          const sess = input.policies.sessions[sessionKey(self, a.link.id)] ?? {};
          if (sess.allowPrefixes && !sess.allowPrefixes.includes(p)) continue;
          const origin = path[path.length - 1] as number;
          const roa = roaOrigin.get(p);
          if (rov && roa !== undefined && roa !== origin) continue;
          cands.push({ prefix: p, path, via: a.link.id, from: a.neighbor, rel: a.rel, localPref: sess.localPref ?? LOCAL_PREF[a.rel], med: out.med ?? 0 });
        }
        cands.sort(compareRoutes);
        const b = cands[0] ?? null;
        if (!sameRoute(b, best[i]?.[p] ?? null)) changed = true;
        rowBest.push(b);
        rowCand.push(cands);
      }
      nextBest.push(rowBest);
      nextCand.push(rowCand);
    }
    best = nextBest;
    candidates = nextCand;
    if (!changed) {
      converged = true;
      break;
    }
  }
  return { asns, best, candidates, rounds, converged };
}
