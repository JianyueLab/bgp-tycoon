import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface TourStep {
  /** `data-tour` value of the element the bubble points at. */
  anchor: string;
  /** Menu kept open while the step shows (its entries are the anchors). */
  menu?: string;
  title: string;
  text: string;
}

/** The first-run desktop tour (spec §9): menu bar, the Apps menu, Mail, Terminal, DCIM, End day. */
export const TOUR: readonly TourStep[] = [
  {
    anchor: "menubar",
    title: "The menu bar",
    text: "Your company, today's game day and your cash. The light turns red when Monitor has an alert: click it. New game, Save and Load are on the left; Help has the manual, guided mode and this tour.",
  },
  { anchor: "Apps", title: "Apps", text: "Every app opens from here. The number is your unread mail." },
  {
    anchor: "app-mail",
    menu: "Apps",
    title: "Mail",
    text: "The CTO, your suppliers, the datacenter and customers write here. Story mail says what to do next; in guided mode it has a Hint button with three levels.",
  },
  {
    anchor: "app-terminal",
    menu: "Apps",
    title: "Terminal",
    text: "Log in to your routers with ssh r1.city1. Tab completes, man shows manual pages, and vi opens a file in the Editor.",
  },
  {
    anchor: "app-dcim",
    menu: "Apps",
    title: "DCIM",
    text: "The datacenter: racks, power feeds, optics and cables. Drag devices into racks and cables between ports.",
  },
  {
    anchor: "end-day",
    title: "End day",
    text: "Nothing happens until you end the day: traffic flows, bills and mail arrive the next morning. Skip days ends several, stopping at new mail.",
  },
];

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const BUBBLE_WIDTH = 300;
const GAP = 8;

/** Bubbles anchored to `data-tour` elements, one step at a time; Escape or Skip ends it. */
export function Tour({ step, onStep, onDone }: { step: number; onStep: (n: number) => void; onDone: () => void }) {
  const s = TOUR[step]!;
  const [box, setBox] = useState<Box | null>(null);
  const next = useRef<HTMLButtonElement>(null);

  // Measures after the forced-open menu has rendered, and again on resize.
  useLayoutEffect(() => {
    const measure = () => {
      const el = document.querySelector(`[data-tour="${s.anchor}"]`);
      const r = el?.getBoundingClientRect();
      setBox(r ? { top: r.top, left: r.left, width: r.width, height: r.height } : null);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [s.anchor]);

  useEffect(() => {
    next.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [step, onDone]);

  const last = step === TOUR.length - 1;
  const viewW = window.innerWidth;
  const left = box ? Math.max(GAP, Math.min(box.left, viewW - BUBBLE_WIDTH - GAP)) : Math.max(GAP, (viewW - BUBBLE_WIDTH) / 2);
  // Beside a dropdown entry, so the bubble does not cover the rest of the menu; below everything else.
  const beside = s.menu !== undefined && box !== null && box.left + box.width + GAP + BUBBLE_WIDTH <= viewW;
  const pos = box ? (beside ? { top: box.top, left: box.left + box.width + GAP } : { top: box.top + box.height + GAP, left }) : { top: 80, left };
  return (
    <div className="tour" aria-live="polite">
      {box && <div className="tour-ring" style={{ top: box.top - 3, left: box.left - 3, width: box.width + 6, height: box.height + 6 }} />}
      <section className="tour-bubble bevel" role="dialog" aria-label="Desktop tour" style={{ ...pos, width: BUBBLE_WIDTH }}>
        <header className="tour-title">
          {s.title}
          <span className="muted">
            {" "}
            {step + 1} / {TOUR.length}
          </span>
        </header>
        <p>{s.text}</p>
        <div className="tour-actions">
          <button type="button" onClick={onDone}>
            Skip tour
          </button>
          <span className="app-spacer" />
          {step > 0 && (
            <button type="button" onClick={() => onStep(step - 1)}>
              Back
            </button>
          )}
          <button type="button" ref={next} onClick={() => (last ? onDone() : onStep(step + 1))}>
            {last ? "Done" : "Next"}
          </button>
        </div>
      </section>
    </div>
  );
}
