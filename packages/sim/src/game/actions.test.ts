import { describe, expect, test } from "bun:test";
import { BILLING_PERIOD, POP_CAPEX, TRANSIT_PRICE } from "../balance.ts";
import { sessionKey } from "../bgp/policy.ts";
import { stateHash } from "../canon.ts";
import { ActionError, applyAction, type Action } from "./actions.ts";
import { createEngine, routesOf, step, trafficOf, type Engine } from "./engine.ts";
import { forward } from "./routing.ts";

const SEED = "actions";

function fresh(): Engine {
  return createEngine(SEED);
}

const probe = fresh();
const world = probe.state.world;
const P = world.playerAsn;
const playerAs = world.ases.find((a) => a.asn === P);
if (!playerAs) throw new Error("no player");
const HOME = playerAs.home;
const tier1 = world.ases.find((a) => a.kind === "tier1" && a.cities.some((c) => c !== HOME));
if (!tier1) throw new Error("no tier1");
const T1CITY = tier1.cities.find((c) => c !== HOME) as number;
const freeCity = world.cities.find((c) => c.id !== HOME)?.id as number;

function player(e: Engine) {
  const a = e.state.world.ases.find((x) => x.asn === P);
  if (!a) throw new Error("no player");
  return a;
}

/** buildPop at T1CITY + transit from tier1; returns the new link id. */
function withTransit(e: Engine, mbps = 1000): number {
  applyAction(e, { type: "buildPop", city: T1CITY });
  applyAction(e, { type: "buyTransit", provider: tier1?.asn as number, city: T1CITY, mbps });
  return e.state.world.links.length - 1;
}

/** Fabricate a customer at the player's home. Returns its link id. */
function withCustomer(e: Engine): { asn: number; link: number } {
  const c = e.state.world.ases.find((a) => a.kind === "eyeball" || a.kind === "content");
  if (!c) throw new Error("no customer candidate");
  const id = e.state.world.links.length;
  e.state.world.links.push({ id, a: P, b: c.asn, rel: "p2c", city: HOME, ix: null, capacityMbps: 1000 });
  e.state.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 400, commitMbps: 1000, loadSum: 0, downDays: 0 });
  e.state.customers.push({ asn: c.asn, link: id, satisfaction: 700, since: 0 });
  e.state.routingVersion++;
  return { asn: c.asn, link: id };
}

/** An IX and a non-tier1 AS present there with open policy. */
const ixPick = (() => {
  for (const ix of world.ixes) {
    const t = world.ases.find((a) => a.asn !== P && a.kind !== "tier1" && a.policy === "open" && a.cities.includes(ix.city));
    if (t) return { ix, target: t };
  }
  throw new Error("no ix with open AS");
})();

function joined(e: Engine): void {
  if (ixPick.ix.city !== HOME) applyAction(e, { type: "buildPop", city: ixPick.ix.city });
  applyAction(e, { type: "joinIx", ix: ixPick.ix.id });
}

function rejects(e: Engine, a: Action, msg?: RegExp): void {
  const before = stateHash(e.state);
  let err: unknown;
  try {
    applyAction(e, a);
  } catch (x) {
    err = x;
  }
  expect(err).toBeInstanceOf(ActionError);
  if (msg) expect((err as Error).message).toMatch(msg);
  expect(stateHash(e.state)).toBe(before);
}

