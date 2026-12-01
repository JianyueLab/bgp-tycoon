import { expect, test } from "bun:test";
import { createCamera, fitScale, MAP_PX_H, MAP_PX_W, pan, scaleOf, screenToMap, mapToScreen, zoomAt, type Camera } from "./camera.ts";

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
