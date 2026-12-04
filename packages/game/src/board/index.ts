/**
 * The board (spec §13, M7 Task 4): a meeting every four quarters reviews the year (revenue growth, margin, uptime and
 * SLA, security incidents, OKR results, reputation); the finance lead mails the board pack a week before and the
 * board mails the minutes. The mood sets the capex limit (larger orders need an approved request) and a hostile
 * board warns; two warnings in a row replace the CEO. A final review after chapter 7 picks the ending.
 */
import { isText, TextError, tx, type Text } from "@bgp-tycoon/i18n";
import { addWorkingDays } from "../calendar.ts";
import { byCast, byTeam, orgOf } from "../cast.ts";
import { send } from "../mail.ts";
import { LOAN_SHARE } from "../deal/loan.ts";
import { QUARTER_DAYS } from "../okr/index.ts";
import type { GameState } from "../state.ts";
import { boardMarks, boardReview, boardStats, endingOf } from "./review.ts";
import { CAPEX_PURPOSES, ENDINGS, METRICS, MOODS, RATINGS, type BoardMeeting, type BoardReview, type BoardState, type CapexPurpose, type CapexRequest, type Ending, type EndingStats, type Mood } from "./types.ts";

export * from "./types.ts";
export { BOARD_TARGETS, boardReview, boardStats, endingOf, uptimePct } from "./review.ts";

/** Days between regular meetings: four quarters. */
export const BOARD_YEAR_DAYS = 4 * QUARTER_DAYS;
/** A regular meeting is on the Wednesday of the first week of every fifth quarter (after that morning's OKR grade). */
export const MEETING_OFFSET = 2;
/** The finance lead's board pack arrives this many days before a meeting. */
export const PREP_DAYS = 7;
/** Working days from chapter 7's end to the final review. */
export const FINAL_DELAY = 5;
/** Capex limit for each mood; null: no limit. */
export const CAPEX_LIMITS: Readonly<Record<Mood, number | null>> = { confident: null, neutral: 30_000, concerned: 15_000, hostile: 7_500 };
/** Working days the board takes to answer a capex request, and days an approval stays usable. */
export const REQUEST_DAYS = 3;
export const APPROVAL_DAYS = 28;
export const REASON_MAX = 200;

/** The first regular meeting on or after `day`. */
export function nextMeetingDay(day: number): number {
  const n = Math.max(1, Math.ceil((day - 1 - MEETING_OFFSET) / BOARD_YEAR_DAYS));
  return n * BOARD_YEAR_DAYS + 1 + MEETING_OFFSET;
}

/** The ending screen is up: the day loop waits until the player continues in free play or starts over. */
export const boardHalted = (s: GameState): boolean => s.board.ending !== null && !s.board.freePlay;

/** The board's capex limit now: set by the last meeting's mood, none before the first meeting or after an ending. */
export function capexLimit(s: GameState): number | null {
  const last = s.board.meetings.at(-1);
  return s.board.ending || !last ? null : CAPEX_LIMITS[last.mood];
}

/** The minutes' and the board pack's line for each figure. */
function reviewLines(r: BoardReview): Text[] {
  const rating = (id: (typeof METRICS)[number]) => tx(`board.rating.${r.ratings[id]}`);
  return [
    r.months === null
      ? tx("board.line.growthNone", { rating: rating("growth") })
      : tx("board.line.growth", { from: r.months.from, to: r.months.to, revenue: r.revenue, prev: r.prevRevenue, change: r.growthPct === null ? "first" : "change", pct: r.growthPct ?? 0, rating: rating("growth") }),
    tx("board.line.margin", { margin: r.marginPct === null ? "none" : "pct", pct: r.marginPct ?? 0, rating: rating("margin") }),
    tx("board.line.uptime", { from: r.from, to: r.to, uptime: r.uptimePct === null ? "none" : "pct", pct: r.uptimePct ?? 0, breaches: r.breaches, rating: rating("uptime") }),
    tx("board.line.security", { n: r.securityMarks, rating: rating("security") }),
    tx("board.line.okr", { graded: r.grades.length === 0 ? "none" : "some", grades: r.grades.join(" "), points: r.okrPoints ?? 0, rating: rating("okr") }),
    tx("board.line.reputation", { pct: r.reputationPct, rating: rating("reputation") }),
  ];
}

