import { expect } from "bun:test";
import type { As, Router, World } from "@bgp-tycoon/core";
import type { AsPlan } from "../src/world/ases.ts";
import { cityDistanceKm } from "../src/world/geo.ts";
import { BACKBONE_MBPS, CLIQUE_MBPS, isClique, ixPortMbps, TRANSIT_MBPS } from "../src/world/links.ts";

export function lookups(w: World) {
  const asOf = new Map<number, As>(w.ases.map((a) => [a.asn, a]));
  const as = (asn: number) => asOf.get(asn) ?? fail(`no AS${asn}`);
  const router = (id: number): Router => w.routers[id] ?? fail(`no router ${id}`);
  const cityOf = (rt: Router) => (w.datacenters[rt.datacenter] ?? fail("no dc")).city;
  return { as, router, cityOf, kindOf: (asn: number) => as(asn).kind };
}

/** Task 4 invariants: link kinds, latencies, connectivity, realised relations, interfaces, capacities. */
export function checkLinks(w: World, plans: readonly AsPlan[]): void {
  const { as, router, cityOf, kindOf } = lookups(w);
  w.links.forEach((l, i) => expect(l.id).toBe(i));
  for (const l of w.links) {
    const a = router(l.a.router);
    const b = router(l.b.router);
    expect(a.id).not.toBe(b.id);
    const kind = a.datacenter === b.datacenter ? "xconnect" : cityOf(a) === cityOf(b) ? "metro" : "longhaul";
    expect(l.kind).toBe(kind);
    const km = cityDistanceKm(w.cities[cityOf(a)]!, w.cities[cityOf(b)]!);
    expect(l.latencyUs).toBe(kind === "xconnect" ? 50 : kind === "metro" ? 500 : Math.round(km * 10));
    expect(l.up).toBe(true);
    if (a.asn === b.asn) expect(l.capacityMbps).toBe(BACKBONE_MBPS[kindOf(a.asn)]);
    else {
      expect(l.kind).not.toBe("longhaul");
      const rel = w.relations.find((x) => x.a === a.asn && x.b === b.asn);
      if (!rel) throw new Error(`link ${l.id} has no relation with a=${a.asn} b=${b.asn}`);
      expect(l.capacityMbps).toBe(rel.rel === "p2c" ? TRANSIT_MBPS[kindOf(b.asn)] : CLIQUE_MBPS);
    }
    for (const end of [l.a, l.b]) {
      const ifc = router(end.router).interfaces.find((i) => i.name === end.iface);
      expect(ifc?.link).toBe(l.id);
      expect(ifc?.speedMbps).toBe(l.capacityMbps);
    }
  }

  for (const { as: a, cities } of plans) {
    const own = w.routers.filter((r) => r.asn === a.asn);
    const seen = new Set([own[0]!.id]);
    const queue = [own[0]!.id];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const l of w.links) {
        const other = l.a.router === cur ? l.b.router : l.b.router === cur ? l.a.router : null;
        if (other !== null && router(other).asn === a.asn && !seen.has(other)) {
          seen.add(other);
          queue.push(other);
        }
      }
    }
    expect(seen.size).toBe(own.length);
    if (a.kind === "tier1" && cities.length >= 3) {
      for (const r of own) expect(w.links.filter((l) => l.kind === "longhaul" && (l.a.router === r.id || l.b.router === r.id)).length).toBeGreaterThanOrEqual(2);
    }
  }

  for (const rel of w.relations) {
    if (rel.rel === "p2c" || isClique(rel, kindOf)) {
      const realised = w.links.filter((l) => router(l.a.router).asn === rel.a && router(l.b.router).asn === rel.b);
      expect(realised.length).toBeGreaterThanOrEqual(1);
      if (rel.rel === "p2c") {
        const home = plans.find((p) => p.as.asn === rel.b)!.home;
        for (const l of realised) expect(cityOf(router(l.b.router))).toBe(home);
      }
    } else {
      const ixesOf = (asn: number) => new Set(w.ixMembers.filter((m) => router(m.router).asn === asn).map((m) => m.ix));
      const ia = ixesOf(rel.a);
      expect([...ixesOf(rel.b)].some((x) => ia.has(x))).toBe(true);
    }
  }

  for (const m of w.ixMembers) {
    const r = router(m.router);
    const ix = w.ixes[m.ix]!;
    expect(cityOf(r)).toBe(ix.city);
    expect(["tier1", "player"]).not.toContain(as(r.asn).kind);
    const ifc = r.interfaces.find((i) => i.name === m.iface);
    expect(ifc?.ix).toBe(m.ix);
    expect(ifc?.link).toBeNull();
    expect(ifc?.speedMbps).toBe(ixPortMbps(r));
  }
  const memberKeys = w.ixMembers.map((m) => `${m.ix}/${router(m.router).asn}`);
  expect(new Set(memberKeys).size).toBe(memberKeys.length);

  for (const r of w.routers) {
    expect(r.interfaces[0]?.name).toBe("lo");
    expect(r.interfaces[0]?.link).toBeNull();
    expect(r.interfaces[0]?.ix).toBeNull();
    r.interfaces.slice(1).forEach((ifc, i) => {
      expect(ifc.name).toBe(`eth${i}`);
      expect((ifc.link === null) !== (ifc.ix === null)).toBe(true);
    });
    const firstIx = r.interfaces.findIndex((i) => i.ix !== null);
    if (firstIx >= 0) expect(r.interfaces.slice(firstIx).every((i) => i.ix !== null)).toBe(true);
    const linkEnds = w.links.flatMap((l) => [l.a, l.b]).filter((e) => e.router === r.id).length;
    const members = w.ixMembers.filter((m) => m.router === r.id).length;
    expect(r.interfaces.length).toBe(1 + linkEnds + members);
  }
}

function fail(message: string): never {
  throw new Error(message);
}
