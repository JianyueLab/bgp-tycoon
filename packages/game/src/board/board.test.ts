import { describe, expect, test } from "bun:test";
import { english, TextError, tx } from "@bgp-tycoon/i18n";
import { acqTarget, unlockAcquisition } from "../acq/index.ts";
import { addWorkingDays } from "../calendar.ts";
import { startDeal } from "../deal/index.ts";
import { calendarView } from "../agenda/index.ts";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState } from "../engine.ts";
import { signContract } from "../finance/contracts.ts";
import type { Grade } from "../okr/types.ts";
import { placeOrder } from "../physical.ts";
import type { GameState, OrderLine } from "../state.ts";
import { approveCapex, BOARD_TARGETS, boardMorning, CAPEX_LIMITS, boardProblem, boardView, capexLimit, endingOf, finalBoardReview, FINAL_DELAY, nextMeetingDay, PREP_DAYS, requestCapex, type BoardMeeting, type BoardReview } from "./index.ts";

/** Day of the first regular meeting: the Wednesday after quarter 4 is graded. */
const FIRST = 339;

/** Errors carry catalogue text: the English message. */
function errorOf(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    if (e instanceof TextError) return english(e.text);
    throw e;
  }
  throw new Error("did not throw");
}

interface Year {
  /** Revenue and costs booked in each of the twelve months before the meeting. */
  revenue: number;
  costs: number;
  reputation: number;
  grades: Grade[];
  /** Adds a customer live all year with this many outage days. */
  outage?: number;
  marks?: number;
}

/** A game on day `day` whose last twelve months look like `y`. */
function yearOf(y: Year, day = FIRST): GameState {
  const s = newState(1);
  s.day = day;
  const last = Math.floor((day - 1) / 28);
  for (let m = Math.max(1, last - 11); m <= last; m++) {
    s.ledger.push({ day: 28 * m - 3, label: tx("ledger.opening"), amount: y.revenue }, { day: 28 * m - 3, label: tx("ledger.rackRent", { rack: "r1" }), amount: -y.costs });
  }
  s.business.reputation = y.reputation;
  s.business.securityMarks = y.marks ?? 0;
  s.okr.history = y.grades.map((grade, i) => ({ quarter: i + 2, start: 85 + 84 * i, end: 168 + 84 * i + (day - FIRST), results: [], grade, level3Hints: 0, cash: 0, reputation: 0 }));
  if (y.outage !== undefined) {
    const saved = s.day;
    s.day = 1;
    const c = signContract(s, { party: "customer", counterparty: "Acme", device: null, quote: { portMbps: 1000, commitMbps: 100, commitRate: 5, burstRate: 6, termMonths: 36, deliveryDays: 10 } });
    s.day = saved;
    c.live = 1;
    c.outageDays = Array.from({ length: y.outage }, (_, i) => 100 + i);
  }
  return s;
}

const STRONG: Year = { revenue: 15_000, costs: 6_000, reputation: 0.8, grades: ["A", "A", "B"], outage: 0 };
const WEAK: Year = { revenue: 2_000, costs: 4_000, reputation: 0.3, grades: ["D", "C", "D"] };
const BAD: Year = { revenue: 1_000, costs: 6_000, reputation: 0.2, grades: ["D", "D", "D"], outage: 40, marks: 4 };

const routers = (n: number): OrderLine[] => [{ item: { kind: "device", model: "r-small" }, qty: n }];
const subjects = (s: GameState) => s.mail.map((m) => english(m.subject));
const bodyOf = (s: GameState, subject: string) => english(s.mail.find((m) => english(m.subject) === subject)!.body);

