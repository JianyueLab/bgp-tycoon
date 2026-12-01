import { expect, test } from "bun:test";
import { backingSize, createCamera, cssToDevice, fitScale, MAP_PX_H, MAP_PX_W, pan, scaleOf, screenToMap, mapToScreen, zoomAt, type Camera } from "./camera.ts";

test("fitScale picks the largest integer scale that fits, at least 1", () => {
  expect(MAP_PX_W).toBe(480);
  expect(MAP_PX_H).toBe(272);
  expect(fitScale(1920, 1000)).toBe(3);
  expect(fitScale(400, 200)).toBe(1);
});

test("screenToMap round-trips map points at zoom 2", () => {
  const c = zoomAt(createCamera(1920, 1000), 2, 960, 500);
  expect(scaleOf(c)).toBe(6);
  for (const [mx, my] of [[0, 0], [100, 50], [479, 271], [240, 136]] as const) {
    const s = mapToScreen(c, mx, my);
    expect(screenToMap(c, s.x, s.y)).toEqual({ x: mx, y: my });
  }
});

test("pan moves in whole pixels and clamps so the map never leaves the viewport", () => {
  const c = zoomAt(createCamera(1920, 1000), 2, 960, 500); // map is 2880×1632 screen px
  const moved = pan(c, 10.6, -3.2);
  expect(Number.isInteger(moved.offX) && Number.isInteger(moved.offY)).toBe(true);
  const far = pan(c, 100000, 100000);
  expect(far.offX).toBe(0);
  expect(far.offY).toBe(0);
  const farNeg = pan(c, -100000, -100000);
  expect(farNeg.offX).toBe(1920 - 2880);
  expect(farNeg.offY).toBe(1000 - 1632);
  // Map smaller than the viewport stays fully inside it.
  const small: Camera = createCamera(1920, 1000); // 1440×816
  const s1 = pan(small, 100000, -100000);
  expect(s1.offX).toBe(1920 - 1440);
  expect(s1.offY).toBe(0);
});

test("zoomAt keeps the map point under the cursor fixed", () => {
  const c = createCamera(1920, 1000);
  const sx = c.offX + 200 * 3;
  const sy = c.offY + 100 * 3;
  const before = screenToMap(c, sx, sy);
  const z2 = zoomAt(c, 2, sx, sy);
  expect(z2.zoom).toBe(2);
  expect(screenToMap(z2, sx, sy)).toEqual(before);
  const z3 = zoomAt(z2, 3, sx, sy);
  expect(screenToMap(z3, sx, sy)).toEqual(before);
  expect(zoomAt(z3, 1, sx, sy).zoom).toBe(1);
});

test("backing store is sized in device pixels at fractional DPR", () => {
  // No devicePixelContentBoxSize: round(css × dpr), CSS size = backing / dpr.
  expect(backingSize(1067, 617, 1.5, null)).toEqual({ w: 1601, h: 926, cssW: 1601 / 1.5, cssH: 926 / 1.5 });
  // The observer's device-pixel box wins when it agrees with css × dpr (pixel snapping may differ by 1).
  expect(backingSize(1067, 617, 1.5, { w: 1600, h: 925 })).toEqual({ w: 1600, h: 925, cssW: 1600 / 1.5, cssH: 925 / 1.5 });
  // A box that ignores the DPR (Chromium's emulated scale factor) is not trusted.
  expect(backingSize(1280, 766, 1.5, { w: 1280, h: 766 })).toEqual({ w: 1920, h: 1149, cssW: 1280, cssH: 766 });
  expect(backingSize(0, 0, 2, null)).toEqual({ w: 1, h: 1, cssW: 0.5, cssH: 0.5 });
});

test("pointer CSS coordinates convert to device pixels, so map pixels land on whole device pixels", () => {
  const dpr = 1.5;
  const b = backingSize(1067, 617, dpr, null);
  const c = createCamera(b.w, b.h);
  expect(scaleOf(c)).toBe(3); // integer scale in device pixels: floor(min(1601/480, 926/272))
  const rect = { width: b.cssW, height: b.cssH };
  // A CSS point maps to device pixels by the backing/rect ratio, i.e. × dpr.
  const d = cssToDevice(10, 20, rect, b);
  expect(d.x).toBeCloseTo(15, 9);
  expect(d.y).toBeCloseTo(30, 9);
  // Clicking the CSS position of map pixel (100, 50) resolves to it.
  const dev = mapToScreen(c, 100, 50);
  const cssPoint = { x: dev.x / dpr, y: dev.y / dpr };
  const back = cssToDevice(cssPoint.x, cssPoint.y, rect, b);
  const m = screenToMap(c, back.x, back.y);
  expect(m.x).toBeCloseTo(100, 9);
  expect(m.y).toBeCloseTo(50, 9);
  for (const v of [c.offX, c.offY, dev.x, dev.y]) expect(Number.isInteger(v)).toBe(true);
});
