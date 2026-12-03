/**
 * Chapter 5's post-incident review: the desktop form (cause, timeline, actions, improvements) graded against what
 * really happened in the simulation, the CTO's and the finance lead's reactions, and the effect on reputation.
 */
import { TextError, tx, type MessageKey, type Params, type Text } from "@bgp-tycoon/i18n";
import { adjustReputation } from "../business/tickets.ts";
import { byCast } from "../cast.ts";
import { fromCto, send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { cast5, timeText, type IncidentCast } from "./story.ts";
import type { Ch5Time, ReviewGrade, ReviewInput, ReviewResult } from "./types.ts";

/** Points per part of the review; they add up to 100. */
export const REVIEW_POINTS = { cause: 30, timeline: 30, actions: 20, improvements: 20 } as const;
/** A timeline entry counts in full within this many minutes of the real time (on the right day), else half on the right day. */
export const TIME_SLACK = 30;
/** Points off per harmful improvement ticked. */
const HARMFUL = 5;
/** Reputation change per grade. */
export const REVIEW_REPUTATION: Record<ReviewGrade, number> = { A: 0.04, B: 0.02, C: 0, D: -0.03 };
/** The longest summary the review keeps. */
export const SUMMARY_MAX = 2000;

export const TIMELINE_ROWS = ["hijackStart", "leakStart", "hijackEnd", "leakEnd"] as const;
type Row = (typeof TIMELINE_ROWS)[number];

const CAUSES = ["leak", "customerMisannounce", "hijack", "otherLeak", "fibre", "rpkiBroke", "ddos"] as const;
const TRUE_CAUSES = new Set<string>(["hijack", "leak"]);
const ACTIONS = ["roa", "rov", "limits", "ticket", "shutUpstream", "compete", "withdraw"] as const;
const IMPROVEMENTS = ["keepRov", "rpkiOff", "roaOnProvision", "keepMoreSpecifics", "limitsEverywhere", "maxLength32", "alerting", "upstreamFilters"] as const;
const HARMFUL_IMPROVEMENTS = new Set<string>(["rpkiOff", "keepMoreSpecifics", "maxLength32"]);

export interface ReviewOption {
  id: string;
  label: Text;
}

/** What the review form shows. */
export interface ReviewView {
  /** The review is due (the CTO asked for it) and not yet sent. */
  open: boolean;
  /** Days the timeline pickers offer, first to last. */
  days: { first: number; last: number };
  rows: ReviewOption[];
  causes: ReviewOption[];
  actions: ReviewOption[];
  improvements: ReviewOption[];
  /** The graded review once sent. */
  result: ReviewResult | null;
}

const labelParams = (p: IncidentCast) => ({ hijacker: p.hijacker.name, hijackerAsn: p.hijacker.asn, leaker: p.leaker.name, leakerAsn: p.leaker.asn, upstream: p.u.short, other: p.v.short, name: p.c.name, prefix: p.c.prefix4 });

/** An option's label: `ch5.review.<part>.<id>`, one key per id of the option lists above. */
function optionLabel(part: "row" | "cause" | "action" | "improvement", id: string, params: Params): Text {
  const key = `ch5.review.${part}.${id}` as MessageKey; // ids come only from the option lists, each with its key
  return tx(key, params);
}

/** Action ids the form offers: limits only when that step was not skipped. */
const actionIds = (s: GameState): string[] => ACTIONS.filter((a) => a !== "limits" || !s.ch5.limitsSkipped);

/** What really happened, per action id. */
function actionDone(s: GameState, id: string): boolean {
  const x = s.ch5;
  switch (id) {
    case "roa":
    case "rov":
    case "ticket":
    case "limits":
      return x.done[id] !== undefined;
    case "shutUpstream":
      return x.shutUpstream !== null;
    case "compete":
      return x.competed !== null;
    case "withdraw":
      return x.competed !== null && x.withdrawn !== null;
    default:
      return false;
  }
}

export function reviewView(s: GameState): ReviewView {
  const p = cast5(s);
  const x = s.ch5;
  const params = p ? labelParams(p) : {};
  const opt = (part: "row" | "cause" | "action" | "improvement") => (id: string) => ({ id, label: optionLabel(part, id, params) });
  return structuredClone({
    open: x.step === 7,
    days: { first: (x.start ?? s.day) - 1, last: s.day },
    rows: TIMELINE_ROWS.map(opt("row")),
    causes: CAUSES.map(opt("cause")),
    actions: actionIds(s).map(opt("action")),
    improvements: IMPROVEMENTS.map(opt("improvement")),
    result: x.review,
  });
}

const minuteOk = (t: unknown): t is Ch5Time =>
  typeof t === "object" && t !== null && "day" in t && "minute" in t && Number.isInteger(t.day) && Number.isInteger(t.minute) && (t.minute as number) >= 0 && (t.minute as number) < 1440;

/** Fraction of `ids` classified right: ticked when true, unticked when false. */
const classified = (ids: readonly string[], ticked: Set<string>, truth: (id: string) => boolean): { right: number; wrong: string[] } => {
  const wrong = ids.filter((id) => ticked.has(id) !== truth(id));
  return { right: (ids.length - wrong.length) / ids.length, wrong };
};

function gradeOf(score: number): ReviewGrade {
  return score >= 85 ? "A" : score >= 70 ? "B" : score >= 50 ? "C" : "D";
}

/** Grades a review against the incident as it happened. */
export function gradeReview(s: GameState, input: ReviewInput): ReviewResult {
  const times = s.ch5.times!;
  const causes = classified(CAUSES, new Set(input.causes), (id) => TRUE_CAUSES.has(id));
  const actions = classified(actionIds(s), new Set(input.actions), (id) => actionDone(s, id));
  let timeline = 0;
  const wrongRows: string[] = [];
  for (const row of TIMELINE_ROWS) {
    const truth = times[row as Row]!;
    const given = input.timeline[row];
    const sameDay = given?.day === truth.day;
    const close = sameDay && Math.abs(given.minute - truth.minute) <= TIME_SLACK;
    timeline += close ? 1 : sameDay ? 0.5 : 0;
    if (!close) wrongRows.push(row);
  }
  const ticked = new Set(input.improvements);
  const good = IMPROVEMENTS.filter((i) => !HARMFUL_IMPROVEMENTS.has(i));
  const harmful = [...ticked].filter((i) => HARMFUL_IMPROVEMENTS.has(i));
  const improvements = Math.max(0, (good.filter((i) => ticked.has(i)).length / good.length) * REVIEW_POINTS.improvements - harmful.length * HARMFUL);
  const points = {
    cause: Math.round(causes.right * REVIEW_POINTS.cause),
    timeline: Math.round((timeline / TIMELINE_ROWS.length) * REVIEW_POINTS.timeline),
    actions: Math.round(actions.right * REVIEW_POINTS.actions),
    improvements: Math.round(improvements),
  };
  const score = points.cause + points.timeline + points.actions + points.improvements;
  return {
    day: s.day,
    input,
    points,
    score,
    grade: gradeOf(score),
    wrong: { causes: causes.wrong, timeline: wrongRows, actions: actions.wrong, improvements: [...good.filter((i) => !ticked.has(i)), ...harmful] },
  };
}

/** SLA credits the incident cost: credits on customer contracts from the day it began to the day it ended. */
function incidentCredits(s: GameState): number {
  const t = s.ch5.times!;
  const end = Math.max(t.hijackEnd?.day ?? s.day, t.leakEnd?.day ?? s.day);
  return s.finance.contracts.filter((c) => c.party === "customer").reduce((sum, c) => sum + c.credits.filter((k) => k.day >= t.hijackStart.day && k.day <= end).reduce((n, k) => n + k.amount, 0), 0);
}

/** The CTO's notes on what the review got wrong, one line each. */
function corrections(s: GameState, r: ReviewResult, p: IncidentCast): Text[] {
  const params = labelParams(p);
  const t = s.ch5.times!;
  return [
    ...r.wrong.causes.map((id) => tx(TRUE_CAUSES.has(id) ? "mail.ch5.graded.missedCause" : "mail.ch5.graded.wrongCause", { what: optionLabel("cause", id, params) })),
    ...r.wrong.timeline.map((id) => tx("mail.ch5.graded.time", { what: optionLabel("row", id, params), when: timeText(t[id as Row]!) })),
    ...r.wrong.actions.map((id) => tx(actionDone(s, id) ? "mail.ch5.graded.missedAction" : "mail.ch5.graded.claimedAction", { what: optionLabel("action", id, params) })),
    ...r.wrong.improvements.map((id) => tx(HARMFUL_IMPROVEMENTS.has(id) ? "mail.ch5.graded.harmful" : "mail.ch5.graded.missedImprovement", { what: optionLabel("improvement", id, params) })),
  ];
}

/**
 * Sends the review (the form's button): graded at once; the CTO and the finance lead answer, reputation moves with
 * the grade, and the chapter closes. Throws when no review is due or the form is incomplete.
 */
export function submitReview(s: GameState, input: ReviewInput): ReviewResult {
  const p = cast5(s);
  if (s.ch5.step !== 7 || !p) throw new TextError(tx("error.ch5.reviewNotDue"));
  if (input.causes.length === 0) throw new TextError(tx("error.ch5.reviewNoCause"));
  if (TIMELINE_ROWS.some((row) => !minuteOk(input.timeline[row]))) throw new TextError(tx("error.ch5.reviewTimeline"));
  const clean: ReviewInput = {
    causes: input.causes.filter((c) => (CAUSES as readonly string[]).includes(c)),
    timeline: Object.fromEntries(TIMELINE_ROWS.map((row) => [row, { day: input.timeline[row]!.day, minute: input.timeline[row]!.minute }])),
    actions: input.actions.filter((a) => actionIds(s).includes(a)),
    improvements: input.improvements.filter((i) => (IMPROVEMENTS as readonly string[]).includes(i)),
    summary: input.summary.trim().slice(0, SUMMARY_MAX),
  };
  const r = gradeReview(s, clean);
  s.ch5.review = r;
  s.ch5.step = 8;
  const delta = REVIEW_REPUTATION[r.grade];
  if (delta !== 0) adjustReputation(s, p.c, delta);
  const fixes = corrections(s, r, p);
  send(s, {
    thread: "incident",
    subject: tx("mail.ch5.graded.subject", { grade: r.grade }),
    ...fromCto(s, tx("mail.ch5.graded.body", { grade: r.grade, score: r.score, cause: r.points.cause, timeline: r.points.timeline, actions: r.points.actions, improvements: r.points.improvements, fixes, n: fixes.length, name: p.c.name })),
  });
  const credits = incidentCredits(s);
  send(s, {
    thread: "incident-finance",
    subject: tx("mail.ch5.finance.subject", { name: p.c.name }),
    ...byCast(s, "finance", tx("mail.ch5.finance.body", { grade: r.grade, credits, name: p.c.name, reputation: Math.round(delta * 100) })),
  });
  return structuredClone(r);
}
