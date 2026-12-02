import { describe, expect, test } from "bun:test";
import { step } from "./day.ts";
import { applyAction } from "./actions.ts";
import { createEngine, netOf, type Engine } from "./engine.ts";
import {
  availabilityScore, CHURN_DAYS, churn, financialScore, foreignOriginRoutes, latencyScore, monthlyProfit, operationsScore,
  playerValleyViolations, scoreToday, securityScore, sessionChanges, stabilityScore,
} from "./score.ts";
import { addOffer, cityOf, home } from "./testkit.ts";
import { customerTrafficStats } from "./traffic.ts";

const c = (mbps: number, deliveredShare: number, latencyUs = 1000, idealUs = 1000) => ({ mbps, deliveredShare, latencyUs, idealUs });

/** An Easy game with transit from a provider in the home city and one full-table customer there. */
function withCustomer(seed: string): { e: Engine; provider: number; customer: number } {
  const e = createEngine(seed, "easy");
  const w = () => e.state.world;
  const h = home(e);
  const city = cityOf(w(), h);
  const inCity = (asn: number) => w().routers.some((r) => r.asn === asn && cityOf(w(), r) === city);
  const provider = w().ases.find((a) => (a.kind === "tier1" || a.kind === "tier2") && inCity(a.asn))!.asn;
  applyAction(e, { type: "orderTransit", provider, router: h.id, portMbps: 10_000, commitMbps: 3000 });
  const customer = w().ases.find((a) => (a.kind === "eyeball" || a.kind === "hosting") && inCity(a.asn) && a.asn !== provider)!.asn;
  const o = addOffer(e, customer, city);
  applyAction(e, { type: "acceptOffer", offer: o.id, router: h.id });
  return { e, provider, customer };
}

describe("components on hand-built inputs", () => {
  test("availability: delivered share weighted by mbps; 1000 without customers", () => {
    expect(availabilityScore([])).toBe(1000);
    expect(availabilityScore([c(1000, 1), c(3000, 0.5)])).toBe(625);
    expect(availabilityScore([c(100, 0)])).toBe(0);
  });
  test("latency: mean ideal/actual over delivering customers", () => {
    expect(latencyScore([])).toBe(1000);
    expect(latencyScore([c(1, 1, 2000, 1000), c(1, 1, 1000, 1000), c(1, 0, 9999, 1)])).toBe(750);
    expect(latencyScore([c(1, 1, 500, 1000)])).toBe(1000);
  });
  test("stability: −100 per oscillating prefix, −50 per session change, floor 0", () => {
    expect(stabilityScore(0, 0)).toBe(1000);
    expect(stabilityScore(2, 3)).toBe(650);
    expect(stabilityScore(20, 0)).toBe(0);
    expect(sessionChanges(["a x", "b y"], ["b y", "c z"])).toBe(2);
  });
  test("security: −300 per valley violation, −200 per foreign origin, floor 0", () => {
    expect(securityScore(0, 0)).toBe(1000);
    expect(securityScore(1, 2)).toBe(300);
    expect(securityScore(4, 0)).toBe(0);
  });
  test("financial: 1000 when profitable, by runway otherwise, 0 below one month", () => {
    expect(financialScore(-5, 10)).toBe(1000);
    expect(financialScore(500, -1000)).toBe(0);
    expect(financialScore(1000, -1000)).toBe(0);
    expect(financialScore(6500, -1000)).toBe(500);
    expect(financialScore(100_000, -1000)).toBe(1000);
  });
});