describe("malformed actions", () => {
  /** Replayed logs are untrusted JSON: feed shapes the type system would reject. */
  const each = (values: unknown[], msg: RegExp) => {
    const e = fresh();
    e.state.unlocked = { rov: true, roa: true, blackhole: true };
    for (const v of values) rejects(e, v as Action, msg);
  };
  test("non-object action", () => each([null, undefined, 5, "buildPop", [], true], /must be an object/));
  test("unknown type", () =>
    each([{}, { type: "nope" }, { type: "toString" }, JSON.parse('{"type":"__proto__"}'), { type: 3 }], /unknown action type/i));
  test("missing fields", () =>
    each(
      [
        { type: "buildPop" },
        { type: "buyTransit", provider: tier1.asn, city: T1CITY },
        { type: "upgradeLink", mbps: 1000 },
        { type: "requestPeering", ix: 0 },
      ],
      /must be an integer/,
    ));
  test("non-integer numbers", () =>
    each(
      [
        { type: "setPrice", pricePerMbps: 400.5 },
        { type: "buildPop", city: String(freeCity) },
        { type: "upgradeLink", link: Number.NaN, mbps: 1000 },
        { type: "buyTransit", provider: tier1.asn, city: T1CITY, mbps: Number.POSITIVE_INFINITY },
        { type: "setSessionPolicy", link: 0, localPref: 1.5 },
        { type: "setSessionPolicy", link: 0, prepend: "2" },
        { type: "setSessionPolicy", link: 0, med: null },
      ],
      /must be an integer/,
    ));
  test("non-boolean enabled", () =>
    each(
      [
        { type: "setRov", enabled: 1 },
        { type: "setRov" },
        { type: "setCustomerFilter", link: 0, enabled: "true" },
        { type: "setBlackhole", customer: P },
      ],
      /must be a boolean/,
    ));
});

describe("engine caches", () => {
  test("traffic recomputes on version change, routes when the routing input changes", () => {
    const e = fresh();
    const r1 = routesOf(e);
    expect(routesOf(e)).toBe(r1);
    const t1 = trafficOf(e);
    expect(trafficOf(e)).toBe(t1);
    e.state.demandVersion++;
    const t2 = trafficOf(e);
    expect(t2).not.toBe(t1);
    expect(routesOf(e)).toBe(r1);
    // A new routing version with the same input reuses the result; a link failing and coming back returns to it.
    e.state.routingVersion++;
    expect(routesOf(e)).toBe(r1);
    const link = e.state.links[0];
    if (!link) throw new Error("no links");
    link.status = "down";
    e.state.routingVersion++;
    const r2 = routesOf(e);
    expect(r2).not.toBe(r1);
    expect(r2.best).not.toEqual(r1.best);
    link.status = "up";
    e.state.routingVersion++;
    expect(routesOf(e)).toBe(r1);
  });
});

describe("buildPop", () => {
  test("adds city, pays capex", () => {
    const e = fresh();
    const cash = e.state.cash;
    applyAction(e, { type: "buildPop", city: freeCity });
    expect(player(e).cities).toContain(freeCity);
    expect([...player(e).cities].sort((a, b) => a - b)).toEqual(player(e).cities);
    expect(e.state.cash).toBe(cash - POP_CAPEX);
  });
  test("rejects invalid city", () => rejects(fresh(), { type: "buildPop", city: 9999 }));
  test("rejects existing PoP", () => rejects(fresh(), { type: "buildPop", city: HOME }));
  test("rejects without cash", () => {
    const e = fresh();
    e.state.cash = POP_CAPEX - 1;
    rejects(e, { type: "buildPop", city: freeCity });
  });
});

describe("closePop", () => {
  test("removes city", () => {
    const e = fresh();
    applyAction(e, { type: "buildPop", city: freeCity });
    applyAction(e, { type: "closePop", city: freeCity });
    expect(player(e).cities).not.toContain(freeCity);
  });
  test("rejects non-PoP", () => rejects(fresh(), { type: "closePop", city: freeCity }));
  test("rejects home", () => rejects(fresh(), { type: "closePop", city: HOME }));
  test("rejects with a live link", () => {
    const e = fresh();
    withTransit(e);
    rejects(e, { type: "closePop", city: T1CITY });
  });
  test("rejects IX city", () => {
    const e = fresh();
    expect(ixPick.ix.city).not.toBe(HOME);
    joined(e);
    rejects(e, { type: "closePop", city: ixPick.ix.city });
  });
});

