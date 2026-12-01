/** @jsxImportSource preact */
import { pauseReason } from "../store.ts";
import { dateLabel } from "../calendar.ts";

const backdrop = { position: "fixed", inset: "0", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(11,14,20,0.75)", zIndex: 20 } as const;
const box = { maxWidth: "480px", padding: "16px", background: "var(--c-night)", border: "2px solid var(--c-amber)", color: "var(--c-text)" } as const;

/** Modal for an auto-pause or a "Why?" click. Closing never resumes: the player presses Space. */
export function Explainer() {
  const e = pauseReason.value;
  if (!e) return null;
  return (
    <div class="explainer" role="dialog" aria-modal="true" style={backdrop}>
      <div style={box}>
        <p style={{ color: "var(--c-amber)", margin: "0 0 8px" }}>
          {dateLabel(e.tick)} · {e.text}
        </p>
        <p style={{ margin: "0 0 12px", whiteSpace: "pre-wrap" }}>{e.explain ?? e.text}</p>
        <p style={{ margin: "0 0 12px", color: "var(--c-grey)" }}>Paused. Press Space to resume.</p>
        <button type="button" onClick={() => (pauseReason.value = null)}>
          Close
        </button>
      </div>
    </div>
  );
}
