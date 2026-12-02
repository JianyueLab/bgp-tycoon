import type { Dispatch, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import type { Win, WmAction } from "./state.ts";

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

export function Window({ win, z, focused, dispatch, scale, children }: { win: Win; z: number; focused: boolean; dispatch: Dispatch<WmAction>; scale: number; children: ReactNode }) {
  const { id } = win;
  const style = win.maximized ? { zIndex: z } : { zIndex: z, left: win.x, top: win.y, width: win.w, height: win.h };
  return (
    <section
      className={`window${focused ? " focused" : ""}${win.maximized ? " maximized" : ""}`}
      style={style}
      hidden={win.minimized}
      aria-label={win.title}
      onPointerDown={() => focused || dispatch({ type: "focus", id })}
    >
      <div
        className="titlebar"
        onDoubleClick={() => dispatch({ type: "maximize", id })}
        onPointerDown={(e) => {
          dispatch({ type: "focus", id });
          if (!win.maximized) track(e, (dx, dy) => dispatch({ type: "move", id, x: win.x + dx / scale, y: win.y + dy / scale }));
        }}
      >
        <button type="button" className="tb-btn close" aria-label="Close" onPointerDown={(e) => e.stopPropagation()} onClick={() => dispatch({ type: "close", id })} />
        <span className="title">{win.title}</span>
        <button type="button" className="tb-btn min" aria-label="Minimise" onPointerDown={(e) => e.stopPropagation()} onClick={() => dispatch({ type: "minimize", id })} />
        <button type="button" className="tb-btn max" aria-label="Maximise" onPointerDown={(e) => e.stopPropagation()} onClick={() => dispatch({ type: "maximize", id })} />
      </div>
      <div className="window-body">{children}</div>
      {!win.maximized && (
        <div
          className="resize-grip"
          aria-hidden
          onPointerDown={(e) => track(e, (dx, dy) => dispatch({ type: "resize", id, w: win.w + dx / scale, h: win.h + dy / scale }))}
        />
      )}
    </section>
  );
}
