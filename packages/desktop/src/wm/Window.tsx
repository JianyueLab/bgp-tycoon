import { useEffect, useRef, type Dispatch, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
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
  children,
}: {
  win: Win;
  z: number;
  focused: boolean;
  dispatch: Dispatch<WmAction>;
  scale: number;
  /** Shows a Help button that opens the app's manual page. */
  onHelp?: (() => void) | undefined;
  children: ReactNode;
}) {
  const { id } = win;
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
      aria-label={win.title}
      className={`window${focused ? " focused" : ""}${win.maximized ? " maximized" : ""}`}
      style={style}
      hidden={win.minimized}
      onPointerDown={() => focused || dispatch({ type: "focus", id })}
      onKeyDown={(e) => {
        if (!isCloseShortcut(e)) return;
        e.preventDefault();
        dispatch({ type: "close", id });
      }}
    >
      <div
        className="titlebar"
        tabIndex={0}
        title="Drag to move · double-click or Enter to maximise · Alt+W to close"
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
        <button type="button" className="tb-btn close" aria-label="Close" onPointerDown={(e) => e.stopPropagation()} onClick={() => dispatch({ type: "close", id })} />
        <span className="title">{win.title}</span>
        {onHelp && (
          <button type="button" className="tb-btn help" aria-label="Help" title="Help: open this app's manual page" onPointerDown={(e) => e.stopPropagation()} onClick={onHelp}>
            ? Help
          </button>
        )}
        <button type="button" className="tb-btn min" aria-label="Minimise" onPointerDown={(e) => e.stopPropagation()} onClick={() => dispatch({ type: "minimize", id })} />
        <button type="button" className="tb-btn max" aria-label="Maximise" onPointerDown={(e) => e.stopPropagation()} onClick={() => dispatch({ type: "maximize", id })} />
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
