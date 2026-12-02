/** The terminal pager for `man`: a less-like full-screen view on the alternate screen. */
import type { Key } from "./line.ts";

const ENTER_ALT = "\x1b[?1049h";
const LEAVE_ALT = "\x1b[?1049l";
const HOME_CLEAR = "\x1b[H\x1b[2J";
const REVERSE = "\x1b[7m";
const NORMAL = "\x1b[0m";
const HINT = "space next, b back, / search, n next match, q quit";

/**
 * Splits `text` into screen rows of at most `cols` characters, breaking at spaces where it can.
 * Continuation rows keep the line's indentation, or hang under the last column of a two-column row
 * (text after a run of two or more spaces, as in help tables); words longer than a row are cut.
 */
export function wrapLines(text: string, cols: number): string[] {
  const out: string[] = [];
  for (const line of text.replace(/\n$/, "").split("\n")) {
    const lead = /^ */.exec(line)![0].length;
    let hang = lead;
    if (line.length > cols) for (const m of line.slice(0, cols).matchAll(/\S( {2,})(?=\S)/g)) hang = m.index + 1 + m[1]!.length;
    const indent = " ".repeat(hang <= Math.floor(cols * 0.6) ? hang : Math.min(lead, Math.floor(cols / 2)));
    let rest = line;
    while (rest.length > cols) {
      const space = rest.lastIndexOf(" ", cols);
      const cut = space > indent.length ? space : cols;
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
    return `${REVERSE}${text.slice(0, this.cols)}${NORMAL}`;
  }

  #draw(): string {
    const rows = this.lines.slice(this.#top, this.#top + this.#body).map((l) => this.#highlight(l));
    while (rows.length < this.#body) rows.push("~");
    return `${HOME_CLEAR}${rows.join("\r\n")}\r\n${this.#status()}`;
  }
}