describe("buyTransit", () => {
  test("appends link and state, bumps routing", () => {
    const e = fresh();
    applyAction(e, { type: "buildPop", city: T1CITY });
    const v = e.state.routingVersion;
    applyAction(e, { type: "buyTransit", provider: tier1.asn, city: T1CITY, mbps: 1000 });
    const id = e.state.world.links.length - 1;
    expect(e.state.world.links[id]).toEqual({ id, a: tier1.asn, b: P, rel: "p2c", city: T1CITY, ix: null, capacityMbps: 1000 });
    expect(e.state.links.length).toBe(e.state.world.links.length);
    expect(e.state.links[id]).toMatchObject({ id, status: "up", pricePerMbps: TRANSIT_PRICE.tier1, commitMbps: 1000 });
    expect(e.state.routingVersion).toBe(v + 1);
  });
  test("player reaches every non-player prefix", () => {
    const e = fresh();
    withTransit(e);
    const routes = routesOf(e);
    for (const p of e.state.world.prefixes.filter((x) => x.owner !== P)) {
      expect(forward(e.state, routes, P, p.id).outcome).toBe("delivered");
    }
  });
  test("rejects non-transit provider", () => {
    const e = fresh();
    const eb = world.ases.find((a) => a.kind === "eyeball" && a.cities.includes(HOME)) ?? world.ases.find((a) => a.kind === "eyeball");
    rejects(e, { type: "buyTransit", provider: eb?.asn as number, city: HOME, mbps: 1000 });
  });
  test("rejects provider absent from city", () => {
    const e = fresh();
    const absent = world.cities.find((c) => !tier1.cities.includes(c.id))?.id as number;
    if (absent !== HOME) applyAction(e, { type: "buildPop", city: absent });
    rejects(e, { type: "buyTransit", provider: tier1.asn, city: absent, mbps: 1000 });
  });
  test("rejects without PoP", () => rejects(fresh(), { type: "buyTransit", provider: tier1.asn, city: T1CITY, mbps: 1000 }));
  test("rejects bad mbps", () => {
    for (const mbps of [0, 50, 150, 100_100, 1000.5]) {
      const e = fresh();
      applyAction(e, { type: "buildPop", city: T1CITY });
      rejects(e, { type: "buyTransit", provider: tier1.asn, city: T1CITY, mbps });
    }
  });
  test("rejects duplicate provider", () => {
    const e = fresh();
    withTransit(e);
    rejects(e, { type: "buyTransit", provider: tier1.asn, city: T1CITY, mbps: 500 });
  });
});

describe("joinIx / leaveIx", () => {
  test("join adds membership", () => {
    const e = fresh();
    joined(e);
    expect(e.state.ixMemberships).toEqual([ixPick.ix.id]);
  });
  test("join rejects without PoP", () => {
    const ix = world.ixes.find((x) => x.city !== HOME);
    if (!ix) throw new Error("seed has no IX outside home");
    rejects(fresh(), { type: "joinIx", ix: ix.id });
  });
  test("join rejects when member", () => {
    const e = fresh();
    joined(e);
    rejects(e, { type: "joinIx", ix: ixPick.ix.id });
  });
  test("join rejects unknown ix", () => rejects(fresh(), { type: "joinIx", ix: 9999 }));
  test("leave removes membership and p2p links, bumps routing", () => {
    const e = fresh();
    joined(e);
    const id = e.state.world.links.length;
    e.state.world.links.push({ id, a: P, b: ixPick.target.asn, rel: "p2p", city: ixPick.ix.city, ix: ixPick.ix.id, capacityMbps: 10_000 });
    e.state.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 0, commitMbps: 0, loadSum: 0, downDays: 0 });
    const v = e.state.routingVersion;
    applyAction(e, { type: "leaveIx", ix: ixPick.ix.id });
    expect(e.state.ixMemberships).toEqual([]);
    expect(e.state.links[id]?.status).toBe("removed");
    expect(e.state.routingVersion).toBe(v + 1);
  });
  test("leave rejects non-member", () => rejects(fresh(), { type: "leaveIx", ix: ixPick.ix.id }));
});

