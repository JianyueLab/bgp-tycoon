/**
 * GNU nano 8.4 as Debian 13 ships it, drawn in the terminal grid: the same screen, keys, prompts and
 * messages, ported from nano's own sources (winio.c, nano.c, move.c, text.c, cut.c, search.c, files.c).
 */
import type { EditorFile, EditorHost, Syntax, TtyEditor } from "../types.ts";
import { highlight, syntaxFor, type Group, type Span } from "../vim/syntax.ts";
import { HELP_TITLE, helpLines, helpStyles } from "./help.ts";
import { type Key, KeyReader, type Mouse, type Press } from "./keys.ts";
import { type Menu, bottomBars, yesNoBars } from "./menus.ts";
import { Grid, Style, TABSIZE, charWidth, columnOf, indexAt, widthOf } from "./screen.ts";

const BRANDING = "GNU nano 8.4";

/** Message importance, as in nano: a message only replaces one of lower or equal weight. */
const enum Imp {
  Vacuum = 0,
  Hush = 1,
  Remark = 2,
  Info = 3,
  Notice = 4,
  Ahem = 5,
  Mild = 6,
  Alert = 7,
}

const enum Manner {
  Centering,
  Flowing,
  Stationary,
}

type Line = readonly string[];
type Pos = { y: number; x: number };
interface Snapshot {
  lines: Line[];
  y: number;
  x: number;
}
interface UndoItem {
  label: string;
  before: Snapshot;
  after: Snapshot;
}

type Choice = "yes" | "no" | "all" | "cancel";

interface Prompt {
  kind: "prompt";
  menu: Menu;
  label: () => string;
  answer: string[];
  x: number;
  history: string[] | null;
  /** Position in `history`; history.length means the line being typed. */
  hpos: number;
  /** What was typed before browsing the history. */
  stash: string[];
  /** Menu keys this prompt acts on; return true when the key was taken. */
  onKey: (key: string) => boolean;
  /** Enter (with the answer) or Cancel (null). */
  done: (answer: string | null) => void;
}

interface HelpView {
  kind: "help";
  lines: string[];
  /** First line on screen, and the help buffer's current line. */
  top: number;
  cur: number;
}

type Mode =
  | { kind: "edit" }
  | Prompt
  | { kind: "yesno"; question: string; withAll: boolean; done: (choice: Choice) => void }
  | HelpView
  | { kind: "verbatim" }
  | { kind: "busy" }
  | { kind: "gone" };

const isWordChar = (ch: string | undefined): boolean => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
const isBlankLine = (line: Line): boolean => line.every((c) => c === " " || c === "\t");
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** `text` as nano's lines; the empty last line is nano's "magic line", which holds the final newline. */
function toLines(text: string): Line[] {
  const lines: Line[] = text.split("\n").map((l) => Array.from(l));
  if (lines[lines.length - 1]!.length > 0) lines.push([]);
  return lines;
}

/** nano's colours for the highlighter's groups. */
const GROUP_STYLE: Record<Group, Style> = {
  Comment: Style.Comment,
  Todo: Style.Error,
  Statement: Style.Keyword,
  PreProc: Style.Keyword,
  Type: Style.Type,
  Identifier: Style.Type,
  Constant: Style.String,
  Special: Style.Number,
};

/** A style per character of `line`, from highlight spans over its text (spans count UTF-16 units). */
function charStyles(line: Line, spans: readonly Span[]): Style[] {
  const styles = new Array<Style>(line.length).fill(Style.Normal);
  let offset = 0;
  const starts = line.map((ch) => {
    const at = offset;
    offset += ch.length;
    return at;
  });
  for (const sp of spans) for (let i = 0; i < line.length; i++) if (starts[i]! >= sp.from && starts[i]! < sp.to) styles[i] = GROUP_STYLE[sp.group];
  return styles;
}

const MOUSE_ON = "\x1b[?1000h\x1b[?1006h";
const MOUSE_OFF = "\x1b[?1000l\x1b[?1006l";

export class Nano implements TtyEditor {
  private lines: Line[];
  private y = 0;
  private x = 0;
  /** The display column the cursor wants to be in when moving vertically. */
  private pww = 0;
  private edittop = 0;
  private mark: Pos | null = null;

  private undoStack: UndoItem[] = [];
  private undoPos = 0;
  private savedPos = 0;
  private lastAction: "add" | "back" | "del" | "cut" | "copy" | "other" = "other";

  private cutbuffer: string | null = null;
  private keepCut = false;

  private message: { text: string; imp: Imp } | null = null;
  private lastImp = Imp.Vacuum;
  private countdown = 0;
  private hinted = false;

  private lastSearch = "";
  private caseSensitive = false;
  private useRegexp = false;
  private backwards = false;
  private searchHistory: string[] = [];
  private replaceHistory: string[] = [];
  private cameFullCircle = false;
  private spotlight: { y: number; from: number; to: number } | null = null;

  private format: "unix" | "dos" | "mac" = "unix";
  private constantShow = false;
  private noHelp = false;
  private autoIndent = false;
  private cutFromCursor = false;
  private tabsToSpaces = false;
  private smartHome = false;
  private showWhitespace = false;
  private noSyntax = false;
  private mouse = false;
  private lineNumbers = false;
  private softwrap = false;
  /** Whether the terminal was last told to report the mouse. */
  private mouseSent = false;
  private cycle = 0;
  private focusing = true;
  /** The file name nano writes to; `""` for a new buffer (the title says New Buffer). */
  private name: string;
  private readOnly: boolean;
  private syntax: Syntax;
  /** Another editor wrote the file since nano read or wrote it. */
  private diskChanged = false;

  private mode: Mode = { kind: "edit" };
  private readonly reader = new KeyReader();
  /** Input that arrived while a save was in flight. */
  private queued: Key[] = [];

  constructor(
    file: EditorFile,
    private readonly host: EditorHost,
    private cols: number,
    private rows: number,
  ) {
    this.lines = toLines(file.text);
    this.name = file.path;
    this.readOnly = file.readOnly;
    this.syntax = file.syntax;
    this.lineNumbers = file.lineNumbers === true;
    if (file.path !== "") {
      if (file.isNew) this.statusline(Imp.Remark, "New File");
      else if (file.readOnly) this.statusline(Imp.Alert, `File '${file.path}' is unwritable`);
      else this.statusline(Imp.Remark, `Read ${plural(this.lines.length - 1, "line", "lines")}`);
    }
    this.lastImp = Imp.Vacuum;
    // `nano +LINE,COLUMN`: past the end means the last line, past the line's end its end.
    if (file.line !== undefined) {
      this.y = Math.min(Math.max(0, file.line - 1), this.last);
      this.x = Math.min(Math.max(0, (file.col ?? 1) - 1), this.line().length);
      this.pww = this.xplustabs();
      if (this.offscreen()) this.adjust(Manner.Centering);
    }
  }

  // ---- TtyEditor ----

  changedOnDisk(): void {
    this.diskChanged = true;
  }

  markSaved(text: string): void {
    if (text !== this.text()) return;
    this.savedPos = this.undoPos;
    this.diskChanged = false;
  }

  dirty(): boolean {
    return this.undoPos !== this.savedPos;
  }

  text(): string {
    const eol = this.format === "dos" ? "\r\n" : this.format === "mac" ? "\r" : "\n";
    return this.lines.map((l) => l.join("")).join(eol);
  }

  resize(cols: number, rows: number): void {
    this.cols = cols;
    this.rows = rows;
    if (this.mode.kind === "help") this.mode.lines = helpLines(cols, rows);
    if (this.y >= this.edittop + this.editRows) this.adjust(Manner.Flowing);
  }

  key(data: string): void {
    this.feed(this.reader.read(data).flatMap((k): Key[] => ("text" in k ? Array.from(k.text, (text) => ({ text })) : [k])));
  }

  private feed(keys: Key[]): void {
    for (let i = 0; i < keys.length; i++) {
      const mode = this.mode as Mode;
      if (mode.kind === "gone") return;
      if (mode.kind === "busy") {
        this.queued.push(...keys.slice(i));
        return;
      }
      this.dispatch(keys[i]!);
    }
  }

  // ---- layout ----

  private get topRows(): number {
    return this.rows < 3 ? 0 : 1;
  }

  private get bottomRows(): number {
    return this.rows < 3 || this.rows < 5 || (this.noHelp && this.mode.kind !== "help") ? 1 : 3;
  }

  private get editRows(): number {
    return this.rows < 3 ? 1 : Math.max(1, this.rows - this.topRows - this.bottomRows);
  }

  private get last(): number {
    return this.lines.length - 1;
  }

  /** Columns of the line-number gutter: the digits of the last line's number plus one; 0 when off. */
  private get margin(): number {
    return this.lineNumbers ? String(this.lines.length).length + 1 : 0;
  }

  /** Columns of text in the edit window. */
  private get editCols(): number {
    return Math.max(1, this.cols - this.margin);
  }

  /** Screen rows line `y` takes: one, or with soft wrapping one per edit-window width of cells, plus one when it fills its last row. */
  private chunks(y: number): number {
    return this.softwrap ? Math.floor(this.cells(this.line(y)).length / this.editCols) + 1 : 1;
  }

  /** Soft wrapping: screen rows from the top of the edit window to the cursor's row. */
  private cursorRow(): number {
    let n = 0;
    for (let y = this.edittop; y < this.y; y++) n += this.chunks(y);
    return n + Math.floor(this.xplustabs() / this.editCols);
  }

  private line(y = this.y): Line {
    return this.lines[y]!;
  }

  private xplustabs(): number {
    return columnOf(this.line(), this.x);
  }

  private pageStart(column: number): number {
    const cols = this.editCols;
    if (column === 0 || column + 2 < cols) return 0;
    if (cols > 8) return column - 6 - ((column - 6) % (cols - 8));
    return column - (cols - 2);
  }