describe("schedule", () => {
  test("meetings fall every four quarters, on the Wednesday after the quarter is graded", () => {
    expect([nextMeetingDay(1), nextMeetingDay(FIRST), nextMeetingDay(FIRST + 1)]).toEqual([FIRST, FIRST, FIRST + 336]);
    expect((FIRST - 1) % 7).toBe(2);
  });

  test("the finance lead mails the board pack a week before; the board mails the minutes on the day", () => {
    const s = yearOf(STRONG);
    s.day = FIRST - PREP_DAYS;
    boardMorning(s);
    const pack = s.mail.at(-1)!;
    expect(english(pack.subject)).toBe(`Board pack for the meeting on day ${FIRST}`);
    expect(english(pack.from)).toContain("Priya Raman");
    expect(english(pack.body)).toContain("My read: a strong year; I expect a confident board.");
    s.day = FIRST;
    boardMorning(s);
    const minutes = s.mail.at(-1)!;
    expect(english(minutes.subject)).toBe(`Minutes: board meeting, day ${FIRST}`);
    expect(english(minutes.from)).toContain(`board@${s.names.domain}`);
    const body = english(minutes.body);
    expect(body).toContain("  Revenue, months 1–12: $180,000 (no revenue the year before) — good");
    expect(body).toContain("  Operating margin: 60% — good");
    expect(body).toContain(`  Customer uptime, days 1–${FIRST - 1}: 100%; SLA breaches: 0 — good`);
    expect(body).toContain("  OKR grades: A A B (average 2.7) — good");
    expect(body).toContain("The board is confident in the company's direction.");
    expect(body).not.toMatch(/\{[A-Za-z]+\}/);
  });

  test("the calendar shows the meeting and capex answers", () => {
    const s = yearOf(WEAK);
    boardMorning(s);
    requestCapex(s, 20_000, "two routers");
    const month = (d: number) => calendarView(s, Math.floor((d - 1) / 28) + 1).events.filter((e) => e.kind === "board").map((e) => `${e.day} ${english(e.text)}`);
    expect(month(FIRST)).toEqual([`${FIRST} Board meeting`, `${addWorkingDays(FIRST, 3)} The board answers capex request BR-1`]);
    expect(month(FIRST + 336)).toEqual([`${FIRST + 336} Board meeting`]);
  });
});

describe("review and mood", () => {
  test("a strong year: confident, no capex limit", () => {
    const s = yearOf(STRONG);
    boardMorning(s);
    const m = s.board.meetings[0]!;
    expect(m.ratings).toEqual({ growth: "good", margin: "good", uptime: "good", security: "good", okr: "good", reputation: "good" });
    expect(m.mood).toBe("confident");
    expect(capexLimit(s)).toBeNull();
  });

  test("a weak year: concerned, a capex limit, no warning", () => {
    const s = yearOf(WEAK);
    boardMorning(s);
    const m = s.board.meetings[0]!;
    expect(m.ratings).toEqual({ growth: "good", margin: "poor", uptime: "fair", security: "good", okr: "poor", reputation: "poor" });
    expect([m.mood, m.warning, capexLimit(s)]).toEqual(["concerned", false, 15_000]);
    expect(bodyOf(s, `Minutes: board meeting, day ${FIRST}`)).toContain("Purchases above $15,000 need the board's approval until the next meeting");
  });

  test("the second year is measured against the first: revenue growth, and service since the last meeting", () => {
    const s = yearOf(STRONG, FIRST + 336);
    // The year before brought $10,000 a month; leaks count from the last meeting's total.
    for (let m = 1; m <= 12; m++) s.ledger.push({ day: 28 * m - 3, label: tx("ledger.opening"), amount: 10_000 });
    s.board.meetings.push({ ...boardReviewOf(STRONG), ...meetingAt(FIRST, { securityMarks: 2, breaches: 0 }) });
    s.business.securityMarks = 2;
    boardMorning(s);
    const m = s.board.meetings[1]!;
    expect([m.months, m.revenue, m.prevRevenue, m.growthPct, m.securityMarks, m.from, m.grades]).toEqual([{ from: 13, to: 24 }, 180_000, 120_000, 50, 0, FIRST, ["A", "A", "B"]]);
    expect(m.ratings).toMatchObject({ growth: "good", security: "good" });
  });

  test("a bad year: hostile and a formal warning; a second one in a row replaces the CEO", () => {
    const s = yearOf(BAD);
    boardMorning(s);
    expect([s.board.meetings[0]!.mood, s.board.meetings[0]!.warning, capexLimit(s), s.board.ending]).toEqual(["hostile", true, CAPEX_LIMITS.hostile, null]);
    expect(bodyOf(s, `Minutes: board meeting, day ${FIRST}`)).toContain("A second warning at the next meeting will lead the board to replace the CEO.");
    // Another year of leaks and outages, and no revenue.
    s.day = FIRST + 336;
    s.business.securityMarks += 4;
    s.finance.contracts[0]!.outageDays.push(...Array.from({ length: 40 }, (_, i) => 400 + i));
    boardMorning(s);
    expect(s.board.ending?.kind).toBe("replaced");
    expect(s.board.ending?.stats.meetings).toBe(2);
    expect(bodyOf(s, `Minutes: board meeting, day ${FIRST + 336}`)).toContain("The board has replaced the CEO with immediate effect.");
    // After an ending there is no limit and no more meetings.
    expect(capexLimit(s)).toBeNull();
    s.day += 336;
    boardMorning(s);
    expect(s.board.meetings).toHaveLength(2);
  });
});

