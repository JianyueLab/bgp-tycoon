import { describe, expect, test } from "bun:test";
import { BILLING_PERIOD, DEMAND_GROWTH } from "../balance.ts";
import { stateHash } from "../canon.ts";
import { acquire, churn, playerReach, resizeCustomerLinks, updateSatisfaction } from "./ai.ts";
import { createEngine, step, trafficOf, type Engine } from "./engine.ts";

function me(e: Engine) {
  const a = e.state.world.ases.find((x) => x.asn === e.state.world.playerAsn);
  if (!a) throw new Error("no player");
  return a;
}

/** Transit from a tier1 present in the player's home city (or any tier1, adding its home as a PoP). */
function withTransit(e: Engine): void {
  const s = e.state;
  const P = s.world.playerAsn;
  const t1 = s.world.ases.find((a) => a.kind === "tier1");
  if (!t1) throw new Error("no tier1");
  const id = s.world.links.length;
  s.world.links.push({ id, a: t1.asn, b: P, rel: "p2c", city: t1.home, ix: null, capacityMbps: 100_000 });
  s.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 150, commitMbps: 100_000, loadSum: 0, downDays: 0 });
  s.routingVersion++;
}

/** Player PoPs in about half the cities (every other id), so some candidates are out of footprint. */
function halfFootprint(e: Engine): void {
  const s = e.state;
  const home = me(e).home;
  me(e).cities = s.world.cities.map((c) => c.id).filter((id) => id % 2 === 0 || id === home);
}

function candidates(e: Engine): number[] {
  const cities = me(e).cities;
  return e.state.world.ases
    .filter((a) => (a.kind === "eyeball" || a.kind === "content") && cities.includes(a.home))
    .map((a) => a.asn);
}

describe("playerReach", () => {
  test("0 with no links, 1000 with tier1 transit", () => {
    const e = createEngine("ai");
    expect(e.state.world.prefixes.some((p) => p.owner !== e.state.world.playerAsn)).toBe(true);
    expect(playerReach(e)).toBe(0);
    withTransit(e);
    expect(playerReach(e)).toBe(1000);
  });
});

describe("acquire", () => {
  function run(seed: string, calls: number) {
    const e = createEngine(seed);
    halfFootprint(e);
    withTransit(e);
    const out: number[] = [];
    for (let i = 0; i < calls; i++) {
      const before = e.state.customers.length;
      acquire(e);
      const added = e.state.customers.length - before;
      expect(added).toBeLessThanOrEqual(2);
      out.push(added);
    }
    return { e, out };
  }

  test("signs only in-footprint ASes, ≤2 per call, deterministic", () => {
    const { e } = run("ai", 24);
    expect(candidates(e).length).toBeGreaterThan(2);
    const outside = e.state.world.ases.filter(
      (a) => (a.kind === "eyeball" || a.kind === "content") && !me(e).cities.includes(a.home),
    );
    expect(outside.length).toBeGreaterThan(0);
    const s = e.state;
    expect(s.customers.length).toBeGreaterThan(0);
    for (const c of s.customers) {
      const as = s.world.ases.find((a) => a.asn === c.asn);
      expect(as && me(e).cities.includes(as.home)).toBe(true);
      const link = s.world.links[c.link];
      expect(link).toMatchObject({ a: s.world.playerAsn, b: c.asn, rel: "p2c", city: as?.home });
      expect((link?.capacityMbps ?? 0) % 100).toBe(0);
      expect(link?.capacityMbps ?? 0).toBeGreaterThan(0);
      expect(s.links[c.link]).toMatchObject({ status: "up", pricePerMbps: s.playerPrice, commitMbps: link?.capacityMbps });
    }
    const asns = s.customers.map((c) => c.asn);
    expect(asns).toEqual([...asns].sort((x, y) => x - y));
    expect(new Set(asns).size).toBe(asns.length);
    expect(stateHash(run("ai", 24).e.state)).toBe(stateHash(s));
  });
  // Decision 11 verbatim gives 120 × 100 × 700 × 1000 / 10^9 = 8‰ per candidate at 10× price,
  // so "nothing signs" only holds once priceFactor truncates to 0 (price > 1000× market).
  test("overpricing suppresses signing; priceFactor 0 signs nothing", () => {
    const signed = (mul: number) => {
      const e = createEngine("ai");
      halfFootprint(e);
      withTransit(e);
      e.state.playerPrice = e.state.marketPrice * mul;
      expect(candidates(e).length).toBeGreaterThan(0);
      for (let i = 0; i < 24; i++) acquire(e);
      return e.state.customers.length;
    };
    const atMarket = signed(1);
    expect(atMarket).toBeGreaterThan(4);
    expect(signed(10) * 4).toBeLessThan(atMarket);
    expect(signed(1001)).toBe(0);
  });
});