const limitText = (limit: number | null): Text => (limit === null ? tx("board.limit.none") : tx("board.limit.amount", { amount: limit }));

function sendPrep(s: GameState, day: number, final: boolean): void {
  const r = boardReview(s, s.board.meetings.at(-1));
  send(s, {
    thread: `board-${day}`,
    subject: tx("mail.board.prep.subject", { day, final: final ? "yes" : "no" }),
    ...byCast(s, "finance", tx("mail.board.prep.body", { day, final: final ? "yes" : "no", lines: reviewLines(r), mood: r.mood, limit: limitText(CAPEX_LIMITS[r.mood]) })),
  });
}

function hold(s: GameState, final: boolean): void {
  const b = s.board;
  const prev = b.meetings.at(-1);
  const review = boardReview(s, prev);
  const warning = review.mood === "hostile";
  const meeting: BoardMeeting = { ...review, day: s.day, final, warning, marks: boardMarks(s) };
  b.meetings.push(meeting);
  const kind = final ? endingOf(review, prev) : warning && prev?.warning ? "replaced" : null;
  const company = orgOf(s, "company");
  const buyer = kind === "acquired" ? s.names.upstreams[0]!.name : null;
  const paragraphs: Text[] = [tx(`board.verdict.${review.mood}`)];
  if (kind === null) paragraphs.push(limitText(CAPEX_LIMITS[review.mood]));
  if (warning && kind !== "replaced") paragraphs.push(tx("board.warning.first"));
  if (kind !== null) paragraphs.push(tx(`board.outcome.${kind}`, { company: s.company, buyer: buyer ?? "" }));
  send(s, {
    thread: `board-${s.day}`,
    subject: tx("mail.board.minutes.subject", { day: s.day, final: final ? "yes" : "no" }),
    ...byTeam(company, "board", tx("mail.board.minutes.body", { company: s.company, day: s.day, lines: reviewLines(review), paragraphs })),
  });
  if (kind !== null) b.ending = { kind, day: s.day, buyer, stats: boardStats(s) };
}

function answer(s: GameState, r: CapexRequest): void {
  const limit = capexLimit(s);
  const mood = s.board.meetings.at(-1)?.mood;
  // The acquisition may borrow up to the bank's share of its price; an equipment order is paid in cash.
  const cashNeeded = r.purpose === "deal" ? r.amount - Math.floor(r.amount * LOAN_SHARE) : r.amount;
  r.denied = mood === "hostile" ? "mood" : cashNeeded > s.cash ? "cash" : null;
  r.state = r.denied ? "denied" : "approved";
  if (r.state === "approved") r.expires = s.day + APPROVAL_DAYS;
  const body =
    r.denied === null
      ? tx("mail.board.capex.approved", { id: r.id, purpose: r.purpose, reason: r.reason, amount: r.amount, day: r.expires! })
      : tx("mail.board.capex.denied", { id: r.id, reason: r.reason, amount: r.amount, why: r.denied, limit: limit ?? 0, cash: s.cash });
  send(s, { thread: `capex-${r.id}`, subject: tx("mail.board.capex.subject", { id: r.id, state: r.state }), ...byTeam(orgOf(s, "company"), "board", body) });
}

/** Morning, after the OKR grade: capex answers, the board pack a week before a meeting, the meeting itself. */
export function boardMorning(s: GameState): void {
  const b = s.board;
  if (s.finance.gameOver) return;
  for (const r of b.requests) if (r.state === "pending" && r.answerDay <= s.day) answer(s, r);
  if (b.ending) return;
  if (b.finalDay !== null) {
    if (s.day === b.finalDay) hold(s, true);
    return;
  }
  const next = nextMeetingDay(s.day);
  if (s.day === next - PREP_DAYS) sendPrep(s, next, false);
  if (s.day === next) hold(s, false);
}

