/**
 * A balance run (M7 Task 5): a new game played by one archetype from M1 to an ending, or for a fixed number of days,
 * and what it measured. M1 and M2 are played by script; open play by `Player`, chapters 4 to 7 by `Story`.
 */
import { uptimePct } from "../board/index.ts";
import type { Mood } from "../board/types.ts";
import { decodeState } from "../codec.ts";
import { m2Done } from "../playkit.ts";
import type { GameState } from "../state.ts";
import { ARCHETYPES, Player, type ArchetypeName } from "./player.ts";
import { Story } from "./story.ts";

/** Where each chapter starts and ends: its step state's first value above zero and its last value (M3: the business story). */
const CHAPTERS: readonly { step: (s: GameState) => number; last: number }[] = [
  { step: (s) => s.business.story, last: 5 },
  { step: (s) => s.ix.story, last: 7 },
  { step: (s) => s.ch5.step, last: 8 },
  { step: (s) => s.ch6.step, last: 8 },
  { step: (s) => s.ch7.step, last: 8 },
];

export type Outcome = "ipo" | "acquired" | "independent" | "replaced" | "bankrupt" | "none";

/** What a balance run measured. Dollars are rounded. */
export interface BalanceRun {
  archetype: ArchetypeName;
  seed: number;
  /** Cash at the end of each billing month (days 28, 56, …) up to the last day played. */
  monthly: number[];
  cash: number;
  minCash: number;
  /** The last day played. */
  day: number;
  gameOver: boolean;
  /** How the game ended: the board's ending, bankruptcy, or none within the days played. */
  outcome: Outcome;
  /** Day M2 (scripted) finished, then chapters 3 to 7: the day each started and finished (null: not reached). */
  m2: number;
  chapters: { start: number | null; end: number | null }[];
  /** Customer contracts signed, and customers live at the end. */
  signed: number;
  live: number;
  /** Customer invoices, and burst charges paid to the upstreams. */
  revenue: number;
  burst: number;
  /** Days with a link utilisation alert firing. */
  hotDays: number;
  /** Real faults the generator and the chapters put on the network, and service tickets that breached their SLA. */
  faults: number;
  breaches: number;
  /** Customer uptime over the game, percent. */
  uptimePct: number | null;
  grades: string[];
  reputation: number;
  /** The board's mood and score after each meeting, the final review last. */
  moods: Mood[];
  scores: number[];
  /** The acquisition: price paid and the bank loan taken. */
  price: number | null;
  loan: number;
  capexRequests: number;
  /** Errors the chapter references ran into. */
  errors: string[];
}

const MONTH = 28;

/** Plays from a new game until an ending (the board's, or bankruptcy) or `days` days. */
export function play(archetype: ArchetypeName, seed: number, days = 1000): BalanceRun {
  const g = m2Done(seed);
  const m2 = g.view().day;
  const a = ARCHETYPES[archetype];
  const p = new Player(g, a);
  const chapters = CHAPTERS.map(() => ({ start: null as number | null, end: null as number | null }));
  let hotDays = 0;
  /** One working day: the player's work, End day, side stories declined, the morning measured. */
  const day = () => {
    p.day();
    for (const st of g.sideStories()) if (st.state === "active") g.declineSideStory(st.id);
    if (g.monitorView().alerts.some((x) => x.rule === "link-utilisation" && x.state !== "resolved")) hotDays++;
    const s = p.today();
    CHAPTERS.forEach((c, i) => {
      const x = c.step(s);
      if (x > 0 && chapters[i]!.start === null) chapters[i]!.start = s.day;
      if (x >= c.last && chapters[i]!.end === null) chapters[i]!.end = s.day;
    });
  };
  const story = new Story(g, p, a, day);
  const running = () => g.view().day <= days && !g.view().gameOver && g.view().ending === null;
  while (running()) {
    if (a.story) story.act();
    if (running()) day();
  }
  const s = decodeState(g.save());
  const f = g.financeView();
  const balance = (d: number) => f.ledger.filter((e) => e.day <= d).reduce((t, e) => t + e.amount, 0);
  const monthly = Array.from({ length: Math.floor(Math.min(days, s.day) / MONTH) }, (_, i) => Math.round(balance((i + 1) * MONTH)));
  let total = 0;
  let minCash = Infinity;
  for (const e of f.ledger) {
    total += e.amount;
    minCash = Math.min(minCash, total);
  }
  const b = g.businessView();
  const stats = g.boardView();
  const ending = g.view().ending;
  return {
    archetype,
    seed,
    monthly,
    cash: Math.round(s.cash),
    minCash: Math.round(minCash),
    day: s.day,
    gameOver: s.finance.gameOver !== null,
    outcome: s.finance.gameOver ? "bankrupt" : (ending?.kind ?? "none"),
    m2,
    chapters,
    signed: f.contracts.filter((k) => k.party === "customer" && !s.deal?.contracts.includes(k.id)).length,
    live: b.customers.filter((c) => c.state === "live").length,
    revenue: Math.round(f.bills.filter((x) => x.party === "customer").reduce((t, x) => t + x.total, 0)),
    burst: Math.round(f.bills.filter((x) => x.party === "supplier").reduce((t, x) => t + x.lines.filter((l) => l.label.key === "bill.line.burst").reduce((u, l) => u + l.amount, 0), 0)),
    hotDays,
    faults: s.faults.faults.length,
    breaches: s.business.tickets.filter((t) => t.breached).length,
    uptimePct: uptimePct(s, 1, s.day - 1),
    grades: g.okrView().history.map((q) => q.grade),
    reputation: Math.round(b.reputation * 100) / 100,
    moods: [...stats.meetings].reverse().map((m) => m.mood),
    scores: [...stats.meetings].reverse().map((m) => m.score),
    price: s.deal?.price ?? null,
    loan: s.loans.reduce((t, l) => t + l.principal, 0),
    capexRequests: p.capexRequests,
    errors: story.errors,
  };
}
