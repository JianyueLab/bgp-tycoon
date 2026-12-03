/** Window manager state: `windows` is in stacking order, last = top; the desktop shows them in `openOrder`. */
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
export type Edge = "n" | "e" | "s" | "w" | "ne" | "nw" | "se" | "sw";
export interface Bounds {
  w: number;
  h: number;
}
export type WmAction =
  /** `left`: where the desktop icon area ends; a window without `rect.x` opens right of it. */
  | { type: "open"; app: string; title: string; props?: Record<string, string>; rect?: Partial<Rect>; left?: number }
  | { type: "focus"; id: number }
  | { type: "move"; id: number; x: number; y: number; bounds?: Bounds }
  | { type: "resize"; id: number; edge: Edge; start: Rect; dx: number; dy: number }
  | { type: "maximize"; id: number }
  | { type: "minimize"; id: number }
  | { type: "taskbar"; id: number }
  | { type: "close"; id: number }
  | { type: "replace"; state: WmState }
  /** Replaces a window's props and raises it (e.g. the Manual opened on another page). */
  | { type: "show"; id: number; props: Record<string, string> };

export const MIN_W = 160;
export const MIN_H = 100;
/** Width of title bar kept on screen when dragging; height of the title bar. */
export const STRIP = 48;
export const TITLE_H = 22;
export const EDGES: readonly Edge[] = ["n", "e", "s", "w", "ne", "nw", "se", "sw"];
export const initialWm: WmState = { windows: [], focused: null, nextId: 1 };

const topVisible = (ws: Win[]) => [...ws].reverse().find((w) => !w.minimized)?.id ?? null;
const patch = (s: WmState, id: number, f: (w: Win) => Win): Win[] => s.windows.map((w) => (w.id === id ? f(w) : w));
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * Windows in the order they were opened, for the DOM and the taskbar. Raising a window changes only its z-index:
 * moving its node would make the browser drop the scroll offsets inside it (a Manual page jumps back to the top).
 */
export const openOrder = (ws: readonly Win[]): Win[] => [...ws].sort((a, b) => a.id - b.id);

function raise(s: WmState, id: number): WmState {
  const w = s.windows.find((x) => x.id === id);
  if (!w) return s;
  return { ...s, windows: [...s.windows.filter((x) => x.id !== id), { ...w, minimized: false }], focused: id };
}

/** Keeps a STRIP-wide piece of the title bar inside `bounds` (top edge always). */
export function clampPosition(w: number, x: number, y: number, bounds?: Bounds): { x: number; y: number } {
  return {
    x: clamp(x, STRIP - w, bounds ? bounds.w - STRIP : Infinity),
    y: clamp(y, 0, bounds ? bounds.h - TITLE_H : Infinity),
  };
}

export function resizeRect(start: Rect, edge: Edge, dx: number, dy: number): Rect {
  let { x, y, w, h } = start;
  if (edge.includes("e")) w = Math.max(MIN_W, start.w + dx);
  if (edge.includes("s")) h = Math.max(MIN_H, start.h + dy);
  if (edge.includes("w")) {
    w = Math.max(MIN_W, start.w - dx);
    x = start.x + start.w - w;
  }
  if (edge.includes("n")) {
    h = Math.max(MIN_H, start.h - dy);
    y = start.y + start.h - h;
    if (y < 0) {
      h += y;
      y = 0;
    }
  }
  return { x, y, w, h };
}

export function wmReducer(s: WmState, a: WmAction): WmState {
  switch (a.type) {
    case "open": {
      const offset = (s.windows.length % 8) * 24;
      const w: Win = {
        id: s.nextId, app: a.app, title: a.title, props: a.props ?? {},
        // Right of the desktop icon area, so new windows leave the icons visible.
        x: a.rect?.x ?? (a.left ?? 104) + 8 + offset, y: a.rect?.y ?? 16 + offset,
        w: Math.max(MIN_W, a.rect?.w ?? 520), h: Math.max(MIN_H, a.rect?.h ?? 340),
        minimized: false, maximized: false, restore: null,
      };
      return { windows: [...s.windows, w], focused: w.id, nextId: s.nextId + 1 };
    }
    case "focus":
      return raise(s, a.id);
    case "move":
      return { ...s, windows: patch(s, a.id, (w) => (w.maximized ? w : { ...w, ...clampPosition(w.w, a.x, a.y, a.bounds) })) };
    case "resize":
      return { ...s, windows: patch(s, a.id, (w) => (w.maximized ? w : { ...w, ...resizeRect(a.start, a.edge, a.dx, a.dy) })) };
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
    case "show": {
      const r = raise(s, a.id);
      return { ...r, windows: patch(r, a.id, (w) => ({ ...w, props: a.props })) };
    }
    case "replace":
      return a.state;
  }
}

/** Layout serialisation for per-slot saves. */
export const serializeLayout = (s: WmState): string => JSON.stringify(s);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isRect = (v: unknown): v is Rect => isObj(v) && isNum(v.x) && isNum(v.y) && isNum(v.w) && isNum(v.h);
function isWin(v: unknown): v is Win {
  return (
    isRect(v) && isObj(v) && Number.isInteger(v.id) && typeof v.app === "string" && typeof v.title === "string" &&
    isObj(v.props) && Object.values(v.props).every((p) => typeof p === "string") &&
    typeof v.minimized === "boolean" && typeof v.maximized === "boolean" && (v.restore === null || isRect(v.restore))
  );
}

/** Parses a saved layout; anything malformed yields `initialWm`. Editor windows of older saves are dropped: `vi` now edits inside the Terminal. */
export function parseLayout(text: string): WmState {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return initialWm;
  }
  if (!isObj(v) || !Array.isArray(v.windows) || !v.windows.every(isWin) || !Number.isInteger(v.nextId)) return initialWm;
  const windows = v.windows.filter((w) => w.app !== "editor").map((w) => ({ ...w, w: Math.max(MIN_W, w.w), h: Math.max(MIN_H, w.h) }));
  const ids = new Set(windows.map((w) => w.id));
  if (ids.size !== windows.length) return initialWm;
  const nextId = Math.max(v.nextId as number, ...windows.map((w) => w.id + 1));
  const focused = typeof v.focused === "number" && ids.has(v.focused) ? v.focused : topVisible(windows);
  return { windows, focused, nextId };
}