describe("requestPeering", () => {
  test("accept appends p2p link, refusal logs; draw always happens", () => {
    const e = fresh();
    joined(e);
    const before = structuredClone(e.state.rng.ai);
    const links = e.state.world.links.length;
    const logs = e.state.log.length;
    const v = e.state.routingVersion;
    applyAction(e, { type: "requestPeering", asn: ixPick.target.asn, ix: ixPick.ix.id });
    expect(e.state.rng.ai).not.toEqual(before);
    if (e.state.world.links.length === links + 1) {
      const l = e.state.world.links[links];
      expect(l).toMatchObject({ rel: "p2p", ix: ixPick.ix.id, city: ixPick.ix.city, capacityMbps: 10_000 });
      expect([l?.a, l?.b].sort()).toEqual([P, ixPick.target.asn].sort());
      expect(e.state.links.length).toBe(links + 1);
      expect(e.state.routingVersion).toBe(v + 1);
    } else {
      expect(e.state.log.length).toBe(logs + 1);
      expect(e.state.routingVersion).toBe(v);
    }
  });
  test("tier1 always refuses", () => {
    const ix = world.ixes.find((x) => world.ases.some((a) => a.kind === "tier1" && a.cities.includes(x.city)));
    if (!ix) throw new Error("seed has no IX with a tier1");
    const t = world.ases.find((a) => a.kind === "tier1" && a.cities.includes(ix.city)) as (typeof world.ases)[number];
    const e = fresh();
    if (ix.city !== HOME) applyAction(e, { type: "buildPop", city: ix.city });
    applyAction(e, { type: "joinIx", ix: ix.id });
    const links = e.state.world.links.length;
    applyAction(e, { type: "requestPeering", asn: t.asn, ix: ix.id });
    expect(e.state.world.links.length).toBe(links);
  });
  test("deterministic for same seed and actions", () => {
    const run = () => {
      const e = fresh();
      joined(e);
      applyAction(e, { type: "requestPeering", asn: ixPick.target.asn, ix: ixPick.ix.id });
      return stateHash(e.state);
    };
    expect(run()).toBe(run());
  });
  test("rejects non-member", () => rejects(fresh(), { type: "requestPeering", asn: ixPick.target.asn, ix: ixPick.ix.id }));
  test("rejects target absent from IX city", () => {
    const e = fresh();
    joined(e);
    const absent = world.ases.find((a) => a.asn !== P && !a.cities.includes(ixPick.ix.city));
    if (!absent) throw new Error("seed has no AS absent from IX city");
    rejects(e, { type: "requestPeering", asn: absent.asn, ix: ixPick.ix.id });
  });
  test("rejects player as target", () => {
    const e = fresh();
    joined(e);
    rejects(e, { type: "requestPeering", asn: P, ix: ixPick.ix.id });
  });
  test("rejects existing link", () => {
    const e = fresh();
    joined(e);
    const id = e.state.world.links.length;
    e.state.world.links.push({ id, a: P, b: ixPick.target.asn, rel: "p2p", city: ixPick.ix.city, ix: ixPick.ix.id, capacityMbps: 10_000 });
    e.state.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 0, commitMbps: 0, loadSum: 0, downDays: 0 });
    rejects(e, { type: "requestPeering", asn: ixPick.target.asn, ix: ixPick.ix.id });
  });
});

