import { describe, expect, test } from "bun:test";
import { initialWm, MIN_H, MIN_W, parseLayout, serializeLayout, wmReducer, type WmAction, type WmState } from "./state.ts";

const run = (...as: WmAction[]): WmState => as.reduce(wmReducer, initialWm);
const open = (app: string): WmAction => ({ type: "open", app, title: app });
const ids = (s: WmState) => s.windows.map((w) => w.id);

describe("window manager", () => {
  test("open focuses the new window on top; multiple instances", () => {
    const s = run(open("term"), open("term"));
    expect(ids(s)).toEqual([1, 2]);
    expect(s.focused).toBe(2);
  });
  test("focus raises z-order", () => {
    const s = run(open("a"), open("b"), open("c"), { type: "focus", id: 1 });
    expect(ids(s)).toEqual([2, 3, 1]);
    expect(s.focused).toBe(1);
  });
  test("drag moves, clamped to the top edge", () => {
    const s = run(open("a"), { type: "move", id: 1, x: 300, y: -50 });
    expect(s.windows[0]).toMatchObject({ x: 300, y: 0 });
  });
  test("resize enforces a minimum", () => {
    const s = run(open("a"), { type: "resize", id: 1, w: 10, h: 700 });
    expect(s.windows[0]).toMatchObject({ w: MIN_W, h: 700 });
    expect(run(open("a"), { type: "resize", id: 1, w: 400, h: 1 }).windows[0]?.h).toBe(MIN_H);
  });
  test("maximise toggles and restores geometry; ignores drag while maximised", () => {
    const m = run(open("a"), { type: "move", id: 1, x: 70, y: 80 }, { type: "maximize", id: 1 }, { type: "move", id: 1, x: 5, y: 5 });
    expect(m.windows[0]).toMatchObject({ maximized: true, x: 70, y: 80 });
    const r = wmReducer(m, { type: "maximize", id: 1 });
    expect(r.windows[0]).toMatchObject({ maximized: false, x: 70, y: 80, restore: null });
  });
  test("minimise hands focus to the next visible window; taskbar restores and toggles", () => {
    let s = run(open("a"), open("b"), { type: "minimize", id: 2 });
    expect(s.windows[1]?.minimized).toBe(true);
    expect(s.focused).toBe(1);
    s = wmReducer(s, { type: "taskbar", id: 2 });
    expect(s.windows.at(-1)).toMatchObject({ id: 2, minimized: false });
    expect(s.focused).toBe(2);
    s = wmReducer(s, { type: "taskbar", id: 2 });
    expect(s.windows.find((w) => w.id === 2)?.minimized).toBe(true);
    expect(s.focused).toBe(1);
    s = wmReducer(s, { type: "taskbar", id: 1 });
    expect(s.focused).toBeNull();
  });
  test("close removes and refocuses", () => {
    const s = run(open("a"), open("b"), { type: "close", id: 2 });
    expect(ids(s)).toEqual([1]);
    expect(s.focused).toBe(1);
    expect(wmReducer(s, { type: "close", id: 1 }).focused).toBeNull();
  });
  test("layout round-trips", () => {
    const s = run(open("a"), open("b"));
    expect(parseLayout(serializeLayout(s))).toEqual(s);
    expect(() => parseLayout("{}")).toThrow();
  });
});
