import { expect, test } from "bun:test";
import { drawText, GLYPHS, GLYPH_H, GLYPH_W, textWidth } from "./font.ts";
import { PALETTE, PALETTE_COLOURS } from "./palette.ts";
import { SPRITES } from "./sprites.ts";

test("palette has 16 to 24 colours", () => {
  expect(PALETTE_COLOURS.length).toBeGreaterThanOrEqual(16);
  expect(PALETTE_COLOURS.length).toBeLessThanOrEqual(24);
  expect(new Set(PALETTE_COLOURS).size).toBe(PALETTE_COLOURS.length);
});

test("font covers letters, digits and symbols with 5×7 glyphs", () => {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$.,:-/%·▶ ";
  for (const ch of chars) {
    const g = GLYPHS[ch];
    expect(g, ch).toBeDefined();
    expect(g!.length).toBe(GLYPH_H);
    for (const row of g!) expect(row.length).toBe(GLYPH_W);
  }
  expect(textWidth("AB")).toBe(2 * (GLYPH_W + 1) - 1);
});

test("drawText only uses palette colours and draws lit pixels", () => {
  const styles: unknown[] = [];
  let rects = 0;
  const ctx = {
    set fillStyle(v: unknown) {
      styles.push(v);
    },
    fillRect() {
      rects++;
    },
  } as unknown as CanvasRenderingContext2D;
  drawText(ctx, "Port Selm $1,234 ▶", 3, 4, PALETTE.green);
  drawText(ctx, "x", 0, 0, PALETTE.amber);
  expect(rects).toBeGreaterThan(0);
  expect(styles.length).toBeGreaterThan(0);
  for (const s of styles) expect(PALETTE_COLOURS as readonly unknown[]).toContain(s);
});

test("sprites use only palette colours", () => {
  for (const sprite of Object.values(SPRITES)) {
    for (const row of sprite.rows) expect(row.length).toBe(sprite.rows[0]!.length);
    for (const c of Object.values(sprite.colours)) expect(PALETTE_COLOURS).toContain(c);
  }
});
