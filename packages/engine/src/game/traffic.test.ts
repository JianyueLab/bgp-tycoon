import { describe, expect, test } from "bun:test";
import { formatIp, type Router, type World } from "@bgp-tycoon/core";
import { applyAction } from "./actions.ts";
import { MONTH_DAYS } from "./balance.ts";
import { step } from "./day.ts";
import { createEngine, type Engine } from "./engine.ts";
import { serialize } from "./serialize.ts";
import { addOffer, cityOf, connectedRouterIn, home, kindOf } from "./testkit.ts";
import { customerTrafficStats, dailyRevenue, demandOf, gameFlows, IDEAL_LATENCY_FACTOR, trafficOf, V6_PERCENT } from "./traffic.ts";
import { cityDistanceKm, firstHost } from "../world/geo.ts";
import { LONGHAUL_US_PER_KM } from "../world/links.ts";

const SEED = "traffic-0";
const bg = (e: Engine) => gameFlows(e.state).filter((f) => f.tag.kind === "background");
const plain = (e: Engine) => bg(e).map((f) => `${f.src}>${formatIp(f.dst)}:${f.mbps}`);

/** A transit provider in the home city and a full-table eyeball customer wired under Easy configs. */
function withCustomer(): { e: Engine; cr: Router } {
  const e = createEngine(SEED, "easy");
  const w: World = e.state.world;
  const h = home(e);
  const provider = w.ases.find((a) => a.kind === "tier1" && w.routers.some((r) => r.asn === a.asn && cityOf(w, r) === cityOf(w, h)))!;
  applyAction(e, { type: "orderTransit", provider: provider.asn, router: h.id, portMbps: 10_000, commitMbps: 3000 });
  const cr = e.state.world.routers.find((r) => kindOf(e.state.world, r.asn) === "eyeball")!;
  const r = connectedRouterIn(e, cr.datacenter);
  const o = addOffer(e, cr.asn, cityOf(e.state.world, cr), 1000, "full");
  applyAction(e, { type: "acceptOffer", offer: o.id, router: r.id });
  return { e, cr };
}