  /** Moves the viewport so that the cursor line is on screen (`adjust_viewport`); with soft wrapping by rows. */
  private adjust(manner: Manner, row = this.y - this.edittop): void {
    let goal = 0;
    if (manner === Manner.Stationary) goal = row;
    else if (manner === Manner.Centering) goal = Math.floor(this.editRows / 2);
    else if (this.y >= this.edittop) goal = this.editRows - 1;
    if (!this.softwrap) {
      this.edittop = Math.max(0, this.y - goal);
      return;
    }
    // The edit window starts at a line's start: walk up while the rows above the cursor fit in `goal`.
    let used = Math.floor(this.xplustabs() / this.editCols);
    let top = this.y;
    while (top > 0 && used + this.chunks(top - 1) <= goal) used += this.chunks(--top);
    this.edittop = top;
  }

  private offscreen(): boolean {
    if (this.y < this.edittop) return true;
    return this.softwrap ? this.cursorRow() >= this.editRows : this.y >= this.edittop + this.editRows;
  }

  /** `edit_redraw`: after a cursor move, scroll only when the cursor left the screen. */
  private redraw(manner: Manner): void {
    this.pww = this.xplustabs();
    if (this.offscreen()) this.adjust(manner);
  }

  // ---- messages ----

  private statusline(imp: Imp, text: string): void {
    if (imp < this.lastImp && this.lastImp > Imp.Notice) return;
    if (this.lastImp === Imp.Alert) return;
    if (imp === Imp.Alert) this.host.bell();
    this.message = { text, imp };
    this.lastImp = imp;
    this.countdown = 20;
  }

  private wipe(): void {
    this.message = null;
    this.lastImp = Imp.Vacuum;
  }

  private reportCursorPosition(): void {
    const line = this.line();
    const fullwidth = columnOf(line, line.length) + 1;
    const column = this.xplustabs() + 1;
    let sum = this.x;
    for (let i = 0; i < this.y; i++) sum += this.lines[i]!.length + 1;
    const total = this.totsize();
    const lines = this.lines.length;
    // nano's digits() never answers less than 2.
    const ld = Math.max(2, String(lines).length);
    const td = Math.max(2, String(total).length);
    const pad = (n: number, w: number) => String(n).padStart(w);
    const linepct = Math.floor((100 * (this.y + 1)) / lines);
    const colpct = Math.floor((100 * column) / fullwidth);
    const charpct = total === 0 ? 0 : Math.floor((100 * sum) / total);
    this.statusline(
      Imp.Info,
      `line ${pad(this.y + 1, ld)}/${lines} (${pad(linepct, 2)}%), col ${pad(column, 2)}/${pad(fullwidth, 2)} (${pad(colpct, 3)}%), char ${pad(sum, td)}/${total} (${pad(charpct, 2)}%)`,
    );
  }

  private totsize(): number {
    return this.lines.reduce((n, l) => n + l.length, 0) + this.lines.length - 1;
  }

  private unboundKey(key: Press): void {
    let text: string;
    if ("text" in key) text = `Unbound key: ${key.text}`;
    else if (key.key === "Unknown") text = "Unknown sequence";
    else if (/^F\d+$/.test(key.key)) text = `Unbound key: ${key.key}`;
    else if (key.key.startsWith("M-^")) text = `Unbindable key: ${key.key}`;
    else if (/^(M-.|\^.)$/.test(key.key)) text = `Unbound key: ${key.key}`;
    else text = "Unbound key";
    this.statusline(Imp.Ahem, text);
    this.countdown = 1;
  }

  // ---- undo ----

  private snapshot(): Snapshot {
    return { lines: this.lines.slice(), y: this.y, x: this.x };
  }

  /**
   * Starts an undoable change, or continues the last one when `merge` says it is the same action. `at` is
   * where undo puts the cursor back, when that is not where it is now (Backspace has already stepped left).
   */
  private begin(label: string, merge = false, at?: Pos): void {
    if (merge && this.undoPos === this.undoStack.length && this.undoPos > 0 && this.undoPos !== this.savedPos) return;
    this.undoStack.length = this.undoPos;
    if (this.savedPos > this.undoPos) this.savedPos = -1;
    const snap = this.snapshot();
    this.undoStack.push({ label, before: at ? { ...snap, ...at } : snap, after: snap });
    this.undoPos++;
  }

  private end(): void {
    this.ensureMagicLine();
    const item = this.undoStack[this.undoPos - 1];
    if (item) item.after = this.snapshot();
  }

  private ensureMagicLine(): void {
    if (this.line(this.last).length > 0) this.lines.push([]);
  }

  private undo(): void {
    const item = this.undoStack[this.undoPos - 1];
    if (!item) return this.statusline(Imp.Ahem, "Nothing to undo");
    this.restore(item.before);
    this.undoPos--;
    this.statusline(Imp.Hush, `Undid ${item.label}`);
  }

  private redo(): void {
    const item = this.undoStack[this.undoPos];
    if (!item) return this.statusline(Imp.Ahem, "Nothing to redo");
    this.restore(item.after);
    this.undoPos++;
    this.statusline(Imp.Hush, `Redid ${item.label}`);
  }

  private restore(s: Snapshot): void {
    this.lines = s.lines.slice();
    this.y = Math.min(s.y, this.last);
    this.x = Math.min(s.x, this.line().length);
    this.mark = null;
    this.lastAction = "other";
    this.pww = this.xplustabs();
    this.focusing = false;
  }

  // ---- editing primitives ----

  private setLine(y: number, chars: Line): void {
    this.lines[y] = chars;
  }

  /** Inserts `text` (which may hold newlines) at the cursor and leaves the cursor after it. */
  private insertText(text: string): void {
    const line = this.line();
    const head = line.slice(0, this.x);
    const tail = line.slice(this.x);
    const parts = text.split("\n").map((p) => Array.from(p));
    if (parts.length === 1) {
      this.setLine(this.y, [...head, ...parts[0]!, ...tail]);
      this.x += parts[0]!.length;
    } else {
      const lastPart = parts[parts.length - 1]!;
      const middle = parts.slice(1, -1);
      this.lines.splice(this.y, 1, [...head, ...parts[0]!], ...middle, [...lastPart, ...tail]);
      this.y += parts.length - 1;
      this.x = lastPart.length;
    }
  }

  /** The text between two positions (a before b). */
  private between(a: Pos, b: Pos): string {
    if (a.y === b.y) return this.lines[a.y]!.slice(a.x, b.x).join("");
    const out = [this.lines[a.y]!.slice(a.x).join("")];
    for (let y = a.y + 1; y < b.y; y++) out.push(this.lines[y]!.join(""));
    out.push(this.lines[b.y]!.slice(0, b.x).join(""));
    return out.join("\n");
  }

  /** Removes the text between two positions (a before b) and puts the cursor at a. */
  private remove(a: Pos, b: Pos): void {
    const merged = [...this.lines[a.y]!.slice(0, a.x), ...this.lines[b.y]!.slice(b.x)];
    this.lines.splice(a.y, b.y - a.y + 1, merged);
    this.y = a.y;
    this.x = a.x;
  }

  private region(): [Pos, Pos] | null {
    if (!this.mark) return null;
    const m = this.mark;
    const c = { y: this.y, x: this.x };
    return m.y < c.y || (m.y === c.y && m.x <= c.x) ? [m, c] : [c, m];
  }

  private inject(text: string): void {
    const item = this.undoStack[this.undoPos - 1];
    const contiguous = this.lastAction === "add" && item !== undefined && item.after.y === this.y && item.after.x === this.x;
    this.begin("addition", contiguous);
    if (this.mark && this.mark.y === this.y && this.x < this.mark.x) this.mark.x += Array.from(text).length;
    this.insertText(text);
    this.end();
    this.lastAction = "add";
    this.pww = this.xplustabs();
  }

  private doEnter(): void {
    const line = this.line();
    let extra: string[] = [];
    let allBlanks = false;
    if (this.autoIndent) {
      let n = 0;
      while (line[n] === " " || line[n] === "\t") n++;
      n = Math.min(n, this.x);
      extra = line.slice(0, n) as string[];
      allBlanks = n === this.x && line.slice(0, this.x).every((c) => c === " " || c === "\t");
    }
    this.begin("line break");
    const head = allBlanks ? [] : line.slice(0, this.x);
    this.lines.splice(this.y, 1, head, [...extra, ...line.slice(this.x)]);
    if (this.mark && this.mark.y === this.y && this.mark.x > this.x) this.mark = { y: this.y + 1, x: this.mark.x - this.x + extra.length };
    else if (this.mark && this.mark.y > this.y) this.mark.y++;
    this.y++;
    this.x = extra.length;
    this.end();
    this.lastAction = "other";
    this.pww = this.xplustabs();
    this.focusing = false;
  }

  private doTab(): void {
    if (this.mark && this.mark.y !== this.y) return this.indent(true);
    if (this.tabsToSpaces) this.inject(" ".repeat(TABSIZE - (this.xplustabs() % TABSIZE)));
    else this.inject("\t");
  }

  /** Backspace and Delete (`do_deletion`). */
  private deletion(back: boolean, at?: Pos): void {
    const line = this.line();
    if (this.x < line.length) {
      const item = this.undoStack[this.undoPos - 1];
      const merge = this.lastAction === (back ? "back" : "del") && item !== undefined && item.before.y === this.y;
      this.begin("deletion", merge, at);
      this.setLine(this.y, [...line.slice(0, this.x), ...line.slice(this.x + 1)]);
      if (this.mark && this.mark.y === this.y && this.mark.x > this.x) this.mark.x--;
      this.end();
      this.lastAction = back ? "back" : "del";
    } else if (this.y < this.last) {
      // Do not eat the magic line.
      if (this.y + 1 === this.last && this.x !== 0) return;
      this.begin("line join", false, at);
      const next = this.line(this.y + 1);
      this.lines.splice(this.y, 2, [...line, ...next]);
      if (this.mark && this.mark.y === this.y + 1) this.mark = { y: this.y, x: this.mark.x + line.length };
      else if (this.mark && this.mark.y > this.y + 1) this.mark.y--;
      this.end();
      this.lastAction = "other";
      this.focusing = false;
    }
    this.pww = this.xplustabs();
  }

