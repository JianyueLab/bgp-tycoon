/** The terminal pager for `man` and `less`: a less-like full-screen view on the alternate screen. */
import { compileRegex, RegexError } from "@bgp-tycoon/persona/regex";
import type { Key } from "./line.ts";

const ENTER_ALT = "\x1b[?1049h";
const LEAVE_ALT = "\x1b[?1049l";
const HOME_CLEAR = "\x1b[H\x1b[2J";
const REVERSE = "\x1b[7m";
const NORMAL = "\x1b[0m";
const HINT = "space next, b back, / ? search, n N next match, q quit";

/** East Asian wide and fullwidth ranges, which a terminal draws two cells wide. */
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u;
/** Characters that must not start a row (closing brackets and punctuation, small kana, the long vowel mark). */
const NO_START = /[、。，．・：；？！）」』】〕〉》｝ゝゞーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]/u;

const cells = (ch: string): number => (WIDE.test(ch) ? 2 : 1);

/** Width of `s` in terminal cells. */
const textWidth = (s: string): number => Array.from(s).reduce((n, ch) => n + cells(ch), 0);

/** The longest start of `s` at most `cols` cells wide. */
function fit(s: string, cols: number): string {
  let n = 0;
  let end = 0;
  for (const ch of s) {
    n += cells(ch);
    if (n > cols) break;
    end += ch.length;
  }
  return s.slice(0, end);
}

/**
 * Where to cut a row that is too wide: the furthest break that fits in `cols` cells and leaves more than
 * `indent` characters, at a space or between two characters of which one is wide, but never before closing
 * punctuation. Without one, as many characters as fit (at least one).
 */
function cutAt(row: string, cols: number, indent: number): number {
  const chars = Array.from(row);
  let width = 0;
  let offset = 0;
  let fits = 0;
  let best = -1;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const prev = chars[i - 1];
    if (i > 0 && offset > indent && (ch === " " || ((WIDE.test(ch) || WIDE.test(prev!)) && prev !== " " && !NO_START.test(ch)))) best = offset;
    width += cells(ch);
    if (width > cols) break;
    offset += ch.length;
    fits = offset;
  }
  return best > 0 ? best : Math.max(fits, chars[0]!.length);
}

/** A screen row of wrapped text and the index of the source line it came from. */
export interface Row {
  text: string;
  src: number;
}

/**
 * Splits `text` into screen rows of at most `cols` cells, breaking at spaces where it can, and between
 * wide (CJK) characters. Continuation rows keep the line's indentation, or hang under the last column of a
 * two-column row (text after a run of two or more spaces, as in help tables); words longer than a row are cut.
 */
export function wrapRows(text: string, cols: number): Row[] {
  const out: Row[] = [];
  text
    .replace(/\n$/, "")
    .split("\n")
    .forEach((line, src) => {
      const lead = /^ */.exec(line)![0].length;
      let hang = lead;
      if (textWidth(line) > cols) for (const m of fit(line, cols).matchAll(/\S( {2,})(?=\S)/g)) hang = textWidth(line.slice(0, m.index + 1 + m[1]!.length));
      const indent = " ".repeat(hang <= Math.floor(cols * 0.6) ? hang : Math.min(lead, Math.floor(cols / 2)));
      let rest = line;
      while (textWidth(rest) > cols) {
        const cut = cutAt(rest, cols, indent.length);
        out.push({ text: rest.slice(0, cut).trimEnd(), src });
        rest = indent + rest.slice(cut).trimStart();
      }
      out.push({ text: rest, src });
    });
  return out;
}

/** `wrapRows` without the source lines. */
export const wrapLines = (text: string, cols: number): string[] => wrapRows(text, cols).map((r) => r.text);

/**
 * One pager session, as less: `open()` returns what to write first; `key()` returns what to write for a key
 * and whether the pager has closed (then the output also leaves the alternate screen).
 */
export class Pager {
  #rows: Row[];
  #cols: number;
  #height: number;
  #top = 0;
  /** Search text being typed after `/` or `?`, or null when not typing one. */
  #typing: string | null = null;
  #typingDir: 1 | -1 = 1;
  #re: RegExp | null = null;
  #dir: 1 | -1 = 1;
  #lastMatch: number | null = null;
  #message: string | null = null;

  constructor(
    private readonly title: string,
    private readonly text: string,
    cols: number,
    rows: number,
    private readonly caseless?: "smart" | "always",
  ) {
    this.#cols = cols;
    this.#height = rows;
    this.#rows = wrapRows(text, Math.max(1, cols));
  }

  /** Screen rows of the text. */
  get lines(): string[] {
    return this.#rows.map((r) => r.text);
  }

  /** First row on screen (0-based). */
  get top(): number {
    return this.#top;
  }

  get #body(): number {
    return Math.max(1, this.#height - 1);
  }

  get #maxTop(): number {
    return Math.max(0, this.#rows.length - this.#body);
  }

  open(): string {
    return ENTER_ALT + this.#draw();
  }

  /** The terminal changed size: wraps the text again and keeps the top row's source line at the top. */
  resize(cols: number, rows: number): string {
    const src = this.#rows[this.#top]?.src ?? 0;
    this.#cols = cols;
    this.#height = rows;
    this.#rows = wrapRows(this.text, Math.max(1, cols));
    this.#lastMatch = null;
    this.#top = Math.min(Math.max(0, this.#rows.findIndex((r) => r.src === src)), this.#maxTop);
    return this.#draw();
  }

