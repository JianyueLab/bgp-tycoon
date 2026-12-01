import { useEffect, useRef } from "preact/hooks";
import { createCamera, MAP_PX_H, MAP_PX_W, pan, resizeCamera, screenToMap, zoomAt, type Camera, type Zoom } from "../camera.ts";
import { cityAt, drawFrame } from "../render/map.ts";
import { drawTerrain, generateTerrain } from "../render/terrain.ts";
import { selection, view, world } from "../store.ts";

/** Pointer travel (screen px) below which a press counts as a click, not a drag. */
const CLICK_SLOP = 4;

export function MapView() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const w = world.value;
  const seed = w?.seed;

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx || !w) return;

    const terrain = document.createElement("canvas");
    terrain.width = MAP_PX_W;
    terrain.height = MAP_PX_H;
    const tctx = terrain.getContext("2d");
    if (tctx) drawTerrain(tctx, generateTerrain(w.seed, w.cities));

    let camera: Camera | null = null;
    const fit = () => {
      const cw = Math.max(1, Math.floor(wrap.clientWidth));
      const ch = Math.max(1, Math.floor(wrap.clientHeight));
      canvas.width = cw;
      canvas.height = ch;
      canvas.style.width = `${cw}px`;
      canvas.style.height = `${ch}px`;
      camera = camera ? resizeCamera(camera, cw, ch) : createCamera(cw, ch);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);

    let raf = 0;
    const frame = (time: number) => {
      const wv = world.value;
      const vv = view.value;
      if (camera && wv && vv) drawFrame(ctx, { world: wv, view: vv, camera, time, terrain, selectedCity: selection.value?.id ?? null });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    let drag: { id: number; x: number; y: number; travel: number } | null = null;
    const local = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0 };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId || !camera) return;
      const dx = Math.round(e.clientX - drag.x);
      const dy = Math.round(e.clientY - drag.y);
      if (dx === 0 && dy === 0) return;
      drag.travel += Math.abs(dx) + Math.abs(dy);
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
      const id = cityAt(wv, m.x, m.y);
      selection.value = id === null ? null : { kind: "city", id };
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
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
    };
    // The terrain and camera belong to one world seed; links growing must not reset them.
  }, [seed]);

  return (
    <div class="map" ref={wrapRef}>
      <canvas ref={canvasRef} />
    </div>
  );
}