  private backspace(key: string): void {
    if (key === "^H" && !this.hinted && this.x === 0 && this.y === 0) {
      this.statusline(Imp.Hush, "^W = Ctrl+W    M-W = Alt+W");
      this.hinted = true;
    }
    if (this.x > 0) {
      this.x--;
      this.deletion(true, { y: this.y, x: this.x + 1 });
    } else if (this.y > 0) {
      // On the magic line after a non-empty line, Backspace only moves the cursor, but nano still records
      // it as a line join that undo steps back over.
      const atEof = this.y === this.last && this.line(this.y - 1).length > 0;
      if (atEof) this.begin("line join");
      this.y--;
      this.x = this.line().length;
      if (atEof) {
        this.end();
        this.lastAction = "other";
        this.pww = this.xplustabs();
      } else this.deletion(true, { y: this.y + 1, x: 0 });
      this.redraw(Manner.Flowing);
    }
  }

  private chopWord(next: boolean): void {
    const from = { y: this.y, x: this.x };
    if (next) this.nextWord();
    else this.prevWord();
    const to = { y: this.y, x: this.x };
    this.y = from.y;
    this.x = from.x;
    const [a, b] = next ? [from, to] : [to, from];
    if (a.y === b.y && a.x === b.x) return;
    this.begin("deletion");
    this.remove(a, b);
    this.end();
    this.lastAction = "other";
    this.pww = this.xplustabs();
    this.focusing = false;
  }

  // ---- cutting and pasting ----

  private cut(): void {
    const line = this.line();
    const from = this.cutFromCursor && !this.mark ? this.x : 0;
    const nothing =
      (this.y === this.last && line.length === from && !this.mark) ||
      (this.mark !== null && this.mark.y === this.y && this.mark.x === this.x) ||
      (from > 0 && from === line.length && this.y + 1 === this.last);
    if (nothing) {
      this.statusline(Imp.Hush, "Nothing was cut");
      this.mark = null;
      return;
    }
    const merge = this.lastAction === "cut" && this.keepCut;
    if (!merge) this.keepCut = false;
    this.begin("cut", merge);
    if (!this.keepCut) this.cutbuffer = null;
    const region = this.region();
    let piece: string;
    if (region) {
      piece = this.between(region[0], region[1]);
      this.remove(region[0], region[1]);
      this.mark = null;
    } else if (from > 0 && from < line.length) {
      piece = line.slice(from).join("");
      this.setLine(this.y, line.slice(0, from));
    } else if (from > 0) {
      piece = "\n";
      this.remove({ y: this.y, x: from }, { y: this.y + 1, x: 0 });
    } else {
      piece = `${line.join("")}\n`;
      this.lines.splice(this.y, 1);
      this.x = 0;
    }
    this.cutbuffer = (this.cutbuffer ?? "") + piece;
    this.end();
    this.keepCut = !region;
    this.lastAction = "cut";
    this.pww = this.xplustabs();
    this.focusing = false;
    this.wipe();
  }

  private cutTillEnd(): void {
    const line = this.line();
    if (this.x === line.length && (this.y === this.last || (this.x > 0 && this.y + 1 === this.last))) {
      this.statusline(Imp.Hush, "Nothing was cut");
      return;
    }
    this.begin("cut");
    this.cutbuffer = this.between({ y: this.y, x: this.x }, { y: this.last, x: 0 });
    this.remove({ y: this.y, x: this.x }, { y: this.last, x: 0 });
    this.end();
    this.keepCut = false;
    this.lastAction = "other";
    this.focusing = false;
    this.wipe();
  }

  private copy(): void {
    if (this.mark || this.lastAction !== "copy") this.keepCut = false;
    if (!this.keepCut) this.cutbuffer = null;
    this.wipe();
    const region = this.region();
    if (region) {
      this.cutbuffer = this.between(region[0], region[1]);
      this.mark = null;
      this.keepCut = false;
      return;
    }
    const line = this.line();
    const atEol = this.x === line.length;
    if (this.y === this.last && atEol && (this.cutFromCursor || this.x === 0 || this.cutbuffer !== null)) {
      this.statusline(Imp.Hush, "Copied nothing");
      return;
    }
    const from = this.cutFromCursor ? this.x : 0;
    this.cutbuffer = (this.cutbuffer ?? "") + line.slice(from).join("") + (this.cutFromCursor && !atEol ? "" : "\n");
    if ((!this.cutFromCursor || atEol) && this.y < this.last) {
      this.y++;
      this.x = 0;
    } else this.x = line.length;
    this.redraw(Manner.Flowing);
    this.lastAction = "copy";
    this.keepCut = true;
  }

  private paste(): void {
    if (this.cutbuffer === null) return this.statusline(Imp.Ahem, "Cutbuffer is empty");
    const wasY = this.y;
    this.begin("paste");
    this.insertText(this.cutbuffer);
    this.end();
    if (this.y - wasY < this.editRows) this.focusing = false;
    this.lastAction = "other";
    this.pww = this.xplustabs();
    this.wipe();
  }

  private zap(): void {
    const region = this.region();
    if (!region && this.y === this.last && this.line().length === 0) return this.statusline(Imp.Hush, "Nothing was cut");
    this.begin("erasure");
    if (region) {
      this.remove(region[0], region[1]);
      this.mark = null;
    } else {
      this.lines.splice(this.y, 1);
      this.x = 0;
    }
    this.end();
    this.lastAction = "other";
    this.focusing = false;
  }

  // ---- lines: indent, comment, justify ----

  private markedLines(): [number, number] {
    const region = this.region();
    if (!region) return [this.y, this.y];
    const bot = region[1].x === 0 && region[1].y > region[0].y ? region[1].y - 1 : region[1].y;
    return [region[0].y, bot];
  }

  /**
   * Replaces line `y` after `delta` characters were added (positive) or removed (negative) at its start,
   * moving the cursor and mark the way nano compensates them.
   */
  private shiftLine(y: number, chars: Line, delta: number): void {
    this.setLine(y, chars);
    const shift = (x: number) => (delta > 0 ? (x > 0 ? x + delta : 0) : Math.max(0, x + delta));
    if (y === this.y) this.x = shift(this.x);
    if (this.mark && y === this.mark.y) this.mark.x = shift(this.mark.x);
  }

  /** Leading whitespace worth one tab: a tab, or up to TABSIZE spaces (`length_of_white`). */
  private static white(l: Line): number {
    let n = 0;
    for (;;) {
      if (l[n] === "\t") return n + 1;
      if (l[n] !== " ") return n;
      if (++n === TABSIZE) return TABSIZE;
    }
  }

  private indent(more: boolean): void {
    let [top, bot] = this.markedLines();
    if (more) while (top <= bot && this.line(top).length === 0) top++;
    else while (top <= bot && Nano.white(this.line(top)) === 0) top++;
    if (top > bot) return;
    const indentation = this.tabsToSpaces ? Array<string>(TABSIZE).fill(" ") : ["\t"];
    this.begin(more ? "indent" : "unindent");
    for (let y = top; y <= bot; y++) {
      const l = this.line(y);
      if (more && l.length > 0) this.shiftLine(y, [...indentation, ...l], indentation.length);
      else if (!more) {
        const n = Nano.white(l);
        if (n > 0) this.shiftLine(y, l.slice(n), -n);
      }
    }
    this.end();
    this.lastAction = "other";
    this.pww = this.xplustabs();
  }

  private comment(): void {
    const [top, bot] = this.markedLines();
    if (top === bot && bot === this.last) return this.statusline(Imp.Ahem, "Cannot comment past end of file");
    let uncomment = true;
    let allEmpty = true;
    for (let y = top; y <= bot; y++) {
      const empty = isBlankLine(this.line(y));
      if (!empty && (y === this.last || this.line(y)[0] !== "#")) {
        uncomment = false;
        break;
      }
      allEmpty &&= empty;
    }
    if (allEmpty) uncomment = false;
    this.begin(uncomment ? "uncomment" : "comment");
    for (let y = top; y <= bot && y < this.last; y++) {
      const l = this.line(y);
      if (!uncomment) this.shiftLine(y, ["#", ...l], 1);
      else if (l[0] === "#") this.shiftLine(y, l.slice(1), -1);
    }
    this.end();
    this.lastAction = "other";
    this.pww = this.xplustabs();
  }

  /** Justifies the paragraph at the cursor, or the whole file, at the default fill of COLS - 8. */
  private justify(whole: boolean): void {
    const wrapAt = Math.max(this.cols - 8, 1);
    let top: number;
    let bot: number;
    if (whole) {
      top = 0;
      bot = this.last - 1;
    } else {
      let y = this.y;
      while (y < this.last && isBlankLine(this.line(y))) y++;
      if (y >= this.last) return;
      top = y;
      while (top > 0 && !isBlankLine(this.line(top - 1))) top--;
      bot = y;
      while (bot + 1 < this.last && !isBlankLine(this.line(bot + 1))) bot++;
    }
    const out: Line[] = [];
    let y = top;
    while (y <= bot) {
      if (isBlankLine(this.line(y))) {
        out.push(this.line(y));
        y++;
        continue;
      }
      let end = y;
      while (end + 1 <= bot && !isBlankLine(this.line(end + 1))) end++;
      const first = this.line(y).join("");
      const indent1 = /^[ \t]*/.exec(first)![0];
      const indent2 = end > y ? /^[ \t]*/.exec(this.line(y + 1).join(""))![0] : indent1;
      const words = this.lines
        .slice(y, end + 1)
        .map((l) => l.join(""))
        .join(" ")
        .split(/[ \t]+/)
        .filter(Boolean);
      let cur = indent1;
      let fresh = true;
      for (const w of words) {
        if (!fresh && widthOf(cur) + 1 + widthOf(w) > wrapAt) {
          out.push(Array.from(cur));
          cur = indent2 + w;
        } else cur = fresh ? cur + w : `${cur} ${w}`;
        fresh = false;
      }
      out.push(Array.from(cur));
      y = end + 1;
    }
    this.begin("justification");
    this.lines.splice(top, bot - top + 1, ...out);
    this.y = Math.min(top + out.length, this.last);
    this.x = 0;
    this.end();
    this.mark = null;
    this.lastAction = "other";
    this.pww = 0;
    this.focusing = false;
    if (whole) this.statusline(Imp.Remark, "Justified file");
    else this.statusline(Imp.Hush, "Justified paragraph");
  }

