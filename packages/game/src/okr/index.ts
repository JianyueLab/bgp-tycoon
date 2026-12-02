/**
 * Quarterly OKRs (spec §9, M4 plan decision 1): a quarter is three billing months (84 days, so each starts on a
 * Monday). On a quarter's first morning the CTO grades the last one and sets three objectives drawn from the
 * applicable templates. The first quarter is onboarding: objectives start with quarter 2.
 */
import type { NetState } from "@bgp-tycoon/net";
import { MONTH_DAYS, streamRand } from "../calendar.ts";
import { adjustReputation } from "../business/tickets.ts";
import { cto, send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { progressText, snapshot, TEMPLATE_BY_ID, TEMPLATES } from "./templates.ts";
import type { Grade, GradedQuarter, OkrResult, OkrState } from "./types.ts";

export * from "./types.ts";
export { TEMPLATES, type OkrTemplate } from "./templates.ts";

export const QUARTER_DAYS = 3 * MONTH_DAYS;
export const OBJECTIVES = 3;
/** Quarter-end effects: capital injected or cash cut, and reputation. */
export const GRADE_EFFECTS: Readonly<Record<Grade, { cash: number; reputation: number }>> = {
  A: { cash: 20_000, reputation: 0.05 },
  B: { cash: 10_000, reputation: 0.02 },
  C: { cash: 0, reputation: 0 },
  D: { cash: -10_000, reputation: -0.05 },
};

export const quarterOf = (day: number): number => Math.floor((day - 1) / QUARTER_DAYS) + 1;
export const quarterStart = (q: number): number => (q - 1) * QUARTER_DAYS + 1;

export const emptyOkr = (seed: number): OkrState => ({ rng: { state: (seed ^ 0x4f4b5200) >>> 0 }, current: null, history: [] });

/** Grade by objectives done out of three. */
export const gradeOf = (done: number): Grade => (done >= OBJECTIVES ? "A" : done === 2 ? "B" : done === 1 ? "C" : "D");

/** The current quarter's objectives with live progress; null between quarters (onboarding). */
export function currentResults(s: GameState, net: NetState): OkrResult[] | null {
  const q = s.okr.current;
  if (!q) return null;
  return q.objectives.map((o) => ({ ...o, ...TEMPLATE_BY_ID.get(o.template)!.progress({ s, net }, q.snapshot, o.params, q) }));
}

/** Records a level-3 (reference config) hint in the current quarter. */
export function recordLevel3Hint(s: GameState): void {
  if (s.okr.current) s.okr.current.level3Hints += 1;
}

function grade(s: GameState, net: NetState): GradedQuarter {
  const q = s.okr.current!;
  const results = currentResults(s, net)!;
  const g = gradeOf(results.filter((r) => r.done).length);
  const fx = GRADE_EFFECTS[g];
  if (fx.cash !== 0) {
    s.cash += fx.cash;
    s.ledger.push(fx.cash > 0 ? { day: s.day, label: `Capital injection: Q${q.quarter} OKR grade ${g}`, amount: fx.cash, capital: true } : { day: s.day, label: `Budget cut: Q${q.quarter} OKR grade ${g}`, amount: fx.cash });
  }
  if (fx.reputation !== 0) adjustReputation(s, null, fx.reputation);
  const graded: GradedQuarter = { quarter: q.quarter, start: q.start, end: q.end, results, grade: g, level3Hints: q.level3Hints, cash: fx.cash, reputation: fx.reputation };
  s.okr.history.push(graded);
  const effect = fx.cash > 0 ? `The board is injecting $${fx.cash.toLocaleString("en-US")} of capital` : fx.cash < 0 ? `The board is cutting $${(-fx.cash).toLocaleString("en-US")} from our cash` : "No change to our budget";
  send(s, {
    thread: `okr-q${q.quarter}`,
    from: cto(s),
    subject: `Q${q.quarter} OKR grade: ${g}`,
    body: `Q${q.quarter} is over. How we did:

${results.map((r) => `  [${r.done ? "x" : " "}] ${r.title} (${progressText(r)})`).join("\n")}

Grade ${g}: ${results.filter((r) => r.done).length} of ${OBJECTIVES} done. ${effect}${fx.reputation === 0 ? "." : `, and our reputation ${fx.reputation > 0 ? "rises" : "falls"} by ${Math.round(Math.abs(fx.reputation) * 100)} points.`}

Dana`,
  });
  return graded;
}

/**
 * Starts quarter `quarter` with OBJECTIVES objectives. The pool always holds at least that many: dual-fed and cash-floor
 * always apply, and either the story is unfinished (story-progress) or open play has started (sign-customers,
 * resolve-tickets). The codec relies on it.
 */
function issue(s: GameState, quarter: number): void {
  const pool = TEMPLATES.filter((t) => t.applies(s));
  const rand = streamRand(s.okr.rng);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  const objectives = pool.slice(0, OBJECTIVES).map((t) => {
    const params = t.target(s);
    return { template: t.id, title: t.title(params), params };
  });
  const start = quarterStart(quarter);
  s.okr.current = { quarter, start, end: start + QUARTER_DAYS - 1, objectives, snapshot: snapshot(s), level3Hints: 0 };
  send(s, {
    thread: `okr-q${quarter}`,
    from: cto(s),
    subject: `Q${quarter} objectives`,
    body: `Our objectives for Q${quarter} (days ${start}–${start + QUARTER_DAYS - 1}):

${objectives.map((o, i) => `  ${i + 1}. ${o.title}`).join("\n")}

The board grades us on the first day of next quarter: all three done is an A (+$20,000 capital), two a B
(+$10,000), one a C, none a D (−$10,000). Progress is in the OKR app.

Dana`,
  });
}

/** Morning, after finance: on a quarter's first day, grades the last quarter and sets the new objectives. */
export function okrMorning(s: GameState, net: NetState): void {
  const quarter = quarterOf(s.day);
  if (s.finance.gameOver || quarter < 2 || quarterStart(quarter) !== s.day) return;
  if (s.okr.current) grade(s, net);
  issue(s, quarter);
}

/** An objective's result as the OKR app shows it: with `progress`, "value / goal" in its unit. */
export type OkrResultView = OkrResult & { progress: string };

/** What the OKR app shows. */
export interface OkrView {
  current: { quarter: number; start: number; end: number; results: OkrResultView[]; level3Hints: number } | null;
  /** Graded quarters, oldest first. */
  history: (Omit<GradedQuarter, "results"> & { results: OkrResultView[] })[];
  /** First day of the next quarter, when grading happens. */
  nextQuarterDay: number;
  /** Level-3 hints revealed in this game, the onboarding quarter included (M4 Task 5). */
  level3Total: number;
}

export function okrView(s: GameState, net: NetState): OkrView {
  const q = s.okr.current;
  const shown = (results: OkrResult[]): OkrResultView[] => results.map((r) => ({ ...structuredClone(r), progress: progressText(r) }));
  return {
    current: q && { quarter: q.quarter, start: q.start, end: q.end, results: shown(currentResults(s, net)!), level3Hints: q.level3Hints },
    history: s.okr.history.map((h) => ({ ...structuredClone(h), results: shown(h.results) })),
    nextQuarterDay: quarterStart(quarterOf(s.day) + 1),
    level3Total: s.guided.level3,
  };
}
