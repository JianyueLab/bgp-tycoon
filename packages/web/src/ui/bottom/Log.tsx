/** @jsxImportSource preact */
import type { LogEntry } from "@bgp-tycoon/sim";
import { dateLabel } from "../../calendar.ts";
import { pauseReason, view } from "../../store.ts";

export const LOG_COLOUR: Record<LogEntry["kind"], string> = {
  info: "var(--c-text)",
  event: "var(--c-cyan)",
  money: "var(--c-green)",
  customer: "var(--c-amber)",
  warning: "var(--c-red)",
};

export function Log() {
  const v = view.value;
  if (!v) return null;
  const entries = [...v.log].reverse();
  return (
    <ul class="log" style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {entries.map((e, i) => (
        <li key={`${e.tick}-${entries.length - i}`} class={`log-${e.kind}`} style={{ color: LOG_COLOUR[e.kind] }}>
          <span style={{ color: "var(--c-grey)" }}>{dateLabel(e.tick)}</span> {e.text}{" "}
          {e.explain !== undefined && (
            <button type="button" onClick={() => (pauseReason.value = e)}>
              Why?
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
