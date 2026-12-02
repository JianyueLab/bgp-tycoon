/** OKR templates (M4 plan decision 1): scaled to the company's current size, measured against the quarter's snapshot. */
import type { NetState } from "@bgp-tycoon/net";
import { monthOf } from "../calendar.ts";
import { profitAndLoss } from "../finance/index.ts";
import type { GameState } from "../state.ts";
import { isCabled, UPSTREAMS } from "../world.ts";
import type { OkrProgress, OkrQuarter, OkrResult, OkrSnapshot } from "./types.ts";

export type Params = Record<string, number>;

/** What progress is measured on: the state and its computed network. */
export interface OkrContext {
  s: GameState;
  net: NetState;
}

export interface OkrTemplate {
  id: string;
  title(p: Params): string;
  applies(s: GameState): boolean;
  target(s: GameState): Params;
  progress(ctx: OkrContext, snap: OkrSnapshot, p: Params, q: Pick<OkrQuarter, "start" | "end">): OkrProgress;
  /** What value and goal measure: dollars, percent, or (unset) a count. */
  unit?: "usd" | "pct";
}

/** The last story milestone: scenario step 10 (8 steps from 2) plus business story 5. */
export const MILESTONES = 13;

const customerContracts = (s: GameState) => s.finance.contracts.filter((c) => c.party === "customer");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const atLeast = (value: number, goal: number): OkrProgress => ({ value, goal, done: value >= goal });
const atMost = (value: number, goal: number): OkrProgress => ({ value, goal, done: value <= goal });
const openPlay = (s: GameState) => s.business.story >= 3;
const liveCount = (s: GameState) => customerContracts(s).filter((c) => c.live !== null).length;

export function dualFedCount(s: GameState): number {
  const player = new Set(s.world.devices.map((d) => d.id));
  return s.dc.devices.filter((d) => player.has(d.id) && d.rack !== null && d.psus.includes("A") && d.psus.includes("B")).length;
}

export function snapshot(s: GameState): OkrSnapshot {
  const contracts = customerContracts(s);
  const tickets = s.business.tickets;
  return {
    day: s.day,
    cash: s.cash,
    signed: contracts.length,
    live: contracts.filter((c) => c.live !== null).length,
    breaches: tickets.filter((t) => t.breached).length,
    securityMarks: s.business.securityMarks,
    securityTickets: tickets.filter((t) => t.type === "security").length,
    resolved: tickets.filter((t) => t.state === "resolved" && !t.breached).length,
    reputation: s.business.reputation,
    dualFed: dualFedCount(s),
    devices: s.world.devices.length,
    milestones: s.scenario.step - 2 + s.business.story,
    outageDays: contracts.reduce((t, c) => t + c.outageDays.length, 0),
  };
}

/** Upstreams whose link to the player carried traffic in the latest Monitor sample. */
function upstreamsCarrying(s: GameState): number {
  const sample = s.monitor.samples.at(-1);
  if (!sample) return 0;
  return UPSTREAMS.filter((u) =>
    Object.entries(sample.links).some(([key, l]) => key.split("|").some((end) => end.split(":")[0] === u.id) && l.ab + l.ba > 0),
  ).length;
}

/** Own allocations with both a ROA and a route object for exactly that prefix and the player's ASN. */
function covered(s: GameState): { covered: number; total: number } {
  const r = s.registry;
  const ok = r.allocations.filter(
    (a) => r.roas.some((x) => x.holder === "self" && x.prefix === a.prefix && x.asn === r.asn) && r.routes.some((x) => x.holder === "self" && x.prefix === a.prefix && x.origin === r.asn),
  );
  return { covered: ok.length, total: r.allocations.length };
}

