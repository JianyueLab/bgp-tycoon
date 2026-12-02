import { useEffect, useState } from "preact/hooks";
import { currentStep, STEPS } from "../orientation.ts";
import { orientation, view } from "../store.ts";
import { highlight, showMe } from "./uiState.ts";

/** How long Show me keeps its targets highlighted. */
export const HIGHLIGHT_MS = 4000;

/** The orientation quest over the top right of the map: the current step with why, what to do and Show me. */
export function QuestCard() {
  const [collapsed, setCollapsed] = useState(false);
  const p = orientation.value;
  const v = view.value;
  if (!p || !v || p.hidden) return null;
  const current = currentStep(p);
  const hide = () => (orientation.value = { ...p, hidden: true });
  return (
    <section class={collapsed ? "quest collapsed" : "quest"} aria-label="Orientation">
      <header>
        <h2>
          Orientation {p.done.length}/{STEPS.length}
        </h2>
        <button type="button" class="icon" aria-expanded={!collapsed} title={collapsed ? "Expand" : "Collapse"} onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? "▸" : "▾"}
        </button>
        <button type="button" class="icon" title="Hide (Help reopens it)" onClick={hide}>
          ×
        </button>
      </header>
      {collapsed ? null : current === null ? (
        <div class="quest-body">
          <p>All done. Help in the top bar has the full manual and the glossary.</p>
          <button type="button" onClick={hide}>
            Close
          </button>
        </div>
      ) : (
        <ol class="quest-body">
          {STEPS.map((s, i) =>
            i === current ? (
              <li class="current" data-step={i + 1}>
                <b>{s.title}</b>
                <p class="dim">{s.why}</p>
                <p>{s.hint(v.difficulty)}</p>
                <button type="button" onClick={() => showMe(s.show(v.difficulty))}>
                  Show me
                </button>
              </li>
            ) : (
              <li class={p.done.includes(i) ? "done" : "todo"} data-step={i + 1}>
                {p.done.includes(i) ? "✓ " : ""}
                {s.title}
              </li>
            ),
          )}
        </ol>
      )}
    </section>
  );
}

/** Applies Show me: outlines every `[data-orient]` target for `HIGHLIGHT_MS`, after the switched view has rendered. */
export function OrientHighlight() {
  const h = highlight.value;
  useEffect(() => {
    if (!h) return;
    let lit: Element[] = [];
    const start = setTimeout(() => {
      lit = h.targets.flatMap((t) => [...document.querySelectorAll(`[data-orient="${t}"]`)]);
      for (const el of lit) el.classList.add("orient-hl");
      lit[0]?.scrollIntoView?.({ block: "nearest" });
    }, 0);
    const stop = setTimeout(() => {
      for (const el of lit) el.classList.remove("orient-hl");
      highlight.value = null;
    }, HIGHLIGHT_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(stop);
      for (const el of lit) el.classList.remove("orient-hl");
    };
  }, [h]);
  return null;
}
