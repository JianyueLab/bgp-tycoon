import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useT, windowTitle } from "../i18n.tsx";
import type { View } from "../rpc.ts";
import { Icon } from "./icons.tsx";
import { ReminderNotice } from "./ReminderNotice.tsx";
import { openOrder, type Win } from "./state.ts";
import { placeSubmenu, type SubPlacement } from "./submenu.ts";

export type MenuItem = {
  /** Stable id: which submenu is open, and the desktop tour's `menu`. */
  id: string;
  label: string;
  /** Pixel icon name (`icons.tsx`). */
  icon?: string;
  /** Count shown next to the label (e.g. unread mail); hidden when 0. */
  badge?: number;
  /** A toggle: shown with a check mark when on. */
  checked?: boolean;
  /** Anchor for the desktop tour (`data-tour`). */
  tour?: string;
  /** Draws a separator line above the entry. */
  divider?: boolean;
  /** Tooltip. */
  title?: string;
} & ({ onSelect: () => void; items?: never } | { items: MenuItem[]; onSelect?: never });

/** What the desktop tour holds open: the Start menu, or the Start menu with one submenu (by item id). */
export type ForceOpen = { sub: string | null } | null;

export function CountBadge({ n }: { n: number | undefined }) {
  const t = useT();
  return n ? (
    <span className="count-badge" aria-label={t("menu.unread", { n })}>
      {n}
    </span>
  ) : null;
}

/** Moves the keyboard focus within the menu that holds it: arrows walk it, Home/End jump. */
function walk(e: KeyboardEvent<HTMLElement>) {
  const menu = (e.target as HTMLElement).closest<HTMLElement>("[role='menu']");
  if (!menu) return false;
  // Entries of this menu only, not of a submenu nested inside it.
  const list = [...menu.querySelectorAll<HTMLElement>("[role^='menuitem']")].filter((el) => el.closest("[role='menu']") === menu);
  const at = list.indexOf(e.target as HTMLElement);
  const moves: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 };
  const to = moves[e.key];
  if (to === undefined) return false;
  list[(to + list.length) % list.length]?.focus();
  return true;
}

/** A Start submenu, kept inside the screen above the taskbar (see `placeSubmenu`); re-placed on resize. */
function Submenu({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<SubPlacement | null>(null);
  // Measure in one natural column, then place; a resize starts over.
  useLayoutEffect(() => {
    if (place) return;
    const el = ref.current;
    const wrap = el?.parentElement;
    if (!el || !wrap) return;
    const a = wrap.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const item = Math.max(1, ...[...el.children].map((c) => c.getBoundingClientRect().height));
    const bar = el.closest(".taskbar")?.getBoundingClientRect().top ?? window.innerHeight;
    setPlace(placeSubmenu({ top: a.top, left: a.left, right: a.right }, { width: r.width, height: r.height, pad, item, count }, { right: document.documentElement.clientWidth, bottom: bar }));
  }, [place, count]);
  useEffect(() => {
    const reset = () => setPlace(null);
    window.addEventListener("resize", reset);
    // The UI scale and font size change the layout without resizing the window.
    const obs = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reset);
    const desk = ref.current?.closest(".desktop");
    if (obs && desk) obs.observe(desk);
    const mo = desk ? new MutationObserver(reset) : null;
    if (mo && desk) mo.observe(desk, { attributes: true, attributeFilter: ["style"] });
    return () => {
      window.removeEventListener("resize", reset);
      obs?.disconnect();
      mo?.disconnect();
    };
  }, []);
  const style: CSSProperties | undefined = place
    ? { top: place.top, left: place.left, ...(place.columns > 1 ? { display: "grid", gridAutoFlow: "column", gridTemplateRows: `repeat(${place.rows}, auto)` } : {}) }
    : { visibility: "hidden" };
  return (
    <div ref={ref} className="start-sub bevel" role="menu" aria-label={label} style={style}>
      {children}
    </div>
  );
}

function StartMenu({
  menu,
  company,
  sub,
  forced,
  onSub,
  onClose,
}: {
  menu: MenuItem[];
  company: string | null;
  sub: string | null;
  forced: boolean;
  onSub: (id: string | null, focus?: boolean) => void;
  onClose: (focusButton: boolean) => void;
}) {
  const t = useT();
  const entry = (it: MenuItem, inSub: boolean) => (
    <div key={it.id} className="start-entry-wrap" role="none">
      {it.divider && <div className="start-divider" role="separator" />}
      <button
        type="button"
        role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
        aria-checked={it.checked}
        aria-haspopup={it.items ? "menu" : undefined}
        aria-expanded={it.items ? sub === it.id : undefined}
        className={`start-item${inSub ? " small" : ""}${it.items && sub === it.id ? " open" : ""}`}
        data-id={it.id}
        data-tour={it.tour}
        title={it.title}
        onPointerEnter={() => {
          if (forced || inSub) return;
          onSub(it.items ? it.id : null);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" && it.items) {
            e.preventDefault();
            e.stopPropagation();
            onSub(it.id, true);
          }
        }}
        onClick={() => {
          // Opens (hover may already have): a toggle would close what the pointer just opened.
          if (it.items) return onSub(it.id, true);
          onClose(false);
          it.onSelect();
        }}
      >
        {it.checked !== undefined ? <span className="start-check">{it.checked ? "✓" : ""}</span> : <Icon name={it.icon ?? "window"} size={inSub ? 16 : 32} />}
        <span className="start-label">{it.label}</span>
        <CountBadge n={it.badge} />
        {it.items && <span className="start-arrow" aria-hidden />}
      </button>
      {it.items && sub === it.id && (
        <Submenu label={it.label} count={it.items.length}>
          {it.items.map((s) => entry(s, true))}
        </Submenu>
      )}
    </div>
  );
  return (
    <div
      className="start-menu bevel"
      role="menu"
      aria-label={t("start.menu")}
      onKeyDown={(e) => {
        if (walk(e)) return e.preventDefault();
        const inSub = (e.target as HTMLElement).closest(".start-sub") !== null;
        if (inSub && (e.key === "ArrowLeft" || e.key === "Escape")) {
          e.preventDefault();
          e.stopPropagation();
          const parent = sub;
          onSub(null);
          e.currentTarget.querySelector<HTMLElement>(`[data-id="${parent}"]`)?.focus();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose(true);
        }
      }}
    >
      <div className="start-banner" aria-hidden>
        <span>{t("menu.logo")}</span>
      </div>
      <div className="start-items" role="none">
        {company && <div className="start-company">{company}</div>}
        {menu.map((it) => entry(it, false))}
      </div>
    </div>
  );
}

