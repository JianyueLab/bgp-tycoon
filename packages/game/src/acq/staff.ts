/**
 * M7 balance: what the bought company keeps costing after the closing besides its contracts. Its staff stay on the
 * payroll until two billing months after the migration is done (then the integration lets them go); its site's rent is
 * the rack rent of `day.ts`, at its own colocation price.
 */
import { tx } from "@bgp-tycoon/i18n";
import { MONTH_DAYS, monthOf, monthStart } from "../calendar.ts";
import type { GameState } from "../state.ts";

/** Billing months the bought company's staff stay on after the migration is done. */
export const STAFF_MONTHS_AFTER_MIGRATION = 2;

/** The bought company's staff cost for days `from` up to `to` (exclusive), prorated from its monthly payroll. */
export function acqStaffCost(s: GameState, from: number, to: number): number {
  const a = s.acq;
  if (!a || a.owned === null) return 0;
  const done = s.ch7.done.retired;
  const end = done === undefined ? Infinity : done + STAFF_MONTHS_AFTER_MIGRATION * MONTH_DAYS;
  const days = Math.min(to, end) - Math.max(from, a.owned);
  return days > 0 ? Math.round((a.months.at(-1)!.staff * days) / MONTH_DAYS) : 0;
}

/** Morning, on the first day of a billing month: the bought company's staff for the month before. */
export function acqStaffMorning(s: GameState): void {
  if (s.day === 1 || monthStart(monthOf(s.day)) !== s.day) return;
  const amount = acqStaffCost(s, monthStart(monthOf(s.day) - 1), s.day);
  if (amount === 0) return;
  s.cash -= amount;
  s.ledger.push({ day: s.day, label: tx("ledger.acq.staff", { name: s.acq!.names.name }), amount: -amount });
}

/** The bought company's site rack, and its daily rent: its colocation price spread over a billing month. */
export function acqRackRent(s: GameState): { rack: string; daily: number } | null {
  return s.acq && s.acq.owned !== null ? { rack: s.acq.names.rack, daily: Math.round(s.acq.months.at(-1)!.colocation / MONTH_DAYS) } : null;
}
