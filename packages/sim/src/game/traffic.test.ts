import { expect, test } from "bun:test";
import { computeRoutes } from "../bgp/compute.ts";
import type { LinkRel } from "../types.ts";
import { bgpInputFor, forward } from "./routing.ts";
import { createGame, type GameState } from "./state.ts";
import { computeTraffic } from "./traffic.ts";

function addLink(s: GameState, a: number, b: number, rel: LinkRel, cap: number): number {
  const id = s.world.links.length;
  const home = s.world.ases.find((x) => x.asn === b)?.home ?? 0;
  s.world.links.push({ id, a, b, rel, city: home, ix: null, capacityMbps: cap });
  s.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 0, commitMbps: 0, loadSum: 0, downDays: 0 });
  s.routingVersion++;
  return id;
}

/** createGame plus a transit link from the first tier1 to the player and one eyeball customer. */
function withPlayer(seed: string): { s: GameState; transit: number; cust: number; custAsn: number } {
  const s = createGame(seed);
  const t1 = s.world.ases.find((a) => a.kind === "tier1");
  const eb = s.world.ases.find((a) => a.kind === "eyeball");
  if (!t1 || !eb) throw new Error("setup");
  const transit = addLink(s, t1.asn, s.world.playerAsn, "p2c", 100_000);
  const cust = addLink(s, s.world.playerAsn, eb.asn, "p2c", 100_000);
  return { s, transit, cust, custAsn: eb.asn };
}

const total = (r: { delivered: number; dropped: number; hijacked: number }) => r.delivered + r.dropped + r.hijacked;

test("deterministic", () => {
  const { s } = withPlayer("tr");
  const routes = computeRoutes(bgpInputFor(s));
  expect(computeTraffic(s, routes)).toEqual(computeTraffic(s, routes));
});

test("single flow loads exactly its path, only up links", () => {
  const { s } = withPlayer("tr");
  const c = s.world.ases.findIndex((a) => a.kind === "content");
  const e = s.world.ases.findIndex((a) => a.kind === "eyeball");
  s.contentSize.fill(0);
  s.eyeballSize.fill(0);
  s.contentSize[c] = 400;
  s.eyeballSize[e] = 400;
  const routes = computeRoutes(bgpInputFor(s));
  const ca = s.world.ases[c]?.asn ?? -1;
  const ea = s.world.ases[e]?.asn ?? -1;
  const ep = s.world.prefixes.find((p) => p.owner === ea)?.id ?? -1;
  const cp = s.world.prefixes.find((p) => p.owner === ca)?.id ?? -1;
  const fd = forward(s, routes, ca, ep);
  const fu = forward(s, routes, ea, cp);
  expect(fd.outcome).toBe("delivered");
  const r = computeTraffic(s, routes);
  const expected = new Array<number>(s.world.links.length).fill(0);
  for (const id of fd.links) expected[id] = (expected[id] ?? 0) + 400;
  for (const id of fu.links) expected[id] = (expected[id] ?? 0) + 50;
  expect(r.loads).toEqual(expected);
  expect(r.asTraffic[c]).toBe(450);
  expect(r.asTraffic[e]).toBe(450);
  // A down link carries nothing.
  const s2 = structuredClone(s);
  const victim = fd.links[0] ?? 0;
  const vs = s2.links[victim];
  if (!vs) throw new Error("setup");
  vs.status = "down";
  s2.routingVersion++;
  const r2 = computeTraffic(s2, computeRoutes(bgpInputFor(s2)));
  expect(r2.loads[victim]).toBe(0);
});

test("doubling demandMul doubles every load", () => {
  const { s } = withPlayer("tr");
  s.contentSize = s.contentSize.map((v) => (v > 0 ? 400 : 0));
  s.eyeballSize = s.eyeballSize.map((v) => (v > 0 ? 800 : 0));
  const routes = computeRoutes(bgpInputFor(s));
  const a = computeTraffic(s, routes);
  s.demandMul = 2000;
  const b = computeTraffic(s, routes);
  expect(a.loads.some((x) => x > 0)).toBe(true);
  expect(b.loads).toEqual(a.loads.map((x) => x * 2));
  expect(total(b)).toBe(total(a) * 2);
});

test("congestion reduces delivery, totals conserve", () => {
  const { s, transit } = withPlayer("tr");
  const routes = computeRoutes(bgpInputFor(s));
  const before = computeTraffic(s, routes);
  const busiest = before.loads.reduce((best, v, i) => (v > (before.loads[best] ?? 0) ? i : best), 0);
  const link = s.world.links[busiest];
  if (!link || (before.loads[busiest] ?? 0) === 0) throw new Error("setup");
  link.capacityMbps = Math.max(1, (before.loads[busiest] ?? 0) >> 1);
  const after = computeTraffic(s, routes);
  expect(after.loads).toEqual(before.loads);
  expect(after.delivered).toBeLessThan(total(after));
  expect(after.delivered).toBeLessThan(before.delivered);
  expect(total(after)).toBe(total(before));
  expect(transit).toBeGreaterThan(0);
});

test("DDoS on a blackholed customer is dropped, not carried", () => {
  const { s, cust, custAsn } = withPlayer("tr");
  // Single-home the customer on the player so all traffic toward it crosses `cust`.
  for (const l of s.world.links) {
    const ls = s.links[l.id];
    if (ls && l.id !== cust && (l.a === custAsn || l.b === custAsn)) ls.status = "down";
  }
  s.routingVersion++;
  const routes = computeRoutes(bgpInputFor(s));
  const calm = computeTraffic(s, routes);
  s.events.push({ id: 0, kind: "ddos", start: 0, end: 3, links: [], asn: custAsn, prefix: -1, ix: -1 });
  s.nextEventId = 1;
  s.demandVersion++;
  const attacked = computeTraffic(s, routes);
  expect(attacked.loads[cust] ?? 0).toBeGreaterThan(calm.loads[cust] ?? 0);
  s.blackholed = [custAsn];
  const holed = computeTraffic(s, routes);
  expect(holed.loads[cust]).toBe(calm.loads[cust] ?? 0);
  const attack = total(attacked) - total(calm);
  expect(attack).toBeGreaterThan(0);
  expect(holed.dropped).toBe(calm.dropped + attack);
  expect(holed.delivered).toBe(calm.delivered);
});
