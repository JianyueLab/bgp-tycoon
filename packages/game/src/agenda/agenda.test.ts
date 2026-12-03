/** Calendar app (M5): derived events of a month, reminders saved with the game, the tray's due list and Skip days. */
import { describe, expect, test } from "bun:test";
import { english, TextError } from "@bgp-tycoon/i18n";
import { edit } from "../business/testkit.ts";
import { createGame, type GameEngine } from "../engine.ts";
import { NOTE_MAX } from "./index.ts";

function game(): GameEngine {
  const g = createGame();
  g.newGame(7);
  return g;
}

const lines = (g: GameEngine, month?: number) => g.calendarView(month).events.map((e) => `${e.day} ${e.kind} ${english(e.text)}`);

describe("month view", () => {
  test("a billing month is four Monday-first weeks with weekends off; quarters are three months", () => {
    const g = game();
    const v = g.calendarView();
    expect(v).toMatchObject({ today: 1, month: 1, quarter: 1 });
    expect(v.days.map((d) => d.day)).toEqual(Array.from({ length: 28 }, (_, i) => i + 1));
    expect(v.days.filter((d) => !d.working).map((d) => d.day)).toEqual([6, 7, 13, 14, 20, 21, 27, 28]);
    expect(g.calendarView(3).quarter).toBe(1);
    expect(g.calendarView(4)).toMatchObject({ month: 4, quarter: 2 });
    expect(g.calendarView(4).days[0]!.day).toBe(85);
    expect(() => g.calendarView(0)).toThrow(TextError);
  });

  test("bill days and quarter ends: the first transit bill is due on day 29, Q1 ends on day 84", () => {
    const g = game();
    expect(lines(g, 2)).toContain("29 bill 1 invoice or bill for month 1");
    expect(lines(g, 3)).toContain("84 quarterEnd Q1 ends; the CTO grades it and sets objectives on day 85");
    expect(lines(g, 1).some((l) => l.includes(" bill "))).toBe(false);
  });

  test("events derived from the state land on their day; finished work drops out", () => {
    const g = game();
    const { up, rack, contract } = edit(g, (s) => {
      const c = s.finance.contracts[0]!;
      c.end = 20;
      s.maintenance.push({ rack: s.dc.racks[0]!.id, feed: "A", day: 9 });
      s.business.supplierMaintenance.push({ upstream: s.names.upstreams[0]!.id, day: 10 });
      s.orders.push({ id: "ORD-1", dc: s.dc.datacenters[0]!.id, lines: [], total: 0, dueDay: 4, delivered: false }, { id: "ORD-2", dc: s.dc.datacenters[0]!.id, lines: [], total: 0, dueDay: 5, delivered: true });
      s.tickets.push({ id: "RH-1", action: { kind: "unrack", dev: "x" } as never, dueDay: 3, done: false, wrong: null });
      s.side.stories.push({ id: "intern-change", state: "active", day: 1, deadline: 12, endDay: null, step: 0, customer: null, fault: null, device: s.world.devices[0]!.id, prefix: null, choice: null });
      return { up: s.names.upstreams[0]!.name, rack: s.dc.racks[0]!.name, contract: c };
    });
    expect(lines(g)).toEqual([
      "3 ticket Remote hands RH-1 due",
      expect.stringMatching(/^4 delivery Order ORD-1 arrives at /),
      `9 maintenance PDU feed A maintenance in rack ${rack}`,
      `10 maintenance ${up} maintenance: their port is down`,
      "12 sideStory Side story deadline: the intern's change",
      `20 contractEnd Contract ${contract.id} with ${contract.counterparty} ends`,
    ]);
    edit(g, (s) => {
      s.tickets[0]!.done = true;
      s.side.stories[0]!.state = "done";
      s.side.stories[0]!.endDay = 2;
    });
    expect(lines(g).some((l) => l.includes("RH-1") || l.includes("Side story"))).toBe(false);
  });
});

describe("reminders", () => {
  test("saved with the game, listed in their month, due today in the view, deleted on request", () => {
    const g = game();
    const r = g.addReminder(3, "  call   the DC  ");
    expect(r).toEqual({ id: "R-1", day: 3, note: "call the DC" });
    g.addReminder(1, "today");
    expect(g.view().remindersDue).toEqual([{ id: "R-2", day: 1, note: "today" }]);
    expect(g.calendarView().reminders.map((x) => x.id)).toEqual(["R-2", "R-1"]);
    expect(g.calendarView(2).reminders).toEqual([]);
    const h = createGame();
    h.load(g.save());
    expect(h.calendarView().reminders).toEqual(g.calendarView().reminders);
    h.deleteReminder("R-2");
    expect(h.view().remindersDue).toEqual([]);
    expect(() => h.deleteReminder("R-2")).toThrow("no reminder R-2");
    // Ids are never reused.
    expect(h.addReminder(5, "x").id).toBe("R-3");
  });

  test("refused: past day, empty or long note", () => {
    const g = game();
    g.endDay();
    expect(() => g.addReminder(1, "late")).toThrow("reminders can only be set for day 2 or later");
    expect(() => g.addReminder(2, "   ")).toThrow("a reminder needs a note");
    expect(() => g.addReminder(2, "x".repeat(NOTE_MAX + 1))).toThrow(`at most ${NOTE_MAX} characters`);
    expect(g.addReminder(2, "x".repeat(NOTE_MAX)).note.length).toBe(NOTE_MAX);
  });

  test("Skip days stops on the morning of a reminder", () => {
    const g = game();
    g.skipDays(30);
    const from = g.view().day;
    // Where a skip without the reminder stops.
    const twin = createGame();
    twin.load(g.save());
    const stop = twin.skipDays(30).day;
    expect(stop).toBeGreaterThan(from + 1);
    g.addReminder(stop - 1, "check the bill");
    const v = g.skipDays(30);
    expect(v.day).toBe(stop - 1);
    expect(v.remindersDue.map((x) => x.note)).toEqual(["check the bill"]);
  });

  test("a damaged calendar in a save is refused", () => {
    const g = game();
    g.addReminder(2, "x");
    const bad = (f: (a: { reminders: unknown[]; next: number }) => void) => {
      const s = JSON.parse(g.save());
      f(s.agenda);
      return () => createGame().load(JSON.stringify(s));
    };
    expect(bad((a) => (a.next = 1))).toThrow("a reminder is malformed");
    expect(bad((a) => a.reminders.push({ ...(a.reminders[0] as object) }))).toThrow("a reminder repeats");
    expect(bad((a) => (a.reminders = null as never))).toThrow("the calendar is malformed");
  });
});
