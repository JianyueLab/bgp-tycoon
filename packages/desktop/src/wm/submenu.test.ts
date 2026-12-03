import { expect, test } from "bun:test";
import { placeSubmenu } from "./submenu.ts";

// 16 entries of 24px plus 6px of frame padding: 390px in one column, 170px wide.
const apps = { width: 170, height: 390, pad: 6, item: 24, count: 16 };
const entry = { left: 30, right: 230 };

test("a submenu that fits opens beside its entry, its first item level with the entry", () => {
  expect(placeSubmenu({ top: 100, ...entry }, apps, { right: 1280, bottom: 768 })).toEqual({ top: -3, left: 198, rows: 16, columns: 1 });
});

test("a submenu that would run under the taskbar shifts up until its bottom meets the taskbar", () => {
  const p = placeSubmenu({ top: 600, ...entry }, apps, { right: 1280, bottom: 768 });
  expect(600 + p.top + apps.height).toBe(768);
  expect(p.columns).toBe(1);
});

test("a submenu taller than the screen splits into columns, still bottom-aligned", () => {
  const p = placeSubmenu({ top: 200, ...entry }, apps, { right: 1280, bottom: 300 });
  expect(p).toEqual({ top: -98, left: 198, rows: 8, columns: 2 });
  expect(p.rows * apps.item + apps.pad).toBeLessThanOrEqual(300);
});

test("a submenu that would run off the right edge opens to the left of the menu", () => {
  const p = placeSubmenu({ top: 100, left: 1100, right: 1270 }, apps, { right: 1280, bottom: 768 });
  expect(p.left).toBe(2 - 170);
});

test("a submenu never starts left of the screen", () => {
  const p = placeSubmenu({ top: 100, left: 100, right: 300 }, { ...apps, width: 1200 }, { right: 1280, bottom: 768 });
  expect(100 + p.left).toBe(0);
});
