import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useT } from "../i18n.tsx";
import { CountBadge } from "./Taskbar.tsx";
import { Icon } from "./icons.tsx";

export interface DesktopIcon {
  app: string;
  label: string;
  badge?: number;
}

const ICON_W = 84;
const GAP_X = 6;
const GAP_Y = 4;
const PAD = 8;
/** Height of the taskbar under the workspace, for when the icon area cannot be measured. */
const TASKBAR_H = 32;

export interface IconLayout {
  /** Height of one icon cell: the 32px image and a label of up to two lines. */
  row: number;
  perColumn: number;
  columns: number;
  /** Width of the icon area; windows open to the right of it. */
  width: number;
}

/** Lays `count` icons out in columns that fit `height` (the workspace above the taskbar) at label size `fontPx`. */
export function iconLayout(count: number, height: number, fontPx: number): IconLayout {
  const row = Math.ceil(32 + 3 + 4 + 2 * 1.2 * fontPx);
  const perColumn = Math.max(1, Math.floor((height - 2 * PAD + GAP_Y) / (row + GAP_Y)));
  const columns = Math.max(1, Math.ceil(count / perColumn));
  return { row, perColumn, columns, width: 2 * PAD + columns * ICON_W + (columns - 1) * GAP_X };
}

/** Icons on the desktop: a click selects, a double click or Enter opens, arrows move the selection. */
export function DesktopIcons({ icons, onOpen, onWidth }: { icons: readonly DesktopIcon[]; onOpen: (app: string) => void; onWidth?: (width: number) => void }) {
  const t = useT();
  const [selected, setSelected] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  // The workspace's height and the label size decide how many icons fit in a column.
  const [space, setSpace] = useState({ height: (typeof window === "undefined" ? 600 + TASKBAR_H : window.innerHeight) - TASKBAR_H, fontPx: 14 });
  useLayoutEffect(() => {
    const el = list.current;
    const area = el?.parentElement;
    if (!el || !area) return;
    const measure = () => {
      const height = area.clientHeight || window.innerHeight - TASKBAR_H;
      const fontPx = parseFloat(getComputedStyle(el).fontSize) || 14;
      setSpace((s) => (s.height === height && s.fontPx === fontPx ? s : { height, fontPx }));
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(area);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, []);
  const layout = iconLayout(icons.length, space.height, space.fontPx);
  useLayoutEffect(() => onWidth?.(layout.width), [layout.width, onWidth]);
  // Roving tab stop: the selected icon, else the first.
  const stop = selected ?? icons[0]?.app;
  const select = (i: number) => {
    const icon = icons[(i + icons.length) % icons.length]!;
    setSelected(icon.app);
    list.current?.querySelector<HTMLElement>(`[data-app="${icon.app}"]`)?.focus();
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    // Icons fill columns top to bottom; Left and Right jump a column.
    const perColumn = layout.perColumn;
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
      style={{ gridTemplateRows: `repeat(${layout.perColumn}, ${layout.row}px)`, width: layout.width }}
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
