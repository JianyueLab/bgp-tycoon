import { expect, test } from "bun:test";
import { GAME_MAX_ROUNDS } from "../balance.ts";
import { pick, randInt, rngFromSeed, type RngState } from "../rng.ts";
import type { Link, Roa } from "../types.ts";
import { generateWorld } from "../world/generate.ts";
import { computeRoutes, type BgpInput, type BgpResult, type Neighbor, type Route } from "./compute.ts";
import { LOCAL_PREF, emptyPolicies, sessionKey, type Policies } from "./policy.ts";

// The original all-ASes, all-prefixes synchronous computation, kept verbatim as the reference for computeRoutes.

function referenceCompare(a: Route, b: Route): number {
  if ((a.rel === "self") !== (b.rel === "self")) return a.rel === "self" ? -1 : 1;
  if (a.localPref !== b.localPref) return b.localPref - a.localPref;
  if (a.path.length !== b.path.length) return a.path.length - b.path.length;
  if (a.from === b.from && a.med !== b.med) return a.med - b.med;
  if (a.from !== b.from) return a.from - b.from;
  return a.via - b.via;
}

function exportAllowed(learnedFrom: Neighbor | "self", to: Neighbor, leaks: boolean): boolean {
  return leaks || learnedFrom === "self" || learnedFrom === "customer" || to === "customer";
}

function sameRoute(a: Route | null, b: Route | null): boolean {
  if (a === null || b === null) return a === b;
  return a.via === b.via && a.localPref === b.localPref && a.med === b.med && a.path.length === b.path.length && a.path.every((x, i) => x === b.path[i]);
}

