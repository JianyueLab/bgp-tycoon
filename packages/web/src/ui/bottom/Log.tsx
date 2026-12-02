import { useState } from "preact/hooks";
import type { LogEntry } from "@bgp-tycoon/engine";
import { view } from "../../store.ts";

function Entry({ entry }: { entry: LogEntry }) {
  const [open, setOpen] = useState(false);
  return (
    <li class={entry.kind}>
      <span class="dim">Day {entry.day}</span> {entry.text}
      {entry.explain ? (
        <>
          {" "}
          <button type="button" class="why" aria-expanded={open} onClick={() => setOpen(!open)}>
            Why?
          </button>
          {open ? <p class="explain">{entry.explain}</p> : null}
        </>
      ) : null}
    </li>
  );
}

/** The game log, newest first; entries with an explanation open it with "Why?". */
export function Log() {
  const log = view.value?.log ?? [];
  if (log.length === 0) return <p class="dim">Nothing has happened yet.</p>;
  // Keys survive the view's log window sliding forward, so an open explanation stays open.
  const seen = new Map<string, number>();
  const rows = log.map((entry) => {
    const base = `${entry.day}|${entry.text}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return <Entry key={`${base}|${n}`} entry={entry} />;
  });
  return <ul class="log">{rows.reverse()}</ul>;
}
