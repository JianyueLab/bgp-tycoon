/** What the board measures at a meeting, how it rates it, its mood and the ending it picks (M7 Task 4). */
import { monthOf } from "../calendar.ts";
import { profitAndLoss } from "../finance/index.ts";
import type { Grade } from "../okr/types.ts";
import type { GameState } from "../state.ts";
import type { BoardMeeting, BoardReview, EndingKind, EndingStats, MetricId, Mood, Rating } from "./types.ts";

/** Where each figure turns good or poor, and the scores for each mood. Exported for the balance pass. */
export const BOARD_TARGETS = {
  /** Revenue growth on the year before, percent: good at or above; below zero is poor. */
  growthGood: 10,
  /** Operating margin, percent: good at or above; below zero is poor. */
  marginGood: 20,
  /** Customer uptime, percent, and SLA breaches in the period. */
  uptimeGood: 99.5,
  uptimePoor: 98,
  breachesGood: 2,
  breachesPoor: 6,
  /** Route leaks in the period: none is good, this many or more is poor. */
  securityPoor: 3,
  /** Average OKR grade (A 3 … D 0). */
  okrGood: 2,
  okrPoor: 1,
  /** Reputation, percent. */
  reputationGood: 70,
  reputationPoor: 40,
  /** Lowest score for each mood; below `concerned` the board is hostile. */
  confident: 3,
  neutral: 0,
  concerned: -2,
  /** The final review takes a confident board public with this much revenue over a year and this operating margin. */
  ipoRevenue: 150_000,
  ipoMargin: 20,
} as const;

const GRADE_POINTS: Readonly<Record<Grade, number>> = { A: 3, B: 2, C: 1, D: 0 };

/** Revenue and operating costs over billing months `from`–`to` (equipment purchases left out). */
function money(s: GameState, from: number, to: number): { revenue: number; costs: number } {
  let revenue = 0;
  let costs = 0;
  for (const m of profitAndLoss(s, { operating: true })) {
    if (m.month < from || m.month > to) continue;
    revenue += m.revenue;
    costs += m.costs;
  }
  return { revenue, costs };
}

/** The last twelve billed months (bills for a month go out on the next month's first day). */
function yearMonths(s: GameState): { from: number; to: number } | null {
  const to = monthOf(s.day) - 1;
  return to < 1 ? null : { from: Math.max(1, to - 11), to };
}

const marginOf = (m: { revenue: number; costs: number }): number | null => (m.revenue > 0 ? Math.round(((m.revenue - m.costs) / m.revenue) * 100) : null);

/** Customer uptime on days `from`–`to`: live customer days without an outage, percent with two decimals; null without one. */
export function uptimePct(s: GameState, from: number, to: number): number | null {
  let days = 0;
  let out = 0;
  for (const c of s.finance.contracts) {
    if (c.party !== "customer" || c.live === null) continue;
    const a = Math.max(c.live, from);
    const b = Math.min(c.end, to);
    if (b < a) continue;
    days += b - a + 1;
    out += c.outageDays.filter((d) => d >= a && d <= b).length;
  }
  return days === 0 ? null : Math.floor((1 - out / days) * 10_000) / 100;
}

/** Totals the next meeting counts from. */
export const boardMarks = (s: GameState): BoardMeeting["marks"] => ({ securityMarks: s.business.securityMarks, breaches: s.business.tickets.filter((t) => t.breached).length });

const T = BOARD_TARGETS;

function rate(r: Omit<BoardReview, "ratings" | "score" | "mood">): Record<MetricId, Rating> {
  const band = (good: boolean, poor: boolean): Rating => (poor ? "poor" : good ? "good" : "fair");
  return {
    growth: r.revenue <= 0 ? "poor" : r.growthPct === null ? "good" : band(r.growthPct >= T.growthGood, r.growthPct < 0),
    margin: r.marginPct === null ? "poor" : band(r.marginPct >= T.marginGood, r.marginPct < 0),
    // Without a live customer there is no uptime to praise; breached tickets still count.
    uptime: r.uptimePct === null ? band(false, r.breaches >= T.breachesPoor) : band(r.uptimePct >= T.uptimeGood && r.breaches <= T.breachesGood, r.uptimePct < T.uptimePoor || r.breaches >= T.breachesPoor),
    security: band(r.securityMarks === 0, r.securityMarks >= T.securityPoor),
    okr: r.okrPoints === null ? "fair" : band(r.okrPoints >= T.okrGood, r.okrPoints < T.okrPoor),
    reputation: band(r.reputationPct >= T.reputationGood, r.reputationPct < T.reputationPoor),
  };
}

