import type { World } from "@bgp-tycoon/core";
import { mapToScreen, scaleOf, TILE_PX, type Camera } from "../../camera.ts";
import { drawText, GLYPH_H, textWidth } from "../../render/font.ts";
import { PALETTE, type PaletteColour } from "../../render/palette.ts";
import { drawSprite, SPRITES, spriteSize, type Sprite } from "../../render/sprites.ts";
import type { View } from "../protocol.ts";

/** World: the whole map with the player network bright. Network: only the player's routers, links and sessions. */
export type MapMode = "world" | "network";

const UTIL_AMBER = 0.7;
const UTIL_RED = 0.9;
const BLINK_MS = 400;
/** Logical pixels from a city centre to each of its datacenters (by order within the city). */
const DC_OFFSETS = [{ x: -7, y: 0 }, { x: 7, y: 0 }, { x: 0, y: 7 }] as const;
/** Logical pixels between routers in one datacenter. */
const ROUTER_STEP = 4;

const RING: Sprite = {
  rows: ["...rrrrr...", "..r.....r..", ".r.......r.", "r.........r", "r.........r", "r.........r", "r.........r", "r.........r", ".r.......r.", "..r.....r..", "...rrrrr..."],
  colours: { r: PALETTE.red },
};
const SELECT: Sprite = {
  rows: ["aa...aa", "a.....a", ".......", ".......", ".......", "a.....a", "aa...aa"],
  colours: { a: PALETTE.amber },
};
const ROUTER: Sprite = { rows: ["kkk", "kgk", "kkk"], colours: { k: PALETTE.greenDark, g: PALETTE.green } };

export interface FrameInput {
  mode: MapMode;
  world: World;
  view: View;
  camera: Camera;
  /** Milliseconds, any monotonic origin. */
  time: number;
  /** Offscreen terrain at logical resolution. */
  terrain: CanvasImageSource;
  selectedRouter: number | null;
}

interface Point { x: number; y: number }

/** Centre of a city in logical pixels. */
export function cityPx(c: { x: number; y: number }): Point {
  return { x: c.x * TILE_PX + TILE_PX / 2, y: c.y * TILE_PX + TILE_PX / 2 };
}

/** Where a datacenter's mark sits: next to its city, by its order among the city's datacenters. */
export function datacenterPx(w: World, dc: number): Point {
  const d = w.datacenters[dc]!;
  const k = w.datacenters.filter((x) => x.city === d.city && x.id < d.id).length;
  const c = cityPx(w.cities[d.city]!);
  const o = DC_OFFSETS[k % DC_OFFSETS.length]!;
  return { x: c.x + o.x, y: c.y + o.y };
}

/** A player router: at its datacenter, routers of one datacenter spread outwards from the city. */
export function routerPx(w: World, router: number): Point {
  const r = w.routers[router]!;
  const p = datacenterPx(w, r.datacenter);
  const j = w.routers.filter((x) => x.asn === w.playerAsn && x.datacenter === r.datacenter && x.id < r.id).length;
  const c = cityPx(w.cities[w.datacenters[r.datacenter]!.city]!);
  const dir = p.x < c.x ? -1 : 1;
  return { x: p.x + dir * j * ROUTER_STEP, y: p.y };
}

/** Green below 70 % utilisation, amber below 90 %, red above. */
export function utilColour(util: number): PaletteColour {
  if (util < UTIL_AMBER) return PALETTE.green;
  if (util < UTIL_RED) return PALETTE.amber;
  return PALETTE.red;
}