/**
 * Chapter 7 is done: the board holds its final review `FINAL_DELAY` working days from now, which picks the ending;
 * the board pack goes out today and regular meetings stop. Returns the review's day; once asked for, nothing changes.
 * After an earlier ending (the game goes on in free play) there is no review: null.
 */
export function finalBoardReview(s: GameState): number | null {
  const b = s.board;
  if (b.finalDay !== null) return b.finalDay;
  if (b.ending) return null;
  b.finalDay = addWorkingDays(s.day, FINAL_DELAY);
  sendPrep(s, b.finalDay, true);
  return b.finalDay;
}

/**
 * Asks the board to approve a purchase above the capex limit (an equipment order, or the acquisition's price); it
 * answers by mail in `REQUEST_DAYS` working days. An order says what it is for in the player's words; the
 * acquisition's reason is the game's own text, so `reason` is not used for it.
 */
export function requestCapex(s: GameState, amount: number, reason: string, purpose: CapexPurpose = "order"): CapexRequest {
  const b = s.board;
  const limit = capexLimit(s);
  const deal = purpose === "deal" && s.deal ? tx("deal.capex.reason", { name: s.deal.target.name }) : null;
  const text = reason.trim().replace(/\s+/g, " ");
  if (limit === null) throw new TextError(tx("error.board.noLimit"));
  if (!Number.isInteger(amount) || amount <= 0) throw new TextError(tx("error.board.amount"));
  if (amount <= limit) throw new TextError(tx("error.board.belowLimit", { amount, limit }));
  if (!deal && (text === "" || text.length > REASON_MAX)) throw new TextError(tx("error.board.reason", { max: REASON_MAX }));
  const pending = b.requests.find((r) => r.state === "pending");
  if (pending) throw new TextError(tx("error.board.pending", { id: pending.id }));
  const r: CapexRequest = { id: `BR-${b.next++}`, day: s.day, purpose, amount, reason: deal ?? text, answerDay: addWorkingDays(s.day, REQUEST_DAYS), state: "pending", denied: null, expires: null, used: null };
  b.requests.push(r);
  return { ...r };
}

/**
 * An equipment order (or the acquisition, `purpose` `deal`) of `total` dollars: allowed within the capex limit; above
 * it, it takes the smallest approved, unused and unexpired request for that purpose that covers it (the caller marks
 * it used), or throws.
 */
export function approveCapex(s: GameState, total: number, purpose: CapexPurpose = "order"): CapexRequest | null {
  const limit = capexLimit(s);
  if (limit === null || total <= limit) return null;
  const fit = s.board.requests.filter((r) => r.purpose === purpose && r.state === "approved" && r.used === null && r.expires !== null && s.day <= r.expires && r.amount >= total).sort((a, b) => a.amount - b.amount)[0];
  if (!fit) throw new TextError(tx(purpose === "deal" ? "error.deal.capex" : "error.board.capex", { total, limit }));
  return fit;
}

/** Ends the ending screen: the game goes on in free play, without board meetings or a capex limit. */
export function continueFreePlay(s: GameState): void {
  if (!s.board.ending) throw new TextError(tx("error.board.noEnding"));
  s.board.freePlay = true;
}

/** What the Board app shows. */
export interface BoardView {
  mood: Mood | null;
  capexLimit: number | null;
  /** The last meeting issued a formal warning. */
  warning: boolean;
  /** The next regular meeting, or the final review; null after an ending. */
  nextMeeting: { day: number; final: boolean } | null;
  /** Newest first. */
  meetings: BoardMeeting[];
  /** Newest first. */
  requests: CapexRequest[];
  ending: Ending | null;
  freePlay: boolean;
  /** The player's record today. */
  stats: EndingStats;
}

