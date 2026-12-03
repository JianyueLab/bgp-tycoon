/** Remote hands tickets (plan decision 5). Game wiring (mail, cash, RNG stream) lives in the engine. */
import type { Text } from "@bgp-tycoon/i18n";
import { applyAction, type DcAction } from "./actions.ts";
import { addWorkingDays } from "../calendar.ts";
import type { DcState, End } from "./types.ts";

export const REMOTE_HANDS_FEE_USD = 150;
export const REMOTE_HANDS_WRONG_CHANCE = 0.1;

export interface Ticket {
  id: string;
  action: DcAction;
  dueDay: number;
  done: boolean;
  /** What the technician will actually do when it differs from `action`; never shown to the player. */
  wrong: DcAction | null;
}

/** Same kind of thing, one position over: adjacent device or panel port. */
function adjacentEnd(dc: DcState, e: End, dir: 1 | -1): End | null {
  if (e.kind === "port") {
    const ports = dc.devices.find((d) => d.id === e.dev)?.ports ?? [];
    const near = ports[ports.findIndex((p) => p.name === e.port) + dir];
    return near && ports.some((p) => p.name === e.port) ? { ...e, port: near.name } : null;
  }
  if (e.kind === "panel") {
    const size = dc.panels.find((p) => p.id === e.panel)?.ports ?? 0;
    const port = e.port + dir;
    return port >= 1 && port <= size ? { ...e, port } : null;
  }
  return null;
}

/** The plausible mistake for an action, or null when there is none to make. */
export function mistakeFor(dc: DcState, a: DcAction, pick: number): DcAction | null {
  const dir: 1 | -1 = pick < 0.5 ? 1 : -1;
  const either = <T>(f: (d: 1 | -1) => T | null): T | null => f(dir) ?? f(dir === 1 ? -1 : 1);
  switch (a.kind) {
    case "cable": {
      const side = pick < 0.25 || pick >= 0.75 ? "a" : "b";
      const end = either((d) => adjacentEnd(dc, a[side], d));
      return end ? { ...a, [side]: end } : null;
    }
    case "insertOptic":
    case "removeOptic": {
      const end = either((d) => adjacentEnd(dc, { kind: "port", dev: a.dev, port: a.port }, d));
      return end?.kind === "port" ? { ...a, port: end.port } : null;
    }
    case "power":
      return a.feed === null ? null : { ...a, feed: a.feed === "A" ? "B" : "A" };
    case "crossConnect": {
      const end = either((d) => adjacentEnd(dc, { kind: "panel", ...a.panelPort }, d));
      return end?.kind === "panel" ? { ...a, panelPort: { panel: end.panel, port: end.port } } : null;
    }
    case "install":
      return { ...a, u: a.u + dir };
    case "uncable":
    case "uninstall":
    case "resetFeed":
      return null;
  }
}

/** Opens a ticket. Always draws three numbers from `rand` so outcomes stay aligned per seed. */
export function openTicket(dc: DcState, id: string, action: DcAction, day: number, rand: () => number): Ticket {
  const lead = rand() < 0.5 ? 1 : 2;
  const wrongRoll = rand();
  const pick = rand();
  const wrong = wrongRoll < REMOTE_HANDS_WRONG_CHANCE ? mistakeFor(dc, action, pick) : null;
  return { id, action, dueDay: addWorkingDays(day, lead), done: false, wrong };
}

export interface Completion {
  ticket: Ticket;
  /** Error when even the performed action could not be done (e.g. missing inventory). */
  error: Text | null;
}

/**
 * Completes tickets due by `day`, in order. A wrong action that cannot be done falls back to the
 * requested one; the completion mail always says done unless both fail.
 */
export function completeTickets(dc: DcState, tickets: readonly Ticket[], day: number): { dc: DcState; tickets: Ticket[]; completed: Completion[] } {
  let state = dc;
  const completed: Completion[] = [];
  const out = tickets.map((t) => {
    if (t.done || t.dueDay > day) return t;
    let wrong = t.wrong;
    let r = applyAction(state, wrong ?? t.action);
    if (!r.ok && wrong) {
      wrong = null;
      r = applyAction(state, t.action);
    }
    if (r.ok) state = r.dc;
    const done = { ...t, done: true, wrong };
    completed.push({ ticket: done, error: r.ok ? null : r.error });
    return done;
  });
  return { dc: state, tickets: out, completed };
}
