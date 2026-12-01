import { expect } from "bun:test";
import { containsIp, formatIp, ipEquals, prefixOf, type As, type Router, type World } from "@bgp-tycoon/core";
import { infra4, infra6, type AsPlan } from "../src/world/ases.ts";
import { cityDistanceKm } from "../src/world/geo.ts";
import { BACKBONE_MBPS, CLIQUE_MBPS, isClique, ixPortMbps, TRANSIT_MBPS } from "../src/world/links.ts";

/** Task 5 invariants: unique addresses, shared link subnets, address sources, IX LANs, link-locals. */
export function checkAddressing(w: World): void {
  const { as, router } = lookups(w);
  const seen = new Set<string>();
  for (const r of w.routers) {
    const lo = r.interfaces[0]!;
    expect(lo.v4).toEqual({ addr: r.loopback4, len: 32 });
    expect(lo.v6).toEqual({ addr: r.loopback6, len: 128 });
    expect(lo.ll6).toBeNull();
    expect(containsIp(infra4(as(r.asn)), r.loopback4)).toBe(true);
    expect(containsIp(infra6(as(r.asn)), r.loopback6)).toBe(true);
    for (const i of r.interfaces) {
      for (const a of [i.v4, i.v6]) {
        if (!a) throw new Error(`${r.hostname} ${i.name} has no address`);
        const key = formatIp(a.addr);
        if (seen.has(key)) throw new Error(`duplicate address ${key}`);
        seen.add(key);
      }
      if (i.name !== "lo") expect(formatIp(i.ll6!)).toStartWith("fe80::");
    }
  }
  for (const x of w.ixes) {
    if (x.routeServer) {
      expect(seen.has(formatIp(x.routeServer.addr4))).toBe(false);
      expect(seen.has(formatIp(x.routeServer.addr6))).toBe(false);
    }
  }
  const ifc = (id: number, name: string) => router(id).interfaces.find((i) => i.name === name)!;
  for (const l of w.links) {
    const a = ifc(l.a.router, l.a.iface);
    const b = ifc(l.b.router, l.b.iface);
    expect([a.v4!.len, b.v4!.len, a.v6!.len, b.v6!.len]).toEqual([31, 31, 127, 127]);
    expect(prefixOf(a.v4!.addr, 31)).toEqual(prefixOf(b.v4!.addr, 31));
    expect(prefixOf(a.v6!.addr, 127)).toEqual(prefixOf(b.v6!.addr, 127));
    const asA = router(l.a.router).asn;
    const asB = router(l.b.router).asn;
    const rel = w.relations.find((x) => x.a === asA && x.b === asB);
    const source = asA === asB ? asA : rel?.rel === "p2c" ? rel.a : Math.min(asA, asB);
    expect(source).toBe(asA);
    expect(containsIp(infra4(as(source)), a.v4!.addr)).toBe(true);
    expect(containsIp(infra6(as(source)), a.v6!.addr)).toBe(true);
  }
  for (const m of w.ixMembers) {
    const x = w.ixes[m.ix]!;
    const i = ifc(m.router, m.iface);
    expect(i.v4!.len).toBe(x.lan4.len);
    expect(i.v6!.len).toBe(x.lan6.len);
    expect(containsIp(x.lan4, i.v4!.addr)).toBe(true);
    expect(containsIp(x.lan6, i.v6!.addr)).toBe(true);
    if (x.routeServer) {
      expect(ipEquals(i.v4!.addr, x.routeServer.addr4)).toBe(false);
      expect(ipEquals(i.v6!.addr, x.routeServer.addr6)).toBe(false);
    }
  }
}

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
