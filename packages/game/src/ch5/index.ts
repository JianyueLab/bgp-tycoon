/** Chapter 5, the big incident (spec §12): a hijack and a full-table leak, RPKI and ROV, limits, tickets and a review. */
export { CH5_HINTS } from "./hints.ts";
export { reviewView, submitReview, REVIEW_POINTS, TIMELINE_ROWS, type ReviewOption, type ReviewView } from "./review.ts";
export { ch5Check, ch5Morning, ch5Trace, chapter5Due, PREVIOUS_CHAPTER_DONE, START_DELAY } from "./story.ts";
export { emptyCh5, type Ch5State, type Ch5Step, type Ch5Time, type ReviewGrade, type ReviewInput, type ReviewResult } from "./types.ts";

const STEPS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8]);
const DONE_KEYS = new Set(["confirm", "roa", "rov", "ticket", "limits"]);
const GRADES = new Set(["A", "B", "C", "D"]);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isDay = (v: unknown): boolean => typeof v === "number" && Number.isInteger(v) && v >= 0;
const dayOrNull = (v: unknown): boolean => v === null || isDay(v);
const strOrNull = (v: unknown): boolean => v === null || typeof v === "string";
const isTime = (v: unknown): boolean => isObj(v) && isDay(v.day) && typeof v.minute === "number" && Number.isInteger(v.minute) && v.minute >= 0 && v.minute < 1440;
const isActor = (v: unknown): boolean => v === null || (isObj(v) && typeof v.name === "string" && typeof v.asn === "number" && Number.isInteger(v.asn) && v.asn > 0);
const strings = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === "string");

function reviewOk(v: unknown): boolean {
  if (v === null) return true;
  if (!isObj(v) || !isDay(v.day) || typeof v.score !== "number" || typeof v.grade !== "string" || !GRADES.has(v.grade)) return false;
  const i = v.input, p = v.points, w = v.wrong;
  if (!isObj(i) || !strings(i.causes) || !strings(i.actions) || !strings(i.improvements) || typeof i.summary !== "string" || !isObj(i.timeline) || !Object.values(i.timeline).every(isTime)) return false;
  if (!isObj(p) || !["cause", "timeline", "actions", "improvements"].every((k) => typeof p[k] === "number")) return false;
  return isObj(w) && ["causes", "timeline", "actions", "improvements"].every((k) => strings(w[k]));
}

/** Why a saved chapter 5 state is malformed, or null. */
export function ch5Problem(x: unknown): string | null {
  if (!isObj(x)) return "the chapter 5 state is malformed";
  const v = x;
  if (typeof v.step !== "number" || !STEPS.has(v.step)) return "the chapter 5 step is malformed";
  if (!isObj(v.done) || !Object.entries(v.done).every(([k, d]) => DONE_KEYS.has(k) && isDay(d))) return "the chapter 5 steps done are malformed";
  if (typeof v.rfo !== "boolean" || !dayOrNull(v.start) || !dayOrNull(v.competed) || !dayOrNull(v.withdrawn) || !dayOrNull(v.shutUpstream)) return "the chapter 5 state is malformed";
  if (![v.upstream, v.other, v.victim, v.hijack, v.leak].every(strOrNull) || !isActor(v.hijacker) || !isActor(v.leaker)) return "the chapter 5 incident is malformed";
  const t = v.times;
  if (t !== null && !(isObj(t) && isTime(t.hijackStart) && isTime(t.leakStart) && (t.hijackEnd === null || isTime(t.hijackEnd)) && (t.leakEnd === null || isTime(t.leakEnd)))) return "the chapter 5 times are malformed";
  if (v.step > 0 && (typeof v.upstream !== "string" || typeof v.victim !== "string" || t === null)) return "the chapter 5 incident is malformed";
  if (!reviewOk(v.review)) return "the chapter 5 review is malformed";
  return null;
}
