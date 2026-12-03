/** Chapter 5, the big incident (spec §12): state stored in `GameState.ch5`. Plain JSON. */

/**
 * - 0 not started.
 * - 1 the incident is live: confirm the hijack.
 * - 2 ROAs for our and our customers' prefixes.
 * - 3 RPKI caches and ROV on every eBGP import.
 * - 4 tickets with the careless upstream, one per problem.
 * - 5 import limits on customer and peer sessions (skipped while the routers do not support them).
 * - 6 waiting for the upstream's fixes and its RFO, and for our own more-specifics to be withdrawn.
 * - 7 the post-incident review is due.
 * - 8 the review is in: graded, done.
 */
export type Ch5Step = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Who did it: a name and an AS. */
export interface Ch5Actor {
  name: string;
  asn: number;
}

/** An event of the incident on the game's clock: a day and the minute of that day (0–1439). */
export interface Ch5Time {
  day: number;
  minute: number;
}

/** What the review form asks; every option id is graded against what really happened. */
export interface ReviewInput {
  /** Cause option ids the player ticked. */
  causes: string[];
  /** Timeline rows by id (`hijackStart`, `leakStart`, `hijackEnd`, `leakEnd`). */
  timeline: Record<string, Ch5Time>;
  /** Action option ids the player says were done. */
  actions: string[];
  /** Improvement option ids the player proposes. */
  improvements: string[];
  /** Free text, kept with the review and not graded. */
  summary: string;
}

export type ReviewGrade = "A" | "B" | "C" | "D";

/** The graded review: points per part (out of `REVIEW_POINTS`), the grade and what was wrong, by option id. */
export interface ReviewResult {
  day: number;
  input: ReviewInput;
  points: { cause: number; timeline: number; actions: number; improvements: number };
  score: number;
  grade: ReviewGrade;
  /** Option ids graded wrong, per part (timeline: row ids). */
  wrong: { causes: string[]; timeline: string[]; actions: string[]; improvements: string[] };
}

export interface Ch5State {
  step: Ch5Step;
  /** Day the incident began. */
  start: number | null;
  /** The careless upstream (the hijack and the leak arrive through it) and the leaker's other provider. */
  upstream: string | null;
  other: string | null;
  /** The customer whose prefix is hijacked. */
  victim: string | null;
  hijacker: Ch5Actor | null;
  leaker: Ch5Actor | null;
  /** Fault ids of the hijack and the leak. */
  hijack: string | null;
  leak: string | null;
  /** When each began and ended, as the upstream's RFO states it; the ends are set when the upstream fixes them. */
  times: { hijackStart: Ch5Time; leakStart: Ch5Time; hijackEnd: Ch5Time | null; leakEnd: Ch5Time | null } | null;
  /** Day each step was done. */
  done: { confirm?: number; roa?: number; rov?: number; ticket?: number; limits?: number };
  /** The routers could not take import limits when step 5 came up: it was skipped. */
  limitsSkipped: boolean;
  /** Our own more-specifics of the victim's prefix: first seen at an upstream, and gone again afterwards. */
  competed: number | null;
  withdrawn: number | null;
  /** Day every session with the careless upstream was down while the incident ran (the player cut it off). */
  shutUpstream: number | null;
  /** The RFO mail went out. */
  rfo: boolean;
  review: ReviewResult | null;
}

export const emptyCh5 = (): Ch5State => ({
  step: 0,
  start: null,
  upstream: null,
  other: null,
  victim: null,
  hijacker: null,
  leaker: null,
  hijack: null,
  leak: null,
  times: null,
  done: {},
  limitsSkipped: false,
  competed: null,
  withdrawn: null,
  shutUpstream: null,
  rfo: false,
  review: null,
});