describe("churn", () => {
  function withCustomer(e: Engine, satisfaction: number): number {
    const s = e.state;
    const P = s.world.playerAsn;
    const c = s.world.ases.find((a) => a.kind === "eyeball");
    if (!c) throw new Error("no eyeball");
    const id = s.world.links.length;
    s.world.links.push({ id, a: P, b: c.asn, rel: "p2c", city: c.home, ix: null, capacityMbps: 1000 });
    s.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 400, commitMbps: 1000, loadSum: 0, downDays: 0 });
    s.customers.push({ asn: c.asn, link: id, satisfaction, since: 0 });
    s.blackholed.push(c.asn);
    return id;
  }

  test("satisfaction 0 leaves within 24 months", () => {
    const e = createEngine("ai");
    const id = withCustomer(e, 0);
    const v0 = e.state.routingVersion;
    let months = 0;
    while (e.state.customers.length > 0 && months < 24) {
      churn(e);
      months++;
    }
    expect(e.state.customers.length).toBe(0);
    expect(e.state.links[id]?.status).toBe("removed");
    expect(e.state.blackholed).toEqual([]);
    expect(e.state.routingVersion).toBeGreaterThan(v0);
  });

  test("satisfaction 1000 never leaves", () => {
    const e = createEngine("ai");
    const id = withCustomer(e, 1000);
    for (let i = 0; i < 24; i++) churn(e);
    expect(e.state.customers.length).toBe(1);
    expect(e.state.links[id]?.status).toBe("up");
  });
});

describe("updateSatisfaction", () => {
  /** Engine with transit and one eyeball customer on a p2c link of the given capacity. */
  function withCustomer(capacityMbps: number): { e: Engine; link: number } {
    const e = createEngine("sat-seed");
    withTransit(e);
    const s = e.state;
    const P = s.world.playerAsn;
    const c = s.world.ases.find((a) => a.kind === "eyeball");
    if (!c) throw new Error("no eyeball");
    const id = s.world.links.length;
    s.world.links.push({ id, a: P, b: c.asn, rel: "p2c", city: c.home, ix: null, capacityMbps });
    s.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 400, commitMbps: capacityMbps, loadSum: 0, downDays: 0 });
    s.customers.push({ asn: c.asn, link: id, satisfaction: 700, since: 0 });
    s.routingVersion++;
    return { e, link: id };
  }
  const q = (target: number) => 700 + Math.trunc((Math.min(1000, Math.max(0, target)) - 700) / 4);

  test("healthy customer moves a quarter toward reach", () => {
    const { e } = withCustomer(100_000);
    const reach = playerReach(e);
    expect(reach).toBeGreaterThan(500);
    updateSatisfaction(e);
    expect(e.state.customers[0]?.satisfaction).toBe(q(reach));
  });

  test("congested link applies the congestion penalty", () => {
    const { e } = withCustomer(100);
    const reach = playerReach(e);
    updateSatisfaction(e);
    expect(e.state.customers[0]?.satisfaction).toBeLessThan(q(reach));
  });

  test("a link down this month applies the outage penalty", () => {
    const { e, link } = withCustomer(100_000);
    const reach = playerReach(e);
    const ls = e.state.links[link];
    if (!ls) throw new Error("no link");
    ls.downDays = 3;
    updateSatisfaction(e);
    expect(e.state.customers[0]?.satisfaction).toBe(q(reach - 400));
  });
});

describe("resizeCustomerLinks", () => {
  test("customer links grow with demand: utilisation stays ≤ 850‰ over 24 months", () => {
    const e = createEngine("ai");
    halfFootprint(e);
    withTransit(e);
    for (let i = 0; i < 24 && e.state.customers.length === 0; i++) acquire(e);
    const s = e.state;
    expect(s.customers.length).toBeGreaterThan(0);
    const cap0 = s.customers.map((c) => s.world.links[c.link]?.capacityMbps ?? 0);
    for (let m = 0; m < 24; m++) {
      s.demandMul = Math.trunc((s.demandMul * DEMAND_GROWTH) / 1000);
      s.demandVersion++;
      resizeCustomerLinks(e);
      const { loads } = trafficOf(e);
      for (const c of s.customers) {
        const link = s.world.links[c.link];
        if (!link) throw new Error("no customer link");
        expect(link.capacityMbps % 100).toBe(0);
        expect(s.links[c.link]?.commitMbps).toBe(link.capacityMbps);
        expect(Math.trunc(((loads[c.link] ?? 0) * 1000) / link.capacityMbps)).toBeLessThanOrEqual(850);
      }
    }
    s.customers.forEach((c, i) => expect(s.world.links[c.link]?.capacityMbps ?? 0).toBeGreaterThan(cap0[i] ?? 0));
  });

  test("step resizes on the billing tick and bumps demandVersion only on change", () => {
    const e = createEngine("sat-seed");
    withTransit(e);
    const s = e.state;
    const P = s.world.playerAsn;
    const i = s.world.ases.findIndex((a) => a.kind === "eyeball");
    const c = s.world.ases[i];
    if (!c) throw new Error("no eyeball");
    const id = s.world.links.length;
    s.world.links.push({ id, a: P, b: c.asn, rel: "p2c", city: c.home, ix: null, capacityMbps: 100 });
    s.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 400, commitMbps: 100, loadSum: 0, downDays: 0 });
    s.customers.push({ asn: c.asn, link: id, satisfaction: 1000, since: 0 });
    s.routingVersion++;
    const expected = Math.max(100, Math.ceil(Math.trunc(((trafficOf(e).asTraffic[i] ?? 0) * 1250) / 1000) / 100) * 100);
    expect(expected).toBeGreaterThan(100);
    const v = s.demandVersion;
    resizeCustomerLinks(e);
    expect(s.world.links[id]?.capacityMbps).toBe(expected);
    expect(s.demandVersion).toBe(v + 1);
    resizeCustomerLinks(e);
    expect(s.demandVersion).toBe(v + 1);
    const link = s.world.links[id];
    if (!link) throw new Error("no link");
    link.capacityMbps = 100;
    while (s.tick <= BILLING_PERIOD) step(e, []);
    expect(link.capacityMbps).toBe(expected);
  });
});
