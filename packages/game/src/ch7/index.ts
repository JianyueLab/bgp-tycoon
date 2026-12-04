/** Chapter 7, the acquisition (spec §13): the CEO's proposal, the deal, and the migration checked on the network. */
export { CH7_HINTS } from "./hints.ts";
export { backboneJoined, customersDown, customersMoved, GRADE_OUTAGES, gradeOf, interconnected, prefixGaps, retired, type PrefixGap } from "./checks.ts";
export { ACQ_LH_PORT, LINK } from "./conf.ts";
export { ch7Check, ch7Morning, ch7Sla, chapter7Due, PREVIOUS_CHAPTER_DONE, START_DELAY } from "./story.ts";
export { CH7_DONE_KEYS, emptyCh7, type Ch7DoneKey, type Ch7Grade, type Ch7Outage, type Ch7State, type Ch7Step } from "./types.ts";
import { CH7_DONE_KEYS } from "./types.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isDay = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const dayOrNull = (v: unknown): boolean => v === null || isDay(v);

/** Why a saved chapter 7 state is malformed, or null. */
export function ch7Problem(x: unknown, s: Record<string, unknown>): string | null {
  if (!isObj(x) || !Number.isInteger(x.step) || (x.step as number) < 0 || (x.step as number) > 8) return "the chapter 7 step is malformed";
  if (!dayOrNull(x.start) || !dayOrNull(x.closed) || !dayOrNull(x.sampled) || !(x.grade === null || ["A", "B", "C", "D"].includes(x.grade as string))) return "the chapter 7 state is malformed";
  if (!isObj(x.done) || !Object.entries(x.done).every(([k, d]) => (CH7_DONE_KEYS as readonly string[]).includes(k) && isDay(d))) return "the chapter 7 steps done are malformed";
  if (!Array.isArray(x.outages) || !x.outages.every((o) => isObj(o) && isDay(o.day) && typeof o.customer === "string")) return "the chapter 7 outages are malformed";
  const step = x.step as number;
  if (step > 0 && (x.start === null || s.acq === null)) return "the chapter 7 state is malformed";
  if (step >= 3 && x.closed === null) return "the chapter 7 state is malformed";
  if ((step === 8) !== (x.grade !== null)) return "the chapter 7 state is malformed";
  return null;
}
