/** Window manager state: `windows` is in stacking order, last = top. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Win extends Rect {
  id: number;
  app: string;
  title: string;
  props: Record<string, string>;
  minimized: boolean;
  maximized: boolean;
  /** Geometry to restore when un-maximising. */
  restore: Rect | null;
}
export interface WmState {
  windows: Win[];
  focused: number | null;
  nextId: number;
}
export type WmAction =
  | { type: "open"; app: string; title: string; props?: Record<string, string>; rect?: Partial<Rect> }
  | { type: "focus"; id: number }
  | { type: "move"; id: number; x: number; y: number }
  | { type: "resize"; id: number; w: number; h: number }
  | { type: "maximize"; id: number }
  | { type: "minimize"; id: number }
  | { type: "taskbar"; id: number }
  | { type: "close"; id: number };

export const MIN_W = 160;
export const MIN_H = 100;
export const initialWm: WmState = { windows: [], focused: null, nextId: 1 };

const topVisible = (ws: Win[]) => [...ws].reverse().find((w) => !w.minimized)?.id ?? null;
const patch = (s: WmState, id: number, f: (w: Win) => Win): Win[] => s.windows.map((w) => (w.id === id ? f(w) : w));

function raise(s: WmState, id: number): WmState {
  const w = s.windows.find((x) => x.id === id);
  if (!w) return s;
  return { ...s, windows: [...s.windows.filter((x) => x.id !== id), { ...w, minimized: false }], focused: id };
}

export function wmReducer(s: WmState, a: WmAction): WmState {
  switch (a.type) {
    case "open": {
      const offset = (s.windows.length % 8) * 24;
      const w: Win = {
        id: s.nextId, app: a.app, title: a.title, props: a.props ?? {},
        x: a.rect?.x ?? 40 + offset, y: a.rect?.y ?? 40 + offset,
        w: Math.max(MIN_W, a.rect?.w ?? 520), h: Math.max(MIN_H, a.rect?.h ?? 340),
        minimized: false, maximized: false, restore: null,
      };
      return { windows: [...s.windows, w], focused: w.id, nextId: s.nextId + 1 };
    }
    case "focus":
      return raise(s, a.id);
    case "move":
      return { ...s, windows: patch(s, a.id, (w) => (w.maximized ? w : { ...w, x: a.x, y: Math.max(0, a.y) })) };
    case "resize":
      return { ...s, windows: patch(s, a.id, (w) => (w.maximized ? w : { ...w, w: Math.max(MIN_W, a.w), h: Math.max(MIN_H, a.h) })) };
    case "maximize": {
      const r = raise(s, a.id);
      return {
        ...r,
        windows: patch(r, a.id, (w) =>
          w.maximized && w.restore
            ? { ...w, ...w.restore, maximized: false, restore: null }
            : { ...w, maximized: true, restore: { x: w.x, y: w.y, w: w.w, h: w.h } },
        ),
      };
    }
    case "minimize": {
      const windows = patch(s, a.id, (w) => ({ ...w, minimized: true }));
      return { ...s, windows, focused: s.focused === a.id ? topVisible(windows) : s.focused };
    }
    case "taskbar": {
      const w = s.windows.find((x) => x.id === a.id);
      if (!w) return s;
      return !w.minimized && s.focused === a.id ? wmReducer(s, { type: "minimize", id: a.id }) : raise(s, a.id);
    }
    case "close": {
      const windows = s.windows.filter((w) => w.id !== a.id);
      return { ...s, windows, focused: s.focused === a.id ? topVisible(windows) : s.focused };
    }
  }
}

/** Layout serialisation for per-slot saves. */
export const serializeLayout = (s: WmState): string => JSON.stringify(s);
export function parseLayout(text: string): WmState {
  const v = JSON.parse(text) as WmState;
  if (!Array.isArray(v.windows) || typeof v.nextId !== "number") throw new Error("bad layout");
  return v;
}
