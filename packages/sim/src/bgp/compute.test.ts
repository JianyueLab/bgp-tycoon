import { expect, test } from "bun:test";
import type { Link, LinkRel, Roa } from "../types.ts";
import { generateWorld } from "../world/generate.ts";
import { computeRoutes, type BgpResult } from "./compute.ts";
import { emptyPolicies, sessionKey, type Policies } from "./policy.ts";

/** Link list from [a, b, rel] triples; ids follow order. For p2c, a is the provider. */
function links(spec: [number, number, LinkRel][]): Link[] {
  return spec.map(([a, b, rel], id) => ({ id, a, b, rel, city: 0, ix: null, capacityMbps: 1000 }));
}

/** Topology where AS n originates prefix n - 1 (ASNs start at 1). */
function run(spec: [number, number, LinkRel][], opts: { policies?: Policies; roas?: Roa[]; extraOrigins?: { prefix: number; asn: number }[] } = {}): BgpResult {
  const ls = links(spec);
  const asns = [...new Set(ls.flatMap((l) => [l.a, l.b]))].sort((a, b) => a - b);
  return computeRoutes({
    asns,
    links: ls,
    origins: [...asns.map((asn) => ({ prefix: asn - 1, asn })), ...(opts.extraOrigins ?? [])],
    roas: opts.roas ?? [],
    policies: opts.policies ?? emptyPolicies(),
    prefixCount: Math.max(...asns),
  });
}

function bestPath(res: BgpResult, asn: number, prefix: number): number[] | null {
  return res.best[res.asns.indexOf(asn)]?.[prefix]?.path ?? null;
}

test("originated route has an empty path", () => {
  const res = run([[1, 2, "p2c"]]);
  expect(bestPath(res, 1, 0)).toEqual([]);
  expect(bestPath(res, 2, 0)).toEqual([1]);
  expect(res.converged).toBe(true);
});

test("valley-free: peer routes are not exported to other peers", () => {
  // 1 -- 2 -- 3, all peers. 3 must not reach 1 through 2.
  const res = run([[1, 2, "p2p"], [2, 3, "p2p"]]);
  expect(bestPath(res, 2, 0)).toEqual([1]);
  expect(bestPath(res, 3, 0)).toBeNull();
});

test("valley-free: provider routes are not exported to peers or providers", () => {
  // 1 provides 2; 2 peers with 3. 3 must not reach 1 via 2.
  const res = run([[1, 2, "p2c"], [2, 3, "p2p"]]);
  expect(bestPath(res, 3, 0)).toBeNull();
  // but 2's own prefix and 3's prefix cross the peering
  expect(bestPath(res, 3, 1)).toEqual([2]);
});

test("customer route beats a shorter peer route (local-pref 200 > 100)", () => {
  // 1 peers with 4 directly, and also reaches 4 down its customer chain 1 -> 2 -> 3 -> 4.
  const res = run([[1, 4, "p2p"], [1, 2, "p2c"], [2, 3, "p2c"], [3, 4, "p2c"]]);
  expect(bestPath(res, 1, 3)).toEqual([2, 3, 4]);
});

test("shorter AS path wins at equal local-pref", () => {
  // 5 has providers 1 and 2. Prefix of 4 reaches 1 directly (4 customer of 1) and 2 via 3.
  const res = run([[1, 5, "p2c"], [2, 5, "p2c"], [1, 4, "p2c"], [2, 3, "p2c"], [3, 4, "p2c"]]);
  expect(bestPath(res, 5, 3)).toEqual([1, 4]);
});

test("local-pref override beats path length", () => {
  const spec: [number, number, LinkRel][] = [[1, 5, "p2c"], [2, 5, "p2c"], [1, 4, "p2c"], [2, 3, "p2c"], [3, 4, "p2c"]];
  const policies = emptyPolicies();
  policies.sessions[sessionKey(5, 1)] = { localPref: 80 }; // link 1 is 2 -> 5
  expect(bestPath(run(spec, { policies }), 5, 3)).toEqual([2, 3, 4]);
});

test("prepending makes a path less preferred", () => {
  // 4 is multihomed to providers 1 and 2; 3 is the provider of both 1 and 2.
  const spec: [number, number, LinkRel][] = [[1, 4, "p2c"], [2, 4, "p2c"], [3, 1, "p2c"], [3, 2, "p2c"]];
  expect(bestPath(run(spec), 3, 3)).toEqual([1, 4]);
  const policies = emptyPolicies();
  policies.sessions[sessionKey(4, 0)] = { prepend: 2 }; // 4 prepends towards 1
  expect(bestPath(run(spec, { policies }), 3, 3)).toEqual([2, 4]);
  expect(bestPath(run(spec, { policies }), 1, 3)).toEqual([4, 4, 4]);
});

test("MED is compared only between routes from the same neighbour AS", () => {
  // Two links from 1 to customer 2; 2 sends MED 20 on link 0 and 10 on link 1.
  const policies = emptyPolicies();
  policies.sessions[sessionKey(2, 0)] = { med: 20 };
  policies.sessions[sessionKey(2, 1)] = { med: 10 };
  const res = run([[1, 2, "p2c"], [1, 2, "p2c"]], { policies });
  expect(res.best[res.asns.indexOf(1)]?.[1]?.via).toBe(1);

  // Different neighbours: MED ignored, lowest neighbour ASN wins.
  const p2 = emptyPolicies();
  p2.sessions[sessionKey(2, 1)] = { med: 50 };
  p2.sessions[sessionKey(3, 3)] = { med: 0 };
  const res2 = run([[2, 4, "p2c"], [1, 2, "p2c"], [3, 4, "p2c"], [1, 3, "p2c"]], { policies: p2 });
  expect(bestPath(res2, 1, 3)).toEqual([2, 4]);
});

