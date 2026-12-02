import { busierMbps } from "../net/traffic.ts";
import { MONTH_DAYS, percentile95, speedLabel, transitBill } from "./balance.ts";
import type { DayPhase } from "./day.ts";
import { money } from "./infra.ts";
import { addLog, book, type GameState, type TransitContract } from "./state.ts";
import { trafficOf } from "./traffic.ts";

/** First day of the billing period that ends on bill day `billDay`: day 0 for the first bill (it covers days 0–30). */
function periodStart(billDay: number): number {
  return billDay === MONTH_DAYS ? 0 : billDay - MONTH_DAYS + 1;
}

/**
 * A transit contract's bill for the period ending on `billDay` (inclusive). The commit is billed pro rata by days
 * at each commit of the period (the first one covers the period from its start, so a contract ordered mid-period pays
 * a full month, like every other asset); the burst is the 95th percentile of the period's samples above the
 * day-weighted commit, at the burst rate.
 */
export function transitPeriodBill(t: TransitContract, billDay: number): { commitCents: number; burstCents: number; p95Mbps: number; commitMbps: number } {
  const start = periodStart(billDay);
  const days = billDay + 1 - start;
  let weighted = 0;
  t.commits.forEach((c, k) => {
    const from = k === 0 ? start : Math.max(start, c.from);
    const to = t.commits[k + 1]?.from ?? billDay + 1;
    weighted += c.commitMbps * Math.max(0, to - from);
  });
  const commitMbps = weighted / days;
  const p95Mbps = percentile95(t.samples);
  return { ...transitBill(commitMbps, t, p95Mbps), p95Mbps, commitMbps };
}

/** A full month of a transit contract at its current commit and the period's running 95th percentile, in cents. */
export function transitMonthlyEstimate(t: TransitContract): number {
  const bill = transitBill(t.commitMbps, t, percentile95(t.samples));
  return bill.commitCents + bill.burstCents;
}

/**
 * Monthly bills (plan 5 decision 1) on day 30, 60, …: one ledger entry per asset (rack rent, router power, each
 * circuit by kind, each IX port, each transit commit and burst) and one revenue entry per customer for what accrued
 * since the last bill day. Each asset pays a full month; one-off setup and purchase prices are booked by the actions.
 * Transit contracts start a new period: samples cleared, the current commit from tomorrow.
 */
export function runBilling(s: GameState): void {
  const w = s.world;
  const before = s.cash;
  for (const r of s.racks) book(s, "rack", `Rack rent: ${w.datacenters[r.datacenter]!.name}`, -r.monthlyCents);
  for (const r of s.routers) book(s, "power", `Power: ${w.routers[r.router]!.hostname}`, -r.monthlyCents);
  for (const c of s.circuits) {
    const l = w.links[c.link]!;
    const label = `${c.kind} ${w.routers[l.a.router]!.hostname} – ${w.routers[l.b.router]!.hostname}`;
    book(s, c.kind, c.kind === "longhaul" ? `${label} (${Math.round(c.km)} km)` : label, -c.monthlyCents);
  }
  for (const p of s.ixPorts) book(s, "ix", `IX port: ${w.ixes[p.ix]!.name} ${p.speedMbps / 1000}G${p.metro ? " + metro hop" : ""}`, -p.monthlyCents);
  for (const t of s.contracts) {
    const bill = transitPeriodBill(t, s.day);
    book(s, "transit", `Transit commit: AS${t.provider} (${Math.round(bill.commitMbps)} Mbps on a ${speedLabel(t.portMbps)} port)`, -bill.commitCents);
    // Booked every month, also at $0, so the bill shows the 95th percentile (`0 - x`: $0 rather than -0).
    book(s, "transit", `Transit burst: AS${t.provider} (95th: ${Math.round(bill.p95Mbps)} Mbps)`, 0 - bill.burstCents);
    t.samples = [];
    t.commits = [{ from: s.day + 1, commitMbps: t.commitMbps }];
  }
  for (const a of s.revenueAccrued) {
    const cents = Math.round(a.cents);
    if (cents > 0) book(s, "customer", `Customer AS${a.asn}`, cents);
  }
  s.revenueAccrued = [];
  const net = s.cash - before;
  addLog(s, { kind: "money", text: `Monthly bill: ${net >= 0 ? "+" : "-"}${money(Math.abs(net))} net.` });
}

/** Runs on bill days (`isBillDay`, inlined: `day.ts` imports this module, so a value import would be a cycle). */
export const billingPhase: DayPhase = {
  name: "billing",
  run(e) {
    if (e.state.day > 0 && e.state.day % MONTH_DAYS === 0) runBilling(e.state);
  },
};

/** Records each transit link's load today in its busier direction, at most the port speed (what the provider measures). */
export const transitSamplePhase: DayPhase = {
  name: "transit samples",
  run(e) {
    const s = e.state;
    if (s.contracts.length === 0) return;
    const { linkLoads } = trafficOf(e).result;
    for (const t of s.contracts) t.samples.push(Math.min(t.portMbps, busierMbps(linkLoads[t.link]!)));
  },
};
