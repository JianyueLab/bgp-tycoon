/** The terminal pager for `man`: a less-like full-screen view on the alternate screen. */
import type { Key } from "./line.ts";

const ENTER_ALT = "\x1b[?1049h";
const LEAVE_ALT = "\x1b[?1049l";
const HOME_CLEAR = "\x1b[H\x1b[2J";
const REVERSE = "\x1b[7m";
const NORMAL = "\x1b[0m";
const HINT = "space next, b back, / search, n next match, q quit";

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

/**
 * Splits `text` into screen rows of at most `cols` cells, breaking at spaces where it can, and between
 * wide (CJK) characters. Continuation rows keep the line's indentation, or hang under the last column of a
 * two-column row (text after a run of two or more spaces, as in help tables); words longer than a row are cut.
 */
export function wrapLines(text: string, cols: number): string[] {
  const out: string[] = [];
  for (const line of text.replace(/\n$/, "").split("\n")) {
    const lead = /^ */.exec(line)![0].length;
    let hang = lead;
    if (textWidth(line) > cols) for (const m of fit(line, cols).matchAll(/\S( {2,})(?=\S)/g)) hang = textWidth(line.slice(0, m.index + 1 + m[1]!.length));
    const indent = " ".repeat(hang <= Math.floor(cols * 0.6) ? hang : Math.min(lead, Math.floor(cols / 2)));
    let rest = line;
    while (textWidth(rest) > cols) {
      const cut = cutAt(rest, cols, indent.length);
      out.push(rest.slice(0, cut).trimEnd());
      rest = indent + rest.slice(cut).trimStart();
    }
    out.push(rest);
  }
  return out;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * One pager session. `open()` returns what to write first; `key()` returns what to write for a key
 * and whether the pager has closed (then the output also leaves the alternate screen).
 */
export class Pager {
  readonly lines: string[];
  #top = 0;
  /** Search text being typed after `/`, or null when not typing one. */
  #typing: string | null = null;
  #pattern: string | null = null;
  #lastMatch: number | null = null;
  #message: string | null = null;

  constructor(
    private readonly title: string,
    text: string,
    private readonly cols: number,
    private readonly rows: number,
  ) {
    this.lines = wrapLines(text, Math.max(1, cols));
  }

  /** First line on screen (0-based). */
  get top(): number {
    return this.#top;
  }

  get #body(): number {
    return Math.max(1, this.rows - 1);
  }

  get #maxTop(): number {
    return Math.max(0, this.lines.length - this.#body);
  }

  open(): string {
    return ENTER_ALT + this.#draw();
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
    switch (key.kind) {
      case "enter":
      case "down":
        return this.#scroll(this.#top + 1);
      case "up":
        return this.#scroll(this.#top - 1);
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
        this.#typing = "";
        return { out: this.#draw(), done: false };
      case "n":
        return this.#next(1);
      case "N":
        return this.#next(-1);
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
    // An empty search repeats the last pattern, as in less.
    if (typed !== "") {
      this.#pattern = typed;
      this.#lastMatch = null;
    }
    return this.#next(1);
  }

  /** Moves to the next (`dir` 1) or previous (-1) line matching the pattern. */
  #next(dir: 1 | -1): { out: string; done: boolean } {
    if (!this.#pattern) {
      this.#message = "No previous search pattern";
      return { out: this.#draw(), done: false };
    }
    const needle = this.#pattern.toLowerCase();
    const from = (this.#lastMatch ?? this.#top) + dir;
    for (let i = from; i >= 0 && i < this.lines.length; i += dir) {
      if (this.lines[i]!.toLowerCase().includes(needle)) {
        this.#lastMatch = i;
        return this.#scroll(i);
      }
    }
    this.#message = "Pattern not found";
    return { out: this.#draw(), done: false };
  }

  #highlight(line: string): string {
    if (!this.#pattern) return line;
    return line.replace(new RegExp(escapeRe(this.#pattern), "gi"), (m) => `${REVERSE}${m}${NORMAL}`);
  }

  #status(): string {
    if (this.#typing !== null) return `/${this.#typing}`;
    const last = Math.min(this.lines.length, this.#top + this.#body);
    const where = `${this.title} lines ${this.#top + 1}-${last}/${this.lines.length}${last >= this.lines.length ? " (END)" : ""}`;
    const text = this.#message ? `${this.#message} — ${where}` : `${where} — ${HINT}`;
    return `${REVERSE}${fit(text, this.cols)}${NORMAL}`;
  }

  #draw(): string {
    const rows = this.lines.slice(this.#top, this.#top + this.#body).map((l) => this.#highlight(l));
    while (rows.length < this.#body) rows.push("~");
    return `${HOME_CLEAR}${rows.join("\r\n")}\r\n${this.#status()}`;
  }
}
