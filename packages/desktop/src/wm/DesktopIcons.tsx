import { useRef, useState, type KeyboardEvent } from "react";
import { useT } from "../i18n.tsx";
import { CountBadge } from "./Taskbar.tsx";
import { Icon } from "./icons.tsx";

export interface DesktopIcon {
  app: string;
  label: string;
  badge?: number;
}

/** Icons on the desktop: a click selects, a double click or Enter opens, arrows move the selection. */
export function DesktopIcons({ icons, onOpen }: { icons: readonly DesktopIcon[]; onOpen: (app: string) => void }) {
  const t = useT();
  const [selected, setSelected] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  // Roving tab stop: the selected icon, else the first.
  const stop = selected ?? icons[0]?.app;
  const select = (i: number) => {
    const icon = icons[(i + icons.length) % icons.length]!;
    setSelected(icon.app);
    list.current?.querySelector<HTMLElement>(`[data-app="${icon.app}"]`)?.focus();
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    // Icons fill columns top to bottom; Left and Right jump a column.
    const perColumn = Math.max(1, Math.floor((list.current?.clientHeight ?? 0) / ((e.currentTarget as HTMLElement).offsetHeight || 1)));
    const moves: Record<string, number> = { ArrowDown: i + 1, ArrowUp: i - 1, ArrowRight: i + perColumn, ArrowLeft: i - perColumn, Home: 0, End: icons.length - 1 };
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(icons[i]!.app);
    } else if (moves[e.key] !== undefined) {
      e.preventDefault();
      select(Math.max(0, Math.min(icons.length - 1, moves[e.key]!)));
    }
  };
  return (
    <div
      className="desktop-icons"
      role="listbox"
      aria-label={t("desktop.icons")}
      aria-orientation="vertical"
      data-tour="desktop-icons"
      ref={list}
      onPointerDown={(e) => e.target === e.currentTarget && setSelected(null)}
    >
      {icons.map((icon, i) => (
        <div
          key={icon.app}
          role="option"
          aria-selected={selected === icon.app}
          aria-label={icon.badge ? `${icon.label} ${t("menu.unread", { n: icon.badge })}` : icon.label}
          tabIndex={stop === icon.app ? 0 : -1}
          className={`desktop-icon${selected === icon.app ? " selected" : ""}`}
          data-app={icon.app}
          onClick={() => setSelected(icon.app)}
          onFocus={() => setSelected(icon.app)}
          onDoubleClick={() => onOpen(icon.app)}
          onKeyDown={(e) => onKey(e, i)}
        >
          <span className="desktop-icon-img">
            <Icon name={icon.app} size={32} />
            {icon.badge ? <span className="desktop-icon-badge" aria-hidden><CountBadge n={icon.badge} /></span> : null}
          </span>
          <span className="desktop-icon-label">{icon.label}</span>
        </div>
      ))}
    </div>
  );
}