describe("flows", () => {
  test("deterministic per seed: every content/hosting AS to every eyeball AS, v4 plus 30% v6", () => {
    const a = createEngine(SEED, "easy");
    const b = createEngine(SEED, "easy");
    expect(plain(a)).toEqual(plain(b));
    expect(a.state.demand).toEqual(b.state.demand);
    const w = a.state.world;
    const n = (k: string) => w.ases.filter((x) => x.kind === k).length;
    expect(bg(a).length).toBe((n("content") + n("hosting")) * n("eyeball") * 2);
    const [v4, v6] = bg(a);
    expect(v4!.dst.af).toBe(4);
    expect(v6!.dst.af).toBe(6);
    expect(v6!.mbps / (v4!.mbps + v6!.mbps)).toBeCloseTo(V6_PERCENT / 100, 9);
    // Each source sends its whole volume, split over the eyeballs.
    const src = w.routers[v4!.src]!;
    const total = bg(a).filter((f) => f.src === src.id).reduce((t, f) => t + f.mbps, 0);
    expect(total).toBeCloseTo(demandOf(a.state)[src.asn]!, 6);
    expect(plain(createEngine("traffic-1", "easy"))).not.toEqual(plain(a));
  });

  test("a flow's ideal latency is 1.5 × the straight-line latency between its endpoint cities", () => {
    const e = createEngine(SEED, "easy");
    const w = e.state.world;
    const city = (r: Router) => w.cities[cityOf(w, r)]!;
    for (const f of bg(e).filter((x) => x.dst.af === 4).slice(0, 20)) {
      const owner = w.ases.find((a) => a.blocks4[0] && formatIp(firstHost(a.blocks4[0])) === formatIp(f.dst))!;
      const dst = w.routers.find((r) => r.asn === owner.asn)!;
      expect(IDEAL_LATENCY_FACTOR).toBe(1.5);
      expect(f.idealUs).toBeCloseTo(1.5 * cityDistanceKm(city(w.routers[f.src]!), city(dst)) * LONGHAUL_US_PER_KM, 9);
    }
  });

  test("grows 2% per month, unchanged within a month", () => {
    const e = createEngine(SEED, "easy");
    const day0 = bg(e).map((f) => f.mbps);
    e.state.day = MONTH_DAYS - 1;
    expect(bg(e).map((f) => f.mbps)).toEqual(day0);
    e.state.day = MONTH_DAYS;
    bg(e).forEach((f, k) => expect(f.mbps).toBeCloseTo(day0[k]! * 1.02, 9));
    e.state.day = 3 * MONTH_DAYS;
    bg(e).forEach((f, k) => expect(f.mbps).toBeCloseTo(day0[k]! * 1.02 ** 3, 9));
  });

  test("routed flows are cached until netVersion or the month changes", () => {
    const e = createEngine(SEED, "easy");
    const t = trafficOf(e);
    expect(trafficOf(e)).toBe(t);
    e.state.day = 5;
    expect(trafficOf(e)).toBe(t);
    e.state.day = MONTH_DAYS;
    const t2 = trafficOf(e);
    expect(t2).not.toBe(t);
    e.state.netVersion++;
    expect(trafficOf(e)).not.toBe(t2);
  });

  test("a customer adds half outbound, half inbound flows carried by its player router; DDoS flows do not count toward its share", () => {
    const { e } = withCustomer();
    const c = e.state.customers[0]!;
    const pr = e.state.world.routers[c.router]!;
    const own = gameFlows(e.state).filter((f) => f.tag.kind === "customer");
    const out = own.filter((f) => f.src === pr.id);
    expect(out.reduce((t, f) => t + f.mbps, 0)).toBeCloseTo(c.mbps / 2, 9);
    expect(own.filter((f) => formatIp(f.dst) === formatIp(pr.loopback4)).reduce((t, f) => t + f.mbps, 0)).toBeCloseTo(c.mbps / 2, 9);
    expect(own.reduce((t, f) => t + f.mbps, 0)).toBeCloseTo(c.mbps, 9);
    const stats = customerTrafficStats(e).get(c.id)!;
    expect(stats.deliveredShare).toBeGreaterThan(0.95);
    expect(stats.latencyUs).toBeGreaterThan(0);
    expect(stats.idealUs).toBeGreaterThanOrEqual(0);

    const before = trafficOf(e);
    e.state.events.push({ id: 99, kind: "ddos", start: 0, end: 3, link: null, ix: null, customer: c.id, edits: [], ddosMbps: 5 * c.mbps });
    expect(trafficOf(e)).not.toBe(before);
    const ddos = trafficOf(e).flows.filter((f) => f.tag.kind === "ddos");
    expect(ddos.reduce((t, f) => t + f.mbps, 0)).toBeCloseTo(5 * c.mbps, 9);
    expect(ddos.every((f) => f.tag.kind === "ddos" && f.tag.customer === c.id)).toBe(true);
    expect(customerTrafficStats(e).has(c.id)).toBe(true);
  });

  test("a customer whose session is down delivers nothing through the player", () => {
    const { e } = withCustomer();
    const c = e.state.customers[0]!;
    e.state.world.links[c.link]!.up = false;
    e.state.netVersion++;
    expect(customerTrafficStats(e).get(c.id)!.deliveredShare).toBe(0);
  });
});

describe("revenue", () => {
  test("decision 10: price × mbps / 30 × min(1, share / 0.95)", () => {
    expect(dailyRevenue(200, 1000, 1)).toBeCloseTo(200_000 / 30, 9);
    expect(dailyRevenue(200, 1000, 0.95)).toBeCloseTo(200_000 / 30, 9);
    expect(dailyRevenue(200, 1000, 0.475)).toBeCloseTo(100_000 / 30, 9);
    expect(dailyRevenue(300, 600, 0)).toBe(0);
  });

  test("accrues daily per customer and books once per customer on the bill day", () => {
    const { e } = withCustomer();
    const c = e.state.customers[0]!;
    const share = customerTrafficStats(e).get(c.id)!.deliveredShare;
    step(e);
    expect(e.state.revenueAccrued).toEqual([{ customer: c.id, asn: c.asn, cents: dailyRevenue(c.centsPerMbps, c.mbps, share) }]);
    const ledger = e.state.ledger.length;
    while (e.state.day <= MONTH_DAYS) step(e);
    const revenue = e.state.ledger.slice(ledger).filter((l) => l.category === "customer");
    expect(revenue).toHaveLength(1);
    expect(revenue[0]!.day).toBe(MONTH_DAYS);
    expect(revenue[0]!.text).toBe(`Customer AS${c.asn}`);
    // Days 0–29 accrue before day 30's bill; at full delivery that is the monthly price.
    expect(revenue[0]!.cents).toBe(Math.round(MONTH_DAYS * dailyRevenue(c.centsPerMbps, c.mbps, share)));
    // Day 30 accrued again after the bill.
    expect(e.state.revenueAccrued).toHaveLength(1);
  });

  test("the state stays serialisable with demand and accruals", () => {
    const { e } = withCustomer();
    step(e);
    expect(JSON.parse(serialize(e.state)).demand).toEqual(JSON.parse(JSON.stringify(e.state.demand)));
  });
});
