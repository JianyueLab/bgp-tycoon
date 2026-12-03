import { TextError, tx } from "@bgp-tycoon/i18n";
import type { GameState } from "../state.ts";

/** One page of the Notes app; plain text the player writes, saved with the game. */
export interface Note {
  /** `n<number>`, never reused within a game. */
  id: string;
  /** May be empty: the app shows it as untitled. */
  title: string;
  body: string;
  /** Game day of the last change. */
  day: number;
}

/** The player's notebook: pages in creation order and the next id number. */
export interface NotesState {
  pages: Note[];
  next: number;
}

export const NOTE_TITLE_MAX = 80;
export const NOTE_BODY_MAX = 20_000;
export const NOTES_MAX = 100;

export const newNotes = (): NotesState => ({ pages: [], next: 1 });

/** Every page, in creation order. */
export const notesView = (s: GameState): Note[] => structuredClone(s.notes.pages);

const clean = (title: string): string => title.replace(/\s+/g, " ").trim();

function check(title: string, body: string): void {
  if (title.length > NOTE_TITLE_MAX) throw new TextError(tx("error.notes.titleLong", { max: NOTE_TITLE_MAX }));
  if (body.length > NOTE_BODY_MAX) throw new TextError(tx("error.notes.bodyLong", { max: NOTE_BODY_MAX }));
}

/** Adds an empty page titled `title`; throws once the notebook is full. */
export function createNote(s: GameState, title: string): Note {
  if (s.notes.pages.length >= NOTES_MAX) throw new TextError(tx("error.notes.full", { max: NOTES_MAX }));
  const t = clean(title);
  check(t, "");
  const note: Note = { id: `n${s.notes.next++}`, title: t, body: "", day: s.day };
  s.notes.pages.push(note);
  return { ...note };
}

/** Replaces a page's title and text. */
export function updateNote(s: GameState, id: string, title: string, body: string): Note {
  const note = s.notes.pages.find((n) => n.id === id);
  if (!note) throw new TextError(tx("error.notes.noPage", { id }));
  const t = clean(title);
  check(t, body);
  if (note.title !== t || note.body !== body) Object.assign(note, { title: t, body, day: s.day });
  return { ...note };
}

export function deleteNote(s: GameState, id: string): void {
  const i = s.notes.pages.findIndex((n) => n.id === id);
  if (i < 0) throw new TextError(tx("error.notes.noPage", { id }));
  s.notes.pages.splice(i, 1);
}

/** Save check (`codec.ts`): what is wrong with a saved notebook, or null. */
export function notesProblem(notes: unknown): string | null {
  const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isObj(notes) || !Array.isArray(notes.pages) || !Number.isInteger(notes.next)) return "the notebook is malformed";
  const ok = (n: unknown) =>
    isObj(n) &&
    typeof n.id === "string" &&
    /^n[1-9]\d*$/.test(n.id) &&
    Number(n.id.slice(1)) < (notes.next as number) &&
    typeof n.title === "string" &&
    n.title.length <= NOTE_TITLE_MAX &&
    typeof n.body === "string" &&
    n.body.length <= NOTE_BODY_MAX &&
    typeof n.day === "number";
  if (notes.pages.length > NOTES_MAX || !notes.pages.every(ok)) return "a note is malformed";
  const ids = (notes.pages as Note[]).map((n) => n.id);
  return new Set(ids).size === ids.length ? null : "a note repeats";
}
