import { describe, expect, test } from "bun:test";
import { applyAction } from "./actions.ts";
import { circuitPrice, IX_PORT_MONTHLY, METRO_MONTHLY_PER_10G, MONTH_DAYS, percentile95, RACK_MONTHLY, routerPowerMonthly, transitBill, transitRates } from "./balance.ts";
import { transitPeriodBill } from "./billing.ts";
import { step } from "./day.ts";
import { createEngine, type Engine } from "./engine.ts";
import type { LedgerCategory, TransitContract } from "./state.ts";
import { addOffer, cityOf, connectedRouterIn, home, kindOf, routerIn } from "./testkit.ts";

/**
 * Decision 1 fixture: 2 racks, 2 routers (power), 1 cross-connect (transit from a provider in the home datacenter),
 * 1 long-haul circuit, 1 IX port in the home city, 1 transit contract. Searches seeds for a world that has them.
 */
function fixture(): { e: Engine; tier: "tier1" | "tier2" } {
  for (let k = 0; ; k++) {
    const e = createEngine(`billing-${k}`, "hard");
    const w = e.state.world;
    const h = home(e);
    const provider = w.ases.find((a) => (a.kind === "tier1" || a.kind === "tier2") && w.routers.some((r) => r.asn === a.asn && r.datacenter === h.datacenter));
    const ix = w.ixes.find((x) => x.city === cityOf(w, h));
    const far = w.datacenters.find((d) => d.city !== cityOf(w, h));
    if (!provider || !ix || !far) continue;
    applyAction(e, { type: "orderTransit", provider: provider.asn, router: h.id, portMbps: 10_000, commitMbps: 3000 });
    const r = routerIn(e, far.id, "medium");
    applyAction(e, { type: "orderCircuit", a: home(e).id, b: r.id, mbps: 10_000 });
    applyAction(e, { type: "joinIx", ix: ix.id, router: home(e).id, speedMbps: 10_000 });
    return { e, tier: provider.kind as "tier1" | "tier2" };
  }
}

test("day 30 books one itemised entry per asset at decision 1 prices and moves cash by their sum", () => {
  const { e, tier } = fixture();
  const s = e.state;
  const w = s.world;
  const [h, r] = s.routers.map((o) => w.routers[o.router]!);
  const longhaul = s.circuits.find((c) => c.kind === "longhaul")!;
  const port = s.ixPorts[0]!;
  while (s.day < MONTH_DAYS) step(e);
  expect(s.ledger.filter((l) => l.day > 0 && l.day < MONTH_DAYS)).toEqual([]);
  const cash = s.cash;
  step(e);
  const bill = s.ledger.filter((l) => l.day === MONTH_DAYS);
  // Nothing sends to the player without customers: no burst.
  const expected: [LedgerCategory, number][] = [
    ["rack", -RACK_MONTHLY],
    ["rack", -RACK_MONTHLY],
    ["power", -routerPowerMonthly(h!.model)],
    ["power", -routerPowerMonthly("medium")],
    ["xconnect", -circuitPrice("xconnect", 10_000, 0).monthlyCents],
    ["longhaul", -circuitPrice("longhaul", 10_000, longhaul.km).monthlyCents],
    ["ix", -(IX_PORT_MONTHLY[10_000]! + (port.metro ? METRO_MONTHLY_PER_10G : 0))],
    ["transit", -3000 * transitRates(tier).commitRate],
    ["transit", 0],
  ];
  expect(bill.map((l) => [l.category, l.cents])).toEqual(expected);
  expect(bill[0]!.text).toBe(`Rack rent: ${w.datacenters[s.racks[0]!.datacenter]!.name}`);
  expect(bill[2]!.text).toBe(`Power: ${h!.hostname}`);
  expect(bill[5]!.text).toBe(`longhaul ${h!.hostname} – ${r!.hostname} (${Math.round(longhaul.km)} km)`);
  expect(bill[6]!.text).toContain(w.ixes[port.ix]!.name);
  expect(bill[7]!.text).toContain("3000 Mbps on a 10G port");
  expect(bill[8]!.text).toContain("95th: 0 Mbps");
  expect(s.cash - cash).toBe(expected.reduce((t, [, c]) => t + c, 0));
  expect(s.log.at(-1)!.kind).toBe("money");
  // A new period: the samples start again.
  expect(s.contracts[0]!.samples).toEqual([]);
  expect(s.contracts[0]!.commits).toEqual([{ from: MONTH_DAYS + 1, commitMbps: 3000 }]);
  // The next bill is day 60.
  while (s.day < 2 * MONTH_DAYS) step(e);
  expect(s.ledger.filter((l) => l.day > MONTH_DAYS)).toEqual([]);
});

test("a resized circuit is billed at its new monthly price on the next bill day", () => {
  const { e } = fixture();
  const s = e.state;
  const longhaul = s.circuits.find((c) => c.kind === "longhaul")!;
  applyAction(e, { type: "resizeCircuit", circuit: longhaul.link, mbps: 40_000 });
  while (s.day <= MONTH_DAYS) step(e);
  const line = s.ledger.find((l) => l.day === MONTH_DAYS && l.category === "longhaul")!;
  expect(line.cents).toBe(-circuitPrice("longhaul", 40_000, longhaul.km).monthlyCents);
  expect(line.cents).toBe(4 * -circuitPrice("longhaul", 10_000, longhaul.km).monthlyCents);
});

