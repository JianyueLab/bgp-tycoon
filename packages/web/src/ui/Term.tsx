import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { GLOSSARY, type TermId } from "./glossary.ts";

/** The term under the pointer or focus and where to show its explanation (viewport px). */
const tip = signal<{ id: TermId; x: number; y: number } | null>(null);

const TIP_ID = "gloss-tip";
/** Matches `.gloss-tip` max-width plus its padding and border, so the box stays inside the window. */
const TIP_PX = 336;

/** A glossary term, dotted-underlined; hover or focus shows its one-line explanation. `children` overrides the label. */
export function Term({ id, children }: { id: TermId; children?: ComponentChildren }) {
  const show = (e: Event) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    tip.value = { id, x: Math.max(0, Math.round(Math.min(r.left, window.innerWidth - TIP_PX))), y: Math.round(r.bottom) + 4 };
  };
  const hide = () => {
    if (tip.peek()?.id === id) tip.value = null;
  };
  return (
    <span
      class="gloss"
      tabIndex={0}
      data-term={id}
      aria-describedby={tip.value?.id === id ? TIP_ID : undefined}
      onMouseEnter={show}
      onFocus={show}
      onMouseLeave={hide}
      onBlur={hide}
    >
      {children ?? GLOSSARY[id].label}
    </span>
  );
}

/** The one explanation box of the page; fixed, so no scrolling container clips it. */
export function TermTip() {
  const t = tip.value;
  if (!t) return null;
  return (
    <div id={TIP_ID} class="gloss-tip" role="tooltip" style={{ left: `${t.x}px`, top: `${t.y}px` }}>
      <b>{GLOSSARY[t.id].label}</b>: {GLOSSARY[t.id].text}
    </div>
  );
}
