import { MAP_H, MAP_W } from "@bgp-tycoon/engine";

/** Logical map size: 4 logical pixels per tile. */
export const TILE_PX = 4;
export const MAP_PX_W = MAP_W * TILE_PX;
export const MAP_PX_H = MAP_H * TILE_PX;

export type Zoom = 1 | 2 | 3;

/**
 * Viewport in device pixels (the canvas backing store), so integer scales land on whole device
 * pixels at any devicePixelRatio. `offX/offY` is where the map origin lands.
 */
export interface Camera {
  viewW: number;
  viewH: number;
  base: number;
  zoom: Zoom;
  offX: number;
  offY: number;
}

export interface BackingSize {
  /** Backing store in device pixels. */
  w: number;
  h: number;
  /** CSS size that makes one backing pixel exactly one device pixel. */
  cssW: number;
  cssH: number;
}

/**
 * Canvas backing size for a CSS box: the observer's device-pixel box when the browser reports one
 * (ResizeObserver `devicePixelContentBoxSize`) and it agrees with css × dpr to within pixel snapping,
 * else round(css × dpr). Chromium's emulated device scale factor reports the unscaled box, so a box
 * that disagrees with the DPR is ignored.
 */
export function backingSize(cssW: number, cssH: number, dpr: number, deviceBox: { w: number; h: number } | null): BackingSize {
  const box = deviceBox && Math.abs(deviceBox.w - cssW * dpr) <= 1 && Math.abs(deviceBox.h - cssH * dpr) <= 1 ? deviceBox : null;
  const w = Math.max(1, box?.w ?? Math.round(cssW * dpr));
  const h = Math.max(1, box?.h ?? Math.round(cssH * dpr));
  return { w, h, cssW: w / dpr, cssH: h / dpr };
}

/** A point relative to the canvas in CSS pixels, in backing (device) pixels. */
export function cssToDevice(x: number, y: number, rect: { width: number; height: number }, backing: { w: number; h: number }): { x: number; y: number } {
  return { x: (x * backing.w) / rect.width, y: (y * backing.h) / rect.height };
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