describe("detectors on a game", () => {
  const { e, customer } = withCustomer("score-0");
  const net = netOf(e);
  test("a clean Easy network has no violations, no foreign origins, full availability, stability and security", () => {
    expect(playerValleyViolations(e.state.world, net)).toEqual([]);
    expect(foreignOriginRoutes(e.state.world, net)).toEqual([]);
    const d = scoreToday(e);
    expect(d).toMatchObject({ availability: 1000, stability: 1000, security: 1000 });
    // Paths through transit detour from the great circle: latency is real, not ideal.
    const stats = [...customerTrafficStats(e).values()].map((x) => ({ mbps: e.state.customers[0]!.mbps, ...x }));
    expect(d.latency).toBe(latencyScore(stats));
    expect(d.latency).toBeGreaterThan(0);
    expect(d.financial).toBe(financialScore(e.state.cash, monthlyProfit(e.state)));
  });
  test("customer routes exported upstream count as violations once the customer is not a customer", () => {
    const w = structuredClone(e.state.world);
    const r = w.relations.find((x) => x.a === w.playerAsn && x.b === customer)!;
    r.rel = "p2p";
    expect(playerValleyViolations(w, net).length).toBeGreaterThan(0);
  });
  test("routes whose origin does not own the block count as foreign origins", () => {
    const w = structuredClone(e.state.world);
    const other = w.ases.find((a) => a.asn !== w.playerAsn && a.asn !== customer && a.blocks4.length > 0)!;
    const a = w.ases.find((x) => x.asn === customer)!;
    [a.blocks4, other.blocks4] = [other.blocks4, a.blocks4];
    expect(foreignOriginRoutes(w, net).length).toBeGreaterThan(0);
  });
  test("a session going down costs stability the next day", () => {
    const e2 = withCustomer("score-0").e;
    scoreToday(e2);
    const cust = e2.state.customers[0]!;
    e2.state.world.links[cust.link]!.up = false;
    e2.state.netVersion++;
    const d = scoreToday(e2);
    expect(d.stability).toBeLessThan(1000);
    expect(d.availability).toBe(0);
  });
});

describe("30-day mean and churn", () => {
  test("operationsScore is the mean total of the last 30 days, 1000 before any", () => {
    const e = createEngine("score-1", "easy");
    expect(operationsScore(e.state)).toBe(1000);
    const days = Array.from({ length: 40 }, (_, i) => ({ day: i, availability: 0, latency: 0, stability: 0, security: 0, financial: 0, total: i < 10 ? 0 : i < 25 ? 400 : 700 }));
    e.state.scoreHistory = days;
    expect(operationsScore(e.state)).toBe(Math.round((15 * 400 + 15 * 700) / 30));
  });
  test("a customer churns after 14 consecutive bad days, not before; a good day resets the count", () => {
    const { e, customer } = withCustomer("score-2");
    const cust = e.state.customers[0]!;
    const link = cust.link;
    e.state.world.links[link]!.up = false;
    e.state.netVersion++;
    for (let i = 0; i < CHURN_DAYS - 1; i++) churn(e);
    expect(e.state.customers[0]!.badDays).toBe(CHURN_DAYS - 1);
    e.state.world.links[link]!.up = true;
    e.state.netVersion++;
    churn(e);
    expect(e.state.customers[0]!.badDays).toBe(0);
    e.state.world.links[link]!.up = false;
    e.state.netVersion++;
    for (let i = 0; i < CHURN_DAYS - 1; i++) churn(e);
    expect(e.state.customers).toHaveLength(1);
    churn(e);
    expect(e.state.customers).toHaveLength(0);
    const w = e.state.world;
    expect(w.relations.some((r) => r.b === customer && r.a === w.playerAsn)).toBe(false);
    expect(w.links.some((l) => [l.a, l.b].some((x) => w.routers[x.router]!.asn === customer) && [l.a, l.b].some((x) => w.routers[x.router]!.asn === w.playerAsn))).toBe(false);
    expect(e.state.log.at(-1)!.text).toMatch(/cancelled/);
  });
  test("the first bad day of a streak logs a warning naming the delivered share", () => {
    const { e } = withCustomer("score-4");
    const link = e.state.customers[0]!.link;
    e.state.world.links[link]!.up = false;
    e.state.netVersion++;
    churn(e);
    const warn = e.state.log.at(-1)!;
    expect(warn.kind).toBe("warning");
    expect(warn.text).toMatch(/^AS\d+ gets 0% of its traffic delivered; it leaves after 14 such days in a row\.$/);
    expect(warn.explain).toContain("link capacity");
    const n = e.state.log.length;
    churn(e);
    expect(e.state.log.length).toBe(n);
  });
  test("step records a score each day", () => {
    const e = createEngine("score-3", "easy");
    step(e);
    step(e);
    expect(e.state.scoreHistory.map((d) => d.day)).toEqual([0, 1]);
    expect(e.state.sessionsUp).not.toBeNull();
  });
});