describe("95th percentile", () => {
  const flat = (n: number, mbps: number) => new Array<number>(n).fill(mbps);

  test("30 samples: the top one is dropped, so one spike day is free", () => {
    expect(percentile95([...flat(29, 2000), 9000])).toBe(2000);
  });

  test("two spikes: the second one counts", () => {
    expect(percentile95([9000, ...flat(28, 2000), 7000])).toBe(7000);
  });

  test("31 samples drop one, 40 drop two; no samples is 0", () => {
    expect(percentile95([...flat(30, 100), 900])).toBe(100);
    expect(percentile95([...flat(38, 100), 900, 800])).toBe(100);
    expect(percentile95([])).toBe(0);
  });

  test("burst above the commit is billed at the burst rate (1.25 × commit rate)", () => {
    const rates = transitRates("tier1");
    expect(rates).toEqual({ commitRate: 60, burstRate: 75 });
    expect(transitRates("tier2")).toEqual({ commitRate: 100, burstRate: 125 });
    expect(transitBill(1000, rates, 1600)).toEqual({ commitCents: 60_000, burstCents: 45_000 });
    expect(transitBill(1000, rates, 800)).toEqual({ commitCents: 60_000, burstCents: 0 });
  });
});

describe("transit period bill", () => {
  const contract = (o: Partial<TransitContract>): TransitContract => ({
    provider: 1, router: 0, link: 0, portMbps: 10_000, commitMbps: 3000, ...transitRates("tier1"), since: 0, samples: [], commits: [{ from: 0, commitMbps: 3000 }], ...o,
  });

  test("a full month at one commit, with a burst from the samples", () => {
    const t = contract({ commits: [{ from: 31, commitMbps: 1000 }], commitMbps: 1000, samples: [...new Array<number>(29).fill(1500), 8000] });
    expect(transitPeriodBill(t, 60)).toEqual({ commitCents: 60_000, burstCents: 500 * 75, p95Mbps: 1500, commitMbps: 1000 });
  });

  test("a contract ordered mid-period pays a full month, like every other asset", () => {
    expect(transitPeriodBill(contract({ commits: [{ from: 45, commitMbps: 3000 }] }), 60).commitCents).toBe(180_000);
  });

  test("a resize mid-period bills the commit pro rata by days; the burst compares with the day-weighted commit", () => {
    // Days 31–45 at 1000 Mbps, 46–60 at 3000 Mbps: a mean of 2000 Mbps.
    const t = contract({ commits: [{ from: 31, commitMbps: 1000 }, { from: 46, commitMbps: 3000 }], commitMbps: 3000, samples: new Array<number>(30).fill(2500) });
    expect(transitPeriodBill(t, 60)).toEqual({ commitCents: 2000 * 60, burstCents: 500 * 75, p95Mbps: 2500, commitMbps: 2000 });
    // The first period runs from day 0 to day 30: 31 days.
    const first = contract({ commits: [{ from: 0, commitMbps: 3100 }, { from: 21, commitMbps: 6200 }] });
    expect(transitPeriodBill(first, 30).commitMbps).toBeCloseTo((3100 * 21 + 6200 * 10) / 31, 9);
  });
});

describe("transit in the day loop", () => {
  /** Transit in the home city and a 1000 Mbps full-table customer: the customer's traffic crosses the transit link. */
  function withCustomer(): Engine {
    const e = createEngine("traffic-0", "easy");
    const w = e.state.world;
    const h = home(e);
    const provider = w.ases.find((a) => a.kind === "tier1" && w.routers.some((r) => r.asn === a.asn && cityOf(w, r) === cityOf(w, h)))!;
    applyAction(e, { type: "orderTransit", provider: provider.asn, router: h.id, portMbps: 10_000, commitMbps: 1000 });
    const cr = e.state.world.routers.find((r) => kindOf(e.state.world, r.asn) === "eyeball")!;
    const r = connectedRouterIn(e, cr.datacenter);
    const o = addOffer(e, cr.asn, cityOf(e.state.world, cr), 1000, "full");
    applyAction(e, { type: "acceptOffer", offer: o.id, router: r.id });
    return e;
  }

  test("each day samples the transit link's busier direction; a DDoS day is mostly free under the 95th percentile", () => {
    const e = withCustomer();
    const s = e.state;
    const c = s.customers[0]!;
    // Events in the state are active until their end day: this one only on day 10.
    while (s.day < 10) step(e);
    s.events.push({ id: 99, kind: "ddos", start: 10, end: 11, link: null, ix: null, customer: c.id, edits: [], ddosMbps: 8 * c.mbps });
    while (s.day < MONTH_DAYS) step(e);
    const samples = [...s.contracts[0]!.samples];
    expect(samples).toHaveLength(MONTH_DAYS);
    const quiet = samples.filter((_, d) => d !== 10);
    expect(Math.max(...quiet)).toBeLessThan(1000);
    expect(samples[10]!).toBeGreaterThan(5000);
    step(e);
    const lines = s.ledger.filter((l) => l.day === MONTH_DAYS && l.category === "transit");
    expect(lines.map((l) => l.cents)).toEqual([-1000 * 60, 0]);
    expect(lines[1]!.text).toMatch(/95th: \d+ Mbps/);
  });

  test("a resize mid-period bills the old and new commit pro rata", () => {
    const e = withCustomer();
    const s = e.state;
    while (s.day < 16) step(e);
    applyAction(e, { type: "resizeTransit", provider: s.contracts[0]!.provider, commitMbps: 4000 });
    while (s.day <= MONTH_DAYS) step(e);
    const commit = s.ledger.find((l) => l.day === MONTH_DAYS && l.text.startsWith("Transit commit"))!;
    // Days 0–15 at 1000 Mbps, 16–30 at 4000 Mbps, at 60 cents.
    expect(commit.cents).toBe(-Math.round(((1000 * 16 + 4000 * 15) / 31) * 60));
  });
});
