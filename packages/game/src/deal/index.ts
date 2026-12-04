/**
 * M7 Task 2: buying a company. Chapter 7 opens the deal with `startDeal`; the player files a due-diligence report
 * (graded against the target's real flaws; found flaws come off the price), then offers. The seller accepts, counters
 * or walks away (seeded, up to `MAX_ROUNDS` rounds; it talks again `REOPEN_DAYS` later). An accepted offer closes at
 * once: cash and a bank loan pay for it, the target's customer and supplier contracts become the player's (billed
 * from that day), and the hooks registered with `onClose` run.
 */
import { TextError, tx, type MessageKey, type Text } from "@bgp-tycoon/i18n";
import { approveCapex, capexLimit } from "../board/index.ts";
import { BOUGHT_RENEWAL_MONTHS, RENEWAL_NOTICE } from "../business/generator.ts";
import { MONTH_DAYS, streamRand } from "../calendar.ts";
import { byCast, byTeam, domainFor } from "../cast.ts";
import { contractOf, signContract, startBilling, type Contract } from "../finance/contracts.ts";
import { send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { LOAN_MONTHS, LOAN_RATE, LOAN_SHARE, loanMorning, takeLoan } from "./loan.ts";
import { FINDING_KINDS, type DealPhase, type DealState, type Financing, type FindingKind, type Loan, type ReportInput, type ReportResult, type Round, type Target } from "./types.ts";

export * from "./types.ts";
export { interestDue, interestIn, LOAN_MONTHS, LOAN_RATE, LOAN_SHARE, loanMorning, repayLoan, takeLoan, YEAR_DAYS } from "./loan.ts";

/** A fair price is this many months of the target's monthly margin (revenue less costs). */
export const VALUATION_MONTHS = 12;
/** Offers the seller answers in one approach; it walks away rather than counter the last one. */
export const MAX_ROUNDS = 3;
/** Days after walking away that the seller talks again. */
export const REOPEN_DAYS = 28;
/** The seller's opening ask is the valuation plus a premium in this range. */
export const ASK_PREMIUM = { min: 0.05, max: 0.15 } as const;
/** The seller's lowest price is the price the report justifies, less up to this share. */
export const FLEX = 0.06;
/** Each false finding raises the seller's lowest price by this share of the valuation: it will not pay for claims it can disprove. */
export const FALSE_POSITIVE_SHARE = 0.02;
/** Offers below this share of the seller's lowest price end the talks. */
export const WALK_SHARE = 0.85;
/** After walking away, the seller's lowest price rises by this share. */
export const REAPPROACH_SHARE = 0.03;
/** The seller's first answers in a band above its lowest price are counters with a seeded share of this (none on the last round). */
const GREED = 0.6;
/** The longest note per finding the report keeps. */
export const NOTE_MAX = 500;

const round1000 = (x: number): number => Math.round(x / 1000) * 1000;

export interface Valuation {
  /** Monthly revenue less costs. */
  margin: number;
  /** `VALUATION_MONTHS` of margin, to the nearest thousand dollars (never below zero). */
  base: number;
}

export function valuation(t: Target): Valuation {
  const margin = t.revenue - t.costs;
  return { margin, base: Math.max(0, round1000(margin * VALUATION_MONTHS)) };
}

/** A finding's label: `deal.finding.<kind>`, one key per kind. */
export const findingLabel = (kind: FindingKind): Text => tx(`deal.finding.${kind}` as MessageKey); // every kind has its key

// ---------------------------------------------------------------- close hooks

export type CloseHook = (s: GameState) => void;
const hooks = new Set<CloseHook>();

/** Runs `hook` whenever a deal closes (after the contracts moved and the mails went out); returns its removal. */
export function onClose(hook: CloseHook): () => void {
  hooks.add(hook);
  return () => void hooks.delete(hook);
}

// ---------------------------------------------------------------- deal

export function dealOf(s: GameState): DealState {
  if (!s.deal) throw new TextError(tx("error.deal.none"));
  return s.deal;
}

const seller = (s: GameState, d: DealState, body: Text) => byTeam({ name: d.target.name, domain: domainFor(d.target.name) }, "board", body);
const DEAL = { kind: "deal" } as const;

/**
 * Opens the deal for `target` (idempotent: a deal already open is returned): the seller's opening ask, and the
 * finance lead's mail with the report form.
 */
export function startDeal(s: GameState, target: Target): DealState {
  if (s.deal) return s.deal;
  const rng = { state: (s.seed ^ 0x5eeddea1) >>> 0 };
  const r = streamRand(rng);
  const { base, margin } = valuation(target);
  const ask = round1000(base * (1 + ASK_PREMIUM.min + r() * (ASK_PREMIUM.max - ASK_PREMIUM.min)));
  const d: DealState = { rng, target: structuredClone(target), phase: "diligence", started: s.day, report: null, ask, floor: null, rounds: [], walks: 0, reopenDay: null, price: null, closedDay: null, contracts: [] };
  s.deal = d;
  send(s, {
    thread: "deal",
    subject: tx("mail.deal.start.subject", { name: target.name }),
    action: DEAL,
    ...byCast(s, "finance", tx("mail.deal.start.body", { name: target.name, asn: target.asn, customers: target.customers.length, revenue: target.revenue, costs: target.costs, margin, months: VALUATION_MONTHS, base, ask })),
  });
  return d;
}

/** Grades a report against the target's real flaws: each kind is right when ticked exactly if the target has it. */
export function gradeReport(t: Target, input: ReportInput, day: number): ReportResult {
  const real = new Set(t.flaws.map((f) => f.kind));
  const ticked = new Set(input.findings);
  const correct = FINDING_KINDS.filter((k) => ticked.has(k) === real.has(k)).length;
  return {
    day,
    input,
    truePositives: input.findings.filter((k) => real.has(k)),
    falsePositives: input.findings.filter((k) => !real.has(k)),
    missed: FINDING_KINDS.filter((k) => real.has(k) && !ticked.has(k)),
    discount: t.flaws.filter((f) => ticked.has(f.kind)).reduce((n, f) => n + f.impact, 0),
    score: Math.round((100 * correct) / FINDING_KINDS.length),
  };
}

/**
 * Files the due-diligence report (the form's button): graded at once; the found flaws come off the price the seller
 * will take, false findings put it up. Offers can be made from now on.
 */
export function submitReport(s: GameState, input: ReportInput): ReportResult {
  const d = dealOf(s);
  if (d.phase !== "diligence") throw new TextError(tx("error.deal.reported"));
  const findings = FINDING_KINDS.filter((k) => input.findings.includes(k));
  const notes: ReportInput["notes"] = {};
  for (const k of findings) {
    const note = input.notes[k]?.trim().slice(0, NOTE_MAX);
    if (note) notes[k] = note;
  }
  const report = gradeReport(d.target, { findings, notes }, s.day);
  const { base } = valuation(d.target);
  const r = streamRand(d.rng);
  const floor = round1000((base - report.discount) * (1 - r() * FLEX) + report.falsePositives.length * FALSE_POSITIVE_SHARE * base);
  d.report = report;
  d.floor = Math.max(0, Math.min(d.ask, floor));
  d.phase = "negotiating";
  send(s, {
    thread: "deal",
    subject: tx("mail.deal.report.subject", { name: d.target.name }),
    action: DEAL,
    ...byCast(s, "finance", tx("mail.deal.report.body", { name: d.target.name, score: report.score, found: report.truePositives.length, wrong: report.falsePositives.length, discount: report.discount, base, fair: base - report.discount, ask: d.ask, rounds: MAX_ROUNDS })),
  });
  return structuredClone(report);
}

/** What is wrong with an offer of `price` paid as `financing` today, or null. */
function offerProblem(s: GameState, price: number, f: Financing): Text | null {
  const whole = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0;
  if (!whole(price) || price <= 0) return tx("error.deal.price");
  if (!whole(f.cash) || !whole(f.loan) || f.cash + f.loan !== price) return tx("error.deal.financing");
  if (f.loan > Math.floor(price * LOAN_SHARE)) return tx("error.deal.loanShare", { share: Math.round(LOAN_SHARE * 100), max: Math.floor(price * LOAN_SHARE) });
  if (f.cash > s.cash) return tx("error.deal.cash", { cash: Math.max(0, s.cash) });
  return null;
}

/** The seller's answer to an offer in round `n`: accept, counter (with its price) or walk away. */
function answerOf(d: DealState, price: number, n: number): { answer: Round["answer"]; counter: number | null } {
  const floor = d.floor!;
  if (price >= d.ask) return { answer: "accept", counter: null };
  if (price >= floor) {
    const greed = (streamRand(d.rng)() * GREED * (MAX_ROUNDS - n)) / (MAX_ROUNDS - 1);
    if (price >= floor + (d.ask - floor) * greed) return { answer: "accept", counter: null };
  } else if (price < floor * WALK_SHARE || n >= MAX_ROUNDS) return { answer: "walk", counter: null };
  return { answer: "counter", counter: Math.max(floor, Math.min(d.ask, round1000((price + d.ask) / 2))) };
}

/**
 * Sends an offer of `price` dollars, paid with `financing` (cash plus a bank loan of at most `LOAN_SHARE` of the
 * price). The seller answers at once by mail; an accepted offer closes the deal. Throws when the seller is not taking
 * offers or the offer cannot be paid, or when the price is above the board's capex limit without an approved capex
 * request for the acquisition.
 */
export function makeOffer(s: GameState, price: number, financing: Financing): Round {
  const d = dealOf(s);
  if (d.phase === "walked") throw new TextError(tx("error.deal.walked", { day: d.reopenDay! }));
  if (d.phase !== "negotiating") throw new TextError(tx(d.phase === "diligence" ? "error.deal.noReport" : "error.deal.closed"));
  const problem = offerProblem(s, price, financing);
  if (problem) throw new TextError(problem);
  const approval = approveCapex(s, price, "deal");
  const n = d.rounds.length + 1;
  const { answer, counter } = answerOf(d, price, n);
  const round: Round = { day: s.day, offer: price, financing: { cash: financing.cash, loan: financing.loan }, answer, counter };
  d.rounds.push(round);
  const name = d.target.name;
  if (answer === "counter") {
    d.ask = counter!;
    send(s, { thread: "deal", subject: tx("mail.deal.counter.subject", { name }), action: DEAL, ...seller(s, d, tx("mail.deal.counter.body", { name, offer: price, counter: counter!, round: n, rounds: MAX_ROUNDS })) });
  } else if (answer === "walk") {
    d.phase = "walked";
    d.walks += 1;
    d.reopenDay = s.day + REOPEN_DAYS;
    send(s, { thread: "deal", subject: tx("mail.deal.walk.subject", { name }), ...seller(s, d, tx("mail.deal.walk.body", { name, offer: price, day: d.reopenDay, last: n >= MAX_ROUNDS ? "yes" : "no" })) });
  } else {
    send(s, { thread: "deal", subject: tx("mail.deal.accept.subject", { name }), ...seller(s, d, tx("mail.deal.accept.body", { name, price })) });
    if (approval) approval.used = "deal";
    closeDeal(s, d, price, financing);
  }
  return structuredClone(round);
}

/**
 * A bought contract runs on from the data room's date: it ends when the data room said (`monthsLeft` from then).
 * Each renewal that came up before the closing day was the seller's, and added `renewal` months; the next one
 * comes up after closing, as any contract's does.
 */
function boughtTerm(s: GameState, d: DealState, k: Contract, monthsLeft: number, renewal: number): void {
  k.start = d.started;
  k.end = d.started + monthsLeft * MONTH_DAYS - 1;
  while (k.end - RENEWAL_NOTICE <= s.day) k.end += renewal * MONTH_DAYS;
}

/** Closing: the loan is drawn, the price paid, the contracts moved, the CTO tells what the report missed, the hooks run. */
function closeDeal(s: GameState, d: DealState, price: number, f: Financing): void {
  const t = d.target;
  const loan: Loan | null = f.loan > 0 ? takeLoan(s, f.loan) : null;
  s.cash -= price;
  s.ledger.push({ day: s.day, label: tx("ledger.deal.purchase", { name: t.name }), amount: -price, capital: true });
  for (const c of t.customers) {
    const k = signContract(s, { party: "customer", counterparty: c.name, device: c.device, quote: { portMbps: c.portMbps, commitMbps: c.commitMbps, commitRate: c.commitRate, burstRate: c.burstRate, termMonths: c.monthsLeft, deliveryDays: 0 } });
    boughtTerm(s, d, k, c.monthsLeft, BOUGHT_RENEWAL_MONTHS);
    startBilling(s, k.id);
    d.contracts.push(k.id);
  }
  for (const u of t.suppliers) {
    const k = signContract(s, { party: "supplier", counterparty: u.name, device: u.device, quote: { ...u.quote, deliveryDays: 0 } });
    boughtTerm(s, d, k, u.monthsLeft, u.quote.termMonths);
    startBilling(s, k.id);
    d.contracts.push(k.id);
  }
  d.phase = "closed";
  d.price = price;
  d.closedDay = s.day;
  send(s, {
    thread: "deal",
    subject: tx("mail.deal.closed.subject", { name: t.name }),
    ...byCast(s, "finance", tx("mail.deal.closed.body", { name: t.name, price, cash: f.cash, loan: f.loan, id: loan?.id ?? "", rate: Math.round(LOAN_RATE * 1000) / 10, months: LOAN_MONTHS, customers: t.customers.length, suppliers: t.suppliers.length, revenue: t.revenue })),
  });
  const ticked = new Set(d.report?.input.findings ?? []);
  const missed = t.flaws.filter((x) => !ticked.has(x.kind));
  send(s, {
    thread: "deal-review",
    subject: tx("mail.deal.missed.subject", { name: t.name }),
    ...byCast(s, "cto", tx("mail.deal.missed.body", { name: t.name, n: missed.length, lines: missed.map((x) => tx("mail.deal.missed.line", { what: findingLabel(x.kind), subject: x.subject, impact: x.impact })), cost: missed.reduce((n, x) => n + x.impact, 0) })),
  });
  for (const hook of hooks) hook(s);
}

// ---------------------------------------------------------------- bought supplier contracts

/** The bought supplier contracts the player may give notice on: the closing's, live, no notice yet, not ended. */
export function noticeable(s: GameState): string[] {
  const ids = new Set(s.deal?.contracts ?? []);
  return s.finance.contracts.filter((k) => ids.has(k.id) && k.party === "supplier" && k.notice === null && s.day <= k.end).map((k) => k.id);
}

const supplierOf = (k: Contract) => ({ name: k.counterparty, domain: domainFor(k.counterparty) });

/**
 * Gives notice on a supplier contract that came with the acquisition: it is not renewed, and on the day after its
 * last day the supplier ceases its cross-connect. The supplier confirms by mail. Throws for any other contract.
 */
export function giveNotice(s: GameState, id: string): Contract {
  const k = contractOf(s, id);
  if (!noticeable(s).includes(id)) throw new TextError(tx("error.deal.notice", { contract: id }));
  k.notice = s.day;
  send(s, { thread: `notice-${k.id}`, subject: tx("mail.deal.notice.subject", { contract: k.id }), ...byTeam(supplierOf(k), "billing", tx("mail.deal.notice.body", { contract: k.id, name: k.counterparty, end: k.end })) });
  return k;
}

/**
 * Ceases what a supplier delivered once a contract with notice, or any supplier contract bought with the company,
 * has ended: its cross-connects (those whose far end is the contract's device) leave DCIM. Returns whether any did,
 * so the caller settles the physical state.
 */
function ceaseEnded(s: GameState): boolean {
  const bought = new Set(s.deal?.contracts ?? []);
  let ceased = false;
  for (const k of s.finance.contracts) {
    if ((k.notice === null && !(k.party === "supplier" && bought.has(k.id))) || s.day <= k.end || k.device === null) continue;
    const gone = s.dc.crossConnects.filter((x) => x.to === k.device || x.to.startsWith(`${k.device}:`));
    if (gone.length === 0) continue;
    s.dc.crossConnects = s.dc.crossConnects.filter((x) => !gone.includes(x));
    ceased = true;
    send(s, { thread: `notice-${k.id}`, subject: tx("mail.deal.ceased.subject", { contract: k.id }), ...byTeam(supplierOf(k), "billing", tx("mail.deal.ceased.body", { contract: k.id, name: k.counterparty, xcs: gone.map((x) => x.id) })) });
  }
  return ceased;
}

/**
 * Morning: loan interest and repayments; a supplier given notice ceases its cross-connects after the last day; a
 * seller that walked away writes again once its pause is over. Returns whether the physical state changed.
 */
export function dealMorning(s: GameState): boolean {
  loanMorning(s);
  const ceased = ceaseEnded(s);
  const d = s.deal;
  if (!d || d.phase !== "walked" || s.day < d.reopenDay!) return ceased;
  d.phase = "negotiating";
  d.rounds = [];
  d.reopenDay = null;
  d.floor = Math.min(d.ask, round1000(d.floor! * (1 + REAPPROACH_SHARE)));
  send(s, { thread: "deal", subject: tx("mail.deal.reopen.subject", { name: d.target.name }), action: DEAL, ...seller(s, d, tx("mail.deal.reopen.body", { name: d.target.name, ask: d.ask, rounds: MAX_ROUNDS })) });
  return ceased;
}

// ---------------------------------------------------------------- view

export interface FindingOption {
  id: FindingKind;
  label: Text;
}

/** What the deal form shows; the seller's lowest price and the target's real flaws stay hidden until closing. */
export interface DealView {
  phase: DealPhase;
  name: string;
  asn: number;
  customers: number;
  revenue: number;
  costs: number;
  valuation: Valuation;
  months: number;
  findings: FindingOption[];
  report: ReportResult | null;
  /** The valuation less the report's discount, once filed. */
  fair: number | null;
  ask: number;
  rounds: Round[];
  maxRounds: number;
  reopenDay: number | null;
  walks: number;
  price: number | null;
  closedDay: number | null;
  /** The bank's terms. */
  loan: { rate: number; share: number; months: number };
  /** Cash today, for the financing split. */
  cash: number;
  /** The board's capex limit: a higher price needs an approved capex request for the acquisition; null: none. */
  capexLimit: number | null;
  /** The largest price an approved, unused capex request for the acquisition covers, or null. */
  approved: number | null;
}

export function dealView(s: GameState): DealView | null {
  const d = s.deal;
  if (!d) return null;
  const v = valuation(d.target);
  return structuredClone({
    phase: d.phase,
    name: d.target.name,
    asn: d.target.asn,
    customers: d.target.customers.length,
    revenue: d.target.revenue,
    costs: d.target.costs,
    valuation: v,
    months: VALUATION_MONTHS,
    findings: FINDING_KINDS.map((id) => ({ id, label: findingLabel(id) })),
    report: d.report,
    fair: d.report ? v.base - d.report.discount : null,
    ask: d.ask,
    rounds: d.rounds,
    maxRounds: MAX_ROUNDS,
    reopenDay: d.reopenDay,
    walks: d.walks,
    price: d.price,
    closedDay: d.closedDay,
    loan: { rate: LOAN_RATE, share: LOAN_SHARE, months: LOAN_MONTHS },
    cash: s.cash,
    capexLimit: capexLimit(s),
    approved: s.board.requests.filter((r) => r.purpose === "deal" && r.state === "approved" && r.used === null && r.expires !== null && s.day <= r.expires).reduce<number | null>((m, r) => Math.max(m ?? 0, r.amount), null),
  });
}

// ---------------------------------------------------------------- save check

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const numOrNull = (v: unknown) => v === null || isNum(v);
const isKind = (v: unknown): v is FindingKind => (FINDING_KINDS as readonly unknown[]).includes(v);
const kinds = (v: unknown) => Array.isArray(v) && v.every(isKind);
const PHASES: readonly unknown[] = ["diligence", "negotiating", "walked", "closed"];
const ANSWERS: readonly unknown[] = ["accept", "counter", "walk"];

function targetOk(t: unknown): boolean {
  if (!isObj(t) || !isStr(t.name) || !isNum(t.asn) || !isNum(t.revenue) || !isNum(t.costs)) return false;
  const customer = (c: unknown) => isObj(c) && isStr(c.id) && isStr(c.name) && isNum(c.asn) && isStr(c.prefix4) && isStr(c.prefix6) && (c.device === null || isStr(c.device)) && ["portMbps", "commitMbps", "commitRate", "burstRate", "monthsLeft"].every((k) => isNum(c[k]));
  const supplier = (u: unknown) => isObj(u) && isStr(u.name) && (u.device === null || isStr(u.device)) && isObj(u.quote) && isNum(u.monthsLeft);
  const flaw = (f: unknown) => isObj(f) && isStr(f.id) && isKind(f.kind) && isStr(f.subject) && isNum(f.impact);
  return Array.isArray(t.customers) && t.customers.every(customer) && Array.isArray(t.suppliers) && t.suppliers.every(supplier) && Array.isArray(t.flaws) && t.flaws.every(flaw);
}

function reportOk(r: unknown): boolean {
  if (r === null) return true;
  if (!isObj(r) || !isNum(r.day) || !isNum(r.discount) || !isNum(r.score) || !kinds(r.truePositives) || !kinds(r.falsePositives) || !kinds(r.missed)) return false;
  const i = r.input;
  return isObj(i) && kinds(i.findings) && isObj(i.notes) && Object.entries(i.notes).every(([k, n]) => isKind(k) && isStr(n));
}

const roundOk = (r: unknown) => isObj(r) && isNum(r.day) && isNum(r.offer) && isObj(r.financing) && isNum(r.financing.cash) && isNum(r.financing.loan) && ANSWERS.includes(r.answer) && numOrNull(r.counter);

/** What is wrong with a saved deal (or null), for the save codec. */
export function dealProblem(d: unknown): string | null {
  if (d === null) return null;
  if (!isObj(d) || !isObj(d.rng) || !isNum(d.rng.state) || !PHASES.includes(d.phase) || !isNum(d.started) || !isNum(d.ask) || !numOrNull(d.floor) || !isNum(d.walks)) return "the deal is malformed";
  if (!numOrNull(d.reopenDay) || !numOrNull(d.price) || !numOrNull(d.closedDay) || !Array.isArray(d.contracts) || !d.contracts.every(isStr)) return "the deal is malformed";
  if (!targetOk(d.target)) return "the acquisition target is malformed";
  if (!reportOk(d.report) || !Array.isArray(d.rounds) || !d.rounds.every(roundOk)) return "the deal's report or offers are malformed";
  if (d.phase !== "diligence" && (d.report === null || d.floor === null)) return "the deal is malformed";
  if (d.phase === "walked" && d.reopenDay === null) return "the deal is malformed";
  return null;
}

/** What is wrong with saved loans (or null), for the save codec. */
export function loansProblem(v: unknown): string | null {
  const ok = (l: unknown) => isObj(l) && isStr(l.id) && ["principal", "balance", "rate", "start", "paidTo", "due", "interestPaid"].every((k) => isNum(l[k])) && numOrNull(l.repaid);
  return Array.isArray(v) && v.every(ok) ? null : "a loan is malformed";
}
