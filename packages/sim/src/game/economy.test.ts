import { describe, expect, test } from "bun:test";
import { BILLING_PERIOD, IX_PORT_FEE, POP_CAPEX, POP_RENT } from "../balance.ts";
import { bill, netWorth } from "./economy.ts";
import { createEngine } from "./engine.ts";

function setup() {
  const e = createEngine("economy");
  const s = e.state;
  const P = s.world.playerAsn;
  const me = s.world.ases.find((a) => a.asn === P);
  const t1 = s.world.ases.find((a) => a.kind === "tier1");
  const eye = s.world.ases.find((a) => a.kind === "eyeball");
  if (!me || !t1 || !eye) throw new Error("fixture missing");
  // A second PoP; any city that is not home.
  const other = s.world.cities.find((c) => c.id !== me.home);
  if (!other) throw new Error("no second city");
  me.cities = [me.home, other.id].sort((x, y) => x - y);
  s.ixMemberships = [0];
  const tid = s.world.links.length;
  s.world.links.push({ id: tid, a: t1.asn, b: P, rel: "p2c", city: me.home, ix: null, capacityMbps: 2000 });
  s.links.push({ id: tid, status: "up", downUntil: -1, pricePerMbps: 150, commitMbps: 1000, loadSum: 30 * 1500, downDays: 0 });
  const cid = s.world.links.length;
  s.world.links.push({ id: cid, a: P, b: eye.asn, rel: "p2c", city: me.home, ix: null, capacityMbps: 500 });
  s.links.push({ id: cid, status: "up", downUntil: -1, pricePerMbps: 400, commitMbps: 500, loadSum: 30 * 200, downDays: 2 });
  s.customers.push({ asn: eye.asn, link: cid, satisfaction: 700, since: 0 });
  // A removed link is billed for nothing.
  const rid = s.world.links.length;
  s.world.links.push({ id: rid, a: t1.asn, b: P, rel: "p2c", city: me.home, ix: null, capacityMbps: 900 });
  s.links.push({ id: rid, status: "removed", downUntil: -1, pricePerMbps: 150, commitMbps: 900, loadSum: 30 * 900, downDays: 0 });
  return { e, tid, cid };
}

describe("bill", () => {
  test("revenue and costs from commit and loadSum", () => {
    const { e, tid, cid } = setup();
    const s = e.state;
    expect(BILLING_PERIOD).toBe(30);
    const cash0 = s.cash;
    const r = bill(e);
    expect(r.transit).toBe(1500 * 150);
    expect(r.revenue).toBe(500 * 400);
    expect(r.rent).toBe(2 * POP_RENT);
    expect(r.ixFees).toBe(IX_PORT_FEE);
    expect(r.profit).toBe(r.revenue - r.transit - r.rent - r.ixFees);
    expect(r.tick).toBe(s.tick);
    expect(s.cash).toBe(cash0 + r.profit);
    expect(s.lastReport).toEqual(r);
    expect(s.links[tid]?.loadSum).toBe(0);
    expect(s.links[cid]?.loadSum).toBe(0);
    expect(s.links[cid]?.downDays).toBe(0);
    expect(s.log.at(-1)?.kind).toBe("money");
  });
});

describe("netWorth", () => {
  test("cash + 12 × positive profit + half PoP capex", () => {
    const e = createEngine("economy");
    const s = e.state;
    const pops = s.world.ases.find((a) => a.asn === s.world.playerAsn)?.cities.length ?? 0;
    expect(pops).toBeGreaterThan(0);
    expect(netWorth(s)).toBe(s.cash + Math.trunc((pops * POP_CAPEX) / 2));
    s.lastReport = { tick: 30, revenue: 0, transit: 0, ixFees: 0, rent: 0, profit: 1234 };
    expect(netWorth(s)).toBe(s.cash + 12 * 1234 + Math.trunc((pops * POP_CAPEX) / 2));
    s.lastReport.profit = -5000;
    expect(netWorth(s)).toBe(s.cash + Math.trunc((pops * POP_CAPEX) / 2));
  });
});
