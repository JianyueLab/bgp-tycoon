import { useEffect, useRef, useState } from "react";
import type { View } from "../rpc.ts";

export type MenuItem = {
  label: string;
  /** Count shown next to the label (e.g. unread mail); hidden when 0. */
  badge?: number;
  /** A toggle: shown with a check mark when on. */
  checked?: boolean;
  /** Anchor for the desktop tour (`data-tour`). */
  tour?: string;
} & ({ onSelect: () => void; items?: never } | { items: MenuItem[]; onSelect?: never });

export function formatCash(cash: number): string {
  return `${cash < 0 ? "-" : ""}$${Math.abs(cash).toLocaleString("en-US")}`;
}

const Badge = ({ n }: { n: number | undefined }) => (n ? <span className="menubar-badge" aria-label={`${n} unread`}>{n}</span> : null);

export function MenuBar({
  view,
  menu,
  onEndDay,
  onSkipDays,
  onAlert,
  forceOpen = null,
}: {
  view: View | null;
  menu: MenuItem[];
  onEndDay: () => void;
  onSkipDays: () => void;
  onAlert?: () => void;
  /** Keeps this menu open (the desktop tour points into it). */
  forceOpen?: string | null;
}) {
  const [picked, setOpen] = useState<string | null>(null);
  const open = forceOpen ?? picked;
  const bar = useRef<HTMLElement>(null);

  // An open menu closes on a press outside the menu bar or on Escape.
  useEffect(() => {
    if (picked === null) return;
    const down = (e: PointerEvent) => {
      if (!bar.current?.contains(e.target as Node)) setOpen(null);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [picked]);

  return (
    <header className="menubar" role="menubar" ref={bar} data-tour="menubar">
      <span className="menubar-logo" aria-label="NetOS">◆</span>
      {menu.map((m) =>
        m.items ? (
          <div key={m.label} className="menubar-menu">
            <button
              type="button"
              role="menuitem"
              className={`menubar-item${open === m.label ? " open" : ""}`}
              aria-haspopup="menu"
              aria-expanded={open === m.label}
              data-tour={m.tour}
              onClick={() => setOpen(open === m.label ? null : m.label)}
            >
              {m.label}
              <Badge n={m.badge} />
            </button>
            {open === m.label && (
              <div className="menubar-dropdown bevel" role="menu" aria-label={m.label}>
                {m.items.map((it) => (
                  <button
                    key={it.label}
                    type="button"
                    role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
                    aria-checked={it.checked}
                    className="menubar-item"
                    data-tour={it.tour}
                    onClick={() => {
                      setOpen(null);
                      it.onSelect?.();
                    }}
                  >
                    {it.checked !== undefined && <span className="menubar-check">{it.checked ? "✓" : ""}</span>}
                    {it.label}
                    <Badge n={it.badge} />
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button key={m.label} type="button" role="menuitem" className="menubar-item" data-tour={m.tour} onClick={m.onSelect}>
            {m.label}
            <Badge n={m.badge} />
          </button>
        ),
      )}
      <span className="menubar-spacer" />
      {view && (
        <>
          <span className="menubar-company">{view.company}</span>
          <span className="menubar-date">Day {view.day}</span>
          <span className="menubar-cash">{formatCash(view.cash)}</span>
          <button type="button" className={`menubar-alert ${view.alert ? "on" : "off"}`} title={view.alert ? "Alerts: open Monitor" : "All clear"} aria-label={view.alert ? "alert" : "ok"} onClick={onAlert} />
          <button type="button" className="menubar-item" data-tour="end-day" onClick={onEndDay}>
            End day
          </button>
          <button type="button" className="menubar-item" onClick={onSkipDays} title="End days until new mail or a critical alert">
            Skip days
          </button>
        </>
      )}
    </header>
  );
}
