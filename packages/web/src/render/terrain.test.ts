import { expect, test } from "bun:test";
import { generateWorld, MAP_H, MAP_W } from "@bgp-tycoon/engine";
import { generateTerrain, isLand } from "./terrain.ts";

test("terrain is deterministic, full size and land around every city", () => {
  for (let i = 0; i < 10; i++) {
    const seed = `terrain-${i}`;
    const { cities } = generateWorld(seed);
    const tiles = generateTerrain(seed, cities);
    expect(tiles.length).toBe(MAP_W * MAP_H);
    expect(generateTerrain(seed, cities)).toEqual(tiles);
    for (const c of cities) {
      for (let y = 0; y < MAP_H; y++) {
        for (let x = 0; x < MAP_W; x++) {
          if ((x - c.x) ** 2 + (y - c.y) ** 2 <= 36) expect(isLand(tiles[y * MAP_W + x]!)).toBe(true);
        }
      }
    }
    let land = 0;
    for (const t of tiles) if (isLand(t)) land++;
    expect(land / tiles.length).toBeGreaterThanOrEqual(0.25);
    expect(land / tiles.length).toBeLessThanOrEqual(0.75);
  }
});

test("different seeds give different terrain", () => {
  const a = generateTerrain("a", []);
  const b = generateTerrain("b", []);
  expect(a).not.toEqual(b);
});
