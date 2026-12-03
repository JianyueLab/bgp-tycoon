/** Chapter 5, the big incident (spec §12): a hijack and a full-table leak, RPKI and ROV, limits, tickets and a review. */
export { CH5_HINTS } from "./hints.ts";
export { reviewView, submitReview, REVIEW_POINTS, TIMELINE_ROWS, type ReviewOption, type ReviewView } from "./review.ts";
export { ch5Check, ch5Morning, ch5Trace, chapter5Due, PREVIOUS_CHAPTER_DONE, START_DELAY } from "./story.ts";
export { emptyCh5, type Ch5State, type Ch5Step, type Ch5Time, type ReviewGrade, type ReviewInput, type ReviewResult } from "./types.ts";

const STEPS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8]);

/** Why a saved chapter 5 state is malformed, or null. */
export function ch5Problem(x: unknown): string | null {
  if (typeof x !== "object" || x === null) return "the chapter 5 state is malformed";
  const v = x as Record<string, unknown>;
  if (typeof v.step !== "number" || !STEPS.has(v.step)) return "the chapter 5 step is malformed";
  if (typeof v.done !== "object" || v.done === null || typeof v.limitsSkipped !== "boolean" || typeof v.rfo !== "boolean") return "the chapter 5 state is malformed";
  if (v.step > 0 && (typeof v.upstream !== "string" || typeof v.victim !== "string" || typeof v.times !== "object" || v.times === null)) return "the chapter 5 incident is malformed";
  return null;
}
