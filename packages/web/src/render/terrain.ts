import type { City } from "@bgp-tycoon/core";
import { hashString, MAP_H, MAP_W } from "@bgp-tycoon/engine";
import { TILE_PX } from "../camera.ts";
import { PALETTE, type PaletteColour } from "./palette.ts";

export const TILE = { water: 0, shallow: 1, land: 2, hill: 3, mountain: 4 } as const;
export type Tile = (typeof TILE)[keyof typeof TILE];

/** Tiles within this many tiles (Euclidean) of a city are always land. */
const CITY_LAND_RADIUS = 6;
/** Lattice spacing in tiles and weight per octave. */
const OCTAVES = [
  { step: 16, weight: 4 },
  { step: 8, weight: 2 },
  { step: 4, weight: 1 },
] as const;
const THRESHOLD = { shallow: 0.4, land: 0.47, hill: 0.62, mountain: 0.72 } as const;

export function isLand(t: number): boolean {
  return t >= TILE.land;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** murmur3 fmix32: FNV-1a of keys differing only in the last characters is nearly linear, which shows as stripes. */
function fmix32(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Seeded value noise, 3 octaves, with a falloff toward the map edge so the land reads as a continent.
 * Web-only: not part of the sim, so floats are fine here.
 */
export function generateTerrain(seed: string, cities: readonly City[]): Uint8Array {
  const lattice = new Map<string, number>();
  const at = (x: number, y: number): number => {
    const key = `${x},${y}`;
    let v = lattice.get(key);
    if (v === undefined) {
      v = fmix32(hashString(`${seed}:terrain:${key}`)) / 0xffffffff;
      lattice.set(key, v);
    }
    return v;
  };
  const totalWeight = OCTAVES.reduce((s, o) => s + o.weight, 0);
  const tiles = new Uint8Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      let n = 0;
      OCTAVES.forEach(({ step, weight }, o) => {
        // Offset each octave's lattice so octaves do not share values.
        const off = o * 1000;
        const gx = Math.floor(x / step);
        const gy = Math.floor(y / step);
        const fx = smooth((x - gx * step) / step);
        const fy = smooth((y - gy * step) / step);
        const top = at(gx + off, gy) * (1 - fx) + at(gx + off + 1, gy) * fx;
        const bottom = at(gx + off, gy + 1) * (1 - fx) + at(gx + off + 1, gy + 1) * fx;
        n += (top * (1 - fy) + bottom * fy) * weight;
      });
      n /= totalWeight;
      const ex = Math.abs((x + 0.5) / MAP_W - 0.5) * 2;
      const ey = Math.abs((y + 0.5) / MAP_H - 0.5) * 2;
      const edge = Math.max(ex, ey);
      n += 0.1 - 0.35 * edge * edge;
      let t: Tile = TILE.water;
      if (n >= THRESHOLD.mountain) t = TILE.mountain;
      else if (n >= THRESHOLD.hill) t = TILE.hill;
      else if (n >= THRESHOLD.land) t = TILE.land;
      else if (n >= THRESHOLD.shallow) t = TILE.shallow;
      tiles[y * MAP_W + x] = t;
    }
  }
  const r2 = CITY_LAND_RADIUS * CITY_LAND_RADIUS;
  for (const c of cities) {
    for (let y = Math.max(0, c.y - CITY_LAND_RADIUS); y <= Math.min(MAP_H - 1, c.y + CITY_LAND_RADIUS); y++) {
      for (let x = Math.max(0, c.x - CITY_LAND_RADIUS); x <= Math.min(MAP_W - 1, c.x + CITY_LAND_RADIUS); x++) {
        const i = y * MAP_W + x;
        if ((x - c.x) ** 2 + (y - c.y) ** 2 <= r2 && !isLand(tiles[i] as number)) tiles[i] = TILE.land;
      }
    }
  }
  return tiles;
}

/** Per-pixel texture bit, deterministic in position. */
const speck = (x: number, y: number, mod: number) => ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0) % mod === 0;

function tileAt(tiles: Uint8Array, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return TILE.water;
  return tiles[y * MAP_W + x] as number;
}

/** Draw every tile as TILE_PX×TILE_PX logical pixels; call once into an offscreen canvas. */
export function drawTerrain(ctx: CanvasRenderingContext2D, tiles: Uint8Array): void {
  for (let ty = 0; ty < MAP_H; ty++) {
    for (let tx = 0; tx < MAP_W; tx++) {
      const t = tileAt(tiles, tx, ty);
      const coast =
        isLand(t) &&
        [tileAt(tiles, tx - 1, ty), tileAt(tiles, tx + 1, ty), tileAt(tiles, tx, ty - 1), tileAt(tiles, tx, ty + 1)].some((n) => !isLand(n));
      let base: PaletteColour;
      let detail: PaletteColour;
      let mod: number;
      switch (t) {
        case TILE.water:
          [base, detail, mod] = [PALETTE.deepWater, PALETTE.water, 17];
          break;
        case TILE.shallow:
          [base, detail, mod] = [PALETTE.water, PALETTE.shallow, 5];
          break;
        case TILE.land:
          [base, detail, mod] = coast ? [PALETTE.sand, PALETTE.grass, 4] : [PALETTE.grass, PALETTE.grassDark, 5];
          break;
        case TILE.hill:
          [base, detail, mod] = [PALETTE.hill, PALETTE.grass, 4];
          break;
        default:
          [base, detail, mod] = [PALETTE.rock, PALETTE.snow, 6];
      }
      const px = tx * TILE_PX;
      const py = ty * TILE_PX;
      ctx.fillStyle = base;
      ctx.fillRect(px, py, TILE_PX, TILE_PX);
      ctx.fillStyle = detail;
      for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) if (speck(px + x, py + y, mod)) ctx.fillRect(px + x, py + y, 1, 1);
    }
  }
}
