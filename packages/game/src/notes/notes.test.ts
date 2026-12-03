/** Notes app (M5): pages kept in the game state and checked on load. */
import { expect, test } from "bun:test";
import { english, TextError } from "@bgp-tycoon/i18n";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState } from "../engine.ts";
import { NOTE_BODY_MAX, NOTE_TITLE_MAX, NOTES_MAX } from "./index.ts";

const message = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return e instanceof TextError ? english(e.text) : String(e);
  }
  return "no error";
};

test("a new game has an empty notebook; pages are created, edited, deleted and never reuse an id", () => {
  const g = createGame();
  g.newGame(1);
  expect(g.notesView()).toEqual([]);
  expect(g.noteCreate("  Peering   plan ")).toEqual({ id: "n1", title: "Peering plan", body: "", day: 1 });
  expect(g.noteCreate("").id).toBe("n2");
  g.endDay();
  expect(g.noteUpdate("n1", "Peering plan", "AS64500\n  10G port")).toEqual({ id: "n1", title: "Peering plan", body: "AS64500\n  10G port", day: 2 });
  // An unchanged page keeps the day it was last edited.
  g.endDay();
  expect(g.noteUpdate("n1", "Peering plan", "AS64500\n  10G port").day).toBe(2);
  g.noteDelete("n2");
  expect(g.noteCreate("Third").id).toBe("n3");
  expect(g.notesView().map((n) => n.id)).toEqual(["n1", "n3"]);
  // The view is a copy: changing it changes nothing in the game.
  g.notesView()[0]!.title = "changed";
  expect(g.notesView()[0]!.title).toBe("Peering plan");
});

test("limits and unknown pages are refused with a message", () => {
  const g = createGame();
  g.newGame(1);
  const { id } = g.noteCreate("x");
  expect(message(() => g.noteUpdate(id, "t".repeat(NOTE_TITLE_MAX + 1), ""))).toBe(`the title is longer than ${NOTE_TITLE_MAX} characters`);
  expect(message(() => g.noteUpdate(id, "", "b".repeat(NOTE_BODY_MAX + 1)))).toBe(`the text is longer than ${NOTE_BODY_MAX} characters`);
  expect(message(() => g.noteUpdate("n9", "", ""))).toBe("no page n9");
  expect(message(() => g.noteDelete("n9"))).toBe("no page n9");
  for (let i = 1; i < NOTES_MAX; i++) g.noteCreate(`page ${i}`);
  expect(message(() => g.noteCreate("one more"))).toBe(`the notebook is full (${NOTES_MAX} pages)`);
});

test("notes survive save and load; a damaged notebook is refused", () => {
  const g = createGame();
  g.newGame(1);
  g.noteCreate("Plan");
  g.noteUpdate("n1", "Plan", "line 1\nline 2");
  const data = g.save();
  g.newGame(2);
  g.load(data);
  expect(g.notesView()).toEqual([{ id: "n1", title: "Plan", body: "line 1\nline 2", day: 1 }]);
  // The next id is saved too: no page reuses a deleted one's id after loading.
  expect(g.noteCreate("").id).toBe("n2");

  const damaged = (change: (notes: Record<string, unknown>) => void): string => {
    const s = JSON.parse(data) as Record<string, unknown>;
    change(s.notes as Record<string, unknown>);
    return message(() => decodeState(JSON.stringify(s)));
  };
  expect(damaged((n) => ((n.pages as { title: unknown }[])[0]!.title = 7))).toBe("save is damaged: a note is malformed");
  expect(damaged((n) => (n.next = 1))).toBe("save is damaged: a note is malformed");
  expect(damaged((n) => (n.pages as unknown[]).push({ id: "n1", title: "", body: "", day: 1 }))).toBe("save is damaged: a note repeats");
  expect(damaged((n) => (n.pages = null))).toBe("save is damaged: the notebook is malformed");
});

test("a save from before notes, todos, IPAM, the calendar, side stories, faults and the IX loads with them empty", () => {
  const fresh = newState(1);
  const s = JSON.parse(encodeState(fresh)) as Record<string, unknown>;
  for (const k of ["notes", "todos", "ipam", "agenda", "side", "faults", "ix"]) delete s[k];
  const loaded = decodeState(JSON.stringify(s));
  expect(loaded.notes).toEqual({ pages: [], next: 1 });
  expect(loaded.todos).toEqual({ next: 1, items: [] });
  expect(loaded.ipam).toEqual({ entries: [], nextId: 1 });
  expect(loaded.agenda).toEqual({ reminders: [], next: 1 });
  expect(loaded.side).toEqual({ stories: [] });
  expect(loaded.ix).toEqual(fresh.ix);
  expect(loaded.faults).toEqual(fresh.faults);
  const g = createGame();
  g.load(JSON.stringify(s));
  expect(g.notesView()).toEqual([]);
  expect(message(() => decodeState(JSON.stringify({ ...s, notes: null })))).toBe("save is incomplete");
});
