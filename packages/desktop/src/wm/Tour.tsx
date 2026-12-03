import type { MessageKey } from "@bgp-tycoon/i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "../i18n.tsx";

export interface TourStep {
  /** `data-tour` value of the element the bubble points at. */
  anchor: string;
  /** Kept open while the step shows: the Start menu, or the Start menu with its Apps submenu (whose entries are anchors). */
  menu?: "start" | "apps";
  title: MessageKey;
  text: MessageKey;
}

/** The first-run desktop tour (spec §9): Start button, the Apps submenu, Mail, Terminal, DCIM, desktop icons, tray, End day. */
export const TOUR: readonly TourStep[] = [
  { anchor: "start", title: "tour.start.title", text: "tour.start.text" },
  { anchor: "start-apps", menu: "start", title: "tour.apps.title", text: "tour.apps.text" },
  { anchor: "app-mail", menu: "apps", title: "tour.mail.title", text: "tour.mail.text" },
  { anchor: "app-terminal", menu: "apps", title: "tour.terminal.title", text: "tour.terminal.text" },
  { anchor: "app-dcim", menu: "apps", title: "tour.dcim.title", text: "tour.dcim.text" },
  { anchor: "desktop-icons", title: "tour.icons.title", text: "tour.icons.text" },
  { anchor: "tray", title: "tour.tray.title", text: "tour.tray.text" },
  { anchor: "end-day", menu: "start", title: "tour.endDay.title", text: "tour.endDay.text" },
];

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const BUBBLE_WIDTH = 300;
const GAP = 8;
/** Height a bubble needs below its top edge; with less room it grows upwards instead. */
const BUBBLE_ROOM = 200;

/** Bubbles anchored to `data-tour` elements, one step at a time; Escape or Skip ends it. */
export function Tour({ step, onStep, onDone }: { step: number; onStep: (n: number) => void; onDone: () => void }) {
  const t = useT();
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
  const viewH = window.innerHeight;
  // Above anchors on the taskbar; beside menu entries and the icon column, so the bubble does not cover them; below the rest.
  const onTaskbar = box !== null && s.menu === undefined && box.top > viewH * 0.75;
  const beside = !onTaskbar && box !== null && box.left + box.width + GAP + BUBBLE_WIDTH <= viewW && (s.menu !== undefined || box.height > viewH / 3);
  const pos = !box
    ? { top: 80, left }
    : onTaskbar
      ? { bottom: viewH - box.top + GAP, left }
      : beside
        ? box.top + BUBBLE_ROOM > viewH
          ? { bottom: Math.max(GAP, viewH - box.top - box.height), left: box.left + box.width + GAP }
          : { top: box.top, left: box.left + box.width + GAP }
        : box.top + box.height + GAP + BUBBLE_ROOM > viewH
          ? { bottom: viewH - box.top + GAP, left }
          : { top: box.top + box.height + GAP, left };
  return (
    <div className="tour" aria-live="polite">
      {box && <div className="tour-ring" style={{ top: box.top - 3, left: box.left - 3, width: box.width + 6, height: box.height + 6 }} />}
      <section className="tour-bubble bevel" role="dialog" aria-label={t("tour.label")} style={{ ...pos, width: BUBBLE_WIDTH }}>
        <header className="tour-title">
          {t(s.title)}
          <span className="muted">
            {" "}
            {step + 1} / {TOUR.length}
          </span>
        </header>
        <p>{t(s.text)}</p>
        <div className="tour-actions">
          <button type="button" onClick={onDone}>
            {t("tour.skip")}
          </button>
          <span className="app-spacer" />
          {step > 0 && (
            <button type="button" onClick={() => onStep(step - 1)}>
              {t("tour.back")}
            </button>
          )}
          <button type="button" ref={next} onClick={() => (last ? onDone() : onStep(step + 1))}>
            {t(last ? "tour.done" : "tour.next")}
          </button>
        </div>
      </section>
    </div>
  );
}