/** Fields of a meeting held on `day` with totals `marks`. */
const meetingAt = (day: number, marks: BoardMeeting["marks"]) => ({ day, final: false, warning: false, marks });

describe("capex requests", () => {
  test("above the limit an order needs an approved request; the board answers in three working days", () => {
    const s = yearOf(WEAK);
    s.cash = 100_000;
    boardMorning(s);
    const dc = s.dc.datacenters[0]!.id;
    expect(errorOf(() => placeOrder(s, dc, routers(3)))).toBe("the order total of $18,000 is above the board's capex limit of $15,000: it needs an approved capex request (Board app)");
    placeOrder(s, dc, routers(2));
    expect(errorOf(() => requestCapex(s, 12_000, "routers"))).toBe("$12,000 is within the capex limit of $15,000: no approval is needed");
    expect(errorOf(() => requestCapex(s, 20_000, " "))).toBe("say what the purchase is for, in at most 200 characters");
    const r = requestCapex(s, 20_000, "three   routers for the second city");
    expect([r.id, r.reason, r.answerDay, r.state]).toEqual(["BR-1", "three routers for the second city", addWorkingDays(FIRST, 3), "pending"]);
    expect(errorOf(() => requestCapex(s, 30_000, "more"))).toBe("capex request BR-1 is still waiting for the board's answer");
    s.day = r.answerDay;
    boardMorning(s);
    expect(english(s.mail.at(-1)!.subject)).toBe("Capex request BR-1: approved");
    expect(english(s.mail.at(-1)!.body)).toContain(`one equipment order of up to $20,000, placed by day ${r.answerDay + 28}`);
    const order = placeOrder(s, dc, routers(3));
    expect(s.board.requests[0]!.used).toBe(order.id);
    // One approval, one order.
    expect(() => placeOrder(s, dc, routers(3))).toThrow(TextError);
  });

  test("the acquisition's request keeps the game's reason as text, valid in a save", () => {
    const s = yearOf(WEAK);
    s.cash = 100_000;
    boardMorning(s);
    unlockAcquisition(s);
    startDeal(s, acqTarget(s)!);
    const name = s.deal!.target.name;
    const r = requestCapex(s, 20_000, "", "deal");
    expect(r.reason).toEqual(tx("deal.capex.reason", { name }));
    expect(boardProblem(JSON.parse(JSON.stringify(s.board)))).toBeNull();
    s.day = r.answerDay;
    boardMorning(s);
    expect(english(s.mail.at(-1)!.body)).toContain(`Acquisition of ${name}`);
  });

  test("an approval expires; a hostile board or an empty till declines", () => {
    const s = yearOf(WEAK);
    s.cash = 10_000;
    boardMorning(s);
    requestCapex(s, 20_000, "routers");
    s.day = addWorkingDays(FIRST, 3);
    boardMorning(s);
    expect(english(s.mail.at(-1)!.body)).toContain("The company has $10,000 in cash and cannot pay for it.");
    const h = yearOf(BAD);
    h.cash = 100_000;
    boardMorning(h);
    requestCapex(h, 8_000, "one router");
    h.day = addWorkingDays(FIRST, 3);
    boardMorning(h);
    expect(h.board.requests[0]!.state).toBe("denied");
    expect(english(h.mail.at(-1)!.body)).toContain("approves no purchases above the capex limit of $7,500");
    const a = yearOf(WEAK);
    a.cash = 100_000;
    boardMorning(a);
    requestCapex(a, 20_000, "routers");
    a.day = addWorkingDays(FIRST, 3);
    boardMorning(a);
    a.day += 29;
    expect(() => approveCapex(a, 18_000)).toThrow(TextError);
  });

  test("without a limit no request is taken", () => {
    const s = yearOf(STRONG);
    expect(errorOf(() => requestCapex(s, 50_000, "routers"))).toBe("the board has set no capex limit: no approval is needed");
    boardMorning(s);
    expect(() => requestCapex(s, 50_000, "routers")).toThrow(TextError);
    expect(approveCapex(s, 1_000_000)).toBeNull();
  });
});