/** The Win95-style taskbar: Start button and menu, one button per window, and the system tray. */
export function Taskbar({
  windows,
  focused,
  onWindow,
  menu,
  view,
  onAlert,
  onTodo,
  forceOpen = null,
  onReminders,
}: {
  windows: Win[];
  focused: number | null;
  onWindow: (id: number) => void;
  menu: MenuItem[];
  view: View | null;
  onAlert?: () => void;
  /** Opens the Todo app (the tray's todo count). */
  onTodo?: () => void;
  /** Keeps the Start menu (and a submenu) open while the desktop tour points into it. */
  forceOpen?: ForceOpen;
  /** Opens Calendar from the tray's reminder notice. */
  onReminders?: () => void;
}) {
  const t = useT();
  const [picked, setPicked] = useState(false);
  const [pickedSub, setPickedSub] = useState<string | null>(null);
  const open = forceOpen !== null || picked;
  const sub = forceOpen ? forceOpen.sub : pickedSub;
  const start = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** Item to focus after the next render: a submenu's first entry, or the menu's first when opened by the button. */
  const focusNext = useRef<"menu" | "sub" | null>(null);

  const close = (focusButton: boolean) => {
    setPicked(false);
    setPickedSub(null);
    if (focusButton) button.current?.focus();
  };

  useEffect(() => {
    const where = focusNext.current;
    focusNext.current = null;
    const root = start.current;
    if (!where || !root) return;
    const menu = root.querySelector<HTMLElement>(where === "sub" ? ".start-sub" : ".start-items");
    menu?.querySelector<HTMLElement>("[role^='menuitem']")?.focus();
  });

  // An open Start menu closes on a press outside it, or on Escape anywhere.
  useEffect(() => {
    if (!picked) return;
    const down = (e: PointerEvent) => {
      if (!start.current?.contains(e.target as Node)) close(false);
    };
    const key = (e: globalThis.KeyboardEvent) => e.key === "Escape" && close(true);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [picked]);

  return (
    <footer className="taskbar" aria-label={t("taskbar.label")}>
      <div className="start" ref={start}>
        <button
          ref={button}
          type="button"
          className={`start-btn${open ? " pressed" : ""}`}
          aria-haspopup="menu"
          aria-expanded={open}
          data-tour="start"
          onClick={() => {
            if (picked) return close(false);
            focusNext.current = "menu";
            setPicked(true);
          }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowUp" || picked) return;
            e.preventDefault();
            focusNext.current = "menu";
            setPicked(true);
          }}
        >
          <Icon name="netos" />
          <span>{t("menu.logo")}</span>
          <CountBadge n={view?.unreadMail} />
        </button>
        {open && (
          <StartMenu
            menu={menu}
            company={view?.company ?? null}
            sub={sub}
            forced={forceOpen !== null}
            onSub={(id, focus) => {
              if (focus && id) focusNext.current = "sub";
              setPickedSub(id);
            }}
            onClose={close}
          />
        )}
      </div>
      <div className="taskbar-windows">
        {openOrder(windows).map((w) => (
          <button
            key={w.id}
            type="button"
            className={`taskbar-btn${w.id === focused ? " active" : ""}${w.minimized ? " minimized" : ""}`}
            aria-pressed={w.id === focused}
            title={windowTitle(t, w)}
            onClick={() => onWindow(w.id)}
          >
            <Icon name={w.app} />
            <span className="taskbar-title">{windowTitle(t, w)}</span>
          </button>
        ))}
      </div>
      {view && (
        <div className="tray" role="group" aria-label={t("tray.label")} data-tour="tray">
          {view.guided && (
            <span className="tray-guided" role="img" aria-label={t("tray.guided")} title={t("tray.guided")}>
              <Icon name="guided" />
            </span>
          )}
          <button type="button" className="tray-todo" title={t("tray.todo", { n: view.openTodos })} aria-label={t("tray.todo", { n: view.openTodos })} onClick={onTodo}>
            <Icon name="todo" />
            <span>{view.openTodos}</span>
          </button>
          <ReminderNotice reminders={view.remindersDue} day={view.day} onOpen={onReminders} />
          <button
            type="button"
            className={`tray-alert ${view.alert ? "on" : "off"}`}
            title={t(view.alert ? "menu.alertOn" : "menu.alertOff")}
            aria-label={t(view.alert ? "menu.alertOnLabel" : "menu.alertOffLabel")}
            onClick={onAlert}
          >
            <Icon name={view.alert ? "alertOn" : "alertOff"} />
          </button>
          <span className="tray-cash">{t.money(view.cash)}</span>
          <span className="tray-date">{t.day(view.day)}</span>
        </div>
      )}
    </footer>
  );
}