test("a leaking multihomed customer pulls its provider's traffic through itself", () => {
  // 3 is customer of both 1 and 2. 1 peers with 4. 2 reaches 4 via its own provider 5 normally.
  const spec: [number, number, LinkRel][] = [[1, 3, "p2c"], [2, 3, "p2c"], [1, 4, "p2p"], [5, 2, "p2c"], [5, 4, "p2c"]];
  expect(bestPath(run(spec), 2, 3)).toEqual([5, 4]);
  const leak = emptyPolicies();
  leak.ases[3] = { leaks: true };
  expect(bestPath(run(spec, { policies: leak }), 2, 3)).toEqual([3, 1, 4]);
  // Prefix filter on 2's customer session (link 1) stops the leak.
  leak.sessions[sessionKey(2, 1)] = { allowPrefixes: [2] };
  expect(bestPath(run(spec, { policies: leak }), 2, 3)).toEqual([5, 4]);
});

test("ROV drops a hijack; without ROV the closer hijacker wins", () => {
  // 1 provides 2 (victim, prefix 1) via 3; hijacker 4 is a direct customer of 1 and also originates prefix 1.
  const spec: [number, number, LinkRel][] = [[1, 3, "p2c"], [3, 2, "p2c"], [1, 4, "p2c"]];
  const extraOrigins = [{ prefix: 1, asn: 4 }];
  const roas: Roa[] = [{ prefix: 1, asn: 2 }];
  expect(bestPath(run(spec, { extraOrigins, roas }), 1, 1)).toEqual([4]);
  const rov = emptyPolicies();
  rov.ases[1] = { rov: true };
  expect(bestPath(run(spec, { extraOrigins, roas, policies: rov }), 1, 1)).toEqual([3, 2]);
});

test("a received path never contains the receiving AS", () => {
  const w = generateWorld("loops");
  const res = computeRoutes({ asns: w.ases.map((a) => a.asn), links: w.links, origins: w.prefixes.map((p) => ({ prefix: p.id, asn: p.owner })), roas: w.roas, policies: emptyPolicies(), prefixCount: w.prefixes.length });
  res.candidates.forEach((row, i) => row.forEach((cands) => cands.forEach((c) => expect(c.path).not.toContain(res.asns[i]))));
});

test("a dispute wheel stops at the round cap and stays deterministic", () => {
  // BAD GADGET: 4 is a customer of 1, 2, 3; ring 1-2-3 of peers; each prefers routes from the next in the ring.
  const spec: [number, number, LinkRel][] = [[1, 4, "p2c"], [2, 4, "p2c"], [3, 4, "p2c"], [1, 2, "p2p"], [2, 3, "p2p"], [3, 1, "p2p"]];
  const policies = emptyPolicies();
  policies.sessions[sessionKey(1, 3)] = { localPref: 300 }; // 1 prefers 2
  policies.sessions[sessionKey(2, 4)] = { localPref: 300 }; // 2 prefers 3
  policies.sessions[sessionKey(3, 5)] = { localPref: 300 }; // 3 prefers 1
  const a = run(spec, { policies });
  expect(a.converged).toBe(false);
  expect(a.rounds).toBe(4 * 4 + 4);
  expect(run(spec, { policies })).toEqual(a);
});

test("result does not depend on input order", () => {
  const w = generateWorld("order");
  const input = { asns: w.ases.map((a) => a.asn), links: w.links, origins: w.prefixes.map((p) => ({ prefix: p.id, asn: p.owner })), roas: w.roas, policies: emptyPolicies(), prefixCount: w.prefixes.length };
  const reversed = { ...input, asns: [...input.asns].reverse(), links: [...input.links].reverse(), origins: [...input.origins].reverse() };
  expect(computeRoutes(reversed)).toEqual(computeRoutes(input));
});

test("generated worlds give every non-player AS a route to every non-player prefix", () => {
  for (let s = 0; s < 20; s++) {
    const w = generateWorld(`reach-${s}`);
    const res = computeRoutes({ asns: w.ases.map((a) => a.asn), links: w.links, origins: w.prefixes.map((p) => ({ prefix: p.id, asn: p.owner })), roas: w.roas, policies: emptyPolicies(), prefixCount: w.prefixes.length });
    expect(res.converged).toBe(true);
    for (const a of w.ases) {
      if (a.asn === w.playerAsn) continue;
      for (const p of w.prefixes) {
        if (p.owner === w.playerAsn) continue;
        expect(res.best[res.asns.indexOf(a.asn)]?.[p.id]).not.toBeNull();
      }
    }
  }
});

test("maxRounds caps the computation", () => {
  const spec: [number, number, LinkRel][] = [[1, 4, "p2c"], [2, 4, "p2c"], [3, 4, "p2c"], [1, 2, "p2p"], [2, 3, "p2p"], [3, 1, "p2p"]];
  const policies = emptyPolicies();
  policies.sessions[sessionKey(1, 3)] = { localPref: 300 };
  policies.sessions[sessionKey(2, 4)] = { localPref: 300 };
  policies.sessions[sessionKey(3, 5)] = { localPref: 300 };
  const ls = links(spec);
  const res = computeRoutes({ asns: [1, 2, 3, 4], links: ls, origins: [1, 2, 3, 4].map((asn) => ({ prefix: asn - 1, asn })), roas: [], policies, prefixCount: 4, maxRounds: 3 });
  expect(res.rounds).toBe(3);
  expect(res.converged).toBe(false);
});
