/** Character widths and the cell grid nano draws into, serialised as one ANSI frame. */

/** East Asian wide and fullwidth ranges, which a terminal draws two cells wide. */
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1f64f}\u{1f900}-\u{1f9ff}\u{20000}-\u{3fffd}]/u;

export const TABSIZE = 8;

/** Cells a character other than a tab takes: control characters show as ^X. */
export function charWidth(ch: string): number {
  const code = ch.codePointAt(0)!;
  if (code < 0x20 || code === 0x7f) return 2;
  return WIDE.test(ch) ? 2 : 1;
}

/** The display column just after `chars` (an array of characters), starting at column 0. */
export function columnOf(chars: readonly string[], end: number): number {
  let col = 0;
  for (let i = 0; i < end && i < chars.length; i++) {
    const ch = chars[i]!;
    col += ch === "\t" ? TABSIZE - (col % TABSIZE) : charWidth(ch);
  }
  return col;
}

/** The index of the character that covers display column `col` (or the line length when beyond it). */
export function indexAt(chars: readonly string[], col: number): number {
  let c = 0;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const w = ch === "\t" ? TABSIZE - (c % TABSIZE) : charWidth(ch);
    if (c + w > col) return i;
    c += w;
  }
  return chars.length;
}

/** Width of a string in cells, counting tabs from column 0. */
export const widthOf = (s: string): number => columnOf(Array.from(s), Infinity);

/** Styles of nano's interface on a colour terminal with the stock configuration. */
export const enum Style {
  Normal = 0,
  /** Title bar, status messages, prompt bar, key combos, the selection, the < and > marks. */
  Reverse = 1,
  /** Error messages: bold white on red. */
  Error = 2,
  /** A search match: black on bright yellow. */
  Spotlight = 3,
  /** Key combos in the help text (nanohelp syntax). */
  Cyan = 4,
  /** Quoted indicators in the help text. */
  BrightRed = 5,
  /** Syntax colours (see `GROUP_STYLE` in editor.ts). */
  Comment = 6,
  Keyword = 7,
  String = 8,
  Number = 9,
  Type = 10,
}

const SGR: Record<Style, string> = {
  [Style.Normal]: "\x1b[0m",
  [Style.Reverse]: "\x1b[0;7m",
  [Style.Error]: "\x1b[0;1;37;41m",
  [Style.Spotlight]: "\x1b[0;30;103m",
  [Style.Cyan]: "\x1b[0;36m",
  [Style.BrightRed]: "\x1b[0;91m",
  [Style.Comment]: "\x1b[0;36m",
  [Style.Keyword]: "\x1b[0;32m",
  [Style.String]: "\x1b[0;33m",
  [Style.Number]: "\x1b[0;35m",
  [Style.Type]: "\x1b[0;94m",
};

/** One screen row of cells; a wide character's second cell holds "". */
export class Grid {
  readonly ch: string[][];
  readonly st: Style[][];
  /** Where the cursor goes; the frame hides it when not visible, as nano does while it shows a match or help. */
  cursor: { row: number; col: number; visible: boolean } | null = null;

  constructor(
    readonly cols: number,
    readonly rows: number,
  ) {
    this.ch = Array.from({ length: rows }, () => Array<string>(cols).fill(" "));
    this.st = Array.from({ length: rows }, () => Array<Style>(cols).fill(Style.Normal));
  }

  /** Fills a whole row with spaces in a style. */
  fill(row: number, style: Style): void {
    if (row < 0 || row >= this.rows) return;
    this.ch[row]!.fill(" ");
    this.st[row]!.fill(style);
  }

  /**
   * Writes `s` at (row, col), at most up to column `limit`, and returns the column after it. A wide
   * character that does not fit is not drawn.
   */
  put(row: number, col: number, s: string, style: Style, limit = this.cols): number {
    if (row < 0 || row >= this.rows) return col;
    const chs = this.ch[row]!;
    const sts = this.st[row]!;
    for (const c of s) {
      const w = charWidth(c);
      if (col + w > limit) break;
      chs[col] = c;
      sts[col] = style;
      if (w === 2) {
        chs[col + 1] = "";
        sts[col + 1] = style;
      }
      col += w;
    }
    return col;
  }

  /** Sets the style of a single cell. */
  paint(row: number, col: number, style: Style): void {
    if (row >= 0 && row < this.rows && col >= 0 && col < this.cols) this.st[row]![col] = style;
  }

  toAnsi(): string {
    let out = "\x1b[?25l";
    for (let r = 0; r < this.rows; r++) {
      out += `\x1b[${r + 1};1H`;
      let cur: Style | -1 = -1;
      for (let c = 0; c < this.cols; c++) {
        const ch = this.ch[r]![c]!;
        if (ch === "") continue;
        const st = this.st[r]![c]!;
        if (st !== cur) {
          out += SGR[st];
          cur = st;
        }
        out += ch;
      }
      out += "\x1b[0m";
    }
    if (this.cursor) out += `\x1b[${this.cursor.row + 1};${this.cursor.col + 1}H${this.cursor.visible ? "\x1b[?25h" : ""}`;
    return out;
  }
}
