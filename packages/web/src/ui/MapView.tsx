import { useEffect, useRef } from "preact/hooks";
import {
  backingSize,
  createCamera,
  cssToDevice,
  MAP_PX_H,
  MAP_PX_W,
  pan,
  resizeCamera,
  screenToMap,
  zoomAt,
  type BackingSize,
  type Camera,
  type Zoom,
} from "../camera.ts";
import { drawTerrain, generateTerrain } from "../render/terrain.ts";
import { drawFrame, routerAt } from "../render/map.ts";
import { recordOrientation, selectedRouter, view, world } from "../store.ts";
import { mapMode } from "./uiState.ts";

/** Pointer travel (CSS px) below which a press counts as a click, not a drag. */
const CLICK_SLOP = 4;

export function MapView() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const seed = world.value?.seed;

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const w = world.peek();
    if (!wrap || !canvas || !ctx || !w) return;

    const terrain = document.createElement("canvas");
    terrain.width = MAP_PX_W;
    terrain.height = MAP_PX_H;
    const tctx = terrain.getContext("2d");
    if (tctx) drawTerrain(tctx, generateTerrain(w.seed, w.cities));

    // The camera works in device pixels: the backing store matches the device-pixel box and the CSS size is
    // backing / dpr, so the integer scale lands on whole device pixels at any DPR.
    let camera: Camera | null = null;
    let backing: BackingSize = backingSize(1, 1, 1, null);
    let last = { cssW: wrap.clientWidth, cssH: wrap.clientHeight, box: null as { w: number; h: number } | null };
    const fit = () => {
      const b = backingSize(last.cssW, last.cssH, window.devicePixelRatio || 1, last.box);
      if (canvas.width !== b.w) canvas.width = b.w;
      if (canvas.height !== b.h) canvas.height = b.h;
      canvas.style.width = `${b.cssW}px`;
      canvas.style.height = `${b.cssH}px`;
      backing = b;
      camera = camera ? resizeCamera(camera, b.w, b.h) : createCamera(b.w, b.h);
    };
    fit();
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const box = entry.devicePixelContentBoxSize?.[0];
      last = { cssW: entry.contentRect.width, cssH: entry.contentRect.height, box: box ? { w: box.inlineSize, h: box.blockSize } : null };
      fit();
    });
    try {
      ro.observe(wrap, { box: "device-pixel-content-box" });
    } catch {
      ro.observe(wrap); // browsers without device-pixel-content-box
    }
    // A DPR change may not resize the element; refit (backingSize drops a device box that no longer matches).
    let dprQuery: MediaQueryList | null = null;
    const onDpr = () => {
      dprQuery?.removeEventListener("change", onDpr);
      dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      dprQuery.addEventListener("change", onDpr);
      fit();
    };
    onDpr();

    let raf = 0;
    const frame = (time: number) => {
      const wv = world.value;
      const vv = view.value;
      if (camera && wv && vv) drawFrame(ctx, { mode: mapMode.value, world: wv, view: vv, camera, time, terrain, selectedRouter: selectedRouter.value });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    let drag: { id: number; x: number; y: number; travel: number } | null = null;
    const local = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return cssToDevice(e.clientX - r.left, e.clientY - r.top, r, backing);
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      const p = local(e);
      drag = { id: e.pointerId, x: p.x, y: p.y, travel: 0 };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId || !camera) return;
      const p = local(e);
      const dx = Math.round(p.x - drag.x);
      const dy = Math.round(p.y - drag.y);
      if (dx === 0 && dy === 0) return;
      drag.travel += (Math.abs(dx) + Math.abs(dy)) / (window.devicePixelRatio || 1);
      drag.x += dx;
      drag.y += dy;
      if (drag.travel >= CLICK_SLOP) canvas.classList.add("dragging");
      camera = pan(camera, dx, dy);
    };
    const onUp = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const click = drag.travel < CLICK_SLOP;
      drag = null;
      canvas.classList.remove("dragging");
      const wv = world.value;
      if (!click || !camera || !wv) return;
      const p = local(e);
      const m = screenToMap(camera, p.x, p.y);
      const id = routerAt(wv, m.x, m.y);
      if (id === null) return;
      selectedRouter.value = id;
      if (wv.routers[id]?.asn === wv.playerAsn) recordOrientation({ kind: "select" });
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!camera || e.deltaY === 0) return;
      const zoom = Math.min(3, Math.max(1, camera.zoom + (e.deltaY < 0 ? 1 : -1))) as Zoom;
      if (zoom === camera.zoom) return;
      const p = local(e);
      camera = zoomAt(camera, zoom, p.x, p.y);
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      dprQuery?.removeEventListener("change", onDpr);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
    };
    // The terrain and camera belong to one world seed; structural changes must not reset them.
  }, [seed]);

  return (
    <div class="map" ref={wrapRef} data-orient="map">
      <canvas ref={canvasRef} />
    </div>
  );
}
