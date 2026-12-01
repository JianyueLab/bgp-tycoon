import { BILLING_PERIOD, IX_PORT_FEE, POP_CAPEX, POP_RENT } from "../balance.ts";
import { idiv } from "../fixed.ts";
import type { Engine } from "./engine.ts";
import { addLog, type GameState, type MonthReport } from "./state.ts";

function popCount(state: GameState): number {
  return state.world.ases.find((a) => a.asn === state.world.playerAsn)?.cities.length ?? 0;
}

function dollars(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${idiv(Math.abs(cents), 100)}`;
}

/**
 * Monthly bill. Each non-removed player link is billed max(commit, average load);
 * customer links (player = provider) earn revenue, transit links (player = customer)
 * cost money. Resets loadSum and downDays, applies profit to cash, stores lastReport.
 */
export function bill(e: Engine): MonthReport {
  const s = e.state;
  const P = s.world.playerAsn;
  let revenue = 0;
  let transit = 0;
  for (const link of s.world.links) {
    const ls = s.links[link.id];
    if (!ls || link.rel !== "p2c" || (link.a !== P && link.b !== P)) continue;
    if (ls.status !== "removed") {
      const billed = Math.max(ls.commitMbps, idiv(ls.loadSum, BILLING_PERIOD));
      if (link.a === P) revenue += billed * ls.pricePerMbps;
      else transit += billed * ls.pricePerMbps;
    }
  }
  for (const ls of s.links) {
    ls.loadSum = 0;
    ls.downDays = 0;
  }
  const ixFees = s.ixMemberships.length * IX_PORT_FEE;
  const rent = popCount(s) * POP_RENT;
  const profit = revenue - transit - ixFees - rent;
  s.cash += profit;
  const report: MonthReport = { tick: s.tick, revenue, transit, ixFees, rent, profit };
  s.lastReport = report;
  addLog(s, {
    tick: s.tick,
    kind: "money",
    text: `Monthly bill: revenue ${dollars(revenue)}, transit ${dollars(transit)}, IX ${dollars(ixFees)}, rent ${dollars(rent)}, profit ${dollars(profit)}.`,
  });
  return report;
}

/** Decision 14: cash + 12 × max(0, last month's profit) + half the PoP capex. */
export function netWorth(state: GameState): number {
  const profit = state.lastReport?.profit ?? 0;
  return state.cash + 12 * Math.max(0, profit) + idiv(popCount(state) * POP_CAPEX, 2);
}

/**
 * Bill a player transit link that is being removed for the days elapsed this period, so cancelling
 * before the monthly bill cannot dodge it. Actions run before `bill` on a bill tick, so a link removed
 * on that tick pays the whole period. Call before marking the link removed.
 */
export function finalBill(state: GameState, linkId: number): void {
  const link = state.world.links[linkId];
  const ls = state.links[linkId];
  if (!link || !ls || link.rel !== "p2c" || link.b !== state.world.playerAsn || ls.pricePerMbps <= 0) return;
  const t = state.tick;
  const days = t > 0 && t % BILLING_PERIOD === 0 ? BILLING_PERIOD : t % BILLING_PERIOD;
  const billed = Math.max(ls.commitMbps, idiv(ls.loadSum, Math.max(1, days)));
  const cost = idiv(billed * ls.pricePerMbps * days, BILLING_PERIOD);
  ls.loadSum = 0;
  ls.downDays = 0;
  state.cash -= cost;
  addLog(state, { tick: t, kind: "money", text: `Final bill for link ${linkId}: ${dollars(cost)} for ${days} days.` });
}
