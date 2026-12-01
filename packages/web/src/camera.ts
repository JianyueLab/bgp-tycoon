import { MAP_H, MAP_W } from "@bgp-tycoon/sim";

/** Logical map size: 4 logical pixels per tile. */
export const TILE_PX = 4;
export const MAP_PX_W = MAP_W * TILE_PX;
export const MAP_PX_H = MAP_H * TILE_PX;

export type Zoom = 1 | 2 | 3;

/** Viewport in screen pixels; `offX/offY` is where the map origin lands on screen. */
export interface Camera {
  viewW: number;
  viewH: number;
  base: number;
  zoom: Zoom;
  offX: number;
  offY: number;
}

export function fitScale(availW: number, availH: number): number {
  return Math.max(1, Math.floor(Math.min(availW / MAP_PX_W, availH / MAP_PX_H)));
}

export function scaleOf(c: Camera): number {
  return c.base * c.zoom;
}

function clampAxis(off: number, view: number, size: number): number {
  const lo = Math.min(0, view - size);
  const hi = Math.max(0, view - size);
  return Math.min(hi, Math.max(lo, Math.round(off)));
}

/** Keep the map either covering the viewport or fully inside it on each axis. */
export function clampCamera(c: Camera): Camera {
  const s = scaleOf(c);
  return { ...c, offX: clampAxis(c.offX, c.viewW, MAP_PX_W * s), offY: clampAxis(c.offY, c.viewH, MAP_PX_H * s) };
}

/** Zoom 1, map centred. */
export function createCamera(viewW: number, viewH: number): Camera {
  const base = fitScale(viewW, viewH);
  return clampCamera({
    viewW,
    viewH,
    base,
    zoom: 1,
    offX: Math.floor((viewW - MAP_PX_W * base) / 2),
    offY: Math.floor((viewH - MAP_PX_H * base) / 2),
  });
}

/** New viewport size: refit the base scale, keeping the map point at the viewport centre. */
export function resizeCamera(c: Camera, viewW: number, viewH: number): Camera {
  const centre = screenToMap(c, c.viewW / 2, c.viewH / 2);
  const base = fitScale(viewW, viewH);
  const s = base * c.zoom;
  return clampCamera({ viewW, viewH, base, zoom: c.zoom, offX: viewW / 2 - centre.x * s, offY: viewH / 2 - centre.y * s });
}

export function screenToMap(c: Camera, sx: number, sy: number): { x: number; y: number } {
  const s = scaleOf(c);
  return { x: (sx - c.offX) / s, y: (sy - c.offY) / s };
}

export function mapToScreen(c: Camera, mx: number, my: number): { x: number; y: number } {
  const s = scaleOf(c);
  return { x: c.offX + mx * s, y: c.offY + my * s };
}

/** Pan by a screen-pixel delta, rounded to whole pixels and clamped. */
export function pan(c: Camera, dx: number, dy: number): Camera {
  return clampCamera({ ...c, offX: c.offX + Math.round(dx), offY: c.offY + Math.round(dy) });
}

/** Set zoom, keeping the map point under screen point (sx, sy) fixed where the clamp allows. */
export function zoomAt(c: Camera, zoom: Zoom, sx: number, sy: number): Camera {
  const m = screenToMap(c, sx, sy);
  const s = c.base * zoom;
  return clampCamera({ ...c, zoom, offX: sx - m.x * s, offY: sy - m.y * s });
}
