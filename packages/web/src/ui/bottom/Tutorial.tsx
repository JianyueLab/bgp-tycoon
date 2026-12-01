import { view, world } from "../../store.ts";
import { tutorialProgress } from "../model/tutorial.ts";
import { setTutorialFlag, tutorialUi } from "../uiState.ts";

function progress() {
  const w = world.value;
  const v = view.value;
  if (!w || !v) return null;
  return tutorialProgress(w, v, tutorialUi.value);
}

export function Tutorial() {
  const p = progress();
  if (!p) return null;
  const hidden = tutorialUi.value.hidden;
  return (
    <div class="tutorial">
      <label>
        <input type="checkbox" checked={hidden} onChange={(e) => setTutorialFlag("hidden", (e.currentTarget as HTMLInputElement).checked)} /> Hide tutorial
      </label>
      {p.current === -1 && <span style={{ marginLeft: "16px", color: "var(--c-green)" }}>Tutorial complete.</span>}
      {/* Two columns so all eight steps fit the 180 px strip. */}
      <ol style={{ margin: "8px 0 0", paddingLeft: "32px", columns: 2, columnGap: "32px" }}>
        {p.steps.map((s, i) => (
          <li key={s.text} class={i === p.current ? "current" : s.done ? "done" : ""} style={{ color: s.done ? "var(--c-green)" : i === p.current ? "var(--c-amber)" : "var(--c-grey)" }}>
            {s.done ? "✓ " : ""}
            {s.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** One-line hint for under the top bar; nothing when hidden or done. */
export function TutorialHint() {
  const p = progress();
  if (!p || p.current === -1 || tutorialUi.value.hidden) return null;
  return (
    <div class="tutorial-hint" style={{ padding: "2px 8px", color: "var(--c-amber)", background: "var(--c-night)" }}>
      Step {p.current + 1}/8: {p.steps[p.current]!.text}
    </div>
  );
}
