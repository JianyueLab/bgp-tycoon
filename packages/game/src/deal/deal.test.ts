import { afterEach, describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { MONTH_DAYS, monthStart } from "../calendar.ts";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState } from "../engine.ts";
import { forecast, profitAndLoss } from "../finance/index.ts";
import type { GameState } from "../state.ts";
import { boardMorning, CAPEX_LIMITS, requestCapex, type BoardMeeting } from "../board/index.ts";
import { boardStats } from "../board/review.ts";
import { BOUGHT_RENEWAL_MONTHS, generatorMorning, RENEWAL_NOTICE } from "../business/generator.ts";
import {
  ASK_PREMIUM,
  dealMorning,
  dealView,
  FALSE_POSITIVE_SHARE,
  FINDING_KINDS,
  gradeReport,
  interestDue,
  LOAN_MONTHS,
  LOAN_SHARE,
  makeOffer,
  MAX_ROUNDS,
  noticeable,
  onClose,
  REOPEN_DAYS,
  repayLoan,
  startDeal,
  submitReport,
  takeLoan,
  valuation,
  VALUATION_MONTHS,
  YEAR_DAYS,
  type Target,
} from "./index.ts";

const TARGET: Target = {
  name: "Kestrel Online",
  asn: 64777,
  revenue: 12_000,
  costs: 7_000,
  customers: [
    { id: "k1", name: "Ferngate Hosting", asn: 65101, prefix4: "198.18.10.0/24", prefix6: "2001:db8:a10::/48", device: "kcust-1", portMbps: 1000, commitMbps: 300, commitRate: 6, burstRate: 7.5, monthsLeft: 10 },
    { id: "k2", name: "Millbrook Schools", asn: 65102, prefix4: "198.18.11.0/24", prefix6: "2001:db8:a11::/48", device: "kcust-2", portMbps: 1000, commitMbps: 200, commitRate: 6, burstRate: 7.5, monthsLeft: 2 },
    { id: "k3", name: "Harrow Clinic", asn: 65103, prefix4: "198.18.12.0/24", prefix6: "2001:db8:a12::/48", device: null, portMbps: 100, commitMbps: 50, commitRate: 8, burstRate: 10, monthsLeft: 20 },
  ],
  suppliers: [{ name: "Northline Transit", device: "kup-1", quote: { portMbps: 1000, commitMbps: 500, commitRate: 2.2, burstRate: 3, termMonths: 12, deliveryDays: 0 }, monthsLeft: 7 }],
  flaws: [
    { id: "no-import-filter:kr1:k2", kind: "no-import-filter", subject: "kr1.kestrel / Millbrook Schools", impact: 12_000 },
    { id: "missing-roa:198.18.12.0/24", kind: "missing-roa", subject: "198.18.12.0/24", impact: 8_000 },
    { id: "single-upstream", kind: "single-upstream", subject: "Northline Transit", impact: 10_000 },
  ],
};
const REAL = ["no-import-filter", "missing-roa", "single-upstream"] as const;

/** A game on day 30 with plenty of cash and the deal open. */
function opened(seed = 1): GameState {
  const s = newState(seed);
  s.day = 30;
  s.cash = 500_000;
  startDeal(s, TARGET);
  return s;
}

