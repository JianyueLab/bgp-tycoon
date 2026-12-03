import type { Text } from "@bgp-tycoon/i18n";

/** OKR state stored in `GameState.okr` (M4 plan decision 1). Plain JSON. */

export type Grade = "A" | "B" | "C" | "D";

/** Counters taken on the first morning of a quarter; templates measure progress against them. */
export interface OkrSnapshot {
  day: number;
  cash: number;
  /** Customer contracts signed so far. */
  signed: number;
  /** Customer contracts delivered (live) so far. */
  live: number;
  /** Service tickets that breached their SLA so far. */
  breaches: number;
  securityMarks: number;
  securityTickets: number;
  /** Service tickets resolved within their SLA so far. */
  resolved: number;
  reputation: number;
  /** Player devices racked with one PSU on each feed. */
  dualFed: number;
  devices: number;
  /** Story steps reached so far (M1–M2 scenario plus M3 business story). */
  milestones: number;
  /** Customer outage days so far. */
  outageDays: number;
}

/** An objective as the CTO set it: a template with its scaled parameters. */
export interface OkrObjective {
  template: string;
  title: Text;
  params: Record<string, number>;
}

export interface OkrProgress {
  value: number;
  goal: number;
  done: boolean;
}

export type OkrResult = OkrObjective & OkrProgress;

/** The quarter in progress. */
export interface OkrQuarter {
  quarter: number;
  /** First and last day. */
  start: number;
  end: number;
  objectives: OkrObjective[];
  snapshot: OkrSnapshot;
  /** Level-3 hints (reference config) used this quarter; shown, never penalised. */
  level3Hints: number;
}

/** A finished quarter with its frozen results and what the grade did. */
export interface GradedQuarter {
  quarter: number;
  start: number;
  end: number;
  results: OkrResult[];
  grade: Grade;
  level3Hints: number;
  /** Dollars: capital injected (positive) or cash cut (negative). */
  cash: number;
  reputation: number;
}

export interface OkrState {
  /** Seeded `okr` stream: objective choice. */
  rng: { state: number };
  current: OkrQuarter | null;
  /** Oldest first. */
  history: GradedQuarter[];
}
