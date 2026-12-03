import { isWide } from "./vim/text.ts";

/**
 * Test helper: a small terminal emulator that turns the ANSI a terminal editor renders into a character grid, enough
 * for the sequences the editors write (cursor moves, erase, SGR colours and attributes, cursor visibility).
 */

export interface Cell {
  ch: string;
  /** Palette index (0-255), or null for the terminal's default colour. */
  fg: number | null;
  bg: number | null;
  bold: boolean;
  underline: boolean;
  reverse: boolean;
}

const blank = (): Cell => ({ ch: " ", fg: null, bg: null, bold: false, underline: false, reverse: false });

export class Grid {
  readonly cells: Cell[][];
  row = 0;
  col = 0;
  cursorVisible = true;
  #pen: Omit<Cell, "ch"> = { fg: null, bg: null, bold: false, underline: false, reverse: false };
  #wrapPending = false;

  constructor(
    readonly cols: number,
    readonly rows: number,
  ) {
    this.cells = Array.from({ length: rows }, () => Array.from({ length: cols }, blank));
  }

  write(data: string): this {
    let i = 0;
    while (i < data.length) {
      const c = data[i]!;
      if (c === "\x1b") {
        i = this.#escape(data, i);
        continue;
      }
      if (c === "\r") this.#move(this.row, 0);
      else if (c === "\n") this.#move(Math.min(this.rows - 1, this.row + 1), this.col);
      else if (c === "\b") this.#move(this.row, Math.max(0, this.col - 1));
      else if (c >= " ") {
        const cp = data.codePointAt(i)!;
        const ch = String.fromCodePoint(cp);
        this.#put(ch, isWide(cp) ? 2 : 1);
        i += ch.length;
        continue;
      }
      i++;
    }
    return this;
  }

  #move(row: number, col: number): void {
    this.row = Math.max(0, Math.min(this.rows - 1, row));
    this.col = Math.max(0, Math.min(this.cols - 1, col));
    this.#wrapPending = false;
  }

  #put(ch: string, width: number): void {
    if (this.#wrapPending || this.col + width > this.cols) {
      this.#wrapPending = false;
      this.col = 0;
      if (this.row < this.rows - 1) this.row++;
      else this.#scroll();
    }
    this.cells[this.row]![this.col] = { ch, ...this.#pen };
    if (width === 2 && this.col + 1 < this.cols) this.cells[this.row]![this.col + 1] = { ch: "", ...this.#pen };
    if (this.col + width >= this.cols) {
      this.col = this.cols - 1;
      this.#wrapPending = true;
    } else this.col += width;
  }

  #scroll(): void {
    this.cells.shift();
    this.cells.push(Array.from({ length: this.cols }, blank));
  }

  #erase(row: number, from: number, to: number): void {
    for (let c = from; c < to; c++) this.cells[row]![c] = { ...blank(), bg: this.#pen.bg };
  }

  /** Handles the sequence starting at `data[i]` (ESC); returns the index after it. */
  #escape(data: string, i: number): number {
    if (data[i + 1] !== "[") return i + 2;
    let j = i + 2;
    while (j < data.length && !/[@-~]/.test(data[j]!)) j++;
    const final = data[j];
    const raw = data.slice(i + 2, j);
    const priv = raw.startsWith("?");
    const params = (priv ? raw.slice(1) : raw).split(";").map((p) => (p === "" ? NaN : Number(p)));
    const n = (k: number, d: number) => (Number.isNaN(params[k] ?? NaN) ? d : params[k]!);
    if (priv) {
      if (params[0] === 25) this.cursorVisible = final === "h";
      return j + 1;
    }
    switch (final) {
      case "H":
      case "f":
        this.#move(n(0, 1) - 1, n(1, 1) - 1);
        break;
      case "A":
        this.#move(this.row - n(0, 1), this.col);
        break;
      case "B":
        this.#move(this.row + n(0, 1), this.col);
        break;
      case "C":
        this.#move(this.row, this.col + n(0, 1));
        break;
      case "D":
        this.#move(this.row, this.col - n(0, 1));
        break;
      case "G":
        this.#move(this.row, n(0, 1) - 1);
        break;
      case "J": {
        const mode = n(0, 0);
        if (mode === 2 || mode === 3) for (let r = 0; r < this.rows; r++) this.#erase(r, 0, this.cols);
        else if (mode === 0) {
          this.#erase(this.row, this.col, this.cols);
          for (let r = this.row + 1; r < this.rows; r++) this.#erase(r, 0, this.cols);
        }
        break;
      }
      case "K": {
        const mode = n(0, 0);
        if (mode === 0) this.#erase(this.row, this.col, this.cols);
        else if (mode === 1) this.#erase(this.row, 0, this.col + 1);
        else this.#erase(this.row, 0, this.cols);
        break;
      }
      case "m":
        this.#sgr(params.map((p) => (Number.isNaN(p) ? 0 : p)));
        break;
    }
    return j + 1;
  }

  #sgr(ps: number[]): void {
    for (let k = 0; k < ps.length; k++) {
      const p = ps[k]!;
      if (p === 0) this.#pen = { fg: null, bg: null, bold: false, underline: false, reverse: false };
      else if (p === 1) this.#pen.bold = true;
      else if (p === 4) this.#pen.underline = true;
      else if (p === 7) this.#pen.reverse = true;
      else if (p === 22) this.#pen.bold = false;
      else if (p === 24) this.#pen.underline = false;
      else if (p === 27) this.#pen.reverse = false;
      else if (p >= 30 && p <= 37) this.#pen.fg = p - 30;
      else if (p >= 90 && p <= 97) this.#pen.fg = p - 90 + 8;
      else if (p === 39) this.#pen.fg = null;
      else if (p >= 40 && p <= 47) this.#pen.bg = p - 40;
      else if (p >= 100 && p <= 107) this.#pen.bg = p - 100 + 8;
      else if (p === 49) this.#pen.bg = null;
      else if ((p === 38 || p === 48) && ps[k + 1] === 5) {
        if (p === 38) this.#pen.fg = ps[k + 2] ?? null;
        else this.#pen.bg = ps[k + 2] ?? null;
        k += 2;
      }
    }
  }

  /** Row `r` as text, trailing blanks removed. */
  text(r: number): string {
    return this.cells[r]!.map((c) => c.ch).join("").trimEnd();
  }

  /** Every row as text, trailing blanks removed. */
  lines(): string[] {
    return this.cells.map((_, r) => this.text(r));
  }

  cell(r: number, c: number): Cell {
    return this.cells[r]![c]!;
  }

  /** The cursor as `[row, col]`. */
  get cursor(): [number, number] {
    return [this.row, this.col];
  }
}

/** A grid of `cols` x `rows` after writing `ansi` to it. */
export const grid = (ansi: string, cols: number, rows: number): Grid => new Grid(cols, rows).write(ansi);