export function moodOf(score: number): Mood {
  return score >= T.confident ? "confident" : score >= T.neutral ? "neutral" : score >= T.concerned ? "concerned" : "hostile";
}

/** What a meeting held today reviews: the year's money, and the service since `last` (or day 1). */
export function boardReview(s: GameState, last: BoardMeeting | undefined): BoardReview {
  const months = yearMonths(s);
  const year = months ? money(s, months.from, months.to) : { revenue: 0, costs: 0 };
  const prev = months && months.from > 1 ? money(s, Math.max(1, months.from - 12), months.from - 1) : { revenue: 0, costs: 0 };
  const from = last ? last.day : 1;
  const to = s.day - 1;
  const marks = boardMarks(s);
  const grades = s.okr.history.filter((q) => q.end >= from && q.end <= to).map((q) => q.grade);
  const base = {
    months,
    revenue: year.revenue,
    prevRevenue: prev.revenue,
    growthPct: prev.revenue > 0 ? Math.round(((year.revenue - prev.revenue) / prev.revenue) * 100) : null,
    marginPct: marginOf(year),
    from,
    to,
    uptimePct: uptimePct(s, from, to),
    breaches: marks.breaches - (last?.marks.breaches ?? 0),
    securityMarks: marks.securityMarks - (last?.marks.securityMarks ?? 0),
    grades,
    okrPoints: grades.length === 0 ? null : Math.round((grades.reduce((t, g) => t + GRADE_POINTS[g], 0) / grades.length) * 10) / 10,
    reputationPct: Math.round(s.business.reputation * 100),
  };
  const ratings = rate(base);
  const score = Object.values(ratings).reduce((t, r) => t + (r === "good" ? 1 : r === "poor" ? -1 : 0), 0);
  return { ...base, ratings, score, mood: moodOf(score) };
}

/**
 * The ending the final review picks: a hostile board, or a concerned one that warned at its last meeting, replaces
 * the CEO; a concerned one sells the company. Otherwise a confident board with a year's revenue and margin to show
 * takes it public, and a profitable company stays independent; one that loses money is sold.
 */
export function endingOf(r: BoardReview, prev: BoardMeeting | undefined): EndingKind {
  if (r.mood === "hostile" || (r.mood === "concerned" && prev?.warning)) return "replaced";
  if (r.mood === "concerned") return "acquired";
  if (r.mood === "confident" && r.revenue >= T.ipoRevenue && (r.marginPct ?? 0) >= T.ipoMargin) return "ipo";
  return (r.marginPct ?? 0) > 0 ? "independent" : "acquired";
}

/** Customers bought with a company (they have contracts, no customer record) still under contract. */
const boughtCustomers = (s: GameState): number => {
  const ids = new Set(s.deal?.contracts ?? []);
  return s.finance.contracts.filter((k) => ids.has(k.id) && k.party === "customer" && k.live !== null && s.day <= k.end).length;
};

/** The player's record so far. */
export function boardStats(s: GameState): EndingStats {
  const months = yearMonths(s);
  const year = months ? money(s, months.from, months.to) : { revenue: 0, costs: 0 };
  const marks = boardMarks(s);
  return {
    day: s.day,
    cash: s.cash,
    revenue: year.revenue,
    marginPct: marginOf(year),
    uptimePct: uptimePct(s, 1, s.day - 1),
    breaches: marks.breaches,
    securityMarks: marks.securityMarks,
    customers: s.business.customers.filter((c) => c.state === "live").length + boughtCustomers(s),
    reputationPct: Math.round(s.business.reputation * 100),
    grades: s.okr.history.map((q) => q.grade),
    meetings: s.board.meetings.length,
    mood: s.board.meetings.at(-1)?.mood ?? null,
  };
}
