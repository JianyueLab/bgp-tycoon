import type { EventKind, World } from "@bgp-tycoon/sim";
import { mapToScreen, scaleOf, TILE_PX, type Camera } from "../camera.ts";
import { mst } from "../mst.ts";
import type { View } from "../protocol.ts";
import { drawText, textWidth } from "./font.ts";
import { PALETTE, type PaletteColour } from "./palette.ts";
import { drawSprite, SPRITES, spriteSize, type Sprite } from "./sprites.ts";

/** Events that blink a red ring on the cities they touch. */
const RING_EVENTS: Record<EventKind, boolean> = { hijack: true, routeLeak: true, ddos: true, fiberCut: true, ixOutage: true, depeer: false, priceWar: false };
const UTIL_AMBER = 700;
const UTIL_RED = 900;
/** Mbps of total player load per packet dot on each backbone edge. */
const MBPS_PER_DOT = 2000;
const MAX_DOTS = 12;
/** Milliseconds for one packet to cross an edge. */
const PACKET_MS = 2400;
const BLINK_MS = 400;

const RING: Sprite = {
  rows: ["...rrrrr...", "..r.....r..", ".r.......r.", "r.........r", "r.........r", "r.........r", "r.........r", "r.........r", ".r.......r.", "..r.....r..", "...rrrrr..."],
  colours: { r: PALETTE.red },
};
const SELECT: Sprite = {
  rows: ["aa.....aa", "a.......a", ".........", ".........", ".........", ".........", ".........", "a.......a", "aa.....aa"],
  colours: { a: PALETTE.amber },
};

export interface FrameInput {
  world: World;
  view: View;
  camera: Camera;
  /** Milliseconds, any monotonic origin. */
  time: number;
  /** Offscreen terrain at logical resolution (MAP_PX_W × MAP_PX_H). */
  terrain: CanvasImageSource;
  selectedCity: number | null;
}

/** Centre of a city in logical pixels. */
export function cityPx(c: { x: number; y: number }): { x: number; y: number } {
  return { x: c.x * TILE_PX + TILE_PX / 2, y: c.y * TILE_PX + TILE_PX / 2 };
}