describe("final review and endings", () => {
  const review = (over: Partial<BoardReview>): BoardReview => ({ ...boardReviewOf(STRONG), ...over });

  test("the ending follows the mood, the year's revenue and margin, and an earlier warning", () => {
    const warned = { warning: true } as BoardMeeting;
    expect(endingOf(review({ mood: "hostile" }), undefined)).toBe("replaced");
    expect(endingOf(review({ mood: "concerned" }), warned)).toBe("replaced");
    expect(endingOf(review({ mood: "concerned" }), undefined)).toBe("acquired");
    expect(endingOf(review({ mood: "confident", revenue: BOARD_TARGETS.ipoRevenue, marginPct: BOARD_TARGETS.ipoMargin }), warned)).toBe("ipo");
    expect(endingOf(review({ mood: "confident", revenue: BOARD_TARGETS.ipoRevenue - 1, marginPct: 30 }), undefined)).toBe("independent");
    expect(endingOf(review({ mood: "neutral", marginPct: 5 }), undefined)).toBe("independent");
    expect(endingOf(review({ mood: "neutral", marginPct: 0 }), undefined)).toBe("acquired");
    expect(endingOf(review({ mood: "neutral", marginPct: null }), undefined)).toBe("acquired");
  });

  test("chapter 7's end schedules the final review a week out; it picks the ending and stops regular meetings", () => {
    const s = yearOf(STRONG, FIRST - 3);
    const day = finalBoardReview(s)!;
    expect(day).toBe(addWorkingDays(FIRST - 3, FINAL_DELAY));
    expect(finalBoardReview(s)).toBe(day);
    expect(subjects(s).at(-1)).toBe(`Board pack: final review on day ${day}`);
    for (s.day = FIRST - 2; s.day < day; s.day++) boardMorning(s);
    expect(s.board.meetings).toHaveLength(0);
    boardMorning(s);
    expect(s.board.ending).toMatchObject({ kind: "ipo", day, buyer: null });
    expect(subjects(s).at(-1)).toBe(`Minutes: final board review, day ${day}`);
    expect(bodyOf(s, `Minutes: final board review, day ${day}`)).toContain("The board resolves to take");
    expect(finalBoardReview(s)).toBe(day);
  });

  test("a company that loses money is sold to the main upstream", () => {
    const s = yearOf({ ...STRONG, costs: 16_000 });
    finalBoardReview(s);
    s.day = s.board.finalDay!;
    boardMorning(s);
    expect(s.board.ending).toMatchObject({ kind: "acquired", buyer: s.names.upstreams[0]!.name });
    expect(s.board.ending!.stats).toMatchObject({ revenue: 180_000, marginPct: -7, customers: 0, grades: ["A", "A", "B"], meetings: 1, mood: "confident" });
  });
});