  // ---- movement ----

  private up(): void {
    if (this.y === 0) return;
    const row = this.y - this.edittop;
    this.y--;
    this.x = indexAt(this.line(), this.pww);
    if (row === 0) this.edittop = Math.max(0, this.edittop - 1);
    else if (this.offscreen()) this.adjust(Manner.Flowing);
  }

  private down(): void {
    if (this.y === this.last) return;
    const row = this.y - this.edittop;
    this.y++;
    this.x = indexAt(this.line(), this.pww);
    if (row === this.editRows - 1) this.edittop++;
    else if (this.offscreen()) this.adjust(Manner.Flowing);
  }

  private left(): void {
    if (this.x > 0) this.x--;
    else if (this.y > 0) {
      this.y--;
      this.x = this.line().length;
    }
    this.redraw(Manner.Flowing);
  }

  private right(): void {
    if (this.x < this.line().length) this.x++;
    else if (this.y < this.last) {
      this.y++;
      this.x = 0;
    }
    this.redraw(Manner.Flowing);
  }

  private home(): void {
    const line = this.line();
    let moved = false;
    if (this.smartHome) {
      let indent = 0;
      while (line[indent] === " " || line[indent] === "\t") indent++;
      if (indent < line.length) {
        this.x = this.x === indent ? 0 : indent;
        moved = true;
      }
    }
    if (!moved) this.x = 0;
    this.pww = this.xplustabs();
  }

  private end_(): void {
    this.x = this.line().length;
    this.pww = this.xplustabs();
  }

  private pageDown(): void {
    const must = this.editRows < 3 ? 1 : this.editRows - 2;
    const row = this.y - this.edittop;
    if (this.y + must > this.last) return this.lastLine();
    this.y += must;
    this.x = indexAt(this.line(), this.pww);
    this.adjust(Manner.Stationary, row);
  }

  private pageUp(): void {
    const must = this.editRows < 3 ? 1 : this.editRows - 2;
    const row = this.y - this.edittop;
    if (this.y - must < 0) return this.firstLine();
    this.y -= must;
    this.x = indexAt(this.line(), this.pww);
    this.adjust(Manner.Stationary, row);
  }

  private firstLine(): void {
    this.y = 0;
    this.x = 0;
    this.pww = 0;
  }

  private lastLine(): void {
    this.y = this.last;
    this.x = this.line().length;
    this.pww = this.xplustabs();
    if (this.offscreen()) this.adjust(Manner.Flowing);
    this.focusing = false;
  }

  private topRow(): void {
    this.y = this.edittop;
    this.x = indexAt(this.line(), this.pww);
  }

  private bottomRow(): void {
    this.y = Math.min(this.edittop + this.editRows - 1, this.last);
    this.x = indexAt(this.line(), this.pww);
  }

  private scroll(down: boolean): void {
    if (down) {
      if (this.edittop >= this.last) return;
      this.edittop++;
      if (this.y < this.edittop) {
        this.y = this.edittop;
        this.x = indexAt(this.line(), this.pww);
      }
    } else {
      if (this.edittop === 0) return;
      this.edittop--;
      if (this.y >= this.edittop + this.editRows) {
        this.y = this.edittop + this.editRows - 1;
        this.x = indexAt(this.line(), this.pww);
      }
    }
  }

  private prevWord(): void {
    let seen = false;
    for (;;) {
      if (this.x === 0) {
        if (this.y === 0) break;
        this.y--;
        this.x = this.line().length;
      }
      if (this.x === 0) continue;
      this.x--;
      if (isWordChar(this.line()[this.x])) {
        seen = true;
        if (this.x === 0) break;
      } else if (seen) {
        this.x++;
        break;
      }
    }
  }

  private nextWord(): void {
    let seenSpace = !isWordChar(this.line()[this.x]);
    for (;;) {
      if (this.x >= this.line().length) {
        if (this.y === this.last) break;
        this.y++;
        this.x = 0;
        seenSpace = true;
      } else this.x++;
      if (!isWordChar(this.line()[this.x])) seenSpace = true;
      else if (seenSpace) break;
    }
  }

  private prevBlock(): void {
    let isText = false;
    let seenText = false;
    while (this.y > 0 && (!seenText || isText)) {
      this.y--;
      isText = !isBlankLine(this.line());
      seenText ||= isText;
    }
    if (seenText && this.y < this.last && isBlankLine(this.line())) this.y++;
    this.x = 0;
    this.redraw(Manner.Centering);
  }

  private nextBlock(): void {
    let isWhite = isBlankLine(this.line());
    let seenWhite = isWhite;
    while (this.y < this.last && (!seenWhite || isWhite)) {
      this.y++;
      isWhite = isBlankLine(this.line());
      seenWhite ||= isWhite;
    }
    this.x = 0;
    this.redraw(Manner.Centering);
  }

  private paraBegin(): void {
    if (this.y > 0) this.y--;
    while (this.y > 0 && (isBlankLine(this.line()) || !isBlankLine(this.line(this.y - 1)))) this.y--;
    this.x = 0;
    this.redraw(Manner.Centering);
  }

  private paraEnd(): void {
    while (this.y < this.last && isBlankLine(this.line())) this.y++;
    while (this.y < this.last && !isBlankLine(this.line())) this.y++;
    this.x = this.y === this.last ? this.line().length : 0;
    this.redraw(Manner.Centering);
  }

  private findBracket(): void {
    const pairs = "([{<>}])";
    const ch = this.line()[this.x];
    const i = ch === undefined ? -1 : pairs.indexOf(ch);
    if (i < 0) return this.statusline(Imp.Ahem, "Not a bracket");
    const mate = pairs[pairs.length - 1 - i]!;
    const forward = i < pairs.length / 2;
    let depth = 0;
    let y = this.y;
    let x = this.x;
    for (;;) {
      if (forward) {
        x++;
        while (x >= this.line(y).length) {
          if (y === this.last) return this.statusline(Imp.Ahem, "No matching bracket");
          y++;
          x = 0;
          if (this.line(y).length > 0) break;
        }
      } else {
        x--;
        while (x < 0) {
          if (y === 0) return this.statusline(Imp.Ahem, "No matching bracket");
          y--;
          x = this.line(y).length - 1;
        }
      }
      const c = this.line(y)[x];
      if (c === ch) depth++;
      else if (c === mate) {
        if (depth === 0) break;
        depth--;
      }
    }
    this.y = y;
    this.x = x;
    this.redraw(Manner.Centering);
  }

  private doCycle(): void {
    const goal = [Math.floor(this.editRows / 2), 0, this.editRows - 1][this.cycle % 3]!;
    this.edittop = Math.max(0, this.y - goal);
    this.cycle++;
  }

  private toggleMark(): void {
    if (!this.mark) {
      this.mark = { y: this.y, x: this.x };
      this.statusline(Imp.Hush, "Mark Set");
    } else {
      this.mark = null;
      this.statusline(Imp.Hush, "Mark Unset");
    }
  }

  /** With mouse support on, a left click in the edit window puts the cursor there. */
  private click(m: Mouse): void {
    if (!this.mouse || m.button !== 0 || !m.press) return;
    let row = m.row - 1 - this.topRows;
    if (row < 0 || row >= this.editRows) return;
    let y = this.edittop;
    while (y < this.last && row >= this.chunks(y)) row -= this.chunks(y++);
    const col = Math.max(0, m.col - 1 - this.margin);
    const from = this.softwrap ? Math.min(row, this.chunks(y) - 1) * this.editCols : y === this.y ? this.pageStart(this.xplustabs()) : 0;
    this.y = y;
    this.x = indexAt(this.line(y), from + col);
    this.focusing = false;
    this.redraw(Manner.Flowing);
  }

  private wordCount(): void {
    let top: Pos = { y: 0, x: 0 };
    let bot: Pos = { y: this.last, x: 0 };
    let chars = this.totsize();
    const region = this.region();
    if (region) {
      [top, bot] = region;
      chars = Array.from(this.between(top, bot)).length;
    }
    const lines = bot.y - top.y + (bot.x === 0 || (top.y === bot.y && top.x === bot.x) ? 0 : 1);
    // As do_next_word counts: runs of letters and digits; punctuation separates words.
    const words = this.between(top, bot).match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
    this.statusline(
      Imp.Info,
      `${region ? "In Selection:  " : ""}${plural(lines, "line", "lines")},  ${plural(words, "word", "words")},  ${plural(chars, "character", "characters")}`,
    );
  }

  private toggle(name: string, flip: () => boolean, inverted = false): void {
    const on = flip();
    this.focusing = false;
    this.statusline(Imp.Remark, `${name} ${on !== inverted ? "enabled" : "disabled"}`);
  }

  // ---- key dispatch ----