export function boardView(s: GameState): BoardView {
  const b = s.board;
  const last = b.meetings.at(-1);
  const nextMeeting = b.ending ? null : b.finalDay !== null ? { day: b.finalDay, final: true } : { day: nextMeetingDay(s.day), final: false };
  return structuredClone({
    mood: last?.mood ?? null,
    capexLimit: capexLimit(s),
    warning: last?.warning ?? false,
    nextMeeting,
    meetings: [...b.meetings].reverse(),
    requests: [...b.requests].reverse(),
    ending: b.ending,
    freePlay: b.freePlay,
    stats: boardStats(s),
  });
}

/** The ending screen while it is up (not after the player continued in free play). */
export const pendingEnding = (s: GameState): Ending | null => (boardHalted(s) ? structuredClone(s.board.ending) : null);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const numOrNull = (v: unknown): boolean => v === null || isNum(v);
const isGrades = (v: unknown): boolean => Array.isArray(v) && v.every((g) => ["A", "B", "C", "D"].includes(g as string));

function meetingOk(m: unknown): boolean {
  if (!isObj(m) || !isInt(m.day) || typeof m.final !== "boolean" || typeof m.warning !== "boolean" || !MOODS.includes(m.mood as Mood)) return false;
  if (!(m.months === null || (isObj(m.months) && isInt(m.months.from) && isInt(m.months.to)))) return false;
  if (![m.revenue, m.prevRevenue, m.from, m.to, m.breaches, m.securityMarks, m.reputationPct, m.score].every(isNum) || ![m.growthPct, m.marginPct, m.uptimePct, m.okrPoints].every(numOrNull)) return false;
  if (!isGrades(m.grades)) return false;
  const r = m.ratings;
  if (!isObj(r) || !METRICS.every((k) => RATINGS.includes(r[k] as never))) return false;
  return isObj(m.marks) && isNum(m.marks.securityMarks) && isNum(m.marks.breaches);
}

function statsOk(v: unknown): boolean {
  if (!isObj(v) || ![v.day, v.cash, v.revenue, v.breaches, v.securityMarks, v.customers, v.reputationPct, v.meetings].every(isNum) || ![v.marginPct, v.uptimePct].every(numOrNull)) return false;
  return isGrades(v.grades) && (v.mood === null || MOODS.includes(v.mood as Mood));
}

function requestOk(r: unknown, next: number): boolean {
  if (!isObj(r) || typeof r.id !== "string" || !/^BR-\d+$/.test(r.id) || Number(r.id.slice(3)) >= next || !(typeof r.reason === "string" || isText(r.reason)) || !CAPEX_PURPOSES.includes(r.purpose as CapexPurpose)) return false;
  if (![r.day, r.amount, r.answerDay].every(isInt) || !["pending", "approved", "denied"].includes(r.state as string)) return false;
  return (r.denied === null || r.denied === "mood" || r.denied === "cash") && (r.expires === null || isInt(r.expires)) && (r.used === null || typeof r.used === "string");
}

/** Why a saved board state is malformed, or null. */
export function boardProblem(x: unknown): string | null {
  if (!isObj(x) || !Array.isArray(x.meetings) || !Array.isArray(x.requests) || !isInt(x.next) || x.next < 1 || typeof x.freePlay !== "boolean" || !(x.finalDay === null || isInt(x.finalDay))) return "the board state is malformed";
  if (!x.meetings.every(meetingOk)) return "a board meeting is malformed";
  const e = x.ending;
  if (!(e === null || (isObj(e) && ENDINGS.includes(e.kind as never) && isInt(e.day) && (e.buyer === null || typeof e.buyer === "string") && statsOk(e.stats)))) return "the ending is malformed";
  if (x.freePlay && e === null) return "the board state is malformed";
  const next = x.next;
  return x.requests.every((r) => requestOk(r, next)) ? null : "a capex request is malformed";
}
