/** Finance: contracts, monthly billing, SLA credits, late penalties, forecast, P&L and bankruptcy (M3 plan decision 7). */
import { tx, type Text } from "@bgp-tycoon/i18n";
import { isWorkingDay, MONTH_DAYS, monthEnd, monthOf, monthStart } from "../calendar.ts";
import { dailyCosts } from "../day.ts";
import { send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { billedDays, deviceP95, runBilling, usageLines, type Bill } from "./billing.ts";
import type { Contract } from "./contracts.ts";
import { acqStaffCost } from "../acq/staff.ts";
import { interestIn } from "../deal/loan.ts";

export * from "./billing.ts";
export * from "./contracts.ts";

/** Consecutive mornings with cash below zero that end the game. */
export const BANKRUPTCY_DAYS = 30;

export interface GameOver {
  day: number;
  /** Why the game ended; reads after "bankrupt on day N:". */
  reason: Text;
}

export interface FinanceState {
  contracts: Contract[];
  bills: Bill[];
  /** Consecutive mornings so far with cash below zero. */
  belowZeroDays: number;
  /** Set once the company is bankrupt; the day loop stops. */
  gameOver: GameOver | null;
}

export const emptyFinance = (): FinanceState => ({ contracts: [], bills: [], belowZeroDays: 0, gameOver: null });

/** Whether `device` has an up link to a player device today. */
function linkUp(s: GameState, device: string): boolean {
  const player = new Set(s.world.devices.map((d) => d.id));
  return s.world.topology.links.some((l) => l.up && ((l.a.dev === device && player.has(l.b.dev)) || (l.b.dev === device && player.has(l.a.dev))));
}

/**
 * The finance part of a morning, after the physical state and Monitor's sample: last month's bills on the first
 * day of a month, late-delivery penalties, customer outage days, then the bankruptcy count.
 */
export function financeMorning(s: GameState): void {
  const f = s.finance;
  if (f.gameOver) return;
  if (s.day > 1 && monthStart(monthOf(s.day)) === s.day) runBilling(s, monthOf(s.day) - 1);
  for (const c of f.contracts) {
    if (c.party !== "customer" || s.day > c.end) continue;
    if (c.live === null) {
      if (s.day > c.deliveryDue && isWorkingDay(s.day)) {
        c.lateDays += 1;
        if (c.penaltyPerDay > 0) {
          s.cash -= c.penaltyPerDay;
          s.ledger.push({ day: s.day, label: tx("ledger.latePenalty", { name: c.counterparty }), amount: -c.penaltyPerDay });
        }
      }
    } else if (s.day >= c.live && c.device !== null && !linkUp(s, c.device)) c.outageDays.push(s.day);
  }
  f.belowZeroDays = s.cash < 0 ? f.belowZeroDays + 1 : 0;
  if (f.belowZeroDays >= BANKRUPTCY_DAYS) {
    f.gameOver = { day: s.day, reason: tx("gameOver.cash", { days: BANKRUPTCY_DAYS }) };
    send(s, { thread: "bankruptcy", from: tx("sender.board", { domain: s.names.domain }), subject: tx("mail.bankrupt.subject"), body: tx("mail.bankrupt.body", { days: BANKRUPTCY_DAYS }) });
  }
}

export interface ForecastMonth {
  month: number;
  /** Day the month's bills are paid. */
  payDay: number;
  revenue: number;
  costs: number;
  net: number;
  /** Projected cash after the month. */
  cash: number;
}

/**
 * Cash-flow forecast for this month and the next `months − 1`: contract charges (pending customers start on
 * their delivery due day; burst from the last 28 days' 95th percentile) and the remaining daily costs.
 */
export function forecast(s: GameState, months = 3): ForecastMonth[] {
  const daily = dailyCosts(s).reduce((t, c) => t - c.amount, 0);
  const out: ForecastMonth[] = [];
  let cash = s.cash;
  for (let month = monthOf(s.day), i = 0; i < months; month++, i++) {
    let revenue = 0;
    let costs = daily * (monthEnd(month) - Math.max(monthStart(month), s.day) + 1);
    for (const c of s.finance.contracts) {
      const live = c.live ?? (c.party === "customer" ? Math.max(c.deliveryDue, s.day) : null);
      const days = billedDays(c, month, live);
      if (!days) continue;
      const p = c.device === null ? 0 : deviceP95(s.monitor.samples, c.device, s.day - MONTH_DAYS, s.day);
      const amount = usageLines(c, days.from, days.to, p).reduce((t, l) => t + l.amount, 0);
      if (c.party === "customer") revenue += amount;
      else costs += amount;
    }
    // M7: interest on bank loans, paid with the month's bills.
    costs += interestIn(s, month);
    // M7 balance: a bought company's staff, paid with the month's bills until they leave.
    costs += acqStaffCost(s, monthStart(month), monthStart(month + 1));
    cash += revenue - costs;
    out.push({ month, payDay: monthStart(month + 1), revenue, costs, net: revenue - costs, cash });
  }
  return out;
}

export interface PnlMonth {
  month: number;
  revenue: number;
  costs: number;
  net: number;
}

/**
 * Monthly profit and loss from the ledger, up to this month: bills count in their service month; capital is left out.
 * `operating` also leaves out equipment purchases (capex), for gross margin.
 */
export function profitAndLoss(s: GameState, { operating = false } = {}): PnlMonth[] {
  const rows: PnlMonth[] = Array.from({ length: monthOf(s.day) }, (_, i) => ({ month: i + 1, revenue: 0, costs: 0, net: 0 }));
  const billMonth = new Map(s.finance.bills.map((b) => [b.id, b.month]));
  for (const e of s.ledger) {
    if (e.capital || (operating && e.capex)) continue;
    const month = (e.bill === undefined ? undefined : billMonth.get(e.bill)) ?? monthOf(e.day);
    const row = rows[month - 1]!;
    if (e.amount >= 0) row.revenue += e.amount;
    else row.costs -= e.amount;
  }
  for (const r of rows) r.net = r.revenue - r.costs;
  return rows;
}