/** Gross margin in whole percent over the quarter's billed months so far, equipment purchases left out (capex); null without revenue. */
export function marginPct(s: GameState, q: Pick<OkrQuarter, "start" | "end">): number | null {
  const months = profitAndLoss(s, { operating: true }).filter((m) => m.month >= monthOf(q.start) && m.month <= monthOf(q.end) && m.month < monthOf(s.day));
  const revenue = months.reduce((t, m) => t + m.revenue, 0);
  const costs = months.reduce((t, m) => t + m.costs, 0);
  return revenue > 0 ? Math.round(((revenue - costs) / revenue) * 100) : null;
}

const routeServers = (s: GameState) => new Set(s.world.ai.filter((d) => d.role === "routeserver").map((d) => d.id));

export const TEMPLATES: readonly OkrTemplate[] = [
  {
    id: "sign-customers",
    title: (p) => `Sign ${plural(p.n!, "new customer")}`,
    applies: openPlay,
    target: (s) => ({ n: Math.min(4, 1 + Math.floor(liveCount(s) / 3)) }),
    progress: ({ s }, snap, p) => atLeast(customerContracts(s).length - snap.signed, p.n!),
  },
  {
    id: "live-customers",
    title: (p) => `Bring ${plural(p.n!, "customer")} live`,
    applies: (s) => openPlay(s) || customerContracts(s).some((c) => c.live === null),
    target: (s) => ({ n: liveCount(s) >= 3 ? 2 : 1 }),
    progress: ({ s }, snap, p) => atLeast(liveCount(s) - snap.live, p.n!),
  },
  {
    id: "both-upstreams",
    title: () => "Both upstreams carry traffic",
    // A repair objective: once both carry traffic it would pass by itself (M4 Task 6 balance).
    applies: (s) => UPSTREAMS.every((u) => isCabled(s.world, u)) && upstreamsCarrying(s) < UPSTREAMS.length,
    target: () => ({ n: UPSTREAMS.length }),
    progress: ({ s }, _snap, p) => atLeast(upstreamsCarrying(s), p.n!),
  },
  {
    id: "sla-breaches",
    title: (p) => `At most ${plural(p.n!, "customer SLA breach", "customer SLA breaches")}`,
    applies: (s) => customerContracts(s).length > 0,
    target: () => ({ n: 1 }),
    progress: ({ s }, snap, p) => atMost(s.business.tickets.filter((t) => t.breached).length - snap.breaches, p.n!),
  },
  {
    id: "gross-margin",
    title: (p) => `Gross margin of at least ${p.pct}%`,
    applies: (s) => liveCount(s) > 0,
    target: (s) => ({ pct: liveCount(s) >= 5 ? 20 : 15 }),
    progress: ({ s }, _snap, p, q) => atLeast(marginPct(s, q) ?? 0, p.pct!),
    unit: "pct",
  },
  {
    id: "routing-hygiene",
    title: () => "Every prefix has a ROA and a route object",
    applies: (s) => {
      const c = covered(s);
      return c.covered < c.total;
    },
    target: () => ({}),
    progress: ({ s }) => {
      const c = covered(s);
      return atLeast(c.covered, c.total);
    },
  },
  {
    id: "no-security",
    title: () => "Zero security incidents",
    // With fewer than two customers it passes by itself (M4 Task 6 balance).
    applies: (s) => openPlay(s) && liveCount(s) >= 2,
    target: () => ({}),
    progress: ({ s }, snap) => atMost(s.business.securityMarks - snap.securityMarks + s.business.tickets.filter((t) => t.type === "security").length - snap.securityTickets, 0),
  },
  {
    id: "dual-fed",
    title: (p) => `Add ${p.n === 1 ? "a dual-fed device" : `${p.n} dual-fed devices`}`,
    applies: () => true,
    target: () => ({ n: 1 }),
    progress: ({ s }, snap, p) => atLeast(dualFedCount(s) - snap.dualFed, p.n!),
  },
  {
    id: "ix-peering",
    title: () => "At least one IX peering session up",
    applies: (s) => routeServers(s).size > 0,
    target: () => ({ n: 1 }),
    progress: ({ s, net }, _snap, p) => {
      const player = new Set(s.world.devices.map((d) => d.id));
      const rs = routeServers(s);
      return atLeast(net.sessions.filter((x) => player.has(x.dev) && x.state === "Established" && x.peerDev !== null && rs.has(x.peerDev)).length, p.n!);
    },
  },
  {
    id: "reputation",
    title: (p) => `Raise reputation to ${p.pct}%`,
    applies: (s) => openPlay(s) && s.business.reputation < 0.96,
    target: (s) => ({ pct: Math.min(100, Math.round(s.business.reputation * 100) + 5) }),
    progress: ({ s }, _snap, p) => atLeast(Math.round(s.business.reputation * 100), p.pct!),
    unit: "pct",
  },
  {
    id: "resolve-tickets",
    title: (p) => `Resolve ${plural(p.n!, "service ticket")} within SLA`,
    applies: openPlay,
    target: (s) => ({ n: liveCount(s) >= 4 ? 3 : 2 }),
    progress: ({ s }, snap, p) => atLeast(s.business.tickets.filter((t) => t.state === "resolved" && !t.breached).length - snap.resolved, p.n!),
  },
  {
    id: "cash-growth",
    title: (p) => `Grow cash by ${money(p.usd!)}`,
    applies: (s) => liveCount(s) > 0,
    target: (s) => ({ usd: 5000 * (1 + Math.floor(liveCount(s) / 3)) }),
    progress: ({ s }, snap, p) => atLeast(Math.round(s.cash - snap.cash), p.usd!),
    unit: "usd",
  },
  {
    id: "cash-floor",
    title: (p) => `End the quarter with at least ${money(p.usd!)} cash`,
    applies: () => true,
    // Not losing money: today's cash rounded down to $10,000 (half of it passed by itself; M4 Task 6 balance).
    target: (s) => ({ usd: Math.max(0, Math.floor(s.cash / 10_000) * 10_000) }),
    progress: ({ s }, _snap, p) => atLeast(Math.round(s.cash), p.usd!),
    unit: "usd",
  },
  {
    id: "more-routers",
    title: (p) => `Run ${p.n} routers`,
    applies: (s) => s.scenario.step === 10 && s.world.devices.length < 4,
    target: (s) => ({ n: s.world.devices.length + 1 }),
    progress: ({ s }, _snap, p) => atLeast(s.world.devices.length, p.n!),
  },
  {
    id: "no-outage",
    title: () => "No customer outage days",
    applies: (s) => liveCount(s) >= 2,
    target: () => ({}),
    progress: ({ s }, snap) => atMost(customerContracts(s).reduce((t, c) => t + c.outageDays.length, 0) - snap.outageDays, 0),
  },
  {
    id: "story-progress",
    title: (p) => `Complete ${plural(p.n!, "project milestone")}`,
    applies: (s) => s.scenario.step - 2 + s.business.story < MILESTONES,
    target: (s) => ({ n: Math.min(2, MILESTONES - (s.scenario.step - 2 + s.business.story)) }),
    progress: ({ s }, snap, p) => atLeast(s.scenario.step - 2 + s.business.story - snap.milestones, p.n!),
  },
];

export const TEMPLATE_BY_ID: ReadonlyMap<string, OkrTemplate> = new Map(TEMPLATES.map((t) => [t.id, t]));

/** "value / goal" in the objective's unit: `$66,227 / $60,000`, `12% / 20%`, `1 / 2`. */
export function progressText(r: Pick<OkrResult, "template" | "value" | "goal">): string {
  const unit = TEMPLATE_BY_ID.get(r.template)?.unit;
  const f = (n: number) => (unit === "usd" ? (n < 0 ? `-${money(-n)}` : money(n)) : unit === "pct" ? `${n}%` : `${n}`);
  return `${f(r.value)} / ${f(r.goal)}`;
}
