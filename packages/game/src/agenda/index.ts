/**
 * Calendar app (M5): the game calendar a month at a time, with events derived from the state (contract ends,
 * maintenance, bill days, quarter ends, deliveries, ticket and side-story deadlines) and the player's reminders,
 * the only part that is saved (`GameState.agenda`).
 */
import { TextError, tx, type Text } from "@bgp-tycoon/i18n";
import { isWorkingDay, MONTH_DAYS, monthEnd, monthOf, monthStart } from "../calendar.ts";
import { partyName } from "../faults/index.ts";
import { QUARTER_DAYS } from "../okr/index.ts";
import { BOARD_YEAR_DAYS, nextMeetingDay } from "../board/index.ts";
import type { GameState } from "../state.ts";

export interface Reminder {
  /** `R-<n>`. */
  id: string;
  day: number;
  note: string;
}

export interface AgendaState {
  reminders: Reminder[];
  /** Number of the next reminder id. */
  next: number;
}

export const newAgenda = (): AgendaState => ({ reminders: [], next: 1 });

/** The longest reminder note, in characters. */
export const NOTE_MAX = 120;

export type CalendarEventKind = "contractEnd" | "delivery" | "maintenance" | "bill" | "quarterEnd" | "ticket" | "sideStory" | "board";

export interface CalendarEvent {
  day: number;
  kind: CalendarEventKind;
  text: Text;
}

export interface CalendarDay {
  day: number;
  working: boolean;
}

/** What the Calendar app shows for one billing month. */
export interface CalendarView {
  today: number;
  month: number;
  /** Quarter the month belongs to. */
  quarter: number;
  /** The month's 28 days, Monday first. */
  days: CalendarDay[];
  /** Derived events of the month, by day. */
  events: CalendarEvent[];
  /** The player's reminders in the month, by day. */
  reminders: Reminder[];
}

const quarterOfMonth = (month: number): number => Math.ceil(month / (QUARTER_DAYS / MONTH_DAYS));

/** Bill day `day` (a month's first): bills issued that morning, or the contracts expected to bill the month before. */
function billCount(s: GameState, day: number): number {
  const month = monthOf(day) - 1;
  if (day <= s.day) return s.finance.bills.filter((b) => b.month === month).length;
  return s.finance.contracts.filter((c) => c.start <= monthEnd(month) && c.end >= monthStart(month)).length;
}

/** Events derived from the state on days `from`–`to`, by day (stable within a day). */
export function calendarEvents(s: GameState, from: number, to: number): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  const add = (day: number, kind: CalendarEventKind, text: Text) => {
    if (day >= from && day <= to) out.push({ day, kind, text });
  };
  for (let m = monthOf(from); monthStart(m) <= to; m++) {
    const first = monthStart(m);
    if (m > 1) {
      const n = billCount(s, first);
      if (n > 0) add(first, "bill", tx("calendar.event.bills", { month: m - 1, n }));
    }
    if (m % (QUARTER_DAYS / MONTH_DAYS) === 0) add(monthEnd(m), "quarterEnd", tx("calendar.event.quarterEnd", { quarter: quarterOfMonth(m), day: monthEnd(m) + 1 }));
  }
  for (const c of s.finance.contracts) {
    add(c.end, "contractEnd", tx("calendar.event.contractEnd", { contract: c.id, name: c.counterparty }));
    if (c.party === "customer" && c.live === null && c.deliveryDue < c.end) add(c.deliveryDue, "delivery", tx("calendar.event.deliveryDue", { contract: c.id, name: c.counterparty }));
  }
  for (const o of s.orders) if (!o.delivered) add(o.dueDay, "delivery", tx("calendar.event.order", { order: o.id, dc: s.dc.datacenters.find((d) => d.id === o.dc)?.name ?? o.dc }));
  for (const w of s.maintenance) add(w.day, "maintenance", tx("calendar.event.pdu", { feed: w.feed, rack: s.dc.racks.find((r) => r.id === w.rack)?.name ?? w.rack }));
  for (const w of s.business.supplierMaintenance) add(w.day, "maintenance", tx("calendar.event.upstream", { name: s.names.upstreams.find((u) => u.id === w.upstream)?.name ?? w.upstream }));
  for (const t of s.business.tickets) if (t.state !== "resolved") add(t.dueDay, "ticket", tx("calendar.event.sla", { ticket: t.id, subject: t.subject }));
  for (const t of s.tickets) if (!t.done) add(t.dueDay, "ticket", tx("calendar.event.remoteHands", { ticket: t.id }));
  for (const t of s.faults.supplierTickets) {
    if (t.state !== "open") continue;
    add(t.answerDay, "ticket", tx("calendar.event.supplierAnswer", { ticket: t.id, name: partyName(s, t.party) }));
  }
  for (const st of s.side.stories) if (st.state === "active") add(st.deadline, "sideStory", tx("calendar.event.sideStory", { story: st.id }));
  // M7 Task 4: meetings held, the ones to come (until the final review or an ending), and capex answers.
  const b = s.board;
  for (const m of b.meetings) add(m.day, "board", tx("calendar.event.board", { final: m.final ? "yes" : "no" }));
  if (!b.ending && b.finalDay !== null) add(b.finalDay, "board", tx("calendar.event.board", { final: "yes" }));
  if (!b.ending && b.finalDay === null) for (let d = nextMeetingDay(Math.max(s.day, from)); d <= to; d += BOARD_YEAR_DAYS) if (!b.meetings.some((m) => m.day === d)) add(d, "board", tx("calendar.event.board", { final: "no" }));
  for (const r of b.requests) if (r.state === "pending") add(r.answerDay, "board", tx("calendar.event.capex", { id: r.id }));
  return out.sort((a, b) => a.day - b.day);
}