  private dispatch(key: Key): void {
    if ("mouse" in key) {
      if (this.mode.kind === "edit") this.click(key.mouse);
      return;
    }
    if (this.countdown > 0 && --this.countdown === 0) this.wipe();
    const mode = this.mode;
    switch (mode.kind) {
      case "edit":
        this.editKey(key);
        break;
      case "prompt":
        this.promptKey(mode, key);
        break;
      case "yesno":
        this.yesNoKey(mode, key);
        break;
      case "help":
        this.helpKey(mode, key);
        break;
      case "verbatim":
        this.mode = { kind: "edit" };
        this.wipe();
        this.inject("text" in key ? key.text : verbatimOf(key.key));
        break;
    }
    // What nano's main loop does before reading the next key in the edit window.
    if ((this.mode as Mode).kind === "edit") {
      if (this.offscreen()) this.adjust(this.focusing ? Manner.Centering : Manner.Flowing);
      if (this.constantShow && this.lastImp === Imp.Vacuum) {
        this.reportCursorPosition();
        this.lastImp = Imp.Vacuum;
      }
    }
  }

  private editKey(key: Press): void {
    this.lastImp = Imp.Vacuum;
    this.focusing = true;
    this.spotlight = null;
    const name = "text" in key ? null : key.key;
    if (name !== "^L") this.cycle = 0;
    if (name !== "^K" && name !== "F9" && name !== "M-6" && name !== "M-^") this.keepCut = false;
    if ("text" in key) this.inject(key.text);
    else if (!this.mainKey(key.key)) this.unboundKey(key);
  }

  /** The main editor's keys; false when the key is unbound. */
  private mainKey(k: string): boolean {
    switch (k) {
      case "^G":
      case "F1":
        this.mode = { kind: "help", lines: helpLines(this.cols, this.rows), top: 0, cur: 0 };
        this.wipe();
        return true;
      case "^X":
      case "F2":
        this.exit();
        return true;
      case "^O":
      case "F3":
        this.writeOut(false, true);
        return true;
      case "^S":
        this.writeOut(false, false);
        return true;
      case "^R":
      case "Ins":
      case "F5":
        this.insertFile(false);
        return true;
      case "^F":
      case "^W":
      case "F6":
        this.backwards = false;
        this.searchInit(false, "");
        return true;
      case "^B":
      case "^Q":
        this.backwards = true;
        this.searchInit(false, "");
        return true;
      case "^\\":
      case "M-R":
        this.backwards = false;
        this.searchInit(true, "");
        return true;
      case "M-W":
      case "M-F":
        this.backwards = false;
        this.research();
        return true;
      case "M-Q":
      case "M-B":
        this.backwards = true;
        this.research();
        return true;
      case "^K":
      case "F9":
        this.cut();
        return true;
      case "^U":
      case "F10":
        this.paste();
        return true;
      case "M-6":
      case "M-^":
        this.copy();
        return true;
      case "M-T":
        this.cutTillEnd();
        return true;
      case "M-Del":
        this.zap();
        return true;
      case "^T":
        this.execute();
        return true;
      case "^J":
      case "F4":
        this.justify(false);
        return true;
      case "M-J":
        this.justify(true);
        return true;
      case "^C":
      case "F11":
        this.reportCursorPosition();
        return true;
      case "^_":
      case "^/":
      case "M-G":
        this.gotoLine("");
        return true;
      case "M-U":
        this.undo();
        return true;
      case "M-E":
        this.redo();
        return true;
      case "M-A":
      case "^^":
      case "^6":
        this.toggleMark();
        return true;
      case "M-]":
        this.findBracket();
        return true;
      case "Left":
        this.left();
        return true;
      case "Right":
        this.right();
        return true;
      case "^Left":
      case "M-Space":
        this.prevWord();
        this.redraw(Manner.Flowing);
        return true;
      case "^Right":
      case "^Space":
        this.nextWord();
        this.redraw(Manner.Flowing);
        return true;
      case "^A":
      case "Home":
        this.home();
        return true;
      case "^E":
      case "End":
        this.end_();
        return true;
      case "^P":
      case "Up":
        this.up();
        return true;
      case "^N":
      case "Down":
        this.down();
        return true;
      case "M-Up":
      case "M--":
      case "M-_":
        this.scroll(false);
        return true;
      case "M-Down":
      case "M-+":
      case "M-=":
        this.scroll(true);
        return true;
      case "^Up":
      case "M-7":
        this.prevBlock();
        return true;
      case "^Down":
      case "M-8":
        this.nextBlock();
        return true;
      case "M-(":
      case "M-9":
        this.paraBegin();
        return true;
      case "M-)":
      case "M-0":
        this.paraEnd();
        return true;
      case "M-Home":
        this.topRow();
        return true;
      case "M-End":
        this.bottomRow();
        return true;
      case "^Y":
      case "PgUp":
      case "F7":
        this.pageUp();
        return true;
      case "^V":
      case "PgDn":
      case "F8":
        this.pageDown();
        return true;
      case "M-\\":
      case "^Home":
        this.firstLine();
        return true;
      case "M-/":
      case "^End":
        this.lastLine();
        return true;
      case "Tab":
        this.doTab();
        return true;
      case "Enter":
        this.doEnter();
        return true;
      case "Bsp":
      case "^H":
      case "Sh-Del":
        this.backspace(k);
        return true;
      case "^D":
      case "Del":
        this.deletion(false);
        return true;
      case "M-Bsp":
      case "Sh-^Del":
        this.chopWord(false);
        return true;
      case "^Del":
        this.chopWord(true);
        return true;
      case "M-D":
        this.wordCount();
        return true;
      case "M-V":
        this.mode = { kind: "verbatim" };
        this.statusline(Imp.Info, "Verbatim Input");
        return true;
      case "M-}":
        this.indent(true);
        return true;
      case "M-{":
      case "Sh-Tab":
        this.indent(false);
        return true;
      case "M-3":
        this.comment();
        return true;
      case "^L":
        this.doCycle();
        return true;
      case "^Z":
        this.statusline(Imp.Ahem, "To suspend, type ^T^Z");
        return true;
      case "F12":
        this.statusline(Imp.Alert, 'Error invoking "spell"');
        return true;
      case "M-X":
        if (this.rows < 5) {
          this.statusline(Imp.Ahem, "Too tiny");
          return true;
        }
        this.toggle("Help mode", () => (this.noHelp = !this.noHelp), true);
        if (this.offscreen()) this.adjust(Manner.Flowing);
        return true;
      case "M-C":
        this.constantShow = !this.constantShow;
        this.wipe();
        return true;
      case "M-I":
        this.toggle("Auto indent", () => (this.autoIndent = !this.autoIndent));
        return true;
      case "M-K":
        this.toggle("Cut to end", () => (this.cutFromCursor = !this.cutFromCursor));
        this.keepCut = false;
        return true;
      case "M-O":
        this.toggle("Conversion of typed tabs to spaces", () => (this.tabsToSpaces = !this.tabsToSpaces));
        return true;
      case "M-H":
        this.toggle("Smart home key", () => (this.smartHome = !this.smartHome));
        return true;
      case "M-P":
        this.toggle("Whitespace display", () => (this.showWhitespace = !this.showWhitespace));
        return true;
      case "M-Y":
        this.toggle("Color syntax highlighting", () => (this.noSyntax = !this.noSyntax), true);
        return true;
      case "M-M":
        this.toggle("Mouse support", () => (this.mouse = !this.mouse));
        return true;
      case "M-N":
        this.toggle("Line numbering", () => (this.lineNumbers = !this.lineNumbers));
        return true;
      case "M-S":
        this.toggle("Soft wrapping of overlong lines", () => (this.softwrap = !this.softwrap));
        if (this.offscreen()) this.adjust(Manner.Flowing);
        return true;
      // Bound in nano but with nothing to show here: the hidden interface, hard wrapping, macros, anchors,
      // word completion, other buffers.
      case "M-$":
      case "M-Z":
      case "M-L":
      case "M-#":
      case "M-:":
      case "M-;":
      case "M-Ins":
      case 'M-"':
      case "M-'":
      case "M-PgUp":
      case "M-PgDn":
      case "^]":
      case "M-Left":
      case "M-Right":
      case "M-,":
      case "M-<":
      case "M-.":
      case "M->":
        return true;
      default:
        return false;
    }
  }

  // ---- prompts ----

  private prompt(p: Omit<Prompt, "kind" | "answer" | "x" | "hpos" | "stash"> & { answer?: string }): void {
    const answer = Array.from(p.answer ?? "");
    this.mode = { ...p, kind: "prompt", answer, x: answer.length, hpos: p.history?.length ?? 0, stash: [] };
    this.lastImp = Imp.Vacuum;
  }

  private leavePrompt(): void {
    this.mode = { kind: "edit" };
    if (this.lastImp === Imp.Vacuum) this.wipe();
  }

  private promptKey(p: Prompt, key: Press): void {
    if ("text" in key) {
      p.answer.splice(p.x, 0, key.text);
      p.x++;
      return;
    }
    const k = key.key;
    switch (k) {
      case "Enter": {
        const answer = p.answer.join("");
        if (p.history && answer) {
          const i = p.history.indexOf(answer);
          if (i >= 0) p.history.splice(i, 1);
          p.history.push(answer);
        }
        this.leavePrompt();
        return p.done(answer);
      }
      case "^C":
        this.leavePrompt();
        return p.done(null);
      case "Left":
      case "^B":
        if (p.x > 0) p.x--;
        return;
      case "Right":
      case "^F":
        if (p.x < p.answer.length) p.x++;
        return;
      case "Home":
      case "^A":
        p.x = 0;
        return;
      case "End":
      case "^E":
        p.x = p.answer.length;
        return;
      case "Bsp":
      case "^H":
        if (p.x > 0) p.answer.splice(--p.x, 1);
        return;
      case "Del":
      case "^D":
        p.answer.splice(p.x, 1);
        return;
      case "^K":
      case "F9":
        if (p.x === p.answer.length) p.x = 0;
        p.answer.length = p.x;
        return;
      case "^U":
      case "F10":
        if (this.cutbuffer !== null) {
          const first = Array.from(this.cutbuffer.split("\n")[0]!);
          p.answer.splice(p.x, 0, ...first);
          p.x += first.length;
        }
        return;
      case "M-6":
        if (p.answer.length > 0) {
          this.cutbuffer = p.answer.join("");
          p.x = 0;
        }
        return;
      case "^P":
      case "Up":
      case "^N":
      case "Down":
        if (!p.history) break;
        if (k === "^P" || k === "Up") {
          if (p.hpos === 0) return;
          if (p.hpos === p.history.length) p.stash = p.answer.slice();
          p.hpos--;
        } else {
          if (p.hpos >= p.history.length) return;
          p.hpos++;
        }
        p.answer = p.hpos === p.history.length ? p.stash.slice() : Array.from(p.history[p.hpos]!);
        p.x = p.answer.length;
        return;
    }
    if (p.onKey(k)) return;
    this.host.bell();
  }

