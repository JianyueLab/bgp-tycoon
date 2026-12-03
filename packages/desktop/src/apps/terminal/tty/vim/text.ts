/** Character classes and display widths, as vim computes them. */

/** East Asian wide and fullwidth characters (and emoji), which take two cells. */
export function isWide(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3041 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xa000 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

/**
 * vim's `cls()`: 0 for blanks and the end of the line, 1 for punctuation, 2 for keyword characters ('iskeyword'
 * `@,48-57,_,192-255`), and a class of its own for CJK ideographs. With `big` (W, B, E) every non-blank is 1.
 */
export function charClass(ch: string | undefined, big: boolean): number {
  if (ch === undefined || ch === " " || ch === "\t" || ch === "") return 0;
  if (big) return 1;
  const cp = ch.codePointAt(0)!;
  if (cp < 0x100) return /[0-9A-Za-z_]/.test(ch) || cp >= 192 ? 2 : 1;
  if (cp >= 0x4e00 && cp <= 0x9fff) return 0x4e00;
  if (cp >= 0x3040 && cp <= 0x30ff) return 0x3040;
  return 2;
}

/** Cells a character takes at virtual column `vcol`: tabs to the next tab stop, `^X` for control characters. */
export function charCells(ch: string, vcol: number, tabstop: number, list: boolean): number {
  if (ch === "\t") return list ? 2 : tabstop - (vcol % tabstop);
  const cp = ch.codePointAt(0)!;
  if (cp < 0x20 || cp === 0x7f) return 2;
  return isWide(cp) ? 2 : 1;
}

/** Length of the character at `col` in UTF-16 code units (2 for a surrogate pair). */
export function charLen(s: string, col: number): number {
  const c = s.charCodeAt(col);
  return c >= 0xd800 && c <= 0xdbff && col + 1 < s.length ? 2 : 1;
}

/** Start of the character before `col`. */
export function prevCol(s: string, col: number): number {
  if (col <= 0) return 0;
  const c = s.charCodeAt(col - 1);
  return c >= 0xdc00 && c <= 0xdfff && col >= 2 ? col - 2 : col - 1;
}

/** Bytes of `s` in UTF-8, as vim counts columns and file sizes. */
export const utf8Length = (s: string): number => new TextEncoder().encode(s).length;
