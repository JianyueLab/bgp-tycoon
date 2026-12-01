import type { AsKind, AsRelation, Interface, IxMember, Link, LinkKind, Router } from "@bgp-tycoon/core";
import { pick, type RngState } from "../rng.ts";
import { ixMemberPlans, type AsPlan } from "./ases.ts";
import { cityDistanceKm, type Geo } from "./geo.ts";

export const XCONNECT_LATENCY_US = 50;
export const METRO_LATENCY_US = 500;
export const LONGHAUL_US_PER_KM = 10;
/** Intra-AS link capacity by owner kind. */
export const BACKBONE_MBPS: Record<AsKind, number> = { tier1: 400_000, tier2: 100_000, eyeball: 20_000, content: 20_000, hosting: 20_000, bad: 20_000, player: 20_000 };
/** Transit link capacity by customer kind. */
export const TRANSIT_MBPS: Record<AsKind, number> = { tier1: 100_000, tier2: 100_000, content: 40_000, hosting: 20_000, eyeball: 20_000, bad: 10_000, player: 10_000 };
export const CLIQUE_MBPS = 100_000;

export interface Topology { routers: Router[]; links: Link[]; ixMembers: IxMember[] }

/** Tier-1 pairs peer privately; every other p2p relation is public peering over an IX. */
export function isClique(rel: AsRelation, kindOf: (asn: number) => AsKind): boolean {
  return rel.rel === "p2p" && kindOf(rel.a) === "tier1" && kindOf(rel.b) === "tier1";
}

export function ixPortMbps(r: Router): number {
  return r.model === "small" ? 10_000 : 100_000;
}

/**
 * Intra-AS links first (AS order), then one link per realised relation, then IX memberships. Interfaces
 * are `lo`, then `eth0`, `eth1`, … in that creation order.
 */
