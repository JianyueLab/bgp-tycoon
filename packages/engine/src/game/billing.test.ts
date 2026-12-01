import { expect, test } from "bun:test";
import { applyAction } from "./actions.ts";
import { circuitPrice, IX_PORT_MONTHLY, METRO_MONTHLY_PER_10G, MONTH_DAYS, RACK_MONTHLY, routerPowerMonthly, transitPrice } from "./balance.ts";
import { step } from "./day.ts";
import { createEngine, type Engine } from "./engine.ts";
import type { LedgerCategory } from "./state.ts";
import { cityOf, home, routerIn } from "./testkit.ts";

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
    applyAction(e, { type: "orderTransit", provider: provider.asn, router: h.id, mbps: 10_000 });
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
  const expected: [LedgerCategory, number][] = [
    ["rack", -RACK_MONTHLY],
    ["rack", -RACK_MONTHLY],
    ["power", -routerPowerMonthly(h!.model)],
    ["power", -routerPowerMonthly("medium")],
    ["xconnect", -circuitPrice("xconnect", 10_000, 0).monthlyCents],
    ["longhaul", -circuitPrice("longhaul", 10_000, longhaul.km).monthlyCents],
    ["ix", -(IX_PORT_MONTHLY[10_000]! + (port.metro ? METRO_MONTHLY_PER_10G : 0))],
    ["transit", -transitPrice(tier, 10_000).monthlyCents],
  ];
  expect(bill.map((l) => [l.category, l.cents])).toEqual(expected);
  expect(bill[0]!.text).toBe(`Rack rent: ${w.datacenters[s.racks[0]!.datacenter]!.name}`);
  expect(bill[2]!.text).toBe(`Power: ${h!.hostname}`);
  expect(bill[5]!.text).toBe(`longhaul ${h!.hostname} – ${r!.hostname} (${Math.round(longhaul.km)} km)`);
  expect(bill[6]!.text).toContain(w.ixes[port.ix]!.name);
  expect(bill[7]!.text).toContain("3000 Mbps commit");
  expect(s.cash - cash).toBe(expected.reduce((t, [, c]) => t + c, 0));
  expect(s.log.at(-1)!.kind).toBe("money");
  // The next bill is day 60.
  while (s.day < 2 * MONTH_DAYS) step(e);
  expect(s.ledger.filter((l) => l.day > MONTH_DAYS)).toEqual([]);
});