describe("upgradeLink / cancelLink", () => {
  test("upgrade raises capacity and commit", () => {
    const e = fresh();
    const id = withTransit(e);
    applyAction(e, { type: "upgradeLink", link: id, mbps: 2000 });
    expect(e.state.world.links[id]?.capacityMbps).toBe(2000);
    expect(e.state.links[id]?.commitMbps).toBe(2000);
  });
  test("upgrade invalidates traffic", () => {
    const e = fresh();
    const id = withTransit(e, 100);
    const t1 = trafficOf(e);
    const v = e.state.demandVersion;
    applyAction(e, { type: "upgradeLink", link: id, mbps: 100_000 });
    expect(e.state.demandVersion).toBe(v + 1);
    const t2 = trafficOf(e);
    expect(t2).not.toBe(t1);
    expect(t2.delivered).toBeGreaterThanOrEqual(t1.delivered);
  });
  test("upgrade rejects non-player link", () => rejects(fresh(), { type: "upgradeLink", link: 0, mbps: 100_000 }));
  test("upgrade rejects removed link", () => {
    const e = fresh();
    const id = withTransit(e);
    applyAction(e, { type: "cancelLink", link: id });
    rejects(e, { type: "upgradeLink", link: id, mbps: 2000 });
  });
  test("upgrade rejects not larger / bad mbps", () => {
    const e = fresh();
    const id = withTransit(e);
    rejects(e, { type: "upgradeLink", link: id, mbps: 1000 });
    rejects(e, { type: "upgradeLink", link: id, mbps: 1050 });
  });
  test("upgrade rejects customer link", () => {
    const e = fresh();
    const c = withCustomer(e);
    rejects(e, { type: "upgradeLink", link: c.link, mbps: 2000 });
  });
  test("cancel marks removed, bumps routing", () => {
    const e = fresh();
    const id = withTransit(e);
    const v = e.state.routingVersion;
    applyAction(e, { type: "cancelLink", link: id });
    expect(e.state.links[id]?.status).toBe("removed");
    expect(e.state.routingVersion).toBe(v + 1);
  });
  test("cancel rejects non-player / removed / customer", () => {
    rejects(fresh(), { type: "cancelLink", link: 0 });
    const e = fresh();
    const id = withTransit(e);
    applyAction(e, { type: "cancelLink", link: id });
    rejects(e, { type: "cancelLink", link: id });
    const c = withCustomer(e);
    rejects(e, { type: "cancelLink", link: c.link }, /customers leave/i);
  });
  test("cancelling on the bill tick still pays that period", () => {
    const a = fresh();
    withTransit(a);
    const b = fresh();
    const id = withTransit(b);
    while (b.state.tick < BILLING_PERIOD) {
      step(a, []);
      step(b, []);
    }
    const ls = b.state.links[id];
    if (!ls) throw new Error("no link state");
    const charge = Math.max(ls.commitMbps, Math.trunc(ls.loadSum / BILLING_PERIOD)) * ls.pricePerMbps;
    expect(charge).toBeGreaterThan(0);
    const cash0 = b.state.cash;
    step(a, []);
    step(b, [{ type: "cancelLink", link: id }]);
    expect(a.state.lastReport?.transit).toBe(charge);
    expect(b.state.lastReport?.transit).toBe(0);
    expect(b.state.cash).toBe(cash0 - charge + (b.state.lastReport?.profit ?? 0));
    expect(b.state.log.some((l) => l.kind === "money" && l.text.startsWith(`Final bill for transit from ${tier1?.name} in `))).toBe(true);
  });
  test("cancelling mid-period pays the elapsed days", () => {
    const e = fresh();
    const id = withTransit(e);
    while (e.state.tick < BILLING_PERIOD + 15) step(e, []);
    const ls = e.state.links[id];
    if (!ls) throw new Error("no link state");
    const charge = Math.trunc((Math.max(ls.commitMbps, Math.trunc(ls.loadSum / 15)) * ls.pricePerMbps * 15) / BILLING_PERIOD);
    expect(charge).toBeGreaterThan(0);
    const cash0 = e.state.cash;
    applyAction(e, { type: "cancelLink", link: id });
    expect(e.state.cash).toBe(cash0 - charge);
    expect(ls.loadSum).toBe(0);
  });
});

describe("setPrice", () => {
  test("sets price", () => {
    const e = fresh();
    applyAction(e, { type: "setPrice", pricePerMbps: 500 });
    expect(e.state.playerPrice).toBe(500);
  });
  test("rejects out of range", () => {
    for (const p of [49, 5001, 100.5]) rejects(fresh(), { type: "setPrice", pricePerMbps: p });
  });
});

