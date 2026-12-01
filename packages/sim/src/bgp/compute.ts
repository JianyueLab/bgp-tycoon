import { canonicalJson } from "../canon.ts";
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

/** Everything computeRoutes reads from `input`, as a string: equal keys give equal results. */
export function routingKey(input: BgpInput): string {
  return canonicalJson([
    input.asns,
    input.links.map((l) => [l.id, l.a, l.b, l.rel]),
    input.origins.map((o) => [o.prefix, o.asn]),
    input.roas.map((r) => [r.prefix, r.asn]),
    input.policies,
    input.prefixCount,
    input.maxRounds ?? null,
  ]);
}

/** Derived data: recompute from World and Policies; never store it in game state that is cloned, hashed or saved. */
export interface BgpResult {
  /** Ascending. `best[i]` and `candidates[i]` belong to `asns[i]`. */
  asns: number[];
  /** best[asIndex][prefix] */
  best: (Route | null)[][];
  /** candidates[asIndex][prefix], most preferred first. Built on first read. */
  candidates: Route[][][];
  rounds: number;
  converged: boolean;
}

/** One BGP session seen from the local AS, with both ends' policies resolved once per computation. */
interface Session {
  link: number;
  /** Index into the sorted asns. */
  neighbor: number;
  neighborAsn: number;
  rel: Neighbor;
  /** The neighbour exports every best route here (it leaks, or we are its customer); otherwise only originated and customer routes. */
  exportAll: boolean;
  /** Copies of the neighbour ASN in front of its path: 1 + its export prepend. */
  copies: number;
  med: number;
  localPref: number;
  /** Import filter: `allow[p] === 1` when prefix p is accepted; null without a filter. */
  allow: Uint8Array | null;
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

/**
 * Synchronous rounds: in round r every AS picks its best route from its neighbours' round r-1 bests, until a round
 * changes nothing or the cap is reached. Prefixes never interact, so each prefix runs on its own, and in a round only
 * ASes with a neighbour whose best changed in the previous round are re-evaluated: everyone else would recompute the
 * same candidates. `rounds` is the latest round any prefix needed, which is when the all-prefix loop would stop.
 * `candidates` is built on first read; the game only needs `best`.
 */
export function computeRoutes(input: BgpInput): BgpResult {
  const asns = [...new Set(input.asns)].sort((a, b) => a - b);
  const index = new Map(asns.map((asn, i) => [asn, i] as const));
  const idx = (asn: number): number => {
    const i = index.get(asn);
    if (i === undefined) throw new RangeError(`bgp: unknown asn ${asn}`);
    return i;
  };
  const n = asns.length;
  const prefixCount = input.prefixCount;
  const { sessions: sessionPolicies, ases: asPolicies } = input.policies;

  const sessionsOf: Session[][] = asns.map(() => []);
  const addSession = (self: number, linkId: number, neighbor: number, rel: Neighbor): void => {
    const neighborAsn = asns[neighbor] as number;
    const out = sessionPolicies[sessionKey(neighborAsn, linkId)] ?? {};
    const own = sessionPolicies[sessionKey(asns[self] as number, linkId)] ?? {};
    const prepend = out.prepend ?? 0;
    if (!Number.isSafeInteger(prepend) || prepend < -1) throw new RangeError(`bgp: invalid prepend ${prepend} on link ${linkId}`);
    let allow: Uint8Array | null = null;
    if (own.allowPrefixes) {
      allow = new Uint8Array(prefixCount);
      for (const p of own.allowPrefixes) if (Number.isInteger(p) && p >= 0 && p < prefixCount) allow[p] = 1;
    }
    sessionsOf[self]?.push({
      link: linkId,
      neighbor,
      neighborAsn,
      rel,
      exportAll: asPolicies[neighborAsn]?.leaks === true || rel === "provider",
      copies: 1 + prepend,
      med: out.med ?? 0,
      localPref: own.localPref ?? LOCAL_PREF[rel],
      allow,
    });
  };
  for (const link of [...input.links].sort((a, b) => a.id - b.id)) {
    const a = idx(link.a);
    const b = idx(link.b);
    addSession(a, link.id, b, link.rel === "p2p" ? "peer" : "customer");
    addSession(b, link.id, a, link.rel === "p2p" ? "peer" : "provider");
  }

  const originated = new Uint8Array(n * prefixCount);
  for (const o of input.origins) {
    const i = idx(o.asn);
    if (Number.isInteger(o.prefix) && o.prefix >= 0 && o.prefix < prefixCount) originated[i * prefixCount + o.prefix] = 1;
  }
  const roaOrigin = new Map(input.roas.map((r) => [r.prefix, r.asn] as const));
  const rov = asns.map((asn) => asPolicies[asn]?.rov === true);

  const cap = input.maxRounds ?? 4 * n + 4;
  if (!(cap > 0)) {
    return { asns, best: asns.map(() => new Array<Route | null>(prefixCount).fill(null)), candidates: asns.map(() => []), rounds: 0, converged: false };
  }

  /** Whether `s` carries `theirs` (the neighbour's best) into AS `i`: export rule, loop, import filter, ROV. */
  const accepts = (i: number, s: Session, theirs: Route, p: number, roa: number | undefined): boolean => {
    if (!s.exportAll && theirs.rel !== "self" && theirs.rel !== "customer") return false;
    const self = asns[i] as number;
    const path = theirs.path;
    for (let k = 0; k < path.length; k++) if (path[k] === self) return false;
    if (s.allow !== null && s.allow[p] !== 1) return false;
    if (rov[i] === true && roa !== undefined) {
      const origin = path.length > 0 ? path[path.length - 1] : s.copies > 0 ? s.neighborAsn : undefined;
      if (origin !== roa) return false;
    }
    return true;
  };
  const routeVia = (s: Session, theirs: Route, p: number): Route => {
    const path = new Array<number>(s.copies + theirs.path.length);
    let k = 0;
    for (; k < s.copies; k++) path[k] = s.neighborAsn;
    for (const asn of theirs.path) path[k++] = asn;
    return { prefix: p, path, via: s.link, from: s.neighborAsn, rel: s.rel, localPref: s.localPref, med: s.med };
  };
  const selfRoute = (i: number, p: number): Route => ({
    prefix: p,
    path: [],
    via: -1,
    from: asns[i] as number,
    rel: "self",
    localPref: LOCAL_PREF.customer,
    med: 0,
  });

  /** Session of the route `evaluate` returned last; null for an originated route or no route. */
  let chosen: Session | null = null;
  /**
   * Best route of AS `i` for prefix `p` given the neighbours' bests `cur`, or `old` when it equals the result.
   * Route equality is the via, local-pref, MED and path; the via fixes the neighbour and relation.
   * `old` was learned over `oldSession` (null when there was no route), and since `old` was chosen only the
   * neighbours with `changed[j] === prev` changed. Unless `old`'s own neighbour is one of them, every other candidate
   * is unchanged and lost to `old`, so only the changed neighbours' sessions are read. Two sessions never tie: their
   * link ids differ, except for the two ends of a self-loop, whose neighbour is `i` itself.
   */
  const evaluate = (
    i: number,
    p: number,
    cur: (Route | null)[],
    roa: number | undefined,
    old: Route | null,
    oldSession: Session | null,
    changed: Int32Array,
    prev: number,
  ): Route | null => {
    chosen = null;
    if (originated[i * prefixCount + p] === 1) {
      if (old !== null && old.via === -1 && old.localPref === LOCAL_PREF.customer && old.med === 0 && old.path.length === 0) return old;
      return selfRoute(i, p);
    }
    const scanAll = oldSession !== null && changed[oldSession.neighbor] === prev;
    let best = scanAll ? null : oldSession;
    let bestTheirs: Route | null = null;
    let bestLen = best !== null && old !== null ? old.path.length : 0;
    for (const s of sessionsOf[i] as Session[]) {
      if (!scanAll && changed[s.neighbor] !== prev) continue;
      const theirs = cur[s.neighbor] ?? null;
      if (theirs === null || !accepts(i, s, theirs, p, roa)) continue;
      const len = s.copies + theirs.path.length;
      if (best !== null) {
        // compareRoutes for two learned routes: higher local-pref, shorter path, lower neighbour ASN, lower MED, lower link id.
        if (s.localPref !== best.localPref) {
          if (s.localPref < best.localPref) continue;
        } else if (len !== bestLen) {
          if (len > bestLen) continue;
        } else if (s.neighborAsn !== best.neighborAsn) {
          if (s.neighborAsn > best.neighborAsn) continue;
        } else if (s.med !== best.med) {
          if (s.med > best.med) continue;
        } else if (s.link >= best.link) continue;
      }
      best = s;
      bestTheirs = theirs;
      bestLen = len;
    }
    if (best === null) return null;
    chosen = best;
    if (bestTheirs === null) return old;
    if (old !== null && old.via === best.link && old.localPref === best.localPref && old.med === best.med && old.path.length === bestLen) {
      const op = old.path;
      const tp = bestTheirs.path;
      let same = true;
      for (let k = 0; same && k < best.copies; k++) same = op[k] === best.neighborAsn;
      for (let k = 0; same && k < tp.length; k++) same = op[best.copies + k] === tp[k];
      if (same) return old;
    }
    return routeVia(best, bestTheirs, p);
  };

  const best: (Route | null)[][] = asns.map(() => new Array<Route | null>(prefixCount));
  /** starts[p]: the neighbours' bests the last round for p started from. Candidates are built from them. */
  const starts = new Array<(Route | null)[]>(prefixCount);
  const queued = new Int32Array(n);
  /** changed[i]: the round AS i's best last changed in, for the prefix being computed. */
  const changed = new Int32Array(n);
  const all = asns.map((_, i) => i);
  let rounds = 1;
  let converged = true;

  for (let p = 0; p < prefixCount; p++) {
    const roa = roaOrigin.get(p);
    const cur: (Route | null)[] = new Array<Route | null>(n).fill(null);
    const curSession: (Session | null)[] = new Array<Session | null>(n).fill(null);
    let start = cur;
    let work = all;
    let round = 0;
    let settled = false;
    queued.fill(0);
    changed.fill(0);
    while (round < cap) {
      round++;
      const changedAt: number[] = [];
      const changedTo: (Route | null)[] = [];
      const changedSession: (Session | null)[] = [];
      for (const i of work) {
        const old = cur[i] ?? null;
        const next = evaluate(i, p, cur, roa, old, curSession[i] ?? null, changed, round - 1);
        if (next === old) continue;
        changedAt.push(i);
        changedTo.push(next);
        changedSession.push(chosen);
      }
      if (changedAt.length === 0) {
        settled = true;
        break;
      }
      const last = round >= cap;
      if (last) start = cur.slice();
      for (let c = 0; c < changedAt.length; c++) {
        const i = changedAt[c] as number;
        cur[i] = changedTo[c] ?? null;
        curSession[i] = changedSession[c] ?? null;
        changed[i] = round;
      }
      if (last) break;
      const nextWork: number[] = [];
      for (const i of changedAt) {
        for (const s of sessionsOf[i] as Session[]) {
          if (queued[s.neighbor] === round) continue;
          queued[s.neighbor] = round;
          nextWork.push(s.neighbor);
        }
      }
      work = nextWork;
    }
    if (round > rounds) rounds = round;
    if (!settled) converged = false;
    starts[p] = start;
    for (let i = 0; i < n; i++) (best[i] as (Route | null)[])[p] = cur[i] ?? null;
  }

  const buildCandidates = (): Route[][][] => {
    const candidates: Route[][][] = asns.map(() => new Array<Route[]>(prefixCount));
    for (let p = 0; p < prefixCount; p++) {
      const roa = roaOrigin.get(p);
      const start = starts[p] as (Route | null)[];
      for (let i = 0; i < n; i++) {
        const cands: Route[] = [];
        if (originated[i * prefixCount + p] === 1) cands.push(selfRoute(i, p));
        for (const s of sessionsOf[i] as Session[]) {
          const theirs = start[s.neighbor] ?? null;
          if (theirs !== null && accepts(i, s, theirs, p, roa)) cands.push(routeVia(s, theirs, p));
        }
        (candidates[i] as Route[][])[p] = cands.sort(compareRoutes);
      }
    }
    return candidates;
  };
  return {
    asns,
    best,
    get candidates(): Route[][][] {
      const candidates = buildCandidates();
      Object.defineProperty(this, "candidates", { value: candidates, writable: true, enumerable: true, configurable: true });
      return candidates;
    },
    rounds,
    converged,
  };
}