export function makeLinks(r: RngState, geo: Geo, plans: readonly AsPlan[], relations: readonly AsRelation[], routers: readonly Router[]): Topology {
  const cityOf = (rt: Router) => (geo.datacenters[rt.datacenter] ?? fail(`no datacenter ${rt.datacenter}`)).city;
  const city = (id: number) => geo.cities[id] ?? fail(`no city ${id}`);
  const ifaces: Interface[][] = routers.map(() => [{ name: "lo", speedMbps: 0, link: null, ix: null, v4: null, v6: null, ll6: null }]);
  const addIface = (rt: Router, speedMbps: number, link: number | null, ix: number | null): string => {
    const list = ifaces[rt.id] ?? fail(`no router ${rt.id}`);
    const name = `eth${list.length - 1}`;
    list.push({ name, speedMbps, link, ix, v4: null, v6: null, ll6: null });
    return name;
  };
  const links: Link[] = [];
  const linked = (a: Router, b: Router) => links.some((l) => (l.a.router === a.id && l.b.router === b.id) || (l.a.router === b.id && l.b.router === a.id));
  const connect = (a: Router, b: Router, capacityMbps: number) => {
    const kind: LinkKind = a.datacenter === b.datacenter ? "xconnect" : cityOf(a) === cityOf(b) ? "metro" : "longhaul";
    const latencyUs = kind === "xconnect" ? XCONNECT_LATENCY_US : kind === "metro" ? METRO_LATENCY_US : Math.round(cityDistanceKm(city(cityOf(a)), city(cityOf(b))) * LONGHAUL_US_PER_KM);
    const id = links.length;
    links.push({ id, kind, a: { router: a.id, iface: addIface(a, capacityMbps, id, null) }, b: { router: b.id, iface: addIface(b, capacityMbps, id, null) }, capacityMbps, latencyUs, up: true });
  };
  const routersOf = (asn: number, cityId?: number) => routers.filter((rt) => rt.asn === asn && (cityId === undefined || cityOf(rt) === cityId));

  for (const plan of plans) {
    const own = routersOf(plan.as.asn);
    const cap = BACKBONE_MBPS[plan.as.kind];
    const order = ringOrder(plan, geo);
    const seq = own.slice().sort((a, b) => order.indexOf(cityOf(a)) - order.indexOf(cityOf(b)) || a.id - b.id);
    for (let i = 0; i + 1 < seq.length; i++) connect(seq[i] as Router, seq[i + 1] as Router, cap);
    if (seq.length >= 3) connect(seq[seq.length - 1] as Router, seq[0] as Router, cap);
    if (plan.as.kind === "tier1" && plan.cities.length >= 3) {
      const longhauls = (rt: Router) => links.filter((l) => l.kind === "longhaul" && (l.a.router === rt.id || l.b.router === rt.id)).length;
      const dist2 = (a: Router, b: Router) => (city(cityOf(a)).x - city(cityOf(b)).x) ** 2 + (city(cityOf(a)).y - city(cityOf(b)).y) ** 2;
      for (const rt of seq) {
        while (longhauls(rt) < 2) {
          const far = seq.filter((o) => cityOf(o) !== cityOf(rt) && !linked(rt, o)).sort((a, b) => dist2(rt, a) - dist2(rt, b) || a.id - b.id);
          connect(rt, far[0] ?? fail(`no chord for ${rt.hostname}`), cap);
        }
      }
    }
  }

  const planOf = new Map(plans.map((p) => [p.as.asn, p] as const));
  const kindOf = (asn: number) => (planOf.get(asn) ?? fail(`no AS${asn}`)).as.kind;
  const pair = (as: Router[], bs: Router[]): [Router, Router] => {
    for (const a of as) for (const b of bs) if (a.datacenter === b.datacenter) return [a, b];
    return [as[0] ?? fail("no router"), bs[0] ?? fail("no router")];
  };
  for (const rel of relations) {
    if (rel.rel === "p2c") {
      const customer = planOf.get(rel.b) ?? fail(`no AS${rel.b}`);
      const [cr] = routersOf(rel.b, customer.home);
      const [pr] = pair(routersOf(rel.a, customer.home), cr ? [cr] : []);
      connect(pr, cr ?? fail(`AS${rel.b} has no router at home`), TRANSIT_MBPS[customer.as.kind]);
    } else if (isClique(rel, kindOf)) {
      const a = planOf.get(rel.a) ?? fail(`no AS${rel.a}`);
      const b = planOf.get(rel.b) ?? fail(`no AS${rel.b}`);
      const shared = a.cities.filter((c) => b.cities.includes(c));
      const c = pick(r, shared);
      const [ra, rb] = pair(routersOf(rel.a, c), routersOf(rel.b, c));
      connect(ra, rb, CLIQUE_MBPS);
    }
  }

  const ixMembers: IxMember[] = [];
  for (const ix of geo.ixes) {
    for (const plan of ixMemberPlans(plans, ix)) {
      const rt = routersOf(plan.as.asn, ix.city)[0] ?? fail(`AS${plan.as.asn} has no router in IX city`);
      ixMembers.push({ ix: ix.id, router: rt.id, iface: addIface(rt, ixPortMbps(rt), null, ix.id) });
    }
  }

  return { routers: routers.map((rt) => ({ ...rt, interfaces: ifaces[rt.id] ?? [] })), links, ixMembers };
}

/**
 * The AS's cities ordered by angle around their centroid, counter-clockwise from +x in map
 * coordinates. Exact integer arithmetic so the order never depends on float rounding.
 */
export function ringOrder(plan: AsPlan, geo: Geo): number[] {
  const n = plan.cities.length;
  const cs = plan.cities.map((id) => geo.cities[id] ?? fail(`no city ${id}`));
  const sx = cs.reduce((s, c) => s + c.x, 0);
  const sy = cs.reduce((s, c) => s + c.y, 0);
  const vec = (id: number) => {
    const c = geo.cities[id] ?? fail(`no city ${id}`);
    return [n * c.x - sx, n * c.y - sy] as const;
  };
  const half = ([x, y]: readonly [number, number]) => (y > 0 || (y === 0 && x >= 0) ? 0 : 1);
  return plan.cities.slice().sort((a, b) => {
    const va = vec(a);
    const vb = vec(b);
    return half(va) - half(vb) || vb[0] * va[1] - va[0] * vb[1] || a - b;
  });
}

function fail(message: string): never {
  throw new Error(message);
}