function referenceComputeRoutes(input: BgpInput): BgpResult {
  const asns = [...new Set(input.asns)].sort((a, b) => a - b);
  const index = new Map(asns.map((asn, i) => [asn, i] as const));
  const idx = (asn: number): number => {
    const i = index.get(asn);
    if (i === undefined) throw new RangeError(`bgp: unknown asn ${asn}`);
    return i;
  };

  const adj: { link: Link; neighbor: number; rel: Neighbor }[][] = asns.map(() => []);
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
        cands.sort(referenceCompare);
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

/** Random topology, origins, ROAs, policies and round cap. Small enough to hit dispute wheels and the cap. */
function randomInput(r: RngState): BgpInput {
  const asCount = 2 + randInt(r, 11);
  const asns = new Set<number>();
  while (asns.size < asCount) asns.add(1 + randInt(r, 60));
  const list = [...asns];
  const links: Link[] = Array.from({ length: 1 + randInt(r, 3 * asCount) }, (_, id) => {
    const a = pick(r, list);
    // Mostly distinct ends; the occasional self-loop and parallel link are valid input too.
    let b = pick(r, list);
    if (b === a && randInt(r, 20) !== 0) b = list[(list.indexOf(a) + 1) % list.length] as number;
    return { id, a, b, rel: randInt(r, 3) === 0 ? "p2p" : "p2c", city: 0, ix: null, capacityMbps: 1000 };
  });
  for (let i = links.length - 1; i > 0; i--) {
    const j = randInt(r, i + 1);
    [links[i], links[j]] = [links[j] as Link, links[i] as Link];
  }
  const prefixCount = 1 + randInt(r, 6);
  const origins: { prefix: number; asn: number }[] = [];
  for (let p = -1; p <= prefixCount; p++) {
    const count = p < 0 || p === prefixCount ? randInt(r, 2) : randInt(r, 3);
    for (let k = 0; k < count; k++) origins.push({ prefix: p, asn: pick(r, list) });
  }
  const roas: Roa[] = [];
  for (let p = 0; p < prefixCount; p++) if (randInt(r, 2) === 0) roas.push({ prefix: p, asn: pick(r, list) });
  const policies: Policies = emptyPolicies();
  for (const l of links) {
    for (const asn of [l.a, l.b]) {
      if (randInt(r, 3) !== 0) continue;
      const pol: Policies["sessions"][string] = {};
      if (randInt(r, 2) === 0) pol.localPref = pick(r, [50, 100, 150, 200, 300]);
      if (randInt(r, 3) === 0) pol.prepend = randInt(r, 4);
      if (randInt(r, 3) === 0) pol.med = randInt(r, 20);
      if (randInt(r, 4) === 0) pol.allowPrefixes = Array.from({ length: randInt(r, 3) }, () => randInt(r, prefixCount + 1));
      policies.sessions[sessionKey(asn, l.id)] = pol;
    }
  }
  for (const asn of list) {
    const pol: Policies["ases"][number] = {};
    if (randInt(r, 3) === 0) pol.rov = true;
    if (randInt(r, 6) === 0) pol.leaks = true;
    if (pol.rov || pol.leaks) policies.ases[asn] = pol;
  }
  const input: BgpInput = { asns: [...list, pick(r, list)], links, origins, roas, policies, prefixCount };
  if (randInt(r, 4) === 0) input.maxRounds = randInt(r, 8);
  return input;
}

test("computeRoutes equals the synchronous reference on random inputs", () => {
  const r = rngFromSeed("bgp-equivalence");
  let unsettled = 0;
  let capped = 0;
  for (let c = 0; c < 3000; c++) {
    const input = randomInput(r);
    const want = referenceComputeRoutes(input);
    const got = computeRoutes(input);
    expect([c, got.rounds, got.converged]).toEqual([c, want.rounds, want.converged]);
    expect(got.best).toEqual(want.best);
    expect(got.candidates).toEqual(want.candidates);
    if (!want.converged && input.maxRounds === undefined) unsettled++;
    if (!want.converged && input.maxRounds !== undefined) capped++;
  }
  // The inputs reach both stopping rules, not just convergence.
  expect(unsettled).toBeGreaterThan(0);
  expect(capped).toBeGreaterThan(0);
});

test("computeRoutes equals the synchronous reference on generated worlds with failures and policies", () => {
  const r = rngFromSeed("bgp-equivalence-worlds");
  let unsettled = 0;
  for (let c = 0; c < 12; c++) {
    const w = generateWorld(`equiv-${c}`);
    const policies = emptyPolicies();
    const up = w.links.filter(() => randInt(r, 8) !== 0);
    for (const l of up) {
      if (randInt(r, 10) === 0) policies.sessions[sessionKey(l.a, l.id)] = { localPref: pick(r, [50, 150, 300]), prepend: randInt(r, 3), med: randInt(r, 50) };
      if (randInt(r, 15) === 0) policies.sessions[sessionKey(l.b, l.id)] = { allowPrefixes: [randInt(r, w.prefixes.length)] };
    }
    for (const a of w.ases) {
      if (randInt(r, 4) === 0) policies.ases[a.asn] = { rov: true };
      if (randInt(r, 25) === 0) policies.ases[a.asn] = { ...policies.ases[a.asn], leaks: true };
    }
    const origins = w.prefixes.map((p) => ({ prefix: p.id, asn: p.owner }));
    for (let k = randInt(r, 3); k > 0; k--) origins.push({ prefix: randInt(r, w.prefixes.length), asn: pick(r, w.ases).asn });
    // The game's cap: leaks can make the reference run all 4 * 66 + 4 default rounds, seconds per world.
    const input: BgpInput = { asns: w.ases.map((a) => a.asn), links: up, origins, roas: w.roas, policies, prefixCount: w.prefixes.length, maxRounds: GAME_MAX_ROUNDS };
    const want = referenceComputeRoutes(input);
    if (!want.converged) unsettled++;
    expect(computeRoutes(input)).toEqual(want);
  }
  // Leaks make some worlds hit the cap; both outcomes are compared.
  expect(unsettled).toBeGreaterThan(0);
  expect(unsettled).toBeLessThan(12);
});