describe("setSessionPolicy", () => {
  test("merges fields, bumps routing", () => {
    const e = fresh();
    const id = withTransit(e);
    const v = e.state.routingVersion;
    applyAction(e, { type: "setSessionPolicy", link: id, localPref: 300 });
    applyAction(e, { type: "setSessionPolicy", link: id, prepend: 2, med: 10 });
    expect(e.state.policies.sessions[sessionKey(P, id)]).toEqual({ localPref: 300, prepend: 2, med: 10 });
    expect(e.state.routingVersion).toBe(v + 2);
  });
  test("rejects non-player / removed link", () => {
    rejects(fresh(), { type: "setSessionPolicy", link: 0, localPref: 10 });
    const e = fresh();
    const id = withTransit(e);
    applyAction(e, { type: "cancelLink", link: id });
    rejects(e, { type: "setSessionPolicy", link: id, localPref: 10 });
  });
  test("rejects out of range values", () => {
    const e = fresh();
    const id = withTransit(e);
    rejects(e, { type: "setSessionPolicy", link: id, localPref: 1001 });
    rejects(e, { type: "setSessionPolicy", link: id, prepend: 6 });
    rejects(e, { type: "setSessionPolicy", link: id, med: -1 });
  });
});

describe("setCustomerFilter", () => {
  test("enable / disable", () => {
    const e = fresh();
    const c = withCustomer(e);
    const pfx = e.state.world.prefixes.find((p) => p.owner === c.asn)?.id;
    const v = e.state.routingVersion;
    applyAction(e, { type: "setCustomerFilter", link: c.link, enabled: true });
    expect(e.state.policies.sessions[sessionKey(P, c.link)]?.allowPrefixes).toEqual([pfx as number]);
    applyAction(e, { type: "setCustomerFilter", link: c.link, enabled: false });
    expect(e.state.policies.sessions[sessionKey(P, c.link)]?.allowPrefixes).toBeUndefined();
    expect(e.state.routingVersion).toBe(v + 2);
  });
  test("rejects non-customer link", () => {
    const e = fresh();
    const id = withTransit(e);
    rejects(e, { type: "setCustomerFilter", link: id, enabled: true });
  });
});

describe("setRov / createRoa / setBlackhole", () => {
  test("setRov", () => {
    const e = fresh();
    e.state.unlocked.rov = true;
    const v = e.state.routingVersion;
    applyAction(e, { type: "setRov", enabled: true });
    expect(e.state.policies.ases[P]?.rov).toBe(true);
    expect(e.state.routingVersion).toBe(v + 1);
  });
  test("setRov rejects when locked", () => rejects(fresh(), { type: "setRov", enabled: true }, /locked/i));
  test("createRoa", () => {
    const e = fresh();
    e.state.unlocked.roa = true;
    const v = e.state.routingVersion;
    applyAction(e, { type: "createRoa" });
    const pfx = e.state.world.prefixes.find((p) => p.owner === P)?.id;
    expect(e.state.world.roas).toContainEqual({ prefix: pfx as number, asn: P });
    const ps = e.state.world.roas.map((r) => r.prefix);
    expect([...ps].sort((a, b) => a - b)).toEqual(ps);
    expect(e.state.routingVersion).toBe(v + 1);
  });
  test("createRoa rejects locked / duplicate", () => {
    rejects(fresh(), { type: "createRoa" }, /locked/i);
    const e = fresh();
    e.state.unlocked.roa = true;
    applyAction(e, { type: "createRoa" });
    rejects(e, { type: "createRoa" });
  });
  test("setBlackhole toggles, bumps demand", () => {
    const e = fresh();
    e.state.unlocked.blackhole = true;
    const c = withCustomer(e);
    const v = e.state.demandVersion;
    applyAction(e, { type: "setBlackhole", customer: c.asn, enabled: true });
    expect(e.state.blackholed).toEqual([c.asn]);
    applyAction(e, { type: "setBlackhole", customer: c.asn, enabled: false });
    expect(e.state.blackholed).toEqual([]);
    expect(e.state.demandVersion).toBe(v + 2);
  });
  test("setBlackhole rejects locked / unknown customer", () => {
    const e = fresh();
    const c = withCustomer(e);
    rejects(e, { type: "setBlackhole", customer: c.asn, enabled: true }, /locked/i);
    e.state.unlocked.blackhole = true;
    rejects(e, { type: "setBlackhole", customer: 1, enabled: true });
  });
});