/** Billing month `month` (default: today's) with its events and reminders. */
export function calendarView(s: GameState, month = monthOf(s.day)): CalendarView {
  if (!Number.isInteger(month) || month < 1) throw new TextError(tx("error.calendar.month", { month }));
  const from = monthStart(month);
  const to = monthEnd(month);
  return {
    today: s.day,
    month,
    quarter: quarterOfMonth(month),
    days: Array.from({ length: MONTH_DAYS }, (_, i) => ({ day: from + i, working: isWorkingDay(from + i) })),
    events: calendarEvents(s, from, to),
    reminders: s.agenda.reminders.filter((r) => r.day >= from && r.day <= to).map((r) => ({ ...r })),
  };
}

/** Adds a reminder for `day` (today or later). */
export function addReminder(s: GameState, day: number, note: string): Reminder {
  const text = note.trim().replace(/\s+/g, " ");
  if (!Number.isInteger(day) || day < s.day) throw new TextError(tx("error.calendar.past", { day: s.day }));
  if (text === "") throw new TextError(tx("error.calendar.empty"));
  if (text.length > NOTE_MAX) throw new TextError(tx("error.calendar.long", { max: NOTE_MAX }));
  const r: Reminder = { id: `R-${s.agenda.next++}`, day, note: text };
  s.agenda.reminders.push(r);
  s.agenda.reminders.sort((a, b) => a.day - b.day);
  return { ...r };
}

export function deleteReminder(s: GameState, id: string): void {
  const i = s.agenda.reminders.findIndex((r) => r.id === id);
  if (i < 0) throw new TextError(tx("error.calendar.none", { id }));
  s.agenda.reminders.splice(i, 1);
}

/** Reminders for today (the tray notice). */
export const remindersDue = (s: GameState): Reminder[] => s.agenda.reminders.filter((r) => r.day === s.day).map((r) => ({ ...r }));

/** Save check: reminders well formed, ids unique and below `next`. */
export function agendaProblem(a: unknown): string | null {
  const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isObj(a) || !Number.isInteger(a.next) || (a.next as number) < 1 || !Array.isArray(a.reminders)) return "the calendar is malformed";
  const ok = (r: unknown) => isObj(r) && typeof r.id === "string" && /^R-\d+$/.test(r.id) && Number(r.id.slice(2)) < (a.next as number) && Number.isInteger(r.day) && typeof r.note === "string" && r.note.length <= NOTE_MAX;
  if (!a.reminders.every(ok)) return "a reminder is malformed";
  const ids = (a.reminders as Reminder[]).map((r) => r.id);
  return new Set(ids).size === ids.length ? null : "a reminder repeats";
}