  key(key: Key): { out: string; done: boolean } {
    if (key.kind === "text") {
      let out = "";
      for (const ch of key.text) {
        const r = this.#char(ch);
        if (r.done) return { out: out + r.out, done: true };
        // A key that draws nothing must not discard the redraw of an earlier one.
        out = r.out || out;
      }
      return { out, done: false };
    }
    if (this.#typing !== null) {
      if (key.kind === "enter") return this.#search();
      if (key.kind === "backspace") this.#typing = this.#typing === "" ? null : this.#typing.slice(0, -1);
      else if (key.kind === "ctrl" && key.char === "c") this.#typing = null;
      return { out: this.#draw(), done: false };
    }
    this.#message = null;
    switch (key.kind) {
      case "enter":
      case "down":
        return this.#scroll(this.#top + 1);
      case "up":
        return this.#scroll(this.#top - 1);
      case "pageDown":
        return this.#scroll(this.#top + this.#body);
      case "pageUp":
        return this.#scroll(this.#top - this.#body);
      case "home":
        return this.#scroll(0);
      case "end":
        return this.#scroll(this.#maxTop);
      case "ctrl":
        if (key.char === "c") return { out: LEAVE_ALT, done: true };
    }
    return { out: "", done: false };
  }

  #char(ch: string): { out: string; done: boolean } {
    if (this.#typing !== null) {
      this.#typing += ch;
      return { out: this.#draw(), done: false };
    }
    this.#message = null;
    switch (ch) {
      case " ":
      case "f":
        return this.#scroll(this.#top + this.#body);
      case "b":
        return this.#scroll(this.#top - this.#body);
      case "j":
        return this.#scroll(this.#top + 1);
      case "k":
        return this.#scroll(this.#top - 1);
      case "g":
        return this.#scroll(0);
      case "G":
        return this.#scroll(this.#maxTop);
      case "/":
      case "?":
        this.#typing = "";
        this.#typingDir = ch === "/" ? 1 : -1;
        return { out: this.#draw(), done: false };
      case "n":
        return this.#next(this.#dir);
      case "N":
        return this.#next(this.#dir === 1 ? -1 : 1);
      case "q":
        return { out: LEAVE_ALT, done: true };
    }
    return { out: "", done: false };
  }

  #scroll(top: number): { out: string; done: boolean } {
    this.#top = Math.min(Math.max(0, top), this.#maxTop);
    return { out: this.#draw(), done: false };
  }

  #search(): { out: string; done: boolean } {
    const typed = this.#typing ?? "";
    this.#typing = null;
    this.#dir = this.#typingDir;
    // An empty search repeats the last pattern, as in less.
    if (typed !== "") {
      const icase = this.caseless === "always" || (this.caseless === "smart" && !/[A-Z]/.test(typed));
      try {
        this.#re = compileRegex(typed, { extended: true, icase, global: true });
      } catch (e) {
        this.#message = e instanceof RegexError ? e.message : "Invalid pattern";
        return { out: this.#draw(), done: false };
      }
      this.#lastMatch = null;
    }
    return this.#next(this.#dir);
  }

  /**
   * Moves to the next (`dir` 1) or previous (-1) row matching the pattern. Forward searches start after the top row,
   * or after the last match while it is on screen; backward searches start above the top row.
   */
  #next(dir: 1 | -1): { out: string; done: boolean } {
    const re = this.#re;
    if (!re) {
      this.#message = "No previous search pattern";
      return { out: this.#draw(), done: false };
    }
    const shown = this.#lastMatch !== null && this.#lastMatch >= this.#top && this.#lastMatch < this.#top + this.#body;
    const from = dir === 1 ? (shown ? this.#lastMatch! : this.#top) + 1 : this.#top - 1;
    for (let i = from; i >= 0 && i < this.#rows.length; i += dir) {
      re.lastIndex = 0;
      if (re.test(this.#rows[i]!.text)) {
        this.#lastMatch = i;
        return this.#scroll(i);
      }
    }
    this.#message = "Pattern not found";
    return { out: this.#draw(), done: false };
  }

  #highlight(line: string): string {
    if (!this.#re) return line;
    this.#re.lastIndex = 0;
    return line.replace(this.#re, (m) => (m === "" ? m : `${REVERSE}${m}${NORMAL}`));
  }

  #status(): string {
    if (this.#typing !== null) return `${this.#typingDir === 1 ? "/" : "?"}${this.#typing}`;
    const last = Math.min(this.#rows.length, this.#top + this.#body);
    const where = `${this.title} lines ${this.#top + 1}-${last}/${this.#rows.length}${last >= this.#rows.length ? " (END)" : ""}`;
    const text = this.#message ? `${this.#message} — ${where}` : `${where} — ${HINT}`;
    return `${REVERSE}${fit(text, this.#cols)}${NORMAL}`;
  }

  #draw(): string {
    const rows = this.#rows.slice(this.#top, this.#top + this.#body).map((r) => this.#highlight(r.text));
    while (rows.length < this.#body) rows.push("~");
    return `${HOME_CLEAR}${rows.join("\r\n")}\r\n${this.#status()}`;
  }
}
