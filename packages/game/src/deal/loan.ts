/**
 * M7 Task 2: bank loans. Interest accrues daily on the balance and is paid at the start of each billing month (and
 * with any early repayment); the balance is repaid on the due day unless the player repays it earlier.
 */
import { TextError, tx } from "@bgp-tycoon/i18n";
import { MONTH_DAYS, monthOf, monthStart } from "../calendar.ts";
import type { GameState } from "../state.ts";
import type { Loan } from "./types.ts";

/** Yearly interest rate of the bank's acquisition loan. */
export const LOAN_RATE = 0.09;
/** The bank lends at most this share of a purchase price. */
export const LOAN_SHARE = 0.7;
/** Billing months until the balance is due. */
export const LOAN_MONTHS = 36;
/** Days in the year interest is counted over: thirteen four-week billing months. */
export const YEAR_DAYS = 13 * MONTH_DAYS;

/** Interest owed on `loan` for its balance from `paidTo` up to (not including) `day`. */
export const interestDue = (loan: Loan, day: number): number => Math.round((loan.balance * loan.rate * Math.max(0, day - loan.paidTo)) / YEAR_DAYS);

/** Borrows `amount` today: the cash arrives at once (capital, not revenue). */
export function takeLoan(s: GameState, amount: number): Loan {
  const loan: Loan = { id: `L-${s.loans.length + 1}`, principal: amount, balance: amount, rate: LOAN_RATE, start: s.day, paidTo: s.day, due: s.day + LOAN_MONTHS * MONTH_DAYS, interestPaid: 0, repaid: null };
  s.loans.push(loan);
  s.cash += amount;
  s.ledger.push({ day: s.day, label: tx("ledger.loan.drawn", { id: loan.id }), amount, capital: true });
  return loan;
}

/** Pays the interest owed up to today. */
function payInterest(s: GameState, loan: Loan): void {
  const due = interestDue(loan, s.day);
  loan.paidTo = s.day;
  if (due <= 0) return;
  loan.interestPaid += due;
  s.cash -= due;
  s.ledger.push({ day: s.day, label: tx("ledger.loan.interest", { id: loan.id }), amount: -due });
}

/** Pays `amount` of the balance (capital, not a cost) after the interest owed so far. */
function payDown(s: GameState, loan: Loan, amount: number): void {
  payInterest(s, loan);
  loan.balance -= amount;
  s.cash -= amount;
  s.ledger.push({ day: s.day, label: tx("ledger.loan.repaid", { id: loan.id }), amount: -amount, capital: true });
  if (loan.balance === 0) loan.repaid = s.day;
}

export function loanOf(s: GameState, id: string): Loan {
  const loan = s.loans.find((l) => l.id === id);
  if (!loan) throw new TextError(tx("error.loan.none", { id }));
  return loan;
}

/** Repays `amount` dollars of a loan early (no fee); the interest owed so far is paid with it. */
export function repayLoan(s: GameState, id: string, amount: number): Loan {
  const loan = loanOf(s, id);
  if (loan.balance === 0) throw new TextError(tx("error.loan.repaid", { id }));
  if (!Number.isInteger(amount) || amount <= 0 || amount > loan.balance) throw new TextError(tx("error.loan.amount", { balance: loan.balance }));
  if (amount + interestDue(loan, s.day) > s.cash) throw new TextError(tx("error.loan.cash"));
  payDown(s, loan, amount);
  return loan;
}

/** Morning: interest on the first day of a month; a balance due today is repaid in full. */
export function loanMorning(s: GameState): void {
  const monthDay = s.day > 1 && monthStart(monthOf(s.day)) === s.day;
  for (const loan of s.loans) {
    if (loan.balance === 0) continue;
    if (s.day >= loan.due) payDown(s, loan, loan.balance);
    else if (monthDay) payInterest(s, loan);
  }
}

/** Interest the loans accrue over billing month `month` at today's balances, paid on the next month's first day (the Finance forecast). */
export function interestIn(s: GameState, month: number): number {
  let total = 0;
  for (const loan of s.loans) {
    if (loan.balance === 0) continue;
    const from = Math.max(loan.paidTo, monthStart(month));
    const to = Math.min(monthStart(month + 1), loan.due);
    if (to > from) total += Math.round((loan.balance * loan.rate * (to - from)) / YEAR_DAYS);
  }
  return total;
}