/** Bresenham line of `size`×`size` squares; `dash` draws `on` pixels then skips `off`. */
function plotLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  size: number,
  dash: { on: number; off: number } | null,
): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (let i = 0; ; i++) {
    if (!dash || i % (dash.on + dash.off) < dash.on) ctx.fillRect(x, y, size, size);
    if (x === x1 && y === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

function utilColour(util: number): PaletteColour {
  if (util < UTIL_AMBER) return PALETTE.green;
  if (util < UTIL_RED) return PALETTE.amber;
  return PALETTE.red;
}

function drawCentred(ctx: CanvasRenderingContext2D, s: Sprite, cx: number, cy: number): void {
  const { w, h } = spriteSize(s);
  drawSprite(ctx, s, cx - Math.floor(w / 2), cy - Math.floor(h / 2));
}

/** Cities touched by active ring events: link cities, the IX city and the victim AS home. */
export function alertCities(world: World, view: View): Set<number> {
  const out = new Set<number>();
  for (const ev of view.events) {
    if (!RING_EVENTS[ev.kind]) continue;
    for (const id of ev.links) {
      const l = world.links[id];
      if (l) out.add(l.city);
    }
    if (ev.ix >= 0) {
      const ix = world.ixes.find((x) => x.id === ev.ix);
      if (ix) out.add(ix.city);
    }
    const victim = ev.kind === "hijack" ? (world.prefixes[ev.prefix]?.owner ?? -1) : ev.asn;
    const home = victim >= 0 ? world.ases.find((a) => a.asn === victim)?.home : undefined;
    if (home !== undefined) out.add(home);
  }
  return out;
}

/** Draw one frame of the map into a canvas sized to the camera viewport. */
export function drawFrame(ctx: CanvasRenderingContext2D, f: FrameInput): void {
  const { world, view, camera, time } = f;
  const s = scaleOf(camera);
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = PALETTE.black;
  ctx.fillRect(0, 0, camera.viewW, camera.viewH);
  ctx.setTransform(s, 0, 0, s, camera.offX, camera.offY);
  ctx.drawImage(f.terrain, 0, 0);

  const cityById = new Map(world.cities.map((c) => [c.id, c]));
  const P = world.playerAsn;

  // Tier-1 backbones: consecutive PoP cities by id, faint and dashed.
  ctx.fillStyle = PALETTE.grey;
  for (const as of world.ases) {
    if (as.kind !== "tier1") continue;
    const ids = as.cities.slice().sort((a, b) => a - b);
    for (let i = 1; i < ids.length; i++) {
      const a = cityById.get(ids[i - 1] as number);
      const b = cityById.get(ids[i] as number);
      if (!a || !b) continue;
      const pa = cityPx(a);
      const pb = cityPx(b);
      plotLine(ctx, pa.x, pa.y, pb.x, pb.y, 1, { on: 2, off: 3 });
    }
  }

  // Player backbone: MST over PoPs, coloured by the worst utilisation of player links in either city.
  const pops = view.pops.map((id) => cityById.get(id)).filter((c) => c !== undefined);
  const worstUtil = new Map<number, number>();
  let totalLoad = 0;
  for (const l of world.links) {
    if (l.a !== P && l.b !== P) continue;
    const lv = view.links[l.id];
    if (!lv || lv.status === "removed") continue;
    totalLoad += lv.load;
    worstUtil.set(l.city, Math.max(worstUtil.get(l.city) ?? 0, lv.util));
  }
  const edges = mst(pops).map(([i, j]) => {
    const a = pops[i] as (typeof pops)[number];
    const b = pops[j] as (typeof pops)[number];
    return { a: cityPx(a), b: cityPx(b), util: Math.max(worstUtil.get(a.id) ?? 0, worstUtil.get(b.id) ?? 0) };
  });
  for (const e of edges) {
    ctx.fillStyle = utilColour(e.util);
    plotLine(ctx, Math.floor(e.a.x - 1), Math.floor(e.a.y - 1), Math.floor(e.b.x - 1), Math.floor(e.b.y - 1), 2, null);
  }

  // Packets moving along the backbone.
  const dots = Math.min(MAX_DOTS, Math.max(1, Math.round(totalLoad / MBPS_PER_DOT)));
  ctx.fillStyle = PALETTE.white;
  for (const e of edges) {
    for (let k = 0; k < dots; k++) {
      const t = (time / PACKET_MS + k / dots) % 1;
      ctx.fillRect(Math.round(e.a.x + (e.b.x - e.a.x) * t) - 1, Math.round(e.a.y + (e.b.y - e.a.y) * t) - 1, 2, 2);
    }
  }

  // Cities.
  const ixCities = new Set(world.ixes.map((x) => x.city));
  const popSet = new Set(view.pops);
  const home = world.ases.find((a) => a.asn === P)?.home;
  for (const c of world.cities) {
    const { x, y } = cityPx(c);
    if (ixCities.has(c.id)) drawCentred(ctx, SPRITES.ixFrame, x, y);
    drawCentred(ctx, SPRITES.city, x, y);
    if (popSet.has(c.id)) drawCentred(ctx, SPRITES.pop, x, y);
    if (c.id === home) drawSprite(ctx, SPRITES.flag, x, y - 3 - spriteSize(SPRITES.flag).h);
    if (c.id === f.selectedCity) drawCentred(ctx, SELECT, x, y);
  }

  // Blinking alert rings.
  if (Math.floor(time / BLINK_MS) % 2 === 0) {
    for (const id of alertCities(world, view)) {
      const c = cityById.get(id);
      if (c) {
        const { x, y } = cityPx(c);
        drawCentred(ctx, RING, x, y);
      }
    }
  }

  // Labels: at zoom >= 2, drawn at the base scale so text keeps its size while the map spreads out.
  if (camera.zoom >= 2) {
    const b = camera.base;
    for (const c of world.cities) {
      const centre = cityPx(c);
      const sp = mapToScreen(camera, centre.x, centre.y + 6);
      const lx = Math.round(sp.x / b - textWidth(c.name) / 2);
      const ly = Math.round(sp.y / b);
      ctx.setTransform(b, 0, 0, b, 0, 0);
      drawText(ctx, c.name, lx + 1, ly + 1, PALETTE.black);
      drawText(ctx, c.name, lx, ly, popSet.has(c.id) ? PALETTE.green : PALETTE.text);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** Nearest city to a logical map point within `maxPx` logical pixels, or null. */
export function cityAt(world: World, mx: number, my: number, maxPx = 6): number | null {
  let best: number | null = null;
  let bestD = maxPx * maxPx;
  for (const c of world.cities) {
    const p = cityPx(c);
    const d = (p.x - mx) ** 2 + (p.y - my) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = c.id;
    }
  }
  return best;
}
