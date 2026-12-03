import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { NOTE_BODY_MAX, NOTE_TITLE_MAX } from "@bgp-tycoon/game/notes";
import type { Client, Note } from "../rpc.ts";
import { errorText } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

type NotesClient = Pick<Client, "notesView" | "noteCreate" | "noteUpdate" | "noteDelete">;

/** Pages whose title or text contains every word of `query`, ignoring case. */
export function searchNotes(pages: readonly Note[], query: string): Note[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return pages.filter((p) => {
    const hay = `${p.title}\n${p.body}`.toLocaleLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * Notes app: pages with a title and monospace text, kept in the game state (saved with the game). Edits are sent to
 * the game shortly after typing stops, and at once on switching page or closing the window.
 */
export function Notes({
  client,
  fontSize,
  confirm = (message) => window.confirm(message),
  saveDelayMs = 500,
}: {
  client: NotesClient;
  /** The text area's size in px (Settings → Font size). */
  fontSize?: number;
  /** Asks before a page is deleted. */
  confirm?: (message: string) => boolean;
  /** Quiet time after typing before the page is sent to the game. */
  saveDelayMs?: number;
}) {
  const t = useT();
  const [pages, setPages] = useState<Note[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  // Kept as thrown, so the message follows a language switch.
  const [failure, setFailure] = useState<{ e: unknown } | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  /** Latest pages and the ids edited since they were last sent, for the timer and unmount. */
  const latest = useRef<Note[]>([]);
  const dirty = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  latest.current = pages ?? [];

  const fail = (e: unknown) => setFailure({ e });

  /** Sends every edited page to the game now. */
  const flush = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const ids = [...dirty.current];
    dirty.current.clear();
    if (ids.length === 0) return;
    setSaving(true);
    void Promise.all(
      ids.map((id) => {
        const p = latest.current.find((x) => x.id === id);
        return p && client.noteUpdate(p.id, p.title, p.body).then((saved) => setPages((ps) => ps && ps.map((x) => (x.id === id ? { ...x, day: saved.day } : x))));
      }),
    ).then(
      () => setFailure(null),
      (e: unknown) => {
        for (const id of ids) dirty.current.add(id);
        fail(e);
      },
    ).finally(() => setSaving(false));
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    let live = true;
    client.notesView().then((ps) => {
      if (!live) return;
      setPages(ps);
      setSelected(ps[0]?.id ?? null);
    }, fail);
    return () => {
      live = false;
      flushRef.current();
    };
  }, [client]);

  const edit = (id: string, change: Partial<Pick<Note, "title" | "body">>) => {
    setPages((ps) => ps && ps.map((p) => (p.id === id ? { ...p, ...change } : p)));
    dirty.current.add(id);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flushRef.current(), saveDelayMs);
  };
  const select = (id: string) => {
    flush();
    setSelected(id);
  };
  const create = () => {
    flush();
    client.noteCreate("").then((note) => {
      setPages((ps) => [...(ps ?? []), note]);
      setSelected(note.id);
      setQuery("");
      setFailure(null);
      requestAnimationFrame(() => titleInput.current?.focus());
    }, fail);
  };
  const remove = (note: Note) => {
    if (!confirm(t("notesApp.confirmDelete", { title: note.title || t("notesApp.untitled") }))) return;
    dirty.current.delete(note.id);
    client.noteDelete(note.id).then(() => {
      const rest = latest.current.filter((p) => p.id !== note.id);
      const i = latest.current.findIndex((p) => p.id === note.id);
      setPages(rest);
      setSelected(rest[Math.min(i, rest.length - 1)]?.id ?? null);
      setFailure(null);
    }, fail);
  };

  const shown = pages ? searchNotes(pages, query) : [];
  const current = pages?.find((p) => p.id === selected) ?? null;
  const onListKey = (e: KeyboardEvent, i: number) => {
    const to = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? shown.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = shown[Math.max(0, Math.min(shown.length - 1, to))];
    if (!next) return;
    select(next.id);
    list.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus();
  };

  return (
    <div className="notes app-col">
      <div className="app-toolbar">
        <button type="button" onClick={create} disabled={!pages}>
          {t("notesApp.new")}
        </button>
        <span className="app-spacer" />
        <input type="search" className="notes-search" aria-label={t("notesApp.search")} placeholder={t("notesApp.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="notes-split">
        <ul className="notes-list" role="listbox" aria-label={t("notesApp.pages")} ref={list}>
          {pages && pages.length === 0 && <li className="notes-empty">{t("notesApp.none")}</li>}
          {pages && pages.length > 0 && shown.length === 0 && <li className="notes-empty">{t("notesApp.noMatch", { query: query.trim() })}</li>}
          {shown.map((p, i) => (
            <li
              key={p.id}
              data-id={p.id}
              role="option"
              aria-selected={p.id === selected}
              tabIndex={p.id === selected || (i === 0 && !shown.some((x) => x.id === selected)) ? 0 : -1}
              className={`notes-row${p.id === selected ? " selected" : ""}${p.title ? "" : " untitled"}`}
              onClick={() => select(p.id)}
              onKeyDown={(e) => onListKey(e, i)}
            >
              {p.title || t("notesApp.untitled")}
            </li>
          ))}
        </ul>
        {current ? (
          <div className="notes-page">
            <div className="notes-head">
              <input
                ref={titleInput}
                className="notes-title"
                aria-label={t("notesApp.title")}
                placeholder={t("notesApp.untitled")}
                maxLength={NOTE_TITLE_MAX}
                value={current.title}
                onChange={(e) => edit(current.id, { title: e.target.value })}
                onBlur={flush}
              />
              <button type="button" onClick={() => remove(current)}>
                {t("notesApp.delete")}
              </button>
            </div>
            <textarea
              className="notes-text"
              aria-label={t("notesApp.text")}
              spellCheck={false}
              maxLength={NOTE_BODY_MAX}
              style={fontSize ? { fontSize } : undefined}
              value={current.body}
              onChange={(e) => edit(current.id, { body: e.target.value })}
              onBlur={flush}
            />
          </div>
        ) : (
          <p className="notes-page notes-empty">{pages && t("notesApp.select")}</p>
        )}
      </div>
      <p className={`app-status${failure ? " error" : ""}`} role="status">
        {failure
          ? errorText(t, failure.e)
          : pages && [t("notesApp.count", { n: pages.length }), current && t("notesApp.edited", { day: current.day }), saving ? t("notesApp.saving") : t("notesApp.saved")].filter(Boolean).join(" · ")}
      </p>
    </div>
  );
}