/** The deal with a report finding every real flaw. */
function reported(seed = 1): GameState {
  const s = opened(seed);
  submitReport(s, { findings: [...REAL], notes: {} });
  return s;
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

describe("opening the deal", () => {
  test("valuation is VALUATION_MONTHS months of margin; the seller asks a premium above it; one mail with the form; idempotent", () => {
    const base = 5000 * VALUATION_MONTHS;
    expect(valuation(TARGET)).toEqual({ margin: 5000, base });
    const s = opened();
    const d = s.deal!;
    expect(d.phase).toBe("diligence");
    expect(d.ask).toBeGreaterThanOrEqual(base * (1 + ASK_PREMIUM.min) - 500);
    expect(d.ask).toBeLessThanOrEqual(base * (1 + ASK_PREMIUM.max) + 500);
    expect(d.ask % 1000).toBe(0);
    const mail = s.mail.at(-1)!;
    expect(mail.action).toEqual({ kind: "deal" });
    expect(english(mail.body)).toContain(`$${base.toLocaleString("en-US")}`);
    // The deal keeps its own copy of the target.
    expect(d.target).toEqual(TARGET);
    expect(d.target).not.toBe(TARGET);
    const mails = s.mail.length;
    expect(startDeal(s, { ...TARGET, name: "Other" })).toBe(d);
    expect(s.mail.length).toBe(mails);
  });

  test("the seller's opening ask is seeded: the same seed asks the same, another seed may not", () => {
    expect(opened(7).deal!.ask).toBe(opened(7).deal!.ask);
    const asks = new Set([1, 2, 3, 4, 5, 6].map((seed) => opened(seed).deal!.ask));
    expect(asks.size).toBeGreaterThan(1);
  });

  test("the view hides the floor and the real flaws", () => {
    const v = dealView(opened())!;
    expect(v.findings.map((f) => f.id)).toEqual([...FINDING_KINDS]);
    expect(JSON.stringify(v)).not.toContain("impact");
    expect(v).not.toHaveProperty("floor");
    expect(dealView(newState(1))).toBeNull();
  });
});

describe("due-diligence report", () => {
  test("graded per finding kind: true and false positives, misses, the discount and the score", () => {
    const r = gradeReport(TARGET, { findings: ["no-import-filter", "stale-static", "missing-roa"], notes: {} }, 5);
    expect(r).toMatchObject({ day: 5, truePositives: ["no-import-filter", "missing-roa"], falsePositives: ["stale-static"], missed: ["single-upstream"], discount: 20_000 });
    // 8 kinds: wrong on stale-static and single-upstream.
    expect(r.score).toBe(75);
    expect(gradeReport(TARGET, { findings: [...REAL], notes: {} }, 5).score).toBe(100);
  });

  test("filing opens the negotiation; unknown kinds are dropped, notes trimmed; it cannot be filed twice", () => {
    const s = opened();
    const r = submitReport(s, { findings: ["missing-roa", "bogus" as never, "single-upstream"], notes: { "missing-roa": "  198.18.12.0/24 has none  ", "stale-irr": "unticked" } });
    expect(r.input).toEqual({ findings: ["missing-roa", "single-upstream"], notes: { "missing-roa": "198.18.12.0/24 has none" } });
    expect(s.deal!.phase).toBe("negotiating");
    expect(s.deal!.floor).toBeLessThanOrEqual(s.deal!.ask);
    expect(s.mail.at(-1)!.action).toEqual({ kind: "deal" });
    expect(() => submitReport(s, { findings: [], notes: {} })).toThrow("filed already");
  });

  test("found flaws lower the seller's floor; false findings raise it", () => {
    const none = opened();
    submitReport(none, { findings: [], notes: {} });
    const all = reported();
    const wrong = opened();
    submitReport(wrong, { findings: [...REAL, "stale-static", "stale-irr"], notes: {} });
    // Same seed, same draw: the floors differ by the discount and the false-positive surcharge alone (to rounding).
    expect(none.deal!.floor! - all.deal!.floor!).toBeGreaterThan(25_000);
    expect(wrong.deal!.floor! - all.deal!.floor!).toBeCloseTo(2 * FALSE_POSITIVE_SHARE * 5000 * VALUATION_MONTHS, -3);
  });
});

describe("offers", () => {
  test("an offer before the report, or one that cannot be paid, is refused", () => {
    const s = opened();
    expect(() => makeOffer(s, 100_000, { cash: 100_000, loan: 0 })).toThrow("report first");
    submitReport(s, { findings: [], notes: {} });
    expect(() => makeOffer(s, 100_000, { cash: 50_000, loan: 40_000 })).toThrow("add up");
    expect(() => makeOffer(s, 100_000, { cash: 10_000, loan: 90_000 })).toThrow(`${LOAN_SHARE * 100}%`);
    expect(() => makeOffer(s, 0, { cash: 0, loan: 0 })).toThrow("above zero");
    expect(() => makeOffer(s, 100_000.5, { cash: 100_000.5, loan: 0 })).toThrow();
    s.cash = 10_000;
    expect(() => makeOffer(s, 100_000, { cash: 100_000, loan: 0 })).toThrow("not enough cash");
    expect(s.deal!.rounds).toEqual([]);
  });

  test("offering the asking price closes at once: loan drawn, price paid, contracts billed from today, hooks run", () => {
    const s = reported();
    const seen: number[] = [];
    cleanups.push(onClose((st) => seen.push(st.day)));
    const ask = s.deal!.ask;
    const loan = Math.floor(ask * 0.5);
    const cash = s.cash;
    const contracts = s.finance.contracts.length;
    const round = makeOffer(s, ask, { cash: ask - loan, loan });
    expect(round).toMatchObject({ answer: "accept", counter: null, offer: ask });
    expect(s.deal).toMatchObject({ phase: "closed", price: ask, closedDay: 30 });
    expect(seen).toEqual([30]);
    expect(s.cash).toBe(cash - (ask - loan));
    expect(s.loans).toEqual([expect.objectContaining({ id: "L-1", principal: loan, balance: loan, start: 30, paidTo: 30, due: 30 + LOAN_MONTHS * MONTH_DAYS, repaid: null })]);
    const moved = s.finance.contracts.slice(contracts);
    expect(moved.map((c) => [c.party, c.counterparty, c.device, c.live, c.termMonths])).toEqual([
      ["customer", "Ferngate Hosting", "kcust-1", 30, 10],
      ["customer", "Millbrook Schools", "kcust-2", 30, 2],
      ["customer", "Harrow Clinic", null, 30, 20],
      ["supplier", "Northline Transit", "kup-1", 30, 12],
    ]);
    // The terms run from the data room's date, ending when it said.
    expect(moved.map((c) => [c.start, c.end])).toEqual([10, 2, 20, 7].map((m) => [30, 30 + m * MONTH_DAYS - 1]));
    expect(s.deal!.contracts).toEqual(moved.map((c) => c.id));
    // The purchase and the loan are capital: not in the P&L.
    expect(s.ledger.slice(-2)).toEqual([
      { day: 30, label: tx("ledger.loan.drawn", { id: "L-1" }), amount: loan, capital: true },
      { day: 30, label: tx("ledger.deal.purchase", { name: TARGET.name }), amount: -ask, capital: true },
    ]);
    expect(profitAndLoss(s).at(-1)!.costs).toBe(0);
    // The seller's acceptance, the finance lead's closing mail, the CTO's review of the report.
    expect(s.mail.slice(-3).map((m) => m.subject.key)).toEqual(["mail.deal.accept.subject", "mail.deal.closed.subject", "mail.deal.missed.subject"]);
    expect(s.mail.at(-1)!.body.params).toMatchObject({ body: { params: { n: 0 } } });
    expect(() => makeOffer(s, ask, { cash: ask, loan: 0 })).toThrow("closed");
  });

  test("the CTO's mail after closing lists the flaws the report missed", () => {
    const s = opened();
    submitReport(s, { findings: ["missing-roa"], notes: {} });
    makeOffer(s, s.deal!.ask, { cash: s.deal!.ask, loan: 0 });
    const text = english(s.mail.at(-1)!.body);
    expect(text).toContain("kr1.kestrel / Millbrook Schools");
    expect(text).toContain("Northline Transit");
    expect(text).toContain("$22,000");
    expect(text).not.toContain("198.18.12.0/24");
  });

  test("a lowball offer ends the talks; the seller writes again after the pause, a little dearer", () => {
    const s = reported();
    const floor = s.deal!.floor!;
    const offer = Math.floor(floor * 0.5);
    expect(makeOffer(s, offer, { cash: offer, loan: 0 }).answer).toBe("walk");
    expect(s.deal).toMatchObject({ phase: "walked", walks: 1, reopenDay: 30 + REOPEN_DAYS });
    expect(() => makeOffer(s, s.deal!.ask, { cash: s.deal!.ask, loan: 0 })).toThrow(`day ${30 + REOPEN_DAYS}`);
    s.day = 30 + REOPEN_DAYS - 1;
    dealMorning(s);
    expect(s.deal!.phase).toBe("walked");
    s.day += 1;
    const mails = s.mail.length;
    dealMorning(s);
    expect(s.deal).toMatchObject({ phase: "negotiating", rounds: [], reopenDay: null });
    expect(s.deal!.floor).toBeGreaterThan(floor);
    expect(s.mail.length).toBe(mails + 1);
    expect(s.mail.at(-1)!.action).toEqual({ kind: "deal" });
  });

  test("offers just under the floor get counters between offer and ask, and the last round walks", () => {
    const s = reported();
    const floor = s.deal!.floor!;
    const offer = Math.ceil(floor * 0.9);
    let ask = s.deal!.ask;
    for (let n = 1; n < MAX_ROUNDS; n++) {
      const r = makeOffer(s, offer, { cash: offer, loan: 0 });
      expect(r.answer).toBe("counter");
      expect(r.counter!).toBeGreaterThanOrEqual(floor);
      expect(r.counter!).toBeLessThanOrEqual(ask);
      expect(s.deal!.ask).toBe(r.counter!);
      ask = r.counter!;
    }
    expect(makeOffer(s, offer, { cash: offer, loan: 0 }).answer).toBe("walk");
  });

  test("an offer at the floor is always accepted by the last round, and answers are the same for the same seed", () => {
    const answers = (seed: number) => {
      const s = reported(seed);
      const floor = s.deal!.floor!;
      const out: string[] = [];
      for (let n = 0; n < MAX_ROUNDS && s.deal!.phase === "negotiating"; n++) out.push(makeOffer(s, floor, { cash: floor, loan: 0 }).answer);
      return out;
    };
    for (const seed of [1, 2, 3, 4, 5]) {
      const a = answers(seed);
      expect(a.at(-1)).toBe("accept");
      expect(answers(seed)).toEqual(a);
    }
  });

  test("accepting the seller's counter closes the deal", () => {
    const s = reported();
    const offer = Math.ceil(s.deal!.floor! * 0.9);
    const counter = makeOffer(s, offer, { cash: offer, loan: 0 }).counter!;
    expect(makeOffer(s, counter, { cash: counter, loan: 0 }).answer).toBe("accept");
    expect(s.deal!.price).toBe(counter);
  });
});

describe("bought contracts", () => {
  /** The deal opened on day 30, closed at the asking price on `day`. */
  const closedOn = (day: number): GameState => {
    const s = reported();
    s.day = day;
    makeOffer(s, s.deal!.ask, { cash: s.deal!.ask, loan: 0 });
    return s;
  };
  const bought = (s: GameState) => s.finance.contracts.filter((k) => s.deal!.contracts.includes(k.id));

  test("terms run from the data room's date; renewals that came up before the closing were the seller's", () => {
    const s = closedOn(30 + 40);
    const [k1, k2, k3, up] = bought(s);
    expect([k1, k3, up].map((k) => [k!.start, k!.end])).toEqual([10, 20, 7].map((m) => [30, 30 + m * MONTH_DAYS - 1]));
    // Two months from day 30: its renewal came up on day 55, before the closing on day 70.
    expect(k2!.end).toBe(30 + 2 * MONTH_DAYS - 1 + BOUGHT_RENEWAL_MONTHS * MONTH_DAYS);
    // The supplier renews for its own term when its renewal comes up after the closing.
    s.day = up!.end - RENEWAL_NOTICE;
    const end = up!.end;
    generatorMorning(s);
    expect(up!.end).toBe(end + TARGET.suppliers[0]!.quote.termMonths * MONTH_DAYS);
  });

  test("an ended supplier contract ceases its cross-connect, notice or not", () => {
    const s = closedOn(30);
    const up = bought(s).at(-1)!;
    s.dc.crossConnects.push({ id: "XC-KUP", dc: s.dc.datacenters[0]!.id, to: "kup-1", panelPort: null });
    s.day = up.end;
    expect(dealMorning(s)).toBe(false);
    s.day = up.end + 1;
    expect(noticeable(s)).toEqual([]);
    expect(dealMorning(s)).toBe(true);
    expect(s.dc.crossConnects.some((x) => x.id === "XC-KUP")).toBe(false);
    expect(s.mail.at(-1)!.subject).toEqual(tx("mail.deal.ceased.subject", { contract: up.id }));
  });

  test("the board's record counts the customers bought with the company", () => {
    const s = reported();
    const before = boardStats(s).customers;
    makeOffer(s, s.deal!.ask, { cash: s.deal!.ask, loan: 0 });
    expect(boardStats(s).customers).toBe(before + TARGET.customers.length);
  });
});

describe("loans", () => {
  /** A state on day 10 with a $100,000 loan. */
  function borrowed(): GameState {
    const s = newState(1);
    s.day = 10;
    takeLoan(s, 100_000);
    return s;
  }

  test("interest is paid on the first day of each month for the days owed; nothing in between", () => {
    const s = borrowed();
    const loan = s.loans[0]!;
    s.day = 20;
    const cash = s.cash;
    dealMorning(s);
    expect(s.cash).toBe(cash);
    s.day = monthStart(2);
    const due = Math.round((100_000 * 0.09 * (monthStart(2) - 10)) / YEAR_DAYS);
    expect(interestDue(loan, s.day)).toBe(due);
    dealMorning(s);
    expect(s.cash).toBe(cash - due);
    expect(loan).toMatchObject({ paidTo: monthStart(2), interestPaid: due });
    expect(s.ledger.at(-1)).toEqual({ day: monthStart(2), label: tx("ledger.loan.interest", { id: "L-1" }), amount: -due });
    // Interest is a cost in the P&L; the loan itself is not revenue.
    expect(profitAndLoss(s).at(-1)!.costs).toBe(due);
  });

  test("early repayment pays the interest owed and reduces the balance; a full repayment closes the loan", () => {
    const s = borrowed();
    s.day = 24;
    const cash = s.cash;
    repayLoan(s, "L-1", 40_000);
    const interest = Math.round((100_000 * 0.09 * 14) / YEAR_DAYS);
    expect(s.cash).toBe(cash - 40_000 - interest);
    expect(s.loans[0]).toMatchObject({ balance: 60_000, paidTo: 24, repaid: null });
    expect(() => repayLoan(s, "L-1", 70_000)).toThrow("at most the balance");
    expect(() => repayLoan(s, "L-9", 1)).toThrow("no loan L-9");
    repayLoan(s, "L-1", 60_000);
    expect(s.loans[0]).toMatchObject({ balance: 0, repaid: 24 });
    expect(() => repayLoan(s, "L-1", 1)).toThrow("repaid already");
    s.cash = 10;
    takeLoan(s, 1000);
    s.cash = 500;
    expect(() => repayLoan(s, "L-2", 1000)).toThrow("not enough cash");
  });

  test("the balance is repaid on its due day", () => {
    const s = borrowed();
    const loan = s.loans[0]!;
    s.day = loan.due;
    const cash = s.cash;
    const interest = interestDue(loan, s.day);
    dealMorning(s);
    expect(loan).toMatchObject({ balance: 0, repaid: loan.due });
    expect(s.cash).toBe(cash - 100_000 - interest);
  });

  test("the forecast counts the interest of each month", () => {
    const s = newState(1);
    s.finance.contracts = [];
    s.day = 29;
    const before = forecast(s).map((m) => m.costs);
    takeLoan(s, 100_000);
    const after = forecast(s).map((m) => m.costs);
    const month = Math.round((100_000 * 0.09 * MONTH_DAYS) / YEAR_DAYS);
    expect(after.map((c, i) => c - before[i]!)).toEqual([month, month, month]);
  });
});

describe("the board's capex limit", () => {
  test("a price above the limit needs an approved capex request for the acquisition, used once at closing", () => {
    const s = reported();
    s.board.meetings.push({ mood: "concerned" } as BoardMeeting);
    const ask = s.deal!.ask;
    expect(dealView(s)!.capexLimit).toBe(CAPEX_LIMITS.concerned);
    expect(() => makeOffer(s, ask, { cash: ask, loan: 0 })).toThrow(`an offer of $${ask.toLocaleString("en-US")} is above the board's capex limit of $15,000: ask the board to approve the price first`);
    expect(s.deal!.rounds).toEqual([]);
    // An approval for an equipment order does not cover the acquisition.
    const order = requestCapex(s, ask, "routers");
    s.day = order.answerDay;
    boardMorning(s);
    expect(() => makeOffer(s, ask, { cash: ask, loan: 0 })).toThrow("capex limit");
    // The bank's share of the price is not cash the company must hold.
    s.cash = ask - Math.floor(ask * LOAN_SHARE);
    const r = requestCapex(s, ask, "", "deal");
    // The game words the acquisition's reason, kept as text so it follows the language.
    expect(r.reason).toEqual(tx("deal.capex.reason", { name: TARGET.name }));
    s.day = r.answerDay;
    boardMorning(s);
    expect(s.board.requests.find((x) => x.id === r.id)!.state).toBe("approved");
    expect(dealView(s)!.approved).toBe(ask);
    const loan = Math.floor(ask * LOAN_SHARE);
    expect(makeOffer(s, ask, { cash: ask - loan, loan }).answer).toBe("accept");
    expect(s.board.requests.find((x) => x.id === r.id)!.used).toBe("deal");
    expect(s.board.requests.find((x) => x.id === order.id)!.used).toBeNull();
  });
});

describe("saves and the engine", () => {
  test("a deal and loans survive save and load; a damaged deal is refused; older saves start without", () => {
    const s = reported();
    makeOffer(s, s.deal!.ask, { cash: s.deal!.ask - 50_000, loan: 50_000 });
    const back = decodeState(encodeState(s));
    expect(back.deal).toEqual(s.deal);
    expect(back.loans).toEqual(s.loans);
    const bad = JSON.parse(encodeState(s));
    bad.deal.phase = "haggling";
    expect(() => decodeState(JSON.stringify(bad))).toThrow("the deal is malformed");
    const old = JSON.parse(encodeState(newState(1)));
    delete old.deal;
    delete old.loans;
    expect(decodeState(JSON.stringify(old))).toMatchObject({ deal: null, loans: [] });
  });

  test("the engine serves the form, the offer and the loans in Finance", () => {
    const g = createGame();
    g.load(encodeState(opened()));
    expect(g.dealView()!.phase).toBe("diligence");
    expect(g.submitReport({ findings: [...REAL], notes: {} }).score).toBe(100);
    const ask = g.dealView()!.ask;
    expect(g.makeOffer(ask, { cash: ask - 40_000, loan: 40_000 }).answer).toBe("accept");
    expect(g.financeView().loans).toEqual([expect.objectContaining({ id: "L-1", balance: 40_000 })]);
    expect(g.repayLoan("L-1", 40_000).repaid).toBe(30);
    expect(g.view().mail.at(-1)!.subject.key).toBe("mail.deal.missed.subject");
  });
});
