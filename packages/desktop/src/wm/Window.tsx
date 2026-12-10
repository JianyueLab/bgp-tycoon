import { useEffect, useRef, type Dispatch, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useT, windowTitle } from "../i18n.tsx";
import { Icon } from "./icons.tsx";
import { EDGES, type Bounds, type Win, type WmAction } from "./state.ts";

function track(e: ReactPointerEvent, onMove: (dx: number, dy: number) => void) {
  e.preventDefault();
  e.stopPropagation();
  const sx = e.clientX;
  const sy = e.clientY;
  const move = (ev: PointerEvent) => onMove(ev.clientX - sx, ev.clientY - sy);
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

/** Keyboard shortcut that closes the focused window. */
export const isCloseShortcut = (e: Pick<KeyboardEvent, "altKey" | "ctrlKey" | "metaKey" | "code">) =>
  e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyW";

export function Window({
  win,
  z,
  focused,
  dispatch,
  scale,
  onHelp,
  onClose,
  children,
}: {
  win: Win;
  z: number;
  focused: boolean;
  dispatch: Dispatch<WmAction>;
  scale: number;
  /** Shows a Help button that opens the app's manual page. */
  onHelp?: (() => void) | undefined;
  /** Replaces the plain close (title-bar button and Alt+W), e.g. to ask about unsaved changes first. */
  onClose?: (() => void) | undefined;
  children: ReactNode;
}) {
  const t = useT();
  const title = windowTitle(t, win);
  const { id } = win;
  const close = onClose ?? (() => dispatch({ type: "close", id }));
  const style = win.maximized ? { zIndex: z } : { zIndex: z, left: win.x, top: win.y, width: win.w, height: win.h };
  const start = { x: win.x, y: win.y, w: win.w, h: win.h };
  const ref = useRef<HTMLElement>(null);
  // A window that becomes the focused one takes keyboard focus too, unless its app already put it inside: otherwise
  // a window opened from a link in another (a manual link in Mail) leaves keys, Alt+W included, going to the old one.
  useEffect(() => {
    const el = ref.current;
    if (focused && el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  }, [focused]);
  return (
    <section
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-label={title}
      className={`window${focused ? " focused" : ""}${win.maximized ? " maximized" : ""}`}
      style={style}
      hidden={win.minimized}
      onPointerDown={() => focused || dispatch({ type: "focus", id })}
      onKeyDown={(e) => {
        if (!isCloseShortcut(e)) return;
        e.preventDefault();
        close();
      }}
    >
      <div
        className="titlebar"
        tabIndex={0}
        title={t("window.titlebar")}
        onDoubleClick={() => dispatch({ type: "maximize", id })}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.target !== e.currentTarget) return;
          e.preventDefault();
          dispatch({ type: "maximize", id });
        }}
        onPointerDown={(e) => {
          dispatch({ type: "focus", id });
          if (win.maximized) return;
          const ws = e.currentTarget.closest(".workspace")?.getBoundingClientRect();
          const bounds: Bounds | undefined = ws && { w: ws.width / scale, h: ws.height / scale };
          track(e, (dx, dy) => dispatch({ type: "move", id, x: win.x + dx / scale, y: win.y + dy / scale, ...(bounds && { bounds }) }));
        }}
      >
        <Icon name={win.app} className="title-icon" />
        <span className="title">{title}</span>
        {onHelp && (
          <button type="button" className="tb-btn help" aria-label={t("window.help")} title={t("window.helpTitle")} onPointerDown={(e) => e.stopPropagation()} onClick={onHelp}>
            {t("window.helpButton")}
          </button>
        )}
        <button type="button" className="tb-btn min" aria-label={t("window.minimise")} title={t("window.minimise")} onPointerDown={(e) => e.stopPropagation()} onClick={() => dispatch({ type: "minimize", id })} />
        <button
          type="button"
          className={`tb-btn ${win.maximized ? "restore" : "max"}`}
          aria-label={t(win.maximized ? "window.restore" : "window.maximise")}
          title={t(win.maximized ? "window.restore" : "window.maximise")}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => dispatch({ type: "maximize", id })}
        />
        <button type="button" className="tb-btn close" aria-label={t("window.close")} title={t("window.close")} onPointerDown={(e) => e.stopPropagation()} onClick={close} />
      </div>
      <div className="window-body">{children}</div>
      {!win.maximized &&
        EDGES.map((edge) => (
          <div
            key={edge}
            className={`resize resize-${edge}`}
            aria-hidden
            onPointerDown={(e) => {
              dispatch({ type: "focus", id });
              track(e, (dx, dy) => dispatch({ type: "resize", id, edge, start, dx: dx / scale, dy: dy / scale }));
            }}
          />
        ))}
    </section>
  );
}