  private yesNo(question: string, withAll: boolean, done: (choice: Choice) => void): void {
    this.mode = { kind: "yesno", question, withAll, done };
  }

  private yesNoKey(m: { withAll: boolean; done: (c: Choice) => void }, key: Press): void {
    let choice: Choice | null = null;
    const t = "text" in key ? key.text : null;
    const k = "text" in key ? null : key.key;
    if (t === "y" || t === "Y" || k === "^Y") choice = "yes";
    else if (t === "n" || t === "N" || k === "^N" || k === "^Q") choice = "no";
    else if (m.withAll && (t === "a" || t === "A" || k === "^A")) choice = "all";
    else if (k === "^C") choice = "cancel";
    if (!choice) {
      if (k !== "^L") this.host.bell();
      return;
    }
    this.mode = { kind: "edit" };
    m.done(choice);
  }

  // ---- write out and exit ----

  private exit(): void {
    if (!this.dirty()) return this.gone();
    this.yesNo("Save modified buffer? ", false, (choice) => {
      if (choice === "no") this.gone();
      else if (choice === "yes") this.writeOut(true, true);
      else this.statusline(Imp.Hush, "Cancelled");
    });
  }

  private gone(): void {
    this.mode = { kind: "gone" };
    this.host.exit();
  }

  private writeOut(exiting: boolean, withPrompt: boolean, given = this.name): void {
    if (!withPrompt && this.name !== "") return this.writeFile(this.name, exiting);
    let backup = false;
    const format = () => (this.format === "dos" ? " [DOS Format]" : this.format === "mac" ? " [Mac Format]" : "");
    // An unnamed buffer asks for a name as nano does.
    const label = () => `${this.name === "" ? "File Name to Write" : "Write to File"}${format()}${backup ? " [Backup]" : ""}`;
    this.prompt({
      menu: "writefile",
      label,
      answer: given,
      history: null,
      onKey: (k) => {
        if (k === "M-D") this.format = this.format === "dos" ? "unix" : "dos";
        else if (k === "M-M") this.format = this.format === "mac" ? "unix" : "mac";
        else if (k === "M-B") backup = !backup;
        else return false;
        return true;
      },
      done: (answer) => {
        if (!answer) return this.statusline(Imp.Hush, "Cancelled");
        if (this.name !== "" && answer !== this.name) {
          this.yesNo("Save file under DIFFERENT NAME? ", false, (choice) => {
            if (choice === "yes") this.writeFile(answer, exiting);
            else this.writeOut(exiting, true, answer);
          });
          return;
        }
        this.writeFile(answer, exiting);
      },
    });
  }

  /** Writes the buffer to `name`: its own file through `save`, another one through `saveAs` (nano then holds that one). */
  private writeFile(name: string, exiting: boolean): void {
    const elsewhere = name !== this.name;
    if (!elsewhere && this.readOnly) return this.statusline(Imp.Alert, `Error writing ${name}: Permission denied`);
    if (!elsewhere && this.diskChanged) {
      this.yesNo("File was modified since you opened it; continue saving? ", false, (choice) => {
        if (choice !== "yes") return this.statusline(Imp.Hush, "Cancelled");
        this.diskChanged = false;
        this.writeFile(name, exiting);
      });
      return;
    }
    this.mode = { kind: "busy" };
    const pos = this.undoPos;
    const count = this.lines.length - 1;
    const text = this.text();
    const written = elsewhere ? this.host.saveAs(name, text, true) : this.host.save(text);
    void written.then((error) => {
      this.mode = { kind: "edit" };
      this.lastImp = Imp.Vacuum;
      if (error !== null) this.statusline(Imp.Alert, `Error writing ${name}: ${error}`);
      else {
        if (elsewhere) {
          this.name = name;
          this.readOnly = false;
          this.syntax = syntaxFor(this.host.resolve(name));
        }
        this.diskChanged = false;
        this.savedPos = pos;
        this.lastAction = "other";
        this.statusline(Imp.Remark, `Wrote ${plural(count, "line", "lines")}`);
        if (exiting) return this.gone();
      }
      const rest = this.queued;
      this.queued = [];
      this.feed(rest);
    });
  }

  private insertFile(execute: boolean): void {
    this.prompt({
      menu: execute ? "execute" : "insertfile",
      label: () => (execute ? "Command to execute" : "File to insert [from ./]"),
      history: null,
      onKey: (k) => {
        if (k !== "^X") return false;
        const answer = (this.mode as Prompt).answer.join("");
        this.mode = { kind: "edit" };
        this.insertFile(!execute);
        const next = this.mode as Mode;
        if (next.kind === "prompt") {
          next.answer = Array.from(answer);
          next.x = answer.length;
        }
        return true;
      },
      done: (answer) => {
        if (!answer) return this.statusline(Imp.Hush, "Cancelled");
        if (!execute) return this.readInto(answer);
        // No programs can be run from inside the editor here; the shell answers as dash does.
        const command = answer.trim().split(/\s+/)[0] ?? answer;
        this.begin("insertion");
        this.insertText(`sh: 1: ${command}: not found\n`);
        this.statusline(Imp.Remark, "Read 1 line");
        this.end();
        this.lastAction = "other";
        this.pww = this.xplustabs();
        this.focusing = false;
      },
    });
  }

  /** ^R: inserts the file `name` at the cursor, as nano does. */
  private readInto(name: string): void {
    this.mode = { kind: "busy" };
    void this.host.read(name).then((text) => {
      this.mode = { kind: "edit" };
      this.lastImp = Imp.Vacuum;
      if (text === null) this.statusline(Imp.Alert, `File "${name}" not found`);
      else {
        this.begin("insertion");
        this.insertText(text);
        this.end();
        this.lastAction = "other";
        this.pww = this.xplustabs();
        this.focusing = false;
        const n = text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
        this.statusline(Imp.Remark, `Read ${plural(n, "line", "lines")}`);
      }
      const rest = this.queued;
      this.queued = [];
      this.feed(rest);
    });
  }

  private execute(): void {
    this.insertFile(true);
  }

  // ---- go to line ----

  private gotoLine(answer: string): void {
    this.prompt({
      menu: "gotoline",
      label: () => "Enter line number, column number",
      answer,
      history: null,
      onKey: (k) => {
        const leave = () => this.leavePrompt();
        if (k === "^T" || k === "^_" || k === "^/") {
          const typed = (this.mode as Prompt).answer.join("");
          leave();
          this.backwards = false;
          this.searchInit(false, typed);
        } else if (k === "^Y") {
          leave();
          this.firstLine();
        } else if (k === "^V") {
          leave();
          this.lastLine();
        } else if (k === "^W") {
          leave();
          this.paraBegin();
        } else if (k === "^O") {
          leave();
          this.paraEnd();
        } else return false;
        return true;
      },
      done: (text) => {
        if (!text) return this.statusline(Imp.Hush, "Cancelled");
        const parsed = parseLineColumn(text);
        if (!parsed) return this.statusline(Imp.Ahem, "Invalid line or column number");
        let [line, column] = parsed;
        if (line === null) line = this.y + 1;
        if (column === null) column = this.pww + 1;
        if (line < 0) line = this.lines.length + line + 1;
        line = Math.min(Math.max(line, 1), this.lines.length);
        this.y = line - 1;
        if (column < 0) column = columnOf(this.line(), this.line().length) + column + 2;
        column = Math.max(column, 1);
        this.x = indexAt(this.line(), column - 1);
        this.pww = column - 1;
        this.adjust(text.trimStart().startsWith(",") ? Manner.Stationary : Manner.Centering);
      },
    });
  }

  // ---- search and replace ----

  private searchInit(replacing: boolean, answer: string): void {
    const label = () => {
      let last = "";
      if (this.lastSearch) {
        const limit = Math.floor(this.cols / 3);
        last = ` [${clipCols(this.lastSearch, limit)}${widthOf(this.lastSearch) > limit ? "..." : ""}]`;
      }
      return `Search${this.caseSensitive ? " [Case Sensitive]" : ""}${this.useRegexp ? " [Regexp]" : ""}${this.backwards ? " [Backwards]" : ""}${replacing ? " (to replace)" : ""}${last}`;
    };
    this.prompt({
      menu: replacing ? "replace" : "whereis",
      label,
      answer,
      history: this.searchHistory,
      onKey: (k) => {
        if (k === "M-C") this.caseSensitive = !this.caseSensitive;
        else if (k === "M-R") this.useRegexp = !this.useRegexp;
        else if (k === "M-B") this.backwards = !this.backwards;
        else if (k === "^R") {
          replacing = !replacing;
          (this.mode as Prompt).menu = replacing ? "replace" : "whereis";
        } else if (!replacing && (k === "^T" || k === "^_" || k === "^/")) {
          const typed = (this.mode as Prompt).answer.join("");
          this.leavePrompt();
          this.gotoLine(typed);
        } else return false;
        return true;
      },
      done: (text) => {
        if (text === null || (text === "" && !this.lastSearch)) return this.statusline(Imp.Hush, "Cancelled");
        if (text) this.lastSearch = text;
        if (this.useRegexp && !this.compile(this.lastSearch)) return;
        if (replacing) this.askReplacement();
        else this.goLooking();
      },
    });
  }

