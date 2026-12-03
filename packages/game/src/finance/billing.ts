/** Monthly billing: commit + 95th-percentile burst from Monitor's daily samples, SLA credits (M3 plan decision 7). */
import { tx, type Text } from "@bgp-tycoon/i18n";
import { MONTH_DAYS, monthEnd, monthStart } from "../calendar.ts";
import type { Sample } from "../monitor/monitor.ts";
import type { GameState } from "../state.ts";
import type { Contract, Party } from "./contracts.ts";

/** Each outage day credits this share of the month's commit charge. */
export const OUTAGE_CREDIT = 0.1;

/** A charge (positive) or credit (negative), in dollars. */
export interface BillLine {
  label: Text;
  amount: number;
}

/** An invoice to a customer or a bill from a supplier for one month of one contract. */
export interface Bill {
  /** `B-<n>`. */
  id: string;
  contract: string;
  party: Party;
  counterparty: string;
  month: number;
  /** Billed days of the month. */
  from: number;
  to: number;
  /** Day issued. */
  day: number;
  /** 95th percentile in the busier direction over the billed days, Mbps. */
  p95: number;
  lines: BillLine[];
  /** Dollars payable, never negative. */
  total: number;
}

/** 95th percentile by nearest rank; 0 for no values. */
export function p95(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(0.95 * sorted.length) - 1]!;
}

/**
 * The 95th percentile of `device`'s link traffic on days `from`–`to`, in the busier direction. Several links to the
 * same device add up per direction.
 */
export function deviceP95(samples: readonly Sample[], device: string, from: number, to: number): number {
  const toDevice: number[] = [];
  const fromDevice: number[] = [];
  for (const s of samples) {
    if (s.day < from || s.day > to) continue;
    let towards = 0;
    let away = 0;
    for (const [key, l] of Object.entries(s.links)) {
      const [a, b] = key.split("|").map((end) => end.slice(0, end.lastIndexOf(":")));
      if (b === device) (towards += l.ab), (away += l.ba);
      else if (a === device) (towards += l.ba), (away += l.ab);
    }
    toDevice.push(towards);
    fromDevice.push(away);
  }
  return Math.max(p95(toDevice), p95(fromDevice));
}

/** The days of `month` the contract bills, or null when none. */
export function billedDays(c: Contract, month: number, live: number | null = c.live): { from: number; to: number } | null {
  if (live === null) return null;
  const from = Math.max(monthStart(month), live);
  const to = Math.min(monthEnd(month), c.end);
  return from <= to ? { from, to } : null;
}

/** Commit and burst lines for days `from`–`to` with a known p95, both pro-rated to the days billed. */
export function usageLines(c: Contract, from: number, to: number, p: number): BillLine[] {
  const days = to - from + 1;
  const share = days / MONTH_DAYS;
  const part = { partial: days < MONTH_DAYS ? "yes" : "no", days, month: MONTH_DAYS };
  const lines = [{ label: tx("bill.line.commit", { mbps: c.commitMbps, rate: c.commitRate, ...part }), amount: Math.round(c.commitMbps * c.commitRate * share) }];
  const over = Math.max(0, p - c.commitMbps);
  if (over > 0) lines.push({ label: tx("bill.line.burst", { over, p95: p, rate: c.burstRate, ...part }), amount: Math.round(over * c.burstRate * share) });
  return lines;
}

/** The bill for `month` as it would be issued today, or null when the contract bills no day of it. */
export function billFor(s: GameState, c: Contract, month: number): Bill | null {
  const days = billedDays(c, month);
  if (!days) return null;
  const p = c.device === null ? 0 : deviceP95(s.monitor.samples, c.device, days.from, days.to);
  const lines = usageLines(c, days.from, days.to, p);
  if (c.party === "customer") {
    const charged = lines.reduce((t, l) => t + l.amount, 0);
    const outages = c.outageDays.filter((d) => d >= days.from && d <= days.to).length;
    const credits = [...(outages ? [{ reason: tx("credit.outage", { n: outages }), amount: Math.round(lines[0]!.amount * OUTAGE_CREDIT * outages) }] : []), ...c.credits];
    let left = charged;
    for (const cr of credits) {
      const amount = Math.min(cr.amount, left);
      left -= amount;
      lines.push({ label: tx("bill.line.credit", { reason: cr.reason }), amount: -amount });
    }
  }
  return {
    id: `B-${s.finance.bills.length + 1}`,
    contract: c.id,
    party: c.party,
    counterparty: c.counterparty,
    month,
    ...days,
    day: s.day,
    p95: p,
    lines,
    total: Math.max(0, lines.reduce((t, l) => t + l.amount, 0)),
  };
}

/** Issues and books every contract's bill for `month` not issued yet; invoiced credits are cleared. */
export function runBilling(s: GameState, month: number): Bill[] {
  const out: Bill[] = [];
  for (const c of s.finance.contracts) {
    if (s.finance.bills.some((b) => b.contract === c.id && b.month === month)) continue;
    const bill = billFor(s, c, month);
    if (!bill) continue;
    s.finance.bills.push(bill);
    if (c.party === "customer") c.credits = [];
    const amount = c.party === "customer" ? bill.total : -bill.total;
    s.cash += amount;
    s.ledger.push({ day: s.day, label: tx(c.party === "customer" ? "ledger.invoice" : "ledger.bill", { bill: bill.id, name: c.counterparty, month }), amount, bill: bill.id });
    out.push(bill);
  }
  return out;
}
