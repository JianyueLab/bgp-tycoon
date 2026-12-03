import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n.tsx";
import type { View } from "../rpc.ts";

export type MenuItem = {
  /** Stable id: which menu is open, and the desktop tour's `menu`. */
  id: string;
  label: string;
  /** Count shown next to the label (e.g. unread mail); hidden when 0. */
  badge?: number;
  /** A toggle: shown with a check mark when on. */
  checked?: boolean;
  /** Anchor for the desktop tour (`data-tour`). */
  tour?: string;
} & ({ onSelect: () => void; items?: never } | { items: MenuItem[]; onSelect?: never });

function Badge({ n }: { n: number | undefined }) {
  const t = useT();
  return n ? (
    <span className="menubar-badge" aria-label={t("menu.unread", { n })}>
      {n}
    </span>
  ) : null;
}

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
  /** Keeps this menu (by id) open (the desktop tour points into it). */
  forceOpen?: string | null;
}) {
  const t = useT();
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
      <span className="menubar-logo" aria-label={t("menu.logo")}>
        ◆
      </span>
      {menu.map((m) =>
        m.items ? (
          <div key={m.id} className="menubar-menu">
            <button
              type="button"
              role="menuitem"
              className={`menubar-item${open === m.id ? " open" : ""}`}
              aria-haspopup="menu"
              aria-expanded={open === m.id}
              data-tour={m.tour}
              onClick={() => setOpen(open === m.id ? null : m.id)}
            >
              {m.label}
              <Badge n={m.badge} />
            </button>
            {open === m.id && (
              <div className="menubar-dropdown bevel" role="menu" aria-label={m.label}>
                {m.items.map((it) => (
                  <button
                    key={it.id}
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
          <button key={m.id} type="button" role="menuitem" className="menubar-item" data-tour={m.tour} onClick={m.onSelect}>
            {m.label}
            <Badge n={m.badge} />
          </button>
        ),
      )}
      <span className="menubar-spacer" />
      {view && (
        <>
          <span className="menubar-company">{view.company}</span>
          <span className="menubar-date">{t.day(view.day)}</span>
          <span className="menubar-cash">{t.money(view.cash)}</span>
          <button
            type="button"
            className={`menubar-alert ${view.alert ? "on" : "off"}`}
            title={t(view.alert ? "menu.alertOn" : "menu.alertOff")}
            aria-label={t(view.alert ? "menu.alertOnLabel" : "menu.alertOffLabel")}
            onClick={onAlert}
          />
          <button type="button" className="menubar-item" data-tour="end-day" onClick={onEndDay}>
            {t("menu.endDay")}
          </button>
          <button type="button" className="menubar-item" onClick={onSkipDays} title={t("menu.skipDaysTitle")}>
            {t("menu.skipDays")}
          </button>
        </>
      )}
    </header>
  );
}