  private compile(pattern: string): RegExp | null {
    try {
      return new RegExp(pattern, this.caseSensitive ? "gu" : "giu");
    } catch {
      this.statusline(Imp.Ahem, `Bad regex "${pattern}": Invalid regular expression`);
      return null;
    }
  }

  /** The start and length of the match in `line` at or after `from` (or at or before it, backwards). */
  private match(line: Line, from: number, needle: string): [number, number] | null {
    const text = line.join("");
    // Work in UTF-16 offsets, then convert back to character indexes.
    const units = (i: number) => line.slice(0, i).join("").length;
    const chars = (u: number) => Array.from(text.slice(0, u)).length;
    const start = units(from);
    if (this.useRegexp) {
      const re = this.compile(needle);
      if (!re) return null;
      let best: [number, number] | null = null;
      for (const m of text.matchAll(re)) {
        if (this.backwards) {
          if (m.index > start) break;
          best = [m.index, m[0].length];
        } else if (m.index >= start) {
          best = [m.index, m[0].length];
          break;
        }
        if (m[0].length === 0) re.lastIndex++;
      }
      return best && [chars(best[0]), Array.from(text.slice(best[0], best[0] + best[1])).length];
    }
    const hay = this.caseSensitive ? text : text.toLowerCase();
    const pin = this.caseSensitive ? needle : needle.toLowerCase();
    const at = this.backwards ? hay.lastIndexOf(pin, start) : hay.indexOf(pin, start);
    return at < 0 ? null : [chars(at), Array.from(needle).length];
  }

  /** `findnextstr`: moves the cursor to the next match; false when there is none. */
  private findNext(needle: string, justFind: boolean, skipone: boolean, begin: Pos): number | null {
    let y = this.y;
    let from = this.x;
    let found: [number, number] | null = null;
    for (;;) {
      if (skipone) {
        skipone = false;
        if (this.backwards && from > 0) found = this.match(this.line(y), from - 1, needle);
        else if (!this.backwards && from < this.line(y).length) found = this.match(this.line(y), from + 1, needle);
      } else found = this.match(this.line(y), from, needle);
      if (found && (y < this.last || this.line(y).length > 0)) break;
      found = null;
      if (this.cameFullCircle) return null;
      y += this.backwards ? -1 : 1;
      if (y < 0 || y > this.last) {
        y = this.backwards ? this.last : 0;
        if (justFind) this.statusline(Imp.Remark, "Search Wrapped");
      }
      if (y === begin.y) this.cameFullCircle = true;
      from = this.backwards ? this.line(y).length : 0;
    }
    const [fx, len] = found;
    if (this.cameFullCircle && ((!this.backwards && (fx > begin.x || (!justFind && fx === begin.x))) || (this.backwards && fx < begin.x))) return null;
    this.y = y;
    this.x = fx;
    if (justFind && !this.mark) {
      const from_ = this.xplustabs();
      this.spotlight = { y, from: from_, to: columnOf(this.line(), fx + len) };
    }
    return len;
  }

  private notFound(needle: string): void {
    const half = Math.floor(this.cols / 2);
    const shown = clipCols(needle, half);
    this.statusline(Imp.Ahem, `"${shown}${shown.length < needle.length ? "..." : ""}" not found`);
  }

  private goLooking(): void {
    const was = { y: this.y, x: this.x };
    this.cameFullCircle = false;
    const found = this.findNext(this.lastSearch, true, true, was);
    if (found !== null && this.y === was.y && this.x === was.x) this.statusline(Imp.Remark, "This is the only occurrence");
    else if (found === null) this.notFound(this.lastSearch);
    this.redraw(Manner.Centering);
  }

  private research(): void {
    if (!this.lastSearch) return this.statusline(Imp.Ahem, "No current search pattern");
    if (this.useRegexp && !this.compile(this.lastSearch)) return;
    this.goLooking();
  }

  private askReplacement(): void {
    const needle = this.lastSearch;
    this.prompt({
      menu: "replacewith",
      label: () => "Replace with",
      history: this.replaceHistory,
      onKey: () => false,
      done: (replacement) => {
        if (replacement === null) return this.statusline(Imp.Hush, "Cancelled");
        this.replaceLoop(needle, replacement);
      },
    });
  }

  /** `do_replace_loop` with its yes/no/all question, then `ask_for_and_do_replacements`' ending. */
  private replaceLoop(needle: string, replacement: string): void {
    const wasTop = this.edittop;
    const begin = { y: this.y, x: this.x };
    let replaceAll = false;
    let replaced = -1;
    this.cameFullCircle = false;
    const finish = () => {
      if (replaced === -1) this.notFound(needle);
      this.edittop = wasTop;
      this.y = begin.y;
      this.x = Math.min(begin.x, this.line().length);
      this.pww = this.xplustabs();
      this.spotlight = null;
      if (replaced >= 0) this.statusline(Imp.Remark, `Replaced ${plural(replaced, "occurrence", "occurrences")}`);
    };
    const replaceOne = (len: number) => {
      const line = this.line();
      const matched = line.slice(this.x, this.x + len).join("");
      let withText = replacement;
      if (this.useRegexp) {
        const re = this.compile(needle);
        if (re) withText = matched.replace(new RegExp(re.source, re.flags.replace("g", "")), replacement.replace(/\\(\d)/g, "$$$1"));
      }
      const chars = Array.from(withText);
      this.begin("replacement");
      this.setLine(this.y, [...line.slice(0, this.x), ...chars, ...line.slice(this.x + len)]);
      this.end();
      if (this.y === begin.y && this.x < begin.x) {
        if (begin.x < this.x + len) begin.x = this.x + len;
        begin.x += chars.length - len;
      }
      if (!this.backwards) this.x += chars.length;
      replaced++;
      return len === 0;
    };
    const step = (skipone: boolean): void => {
      for (;;) {
        const len = this.findNext(needle, false, skipone, begin);
        if (len === null) return finish();
        if (replaced === -1) replaced = 0;
        if (replaceAll) {
          skipone = replaceOne(len);
          continue;
        }
        this.spotlight = { y: this.y, from: this.xplustabs(), to: columnOf(this.line(), this.x + len) };
        if (this.offscreen()) this.adjust(Manner.Centering);
        this.yesNo("Replace this instance?", true, (choice) => {
          this.spotlight = null;
          if (choice === "cancel") return finish();
          replaceAll = choice === "all";
          let skip = choice === "no" || this.backwards;
          if (choice !== "no") skip = replaceOne(len) || skip;
          step(skip);
        });
        return;
      }
    };
    step(this.backwards);
    this.lastAction = "other";
  }

  // ---- help viewer ----

  /** The help viewer: a read-only buffer whose current line moves with the view (`show_help`). */
  private helpKey(m: HelpView, key: Press): void {
    this.lastImp = Imp.Vacuum;
    const rows = this.editRows;
    const last = m.lines.length - 1;
    const must = rows < 3 ? 1 : rows - 2;
    // Like less, the help viewer takes a few plain letters (`interpret`).
    const letters: Record<string, string> = { b: "PgUp", "-": "PgUp", " ": "PgDn", e: "^X", q: "^X", x: "^X" };
    const k = "text" in key ? (letters[key.text.toLowerCase()] ?? null) : key.key;
    switch (k) {
      case "^X":
      case "^G":
      case "^C":
      case "F1":
      case "F2":
        this.mode = { kind: "edit" };
        this.wipe();
        return;
      case "Up":
      case "^P":
      case "M-Up":
      case "M--":
      case "M-_":
        if (m.top === 0) return;
        m.top--;
        if (m.cur >= m.top + rows) m.cur = m.top + rows - 1;
        return;
      case "Down":
      case "^N":
      case "M-Down":
      case "M-+":
      case "M-=":
        if (m.top + rows - 1 >= last) return;
        m.top++;
        if (m.cur < m.top) m.cur = m.top;
        return;
      case "PgUp":
      case "^Y":
      case "F7":
      case "Bsp":
        if (m.cur - must < 0) {
          m.cur = 0;
          if (m.cur < m.top) m.top = 0;
        } else {
          const row = m.cur - m.top;
          m.cur -= must;
          m.top = Math.max(0, m.cur - row);
        }
        return;
      case "PgDn":
      case "^V":
      case "F8":
      case "Space":
        if (m.cur + must > last) {
          m.cur = last;
          if (m.cur >= m.top + rows) m.top = Math.max(0, last - (rows - 1));
        } else {
          const row = m.cur - m.top;
          m.cur += must;
          m.top = Math.max(0, m.cur - row);
        }
        return;
      case "M-\\":
      case "^Home":
      case "Home":
        m.cur = 0;
        m.top = 0;
        return;
      case "M-/":
      case "^End":
      case "End":
        m.cur = last;
        if (m.cur >= m.top + rows) m.top = Math.max(0, last - (rows - 1));
        return;
      case "^L":
        return;
    }
    this.unboundKey(key);
  }

  // ---- drawing ----

  render(): string {
    // The terminal reports the mouse only while mouse support is on.
    let mouse = "";
    if (this.mouse !== this.mouseSent) {
      mouse = this.mouse ? MOUSE_ON : MOUSE_OFF;
      this.mouseSent = this.mouse;
    }
    const grid = new Grid(this.cols, this.rows);
    const mode = this.mode;
    if (this.topRows > 0) this.titleBar(grid, mode.kind === "help" ? HELP_TITLE : null);
    if (mode.kind === "help") this.drawHelp(grid, mode);
    else this.drawEdit(grid);
    this.drawFoot(grid, mode);
    return mouse + grid.toAnsi();
  }

