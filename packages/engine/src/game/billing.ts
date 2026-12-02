import { MONTH_DAYS } from "./balance.ts";
import type { DayPhase } from "./day.ts";
import { money } from "./infra.ts";
import { addLog, book, type GameState } from "./state.ts";

/**
 * Monthly bills (plan 5 decision 1) on day 30, 60, …: one ledger entry per asset (rack rent, router power, each
 * circuit by kind, each IX port, each transit contract) and one revenue entry per customer for what accrued since
 * the last bill day. Each asset pays a full month; one-off setup and purchase prices are booked by the actions.
 */
export function runBilling(s: GameState): void {
  const w = s.world;
  const before = s.cash;
  for (const r of s.racks) book(s, "rack", `Rack rent: ${w.datacenters[r.datacenter]!.name}`, -r.monthlyCents);
  for (const r of s.routers) book(s, "power", `Power: ${w.routers[r.router]!.hostname}`, -r.monthlyCents);
  for (const c of s.circuits) {
    const l = w.links[c.link]!;
    const label = `${c.kind} ${w.routers[l.a.router]!.hostname} – ${w.routers[l.b.router]!.hostname}`;
    book(s, c.kind, c.kind === "longhaul" ? `${label} (${Math.round(c.km)} km)` : label, -c.monthlyCents);
  }
  for (const p of s.ixPorts) book(s, "ix", `IX port: ${w.ixes[p.ix]!.name} ${p.speedMbps / 1000}G${p.metro ? " + metro hop" : ""}`, -p.monthlyCents);
  for (const t of s.contracts) book(s, "transit", `Transit: AS${t.provider} (${t.commitMbps} Mbps commit)`, -t.monthlyCents);
  for (const a of s.revenueAccrued) {
    const cents = Math.round(a.cents);
    if (cents > 0) book(s, "customer", `Customer AS${a.asn}`, cents);
  }
  s.revenueAccrued = [];
  const net = s.cash - before;
  addLog(s, { kind: "money", text: `Monthly bill: ${net >= 0 ? "+" : "-"}${money(Math.abs(net))} net.` });
}

/** Runs on bill days (`isBillDay`, inlined: `day.ts` imports this module, so a value import would be a cycle). */
export const billingPhase: DayPhase = {
  name: "billing",
  run(e) {
    if (e.state.day > 0 && e.state.day % MONTH_DAYS === 0) runBilling(e.state);
  },
};
