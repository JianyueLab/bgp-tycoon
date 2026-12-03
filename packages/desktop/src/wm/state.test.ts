import { describe, expect, test } from "bun:test";
import { initialWm, MIN_H, MIN_W, parseLayout, serializeLayout, STRIP, TITLE_H, wmReducer, type WmAction, type WmState } from "./state.ts";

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
  test("drag moves, keeping a title-bar strip on screen", () => {
    const s = run(open("a"), { type: "move", id: 1, x: 300, y: -50 });
    expect(s.windows[0]).toMatchObject({ x: 300, y: 0 });
    const bounds = { w: 800, h: 600 };
    const far = run(open("a"), { type: "move", id: 1, x: 5000, y: 5000, bounds });
    expect(far.windows[0]).toMatchObject({ x: 800 - STRIP, y: 600 - TITLE_H });
    const left = run(open("a"), { type: "move", id: 1, x: -5000, y: 10, bounds });
    expect(left.windows[0]?.x).toBe(STRIP - 520);
  });
  test("edge and corner resize enforce a minimum and anchor the opposite edge", () => {
    const start = { x: 100, y: 100, w: 400, h: 300 };
    const r = (edge: "n" | "e" | "s" | "w" | "ne" | "nw" | "se" | "sw", dx: number, dy: number) =>
      run(open("a"), { type: "resize", id: 1, edge, start, dx, dy }).windows[0];
    expect(r("e", -1000, 50)).toMatchObject({ x: 100, w: MIN_W, h: 300 });
    expect(r("s", 0, 100)).toMatchObject({ h: 400 });
    expect(r("w", 50, 0)).toMatchObject({ x: 150, w: 350 });
    expect(r("w", 1000, 0)).toMatchObject({ x: 500 - MIN_W, w: MIN_W });
    expect(r("n", 0, 1000)).toMatchObject({ y: 400 - MIN_H, h: MIN_H });
    expect(r("nw", -20, -500)).toMatchObject({ x: 80, w: 420, y: 0, h: 400 });
    expect(r("se", 10, 10)).toMatchObject({ x: 100, y: 100, w: 410, h: 310 });
  });
  test("replace swaps the whole layout", () => {
    const other = run(open("x"));
    expect(wmReducer(run(open("a"), open("b")), { type: "replace", state: other })).toBe(other);
  });
  test("show replaces a window's props and raises it", () => {
    const s = run(open("a"), open("b"), { type: "minimize", id: 1 }, { type: "show", id: 1, props: { slug: "x" } });
    expect(s.windows.map((w) => w.id)).toEqual([2, 1]);
    expect(s.windows[1]).toMatchObject({ props: { slug: "x" }, minimized: false });
    expect(s.focused).toBe(1);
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
  test("layout round-trips; malformed input falls back to the empty layout", () => {
    const s = run(open("a"), open("b"));
    expect(parseLayout(serializeLayout(s))).toEqual(s);
    expect(parseLayout("{}")).toEqual(initialWm);
    expect(parseLayout("not json")).toEqual(initialWm);
    const bad = JSON.parse(serializeLayout(s));
    bad.windows[1].x = "oops";
    expect(parseLayout(JSON.stringify(bad))).toEqual(initialWm);
    const dup = JSON.parse(serializeLayout(s));
    dup.windows[1].id = 1;
    expect(parseLayout(JSON.stringify(dup))).toEqual(initialWm);
    const stale = { ...s, focused: 99, nextId: 1 };
    expect(parseLayout(JSON.stringify(stale))).toMatchObject({ focused: 2, nextId: 3 });
  });
  test("editor windows of older saves are dropped, and the focus moves to the top window left", () => {
    const s = run(open("terminal"), { type: "open", app: "editor", title: "bird.conf — r1", props: { devId: "r1", path: "/etc/bird/bird.conf", readOnly: "" } });
    const parsed = parseLayout(serializeLayout(s));
    expect(parsed.windows.map((w) => w.app)).toEqual(["terminal"]);
    expect(parsed.focused).toBe(1);
    expect(parsed.nextId).toBe(3);
  });
});