  private titleBar(grid: Grid, helpTitle: string | null): void {
    const cols = this.cols;
    grid.fill(0, Style.Reverse);
    const upperleft = helpTitle === null ? BRANDING : "";
    const path = helpTitle ?? (this.name || "New Buffer");
    const state = helpTitle === null && this.dirty() ? "Modified" : "";
    let pluglen = helpTitle === null && !state ? widthOf("Modified") + 1 : 0;
    let verlen = widthOf(upperleft) + 3;
    let pathlen = widthOf(path);
    let statelen = widthOf(state) + 2;
    if (statelen > 2) pathlen++;
    if (verlen + pathlen + pluglen + statelen <= cols) grid.put(0, 2, upperleft, Style.Reverse);
    else {
      verlen = 2;
      if (verlen + pathlen + pluglen + statelen > cols) pluglen = 0;
      if (verlen + pathlen + pluglen + statelen > cols) {
        verlen = 0;
        statelen -= 2;
      }
    }
    const offset = verlen > 0 ? verlen + Math.floor((cols - (verlen + pluglen + statelen) - pathlen) / 2) : 0;
    if (pathlen + pluglen + statelen <= cols) grid.put(0, offset, path, Style.Reverse);
    else if (5 + statelen <= cols) {
      const room = cols - statelen - 3;
      const chars = Array.from(path);
      let tail = "";
      for (let i = chars.length - 1; i >= 0 && widthOf(chars[i]! + tail) <= room; i--) tail = chars[i]! + tail;
      grid.put(0, offset, `...${tail}`, Style.Reverse);
    }
    if (statelen > 0 && statelen <= cols) grid.put(0, cols - statelen, state, Style.Reverse);
    else if (statelen > 0) grid.put(0, 0, state, Style.Reverse);
  }

  /** Expands a line into cells with tabs, control characters and wide characters as a terminal shows them. */
  private cells(line: Line): { ch: string; i: number }[] {
    const out: { ch: string; i: number }[] = [];
    line.forEach((c, i) => {
      if (c === "\t") {
        out.push({ ch: this.showWhitespace ? "»" : " ", i });
        while (out.length % TABSIZE !== 0) out.push({ ch: " ", i });
      } else if (c === " " && this.showWhitespace) out.push({ ch: "·", i });
      else if (c.codePointAt(0)! < 0x20 || c === "\x7f") {
        out.push({ ch: "^", i }, { ch: c === "\x7f" ? "?" : String.fromCharCode(c.charCodeAt(0) + 0x40), i });
      } else if (charWidth(c) === 2) out.push({ ch: c, i }, { ch: "", i });
      else out.push({ ch: c, i });
    });
    return out;
  }

  private drawEdit(grid: Grid): void {
    const top = this.topRows;
    const width = this.editCols;
    const margin = this.margin;
    const region = this.region();
    const spans = this.noSyntax ? null : highlight(this.lines.map((l) => l.join("")), this.syntax);
    const visible = (this.mode.kind === "edit" || this.mode.kind === "verbatim") && !this.spotlight;
    let row = 0;
    for (let y = this.edittop; y <= this.last && row < this.editRows; y++) {
      const line = this.line(y);
      const cells = this.cells(line);
      const styles = spans ? charStyles(line, spans[y]!) : null;
      const from = !this.softwrap && y === this.y ? this.pageStart(this.xplustabs()) : 0;
      const first = row;
      for (let k = 0; k < this.chunks(y) && row < this.editRows; k++, row++) {
        const r = top + row;
        if (margin > 0) grid.put(r, 0, k === 0 ? `${String(y + 1).padStart(margin - 1)} ` : " ".repeat(margin), Style.Normal);
        const start = this.softwrap ? k * width : from;
        for (let c = 0; c < width && start + c < cells.length; c++) {
          const cell = cells[start + c]!;
          let style = styles?.[cell.i] ?? Style.Normal;
          if (region) {
            const [a, b] = region;
            const inside = (y > a.y || (y === a.y && cell.i >= a.x)) && (y < b.y || (y === b.y && cell.i < b.x));
            if (inside) style = Style.Reverse;
          }
          if (this.spotlight && this.spotlight.y === y && start + c >= this.spotlight.from && start + c < this.spotlight.to) style = Style.Spotlight;
          const col = margin + c;
          if (cell.ch === "") {
            if (c === 0) grid.put(r, col, "]", style);
            continue;
          }
          if (charWidth(cell.ch) === 2 && c === width - 1) {
            grid.put(r, col, "[", style);
            continue;
          }
          grid.put(r, col, cell.ch, style);
        }
        if (!this.softwrap && from > 0) {
          grid.ch[r]![margin] = "<";
          grid.st[r]![margin] = Style.Reverse;
        }
        if (!this.softwrap && cells.length > from + width) {
          const end = margin + width - 1;
          if (grid.ch[r]![end] === "" && width >= 2) grid.ch[r]![end - 1] = "[";
          grid.ch[r]![end] = ">";
          grid.st[r]![end] = Style.Reverse;
        }
      }
      if (y === this.y) {
        const col = this.xplustabs();
        grid.cursor = this.softwrap
          ? { row: top + first + Math.floor(col / width), col: margin + (col % width), visible }
          : { row: top + first, col: margin + col - from, visible };
      }
    }
  }

  private drawHelp(grid: Grid, m: HelpView): void {
    const top = this.topRows;
    grid.cursor = { row: top + Math.max(0, m.cur - m.top), col: 0, visible: false };
    for (let r = 0; r < this.editRows; r++) {
      const line = m.lines[m.top + r];
      if (line === undefined) break;
      const styles = helpStyles(line);
      let col = 0;
      let unit = 0;
      for (const ch of line) {
        const style = styles[unit] ?? Style.Normal;
        unit += ch.length;
        if (ch === "\t") {
          const next = col + TABSIZE - (col % TABSIZE);
          grid.put(top + r, col, " ".repeat(next - col), style);
          col = next;
        } else col = grid.put(top + r, col, ch, style);
        if (col >= this.cols) break;
      }
    }
  }

  private drawFoot(grid: Grid, mode: Mode): void {
    const status = this.rows - this.bottomRows;
    const bars: [number, number] | null = this.bottomRows === 3 ? [this.rows - 2, this.rows - 1] : null;
    if (mode.kind === "prompt") {
      this.drawPrompt(grid, status, mode);
      if (bars) bottomBars(grid, bars, mode.menu);
      return;
    }
    if (mode.kind === "yesno") {
      grid.fill(status, Style.Reverse);
      grid.put(status, 0, mode.question, Style.Reverse, this.cols - 1);
      if (bars) yesNoBars(grid, bars, mode.withAll);
      grid.cursor = { row: status, col: Math.min(widthOf(mode.question), this.cols - 1), visible: !mode.withAll };
      return;
    }
    if (this.message) {
      const msg = clipCols(this.message.text, this.cols);
      const width = widthOf(msg);
      const start = Math.floor((this.cols - width) / 2);
      const bracketed = start > 1;
      const style = this.message.imp > Imp.Notice ? Style.Error : Style.Reverse;
      grid.put(status, bracketed ? start - 2 : start, bracketed ? `[ ${msg} ]` : msg, style);
    }
    if (bars) bottomBars(grid, bars, mode.kind === "help" ? "help" : "main");
  }

  private drawPrompt(grid: Grid, row: number, p: Prompt): void {
    const cols = this.cols;
    let label = p.label();
    label = clipCols(label, Math.max(cols - 5, 0));
    const base = widthOf(label) + 2;
    const column = base + columnOf(p.answer, p.x);
    const answerWidth = columnOf(p.answer, p.answer.length);
    const statusPage = (c: number) => (c === base || c < cols - 1 ? 0 : cols > base + 2 ? c - base - 1 - ((c - base - 1) % (cols - base - 2)) : c - 2);
    const page = statusPage(column);
    const endPage = statusPage(base + answerWidth - 1);
    grid.fill(row, Style.Reverse);
    grid.put(row, 0, label, Style.Reverse);
    grid.put(row, widthOf(label), ":", Style.Reverse);
    grid.put(row, widthOf(label) + 1, page === 0 ? " " : "<", Style.Reverse);
    const cells = this.cells(p.answer);
    let c = base;
    for (let k = page; k < cells.length && c < cols; k++, c++) {
      const ch = cells[k]!.ch;
      if (ch !== "") grid.put(row, c, ch, Style.Reverse);
    }
    if (page < endPage && base + answerWidth - page > cols) grid.put(row, cols - 1, ">", Style.Reverse);
    grid.cursor = { row, col: column - page, visible: true };
  }
}

/** The first `width` cells of `s`. */
function clipCols(s: string, width: number): string {
  let out = "";
  let w = 0;
  for (const ch of s) {
    w += widthOf(ch);
    if (w > width) break;
    out += ch;
  }
  return out;
}

/** `parse_line_column`: "LINE", "LINE,COLUMN" or ",COLUMN" (also with "." or ":"); null when invalid. */
function parseLineColumn(text: string): [number | null, number | null] | null {
  const s = text.replace(/^ +/, "");
  const num = (t: string): number | null => (/^\s*[-+]?\d+\s*$/.test(t) ? Number(t) : null);
  const comma = s.search(/[,.:]/);
  if (comma < 0) {
    const n = num(s);
    return n === null ? null : [n, null];
  }
  const column = num(s.slice(comma + 1));
  if (column === null) return null;
  if (comma === 0) return [null, column];
  const line = num(s.slice(0, comma));
  return line === null ? null : [line, column];
}

/** What Verbatim Input inserts for a named key: its control character, or its escape sequence. */
function verbatimOf(key: string): string {
  if (key === "Enter") return "\r";
  if (key === "Tab") return "\t";
  if (key === "Bsp") return "\x7f";
  if (/^\^[@-_]$/.test(key)) return String.fromCharCode(key.charCodeAt(1) - 0x40);
  return "";
}
