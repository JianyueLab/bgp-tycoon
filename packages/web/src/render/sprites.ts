import { PALETTE, type PaletteColour } from "./palette.ts";

/** A pixel matrix: one character per pixel, `.` transparent, others looked up in `colours`. */
export interface Sprite {
  rows: readonly string[];
  colours: Readonly<Record<string, PaletteColour>>;
}

export const SPRITES = {
  /** 7×7 city block. */
  city: {
    rows: [".kkkkk.", "kwwkwwk", "kwwkwwk", "kkkkkkk", "kwkwwwk", "kwkwwwk", ".kkkkk."],
    colours: { k: PALETTE.black, w: PALETTE.text },
  },
  /** 9×9 frame drawn around an IX city. */
  ixFrame: {
    rows: ["cc.....cc", "c.......c", ".........", ".........", ".........", ".........", ".........", "c.......c", "cc.....cc"],
    colours: { c: PALETTE.cyan },
  },
  /** 3×3 filled marker for a player PoP, drawn over the city. */
  pop: {
    rows: ["kgk", "ggg", "kgk"],
    colours: { k: PALETTE.greenDark, g: PALETTE.green },
  },
  /** 5×6 flag on the home city; pole at column 0. */
  flag: {
    rows: ["kaaaa", "kaaaa", "kaaa.", "k....", "k....", "k...."],
    colours: { k: PALETTE.white, a: PALETTE.amber },
  },
} as const satisfies Record<string, Sprite>;

export function spriteSize(s: Sprite): { w: number; h: number } {
  return { w: s.rows[0]?.length ?? 0, h: s.rows.length };
}

/** Draw with the top-left pixel at (x, y), merging horizontal runs of one colour. */
export function drawSprite(ctx: CanvasRenderingContext2D, s: Sprite, x: number, y: number): void {
  s.rows.forEach((row, sy) => {
    let sx = 0;
    while (sx < row.length) {
      const ch = row[sx] as string;
      let end = sx + 1;
      while (end < row.length && row[end] === ch) end++;
      const colour = s.colours[ch];
      if (colour !== undefined) {
        ctx.fillStyle = colour;
        ctx.fillRect(x + sx, y + sy, end - sx, 1);
      }
      sx = end;
    }
  });
}
