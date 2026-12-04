/** Board state stored in `GameState.board` (M7 Task 4). Plain JSON. */
import type { Text } from "@bgp-tycoon/i18n";
import type { Grade } from "../okr/types.ts";

/** How the board feels after a meeting; it sets the capex limit. */
export type Mood = "confident" | "neutral" | "concerned" | "hostile";
export const MOODS: readonly Mood[] = ["confident", "neutral", "concerned", "hostile"];

export type Rating = "good" | "fair" | "poor";
export const RATINGS: readonly Rating[] = ["good", "fair", "poor"];

/** What the board reviews, in the order the minutes list it. */
export type MetricId = "growth" | "margin" | "uptime" | "security" | "okr" | "reputation";
export const METRICS: readonly MetricId[] = ["growth", "margin", "uptime", "security", "okr", "reputation"];

/** The figures a meeting looks at and how the board rates each. */
export interface BoardReview {
  /** Billing months the money figures cover (the last twelve billed); null before the first month is billed. */
  months: { from: number; to: number } | null;
  /** Customer revenue over those months, and over the twelve before them. */
  revenue: number;
  prevRevenue: number;
  /** Whole percent; null without revenue the year before. */
  growthPct: number | null;
  /** Operating margin in whole percent (equipment purchases left out); null without revenue. */
  marginPct: number | null;
  /** Days the service figures cover: from the last meeting (or day 1) to yesterday. */
  from: number;
  to: number;
  /** Customer uptime over those days, in percent with two decimals; null without a live customer. */
  uptimePct: number | null;
  /** Service tickets that breached their SLA in those days. */
  breaches: number;
  /** Customer route leaks that got through in those days. */
  securityMarks: number;
  /** OKR grades of the quarters that ended in those days, and their average (A 3 … D 0), one decimal. */
  grades: Grade[];
  okrPoints: number | null;
  /** Reputation today, in whole percent. */
  reputationPct: number;
  ratings: Record<MetricId, Rating>;
  /** Good counts +1, poor −1. */
  score: number;
  mood: Mood;
}

export interface BoardMeeting extends BoardReview {
  day: number;
  /** The final review after chapter 7. */
  final: boolean;
  /** The board issued a formal warning (two in a row replace the CEO). */
  warning: boolean;
  /** Totals on the meeting day: the next meeting counts from them. */
  marks: { securityMarks: number; breaches: number };
}

export type EndingKind = "ipo" | "acquired" | "independent" | "replaced";
export const ENDINGS: readonly EndingKind[] = ["ipo", "acquired", "independent", "replaced"];

/** The player's record, shown on the ending screen. */
export interface EndingStats {
  day: number;
  cash: number;
  /** Customer revenue over the last twelve billed months, and the operating margin over them. */
  revenue: number;
  marginPct: number | null;
  /** Customer uptime over the whole game; SLA breaches and route leaks over the whole game. */
  uptimePct: number | null;
  breaches: number;
  securityMarks: number;
  /** Customers live today. */
  customers: number;
  reputationPct: number;
  /** Every OKR grade, oldest first. */
  grades: Grade[];
  meetings: number;
  /** The board's mood after its last meeting; null before the first. */
  mood: Mood | null;
}

export interface Ending {
  kind: EndingKind;
  day: number;
  /** The larger carrier that buys the company (`acquired`); null otherwise. */
  buyer: string | null;
  stats: EndingStats;
}

export type CapexRequestState = "pending" | "approved" | "denied";

/** What a capex request is for: an equipment order, or the chapter 7 acquisition (its price, cash and loan together). */
export const CAPEX_PURPOSES = ["order", "deal"] as const;
export type CapexPurpose = (typeof CAPEX_PURPOSES)[number];

/** A request for board approval of a purchase above the capex limit. */
export interface CapexRequest {
  /** `BR-<n>`. */
  id: string;
  day: number;
  purpose: CapexPurpose;
  /** Dollars: the largest order (or acquisition price) it approves. */
  amount: number;
  /** What it is for: the player's words for an order; the game's text for the acquisition (kept as key and params). */
  reason: string | Text;
  /** The day the board answers. */
  answerDay: number;
  state: CapexRequestState;
  /** Why the board said no: its mood, or the company cannot pay. */
  denied: "mood" | "cash" | null;
  /** Approved: the last day an order can use it. */
  expires: number | null;
  /** The order that used the approval, or `deal` for the acquisition. */
  used: string | null;
}

export interface BoardState {
  /** Oldest first. */
  meetings: BoardMeeting[];
  /** Day of the final review, once chapter 7 asked for it. */
  finalDay: number | null;
  ending: Ending | null;
  /** The player went on playing after the ending. */
  freePlay: boolean;
  /** Oldest first. */
  requests: CapexRequest[];
  /** Number of the next request id. */
  next: number;
}

export const emptyBoard = (): BoardState => ({ meetings: [], finalDay: null, ending: null, freePlay: false, requests: [], next: 1 });