/** Bresenham line of `size`×`size` squares; `dash` draws `on` pixels then skips `off`. */
function plotLine(ctx: CanvasRenderingContext2D, a: Point, b: Point, size: number, dash: { on: number; off: number } | null): void {
  const x1 = Math.round(b.x);
  const y1 = Math.round(b.y);
  let x = Math.round(a.x);
  let y = Math.round(a.y);
  const dx = Math.abs(x1 - x);
  const dy = -Math.abs(y1 - y);
  const sx = x < x1 ? 1 : -1;
  const sy = y < y1 ? 1 : -1;
  let err = dx + dy;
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

function drawCentred(ctx: CanvasRenderingContext2D, s: Sprite, p: Point): void {
  const { w, h } = spriteSize(s);
  drawSprite(ctx, s, Math.round(p.x) - Math.floor(w / 2), Math.round(p.y) - Math.floor(h / 2));
}

const routerCity = (w: World, router: number): number | null => {
  const r = w.routers[router];
  return r ? w.datacenters[r.datacenter]!.city : null;
};

/** Cities touched by active events: cut links' ends, the IX city, the DDoS target's router, edited AI routers. */
export function alertCities(w: World, view: View): Set<number> {
  const out = new Set<number>();
  const add = (city: number | null | undefined) => city !== null && city !== undefined && out.add(city);
  for (const ev of view.events) {
    const link = ev.link === null ? undefined : w.links[ev.link];
    if (link) {
      add(routerCity(w, link.a.router));
      add(routerCity(w, link.b.router));
    }
    if (ev.ix !== null) add(w.ixes[ev.ix]?.city);
    const customer = view.assets.customers.find((c) => c.id === ev.customer);
    if (customer) add(customer.city);
    for (const e of ev.edits) add(routerCity(w, e.router));
  }
  return out;
}

/** Long-haul AI links, one per city pair: the backbones of the other networks. */
function aiBackbones(w: World): [Point, Point][] {
  const seen = new Set<string>();
  const out: [Point, Point][] = [];
  for (const l of w.links) {
    const ra = w.routers[l.a.router]!;
    const rb = w.routers[l.b.router]!;
    if (ra.asn === w.playerAsn || rb.asn === w.playerAsn) continue;
    const ca = routerCity(w, ra.id)!;
    const cb = routerCity(w, rb.id)!;
    if (ca === cb) continue;
    const key = ca < cb ? `${ca}-${cb}` : `${cb}-${ca}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([cityPx(w.cities[ca]!), cityPx(w.cities[cb]!)]);
  }
  return out;
}

/** The far end of a player link: the other player router, or the counterpart's city. */
function linkEnds(w: World, linkId: number): [Point, Point] | null {
  const l = w.links[linkId];
  if (!l) return null;
  const end = (router: number) => (w.routers[router]!.asn === w.playerAsn ? routerPx(w, router) : cityPx(w.cities[routerCity(w, router)!]!));
  return [end(l.a.router), end(l.b.router)];
}

function drawLabel(ctx: CanvasRenderingContext2D, camera: Camera, text: string, at: Point, colour: PaletteColour): void {
  const b = camera.base;
  const sp = mapToScreen(camera, at.x, at.y);
  const lx = Math.round(sp.x / b - textWidth(text) / 2);
  const ly = Math.round(sp.y / b);
  ctx.setTransform(b, 0, 0, b, 0, 0);
  drawText(ctx, text, lx + 1, ly + 1, PALETTE.black);
  drawText(ctx, text, lx, ly, colour);
}

/** Draws one frame into a canvas sized to the camera viewport. */
export function drawFrame(ctx: CanvasRenderingContext2D, f: FrameInput): void {
  const { world: w, view, camera, time, mode } = f;
  const s = scaleOf(camera);
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = PALETTE.black;
  ctx.fillRect(0, 0, camera.viewW, camera.viewH);
  ctx.setTransform(s, 0, 0, s, camera.offX, camera.offY);
  ctx.drawImage(f.terrain, 0, 0);

  const mine = playerRouterIds(w);
  const popCities = new Set(mine.map((id) => routerCity(w, id)!));

  if (mode === "world") {
    ctx.fillStyle = PALETTE.grey;
    for (const [a, b] of aiBackbones(w)) plotLine(ctx, a, b, 1, { on: 2, off: 3 });
  }

  // Player links, coloured by utilisation; down links dashed red.
  for (const lv of view.links) {
    const ends = linkEnds(w, lv.id);
    if (!ends) continue;
    ctx.fillStyle = lv.up ? utilColour(lv.util) : PALETTE.red;
    plotLine(ctx, ends[0], ends[1], mode === "network" ? 2 : 1, lv.up ? null : { on: 2, off: 2 });
  }

  // Sessions (network view): dotted from the router to the peer router (iBGP) or the peer's city; red unless Established.
  if (mode === "network") {
    for (const sv of view.sessions) {
      if (sv.peerRouter === null || !w.routers[sv.router]) continue;
      const peer = w.routers[sv.peerRouter];
      if (!peer) continue;
      const to = peer.asn === w.playerAsn ? routerPx(w, peer.id) : cityPx(w.cities[routerCity(w, peer.id)!]!);
      ctx.fillStyle = sv.state === "Established" ? PALETTE.cyan : PALETTE.red;
      plotLine(ctx, routerPx(w, sv.router), to, 1, { on: 1, off: 2 });
    }
  }

  // Cities and datacenters.
  const ixCities = new Set(w.ixes.map((x) => x.city));
  for (const c of w.cities) {
    const p = cityPx(c);
    if (mode === "world") {
      if (ixCities.has(c.id)) drawCentred(ctx, SPRITES.ixFrame, p);
      drawCentred(ctx, SPRITES.city, p);
      if (popCities.has(c.id)) drawCentred(ctx, SPRITES.pop, p);
    } else {
      ctx.fillStyle = popCities.has(c.id) ? PALETTE.text : PALETTE.grey;
      ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, 3, 3);
    }
  }
  if (mode === "world") {
    ctx.fillStyle = PALETTE.grey;
    for (const d of w.datacenters) {
      const p = datacenterPx(w, d.id);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2);
    }
  }

  // Player routers.
  for (const id of mine) {
    const p = routerPx(w, id);
    drawCentred(ctx, ROUTER, p);
    if (id === f.selectedRouter) drawCentred(ctx, SELECT, p);
  }

  if (Math.floor(time / BLINK_MS) % 2 === 0) {
    for (const id of alertCities(w, view)) drawCentred(ctx, RING, cityPx(w.cities[id]!));
  }

  // Labels at zoom >= 2, drawn at the base scale so text keeps its size while the map spreads out.
  if (camera.zoom >= 2) {
    if (mode === "world") {
      for (const c of w.cities) {
        const p = cityPx(c);
        drawLabel(ctx, camera, c.name, { x: p.x, y: p.y + 6 }, popCities.has(c.id) ? PALETTE.green : PALETTE.text);
      }
    } else {
      // Routers of one datacenter sit a few pixels apart: stack their labels one text line apart instead.
      const line = (GLYPH_H + 2) / camera.zoom;
      for (const id of mine) {
        const r = w.routers[id]!;
        const j = mine.filter((o) => o < id && w.routers[o]!.datacenter === r.datacenter).length;
        const p = routerPx(w, id);
        drawLabel(ctx, camera, r.hostname.split(".").slice(0, 2).join("."), { x: p.x, y: p.y + 4 + j * line }, id === f.selectedRouter ? PALETTE.amber : PALETTE.green);
      }
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function playerRouterIds(w: World): number[] {
  return w.routers.filter((r) => r.asn === w.playerAsn).map((r) => r.id);
}

/** The player router nearest a logical map point within `maxPx` logical pixels, or null. */
export function routerAt(w: World, mx: number, my: number, maxPx = 3): number | null {
  let best: number | null = null;
  let bestD = maxPx * maxPx;
  for (const id of playerRouterIds(w)) {
    const p = routerPx(w, id);
    const d = (p.x - mx) ** 2 + (p.y - my) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}