/** The review a meeting would hold on the first meeting day of year `y`. */
function boardReviewOf(y: Year): BoardReview {
  const s = yearOf(y);
  boardMorning(s);
  return s.board.meetings[0]!;
}

describe("engine", () => {
  test("the ending screen halts the day loop until the player continues in free play", () => {
    const g = createGame();
    g.newGame(1);
    // No revenue, leaks and a poor reputation: hostile, after a meeting that already warned.
    const s = yearOf({ revenue: 0, costs: 6_000, reputation: 0.2, grades: [], marks: 4 }, FIRST - 1);
    s.board.meetings.push({ ...boardReviewOf(BAD), day: 3, warning: true, final: false, marks: { securityMarks: 0, breaches: 0 } });
    s.cash = 1_000_000;
    g.load(encodeState(s));
    expect(g.view().ending).toBeNull();
    const v = g.endDay();
    expect(v.day).toBe(FIRST);
    expect(v.ending?.kind).toBe("replaced");
    expect(g.endDay().day).toBe(FIRST);
    expect(g.skipDays(5).day).toBe(FIRST);
    expect(g.boardView()).toMatchObject({ mood: "hostile", capexLimit: null, warning: true, nextMeeting: null, freePlay: false });
    const after = g.continueFreePlay();
    expect(after.ending).toBeNull();
    expect(g.endDay().day).toBe(FIRST + 1);
    expect(g.boardView().ending?.kind).toBe("replaced");
    expect(g.boardView().freePlay).toBe(true);
  });

  test("continueFreePlay before an ending throws; boardView shows the next meeting and today's record", () => {
    const g = createGame();
    g.newGame(1);
    expect(() => g.continueFreePlay()).toThrow(TextError);
    expect(g.boardView()).toMatchObject({ mood: null, capexLimit: null, nextMeeting: { day: FIRST, final: false }, meetings: [], requests: [], ending: null });
    expect(g.boardView().stats).toMatchObject({ day: 1, meetings: 0, mood: null });
  });
});

describe("saves", () => {
  test("the board round-trips; older saves without it start empty; a damaged board is refused", () => {
    const s = yearOf(WEAK);
    boardMorning(s);
    requestCapex(s, 20_000, "routers");
    // The made-up OKR history is not a valid save.
    s.okr.history = [];
    const back = decodeState(encodeState(s));
    expect(back.board).toEqual(s.board);
    expect(boardView(back).capexLimit).toBe(15_000);
    const old = JSON.parse(encodeState(s)) as Record<string, unknown>;
    delete old.board;
    expect(decodeState(JSON.stringify(old)).board.meetings).toEqual([]);
    const bad = JSON.parse(encodeState(s)) as { board: { meetings: { mood: string }[]; requests: { id: string }[]; freePlay: boolean } };
    bad.board.meetings[0]!.mood = "furious";
    expect(errorOf(() => decodeState(JSON.stringify(bad)))).toContain("a board meeting is malformed");
    bad.board.meetings[0]!.mood = "neutral";
    bad.board.requests[0]!.id = "BR-9";
    expect(errorOf(() => decodeState(JSON.stringify(bad)))).toContain("a capex request is malformed");
    bad.board.requests[0]!.id = "BR-1";
    bad.board.freePlay = true;
    expect(errorOf(() => decodeState(JSON.stringify(bad)))).toContain("the board state is malformed");
  });
});
