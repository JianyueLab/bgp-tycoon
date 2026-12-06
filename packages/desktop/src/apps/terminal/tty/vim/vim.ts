import type { EditorFile, EditorHost, Syntax, TtyEditor } from "../types.ts";
import { isChar, keyBytes, parseKeys, type Key } from "./keys.ts";
import { compilePattern, matchesIn, PatternError, searchLines, type Match } from "./regex.ts";
import { highlight, type Group } from "./syntax.ts";
import { charCells, charClass, charLen, prevCol, utf8Length } from "./text.ts";

/**
 * vim 9.1 as Debian 13 ships it, started without a vimrc: `defaults.vim` (ruler, showcmd, incsearch, scrolloff=5,
 * display=truncate, backspace=indent,eol,start, syntax on), the default colour scheme on a dark terminal, and
 * vim's own messages. Drawn as full ANSI frames into the terminal's alternate screen.
 */

export interface Pos {
  line: number;
  col: number;
}

interface Attr {
  fg?: number;
  bg?: number;
  bold?: boolean;
  reverse?: boolean;
  underline?: boolean;
}

/** vim's default highlight groups for `background=dark`, as 16-colour palette indexes. */
const HL = {
  Comment: { fg: 14 },
  Constant: { fg: 13 },
  Special: { fg: 9 },
  Identifier: { fg: 14, bold: true },
  Statement: { fg: 11 },
  PreProc: { fg: 12 },
  Type: { fg: 10 },
  Todo: { fg: 0, bg: 11 },
  NonText: { fg: 12, bold: true },
  SpecialKey: { fg: 12 },
  LineNr: { fg: 11 },
  ErrorMsg: { fg: 15, bg: 1 },
  WarningMsg: { fg: 9 },
  ModeMsg: { bold: true },
  MoreMsg: { fg: 10 },
  Search: { fg: 0, bg: 11 },
  IncSearch: { reverse: true },
  Visual: { bg: 8 },
  MatchParen: { bg: 6 },
} satisfies Record<Group | string, Attr>;

type Mode = "normal" | "insert" | "replace" | "visual" | "vline" | "vblock" | "cmdline" | "hitenter" | "confirm";
type VisualMode = "visual" | "vline" | "vblock";

/** A running `:s`, resumable while `:s///c` waits for an answer. */
interface SubJob {
  re: RegExp;
  rep: string;
  pat: string;
  global: boolean;
  /** The `n` flag: count matches, change nothing. */
  count: boolean;
  confirm: boolean;
  /** `a` was answered: replace the rest without asking. */
  all: boolean;
  noError: boolean;
  print: "p" | "#" | "l" | null;
  line: number;
  col: number;
  end: number;
  /** No empty match right after the previous match (as in `:s/x*` on "xxa" with `/-/g`). */
  skipEmptyAt: number;
  found: number;
  subs: number;
  lines: number;
  hitLine: number;
  lastLine: number;
  start: Pos;
  match: { col: number; len: number; m: RegExpExecArray } | null;
}

interface Msg {
  text: string;
  attr: Attr | null;
  /** Shown after the mode message (`-- INSERT --W10: ...`). */
  afterMode?: boolean;
}

interface Register {
  text: string;
  linewise: boolean;
  /** A block from Ctrl-V: one line of `text` per line of the block. */
  blockwise?: boolean;
  /** A recorded macro's keys, replayed as they were pressed. */
  keys?: Key[];
}

interface Snapshot {
  lines: string[];
  empty: boolean;
  cursor: Pos;
}

interface UndoEntry {
  before: Snapshot;
  after: Snapshot;
  seq: number;
  time: number;
}

interface Motion {
  key: string;
  arg?: string;
}

interface Target {
  pos: Pos;
  linewise: boolean;
  inclusive: boolean;
  want?: number;
}

/** A text range for an operator; `e` is the last position, included when `inclusive`. */
interface Range {
  s: Pos;
  e: Pos;
  linewise: boolean;
  inclusive: boolean;
}

type Parsed =
  | { t: "motion"; count: number; m: Motion }
  | { t: "op"; count: number; reg: string; op: string; m: Motion | null }
  | { t: "simple"; count: number; reg: string; k: string; arg?: string };

interface Cell {
  ch: string;
  attr: Attr | null;
}

interface Options {
  number: boolean;
  relativenumber: boolean;
  list: boolean;
  hlsearch: boolean;
  incsearch: boolean;
  ignorecase: boolean;
  smartcase: boolean;
  wrapscan: boolean;
  ruler: boolean;
  showcmd: boolean;
  showmode: boolean;
  autoindent: boolean;
  expandtab: boolean;
  wrap: boolean;
  readonly: boolean;
  paste: boolean;
  tabstop: number;
  shiftwidth: number;
  softtabstop: number;
  scrolloff: number;
}

/** `:set` names: full name, short name. */
const OPTION_NAMES: [keyof Options, string][] = [
  ["number", "nu"],
  ["relativenumber", "rnu"],
  ["list", "list"],
  ["hlsearch", "hls"],
  ["incsearch", "is"],
  ["ignorecase", "ic"],
  ["smartcase", "scs"],
  ["wrapscan", "ws"],
  ["ruler", "ru"],
  ["showcmd", "sc"],
  ["showmode", "smd"],
  ["autoindent", "ai"],
  ["expandtab", "et"],
  ["wrap", "wrap"],
  ["readonly", "ro"],
  ["paste", "paste"],
  ["tabstop", "ts"],
  ["shiftwidth", "sw"],
  ["softtabstop", "sts"],
  ["scrolloff", "so"],
];

/** Ex commands: full name, shortest abbreviation. */
const EX_COMMANDS: [string, number][] = [
  ["write", 1],
  ["wq", 2],
  ["wqall", 3],
  ["wall", 2],
  ["xit", 1],
  ["xall", 2],
  ["exit", 3],
  ["quit", 1],
  ["qall", 2],
  ["quitall", 5],
  ["edit", 1],
  ["substitute", 1],
  ["set", 2],
  ["nohlsearch", 3],
  ["delete", 1],
  ["yank", 1],
  ["undo", 1],
  ["redo", 3],
  ["help", 1],
  ["syntax", 2],
  ["join", 1],
  ["update", 2],
  ["read", 1],
  ["global", 1],
  ["vglobal", 1],
  ["move", 1],
  ["copy", 2],
  ["t", 1],
  ["sort", 3],
  ["normal", 4],
  ["print", 1],
];

/** `:set ft=` values: the game's highlighters. */
const SYNTAXES = new Set<Syntax>(["bird", "networkd", "vx", "sh", "text"]);

const MAXCOL = Number.MAX_SAFE_INTEGER;
const OPERATORS = new Set(["d", "c", "y", "<", ">", "g~", "gu", "gU"]);
const MOTIONS = new Set([
  "h", "j", "k", "l", "w", "W", "b", "B", "e", "E", "0", "^", "$", "G", "H", "M", "L", "%", "{", "}", ";", ",", "n", "N",
  "*", "#", "-", "+", "_", "|", " ", "<BS>", "<C-h>", "<Left>", "<Right>", "<Up>", "<Down>", "<Home>", "<End>", "<CR>",
  "<NL>", "<C-n>", "<C-p>", "<C-j>", "<C-m>",
]);
const MOTIONS_WITH_ARG = new Set(["f", "F", "t", "T", "'", "`"]);
const G_MOTIONS = new Set(["gg", "ge", "gE", "g_", "g0", "g$", "gj", "gk", "g<Down>", "g<Up>"]);
const SIMPLE = new Set([
  "x", "X", "D", "C", "s", "S", "Y", "p", "P", "J", "gJ", "o", "O", "a", "A", "i", "I", "gI", "u", "<C-r>", ".", "~", "R",
  "v", "V", "<C-v>", "gv", ":", "/", "?", "ZZ", "ZQ", "zz", "zt", "zb", "z<CR>", "z.", "z-", "<C-g>", "<C-l>", "<C-c>", "<Esc>",
  "<C-e>", "<C-y>", "<C-d>", "<C-u>", "<C-f>", "<C-b>", "<PageUp>", "<PageDown>", "&", "<Del>", "<Insert>",
  "<C-a>", "<C-x>", "<C-o>", "<Tab>",
]);
const SIMPLE_WITH_ARG = new Set(["r", "m", "q", "@"]);
/** Operators a block selection takes, and the other keys it allows. */
const BLOCK_OPS = new Set(["d", "x", "<Del>", "y", "c", "s", "I", "A", "~", "u", "U"]);
const BLOCK_KEYS = new Set(["<Esc>", "<C-c>", "v", "V", "<C-v>", "o", ":", "<C-g>", "<C-a>", "<C-x>"]);
/** Commands that change the buffer without entering Insert mode; `.` repeats them. */
const REPEATABLE = new Set(["x", "X", "D", "p", "P", "J", "gJ", "~", "r", "&", "<Del>", "<C-a>", "<C-x>"]);
/** Commands that enter Insert or Replace mode; `.` repeats them with the text typed. */
const INSERTING = new Set(["C", "s", "S", "o", "O", "a", "A", "i", "I", "gI", "R", "<Insert>"]);
/** Motions that are jumps: the position before them goes into the jump list. */
const JUMPS = new Set(["G", "gg", "n", "N", "%", "'", "`", "*", "#"]);
const OBJECTS = new Set(["w", "W", "s", "p", '"', "'", "`", "(", ")", "b", "{", "}", "B", "[", "]", "<", ">"]);
const BRACKETS: Record<string, [string, string]> = {
  "(": ["(", ")"],
  ")": ["(", ")"],
  b: ["(", ")"],
  "{": ["{", "}"],
  "}": ["{", "}"],
  B: ["{", "}"],
  "[": ["[", "]"],
  "]": ["[", "]"],
  "<": ["<", ">"],
  ">": ["<", ">"],
};

const isDigit = (k: Key | undefined): k is string => typeof k === "string" && k.length === 1 && k >= "0" && k <= "9";
const cmp = (a: Pos, b: Pos): number => a.line - b.line || a.col - b.col;
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** How a key shows in 'showcmd': control keys as `^X`. */
function keyText(k: Key): string {
  if (typeof k !== "string") return "";
  if (k === "<Esc>") return "^[";
  if (k === "<CR>") return "^M";
  if (k === "<BS>") return "^?";
  if (k === "<Tab>") return "^I";
  const ctrl = /^<C-(.)>$/.exec(k);
  if (ctrl) return `^${ctrl[1]!.toUpperCase()}`;
  return k.startsWith("<") && k.length > 2 ? "" : k;
}

export interface VimOptions {
  /** Clock for the undo messages (`1 change; before #1  3 seconds ago`). */
  now?: () => number;
}

export class Vim implements TtyEditor {
  #lines: string[];
  /** The buffer has no lines at all (`--No lines in buffer--`); `#lines` is then `[""]`. */
  #empty: boolean;
  #cur: Pos = { line: 0, col: 0 };
  /** Wanted virtual column for vertical moves ('curswant'). */
  #want = 0;
  #top = 0;
  #left = 0;
  #bot = 0;
  #cols: number;
  #rows: number;
  #mode: Mode = "normal";
  #pending: Key[] = [];
  #msg: Msg | null = null;
  /** `prompt` replaces "Press ENTER…": the changed-on-disk question waits on it. */
  #hitEnter: { lines: Msg[]; echo: string; prompt?: string } | null = null;

  #anchor: Pos = { line: 0, col: 0 };
  #lastVisual: { anchor: Pos; cur: Pos; mode: VisualMode } | null = null;
  #marks = new Map<string, Pos>();

  #cmdType: ":" | "/" | "?" = ":";
  #cmdText = "";
  #cmdCur = 0;
  #history: Record<":" | "/", string[]> = { ":": [], "/": [] };
  #histIdx = 0;
  #histPrefix = "";
  #cmdSaved: { cur: Pos; top: number; left: number; want: number } | null = null;
  /** An operator waiting for its `/` or `?` motion. */
  #cmdOp: { op: string; reg: string; count: number; keys: Key[] } | null = null;

  #lastPattern: string | null = null;
  #lastDir: 1 | -1 = 1;
  #nohl = false;
  #incMatch: Match | null = null;
  #lastFind: { key: string; arg: string } | null = null;
  #lastSub: { pattern: string; rep: string; flags: string } | null = null;
  #sub: SubJob | null = null;
  #regs = new Map<string, Register>();

  #undo: UndoEntry[] = [];
  #undoPos = 0;
  #seqLast = 0;
  #savedSeq = 0;
  #before: Snapshot | null = null;
  #changed = false;

  #ins: {
    count: number;
    kind: string;
    start: Pos;
    typed: Key[];
    replaced: (string | null)[];
    ctrlR: boolean;
    /** `I`, `A` or `c` on a block: what is typed on its first line goes into lines `top + 1`..`bot` at column `left`. */
    block?: { top: number; bot: number; left: number; append: boolean };
  } | null = null;
  #lastChange: { keys: Key[]; count: number } | null = null;
  #rec: { keys: Key[]; count: number } | null = null;
  #replaying = false;
  /** `q{a-z}` is recording keys into a register. */
  #recording: { reg: string; keys: Key[] } | null = null;
  /** The register `@@` runs again. */
  #lastMacro: string | null = null;
  /** Macros running inside each other; their keys are not recorded. */
  #macroDepth = 0;
  /** Positions before jumps, oldest first; `#jumpIdx` is where Ctrl-O and Ctrl-I stand (length: past the newest). */
  #jumps: Pos[] = [];
  #jumpIdx = 0;

  #name: string;
  #savedText: string;
  #isNew: boolean;
  #warned = false;
  /** Another editor wrote the file since vim read or wrote it. */
  #diskChanged = false;
  /** A write waiting for `y` after the changed-on-disk warning. */
  #confirmWrite: (() => void) | null = null;
  #syntaxOn = true;
  /** The highlighter (`:set ft`). */
  #syntax: Syntax;
  /** Open undo groups: changes inside one become a single undo step. */
  #group = 0;
  /** Errors shown so far, so `:g` stops at the first. */
  #errors = 0;
  /** Lines `:p` collects while `:g` runs; null outside `:g`. */
  #printing: string[] | null = null;
  #opts: Options;
  #busy = false;
  #queue: Key[] = [];
  #done = false;
  #now: () => number;

  constructor(
    private readonly file: EditorFile,
    private readonly host: EditorHost,
    cols: number,
    rows: number,
    options: VimOptions = {},
  ) {
    this.#cols = Math.max(1, cols);
    this.#rows = Math.max(2, rows);
    this.#now = options.now ?? Date.now;
    this.#name = file.path;
    this.#savedText = file.text;
    this.#isNew = file.isNew;
    this.#syntax = file.syntax;
    this.#opts = {
      number: false,
      relativenumber: false,
      list: false,
      hlsearch: false,
      incsearch: true,
      ignorecase: false,
      smartcase: false,
      wrapscan: true,
      ruler: true,
      showcmd: true,
      showmode: true,
      autoindent: false,
      expandtab: false,
      wrap: true,
      readonly: file.readOnly,
      paste: false,
      tabstop: 8,
      shiftwidth: 8,
      softtabstop: 0,
      scrolloff: 5,
    };
    const { lines, empty } = Vim.#split(file.text);
    this.#lines = lines;
    this.#empty = empty;
    // `vim +N`: line N (past the end: the last line), at its first non-blank.
    if (file.line !== undefined) this.#cur.line = Math.min(Math.max(0, file.line - 1), this.#last);
    this.#cur.col = this.#firstNonBlank(this.#cur.line);
    this.#setWant();
    // A new unnamed buffer starts without a file message.
    this.#msg = file.path === "" ? null : { text: this.#truncate(this.#fileMessage(file.text, file.isNew)), attr: null };
  }

  static #split(text: string): { lines: string[]; empty: boolean } {
    if (text === "") return { lines: [""], empty: true };
    return { lines: (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n"), empty: false };
  }

  /** `"bird.conf" [readonly][noeol] 42L, 1024B` or `"new.conf" [New]`. */
  #fileMessage(text: string, isNew: boolean): string {
    if (isNew) return `"${this.#name}" [New]`;
    const flags = `${this.#opts.readonly ? "[readonly]" : ""}${text !== "" && !text.endsWith("\n") ? "[noeol]" : ""}`;
    const lines = text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
    return `"${this.#name}" ${flags ? `${flags} ` : ""}${lines}L, ${utf8Length(text)}B`;
  }

  // ---------------------------------------------------------------- TtyEditor

  key(data: string): void {
    for (const k of parseKeys(data)) this.#handle(k);
  }

  resize(cols: number, rows: number): void {
    this.#cols = Math.max(1, cols);
    this.#rows = Math.max(2, rows);
  }

  dirty(): boolean {
    return this.#changed || this.#curSeq() !== this.#savedSeq;
  }

  text(): string {
    return this.#empty ? "" : `${this.#lines.join("\n")}\n`;
  }

  changedOnDisk(): void {
    this.#diskChanged = true;
  }

  markSaved(text: string): void {
    if (text !== this.text()) return;
    this.#savedText = text;
    this.#savedSeq = this.#curSeq();
    this.#isNew = false;
    this.#diskChanged = false;
  }

  // ---------------------------------------------------------------- input

  #handle(k: Key): void {
    if (this.#done) return;
    if (this.#busy) {
      this.#queue.push(k);
      return;
    }
    if (this.#confirmWrite) {
      const go = this.#confirmWrite;
      this.#confirmWrite = null;
      this.#msg = null;
      this.#hitEnter = null;
      this.#mode = "normal";
      if (k === "y") go();
      return;
    }
    if (this.#recording && this.#macroDepth === 0 && !this.#replaying) this.#recording.keys.push(k);
    switch (this.#mode) {
      case "hitenter":
        return this.#hitEnterKey(k);
      case "confirm":
        return this.#confirmKey(k);
      case "normal":
        return this.#normalKey(k);
      case "insert":
      case "replace":
        if (this.#rec && !this.#replaying) this.#rec.keys.push(k);
        return this.#insertKey(k);
      case "visual":
      case "vline":
      case "vblock":
        return this.#visualKey(k);
      case "cmdline":
        return this.#cmdKey(k);
    }
  }

  #feed(keys: Key[]): void {
    for (const k of keys) this.#handle(k);
  }

  #bell(): void {
    this.host.bell();
  }

  // ---------------------------------------------------------------- buffer primitives

  get #last(): number {
    return this.#lines.length - 1;
  }

  #line(i = this.#cur.line): string {
    return this.#lines[i] ?? "";
  }

  #lineCount(): number {
    return this.#empty ? 0 : this.#lines.length;
  }

  #firstNonBlank(i: number): number {
    const m = /^[ \t]*/.exec(this.#line(i))!;
    const len = this.#line(i).length;
    return m[0].length >= len ? Math.max(0, len - (len > 0 ? 1 : 0)) : m[0].length;
  }

  #touch(): void {
    if (!this.#before) this.#begin();
    this.#changed = true;
    this.#warnReadonly(false);
  }

  #setLine(i: number, s: string): void {
    this.#touch();
    this.#lines[i] = s;
    this.#empty = false;
  }

  #splice(at: number, del: number, ...ins: string[]): void {
    this.#touch();
    this.#lines.splice(at, del, ...ins);
    if (this.#lines.length === 0) {
      this.#lines = [""];
      this.#empty = true;
    } else if (ins.length > 0) this.#empty = false;
  }

  #warnReadonly(insert: boolean): void {
    if (!this.#opts.readonly || this.#warned) return;
    this.#warned = true;
    this.#msg = { text: "W10: Warning: Changing a readonly file", attr: HL.WarningMsg, afterMode: insert };
  }

  #snap(): Snapshot {
    return { lines: [...this.#lines], empty: this.#empty, cursor: { ...this.#cur } };
  }

  #begin(): void {
    if (this.#before) return;
    this.#before = this.#snap();
    this.#changed = false;
  }

  #end(): void {
    if (this.#group > 0) return;
    if (this.#before && this.#changed) {
      this.#undo.length = this.#undoPos;
      this.#undo.push({ before: this.#before, after: this.#snap(), seq: ++this.#seqLast, time: this.#now() });
      this.#undoPos++;
    }
    this.#before = null;
    this.#changed = false;
  }

  /** Runs `fn` as one undo step. */
  #grouped(fn: () => void): void {
    this.#begin();
    this.#group++;
    try {
      fn();
    } finally {
      this.#group--;
      this.#end();
    }
  }

  #curSeq(): number {
    return this.#undoPos > 0 ? this.#undo[this.#undoPos - 1]!.seq : 0;
  }

  /** Virtual column where character `col` of line `i` starts. */
  #vcol(i: number, col: number): number {
    const s = this.#line(i);
    let v = 0;
    for (let c = 0; c < col && c < s.length; ) {
      const len = charLen(s, c);
      v += charCells(s.slice(c, c + len), v, this.#opts.tabstop, this.#opts.list);
      c += len;
    }
    return v;
  }

  /** The column of line `i` whose cells cover virtual column `want` (the last character when the line is shorter). */
  #colFor(i: number, want: number, allowEnd: boolean): number {
    const s = this.#line(i);
    let v = 0;
    let c = 0;
    while (c < s.length) {
      const len = charLen(s, c);
      const w = charCells(s.slice(c, c + len), v, this.#opts.tabstop, this.#opts.list);
      if (v + w > want) return c;
      v += w;
      c += len;
    }
    return allowEnd ? s.length : Math.max(0, prevCol(s, s.length));
  }

  /** Puts the cursor where Normal mode allows it: on a character, not past the end. */
  #clamp(allowEnd = false): void {
    this.#cur.line = Math.max(0, Math.min(this.#last, this.#cur.line));
    const len = this.#line().length;
    const max = allowEnd ? len : Math.max(0, prevCol(this.#line(), len));
    if (this.#cur.col > max) this.#cur.col = max;
    if (this.#cur.col < 0) this.#cur.col = 0;
  }

  #setWant(): void {
    this.#want = this.#vcol(this.#cur.line, this.#cur.col);
  }

  // ---------------------------------------------------------------- normal mode

  #normalKey(k: Key): void {
    if (typeof k !== "string") {
      this.#pastePut(k.paste);
      return;
    }
    if (k === "q" && this.#recording && this.#pending.length === 0) {
      const { reg, keys } = this.#recording;
      // The q that stops the recording is not part of it.
      keys.pop();
      this.#recording = null;
      this.#regs.set(reg, { text: keys.map(keyBytes).join(""), linewise: false, keys });
      return;
    }
    this.#pending.push(k);
    const p = this.#parse(this.#pending);
    if (p === "more") return;
    const keys = this.#pending;
    this.#pending = [];
    if (p === null) {
      this.#bell();
      return;
    }
    this.#exec(p, keys);
  }

  /** Parses a Normal mode command from `keys`: complete, waiting for more keys, or invalid (null). */
  #parse(keys: Key[]): Parsed | "more" | null {
    let i = 0;
    const readCount = (): number => {
      let s = "";
      while (isDigit(keys[i]) && (s !== "" || keys[i] !== "0")) s += keys[i++];
      return s === "" ? 0 : Number(s);
    };
    let count = readCount();
    let reg = '"';
    if (keys[i] === '"') {
      if (i + 1 >= keys.length) return "more";
      const r = keys[i + 1];
      if (typeof r !== "string" || !/^[a-zA-Z0-9"_+*\-.:]$/.test(r)) return null;
      reg = r;
      i += 2;
      const c2 = readCount();
      if (c2) count = count ? count * c2 : c2;
    }
    if (i >= keys.length) return "more";
    const start = i;
    let k = keys[i++] as string;
    if (k === "g" || k === "z" || k === "Z") {
      if (i >= keys.length) return "more";
      const k2 = keys[i++];
      if (typeof k2 !== "string") return null;
      k += k2;
    }
    if (OPERATORS.has(k)) {
      const mcount = readCount();
      const total = count && mcount ? count * mcount : count || mcount;
      if (i >= keys.length) return "more";
      const m = keys[i]!;
      const last = k.at(-1)!;
      if (m === last || (k.length === 2 && m === "g" && keys[i + 1] === undefined)) {
        if (m === last) return { t: "op", count: total, reg, op: k, m: null };
        return "more";
      }
      if (k.length === 2 && m === "g" && keys[i + 1] === last) return { t: "op", count: total, reg, op: k, m: null };
      if (m === "i" || m === "a") {
        if (i + 1 >= keys.length) return "more";
        const o = keys[i + 1];
        if (typeof o !== "string" || !OBJECTS.has(o)) return null;
        return { t: "op", count: total, reg, op: k, m: { key: m + o } };
      }
      if (m === "/" || m === "?") return { t: "op", count: total, reg, op: k, m: { key: m } };
      const mo = this.#parseMotion(keys, i);
      if (mo === "more" || mo === null) return mo;
      return { t: "op", count: total, reg, op: k, m: mo.m };
    }
    if (SIMPLE.has(k)) return { t: "simple", count, reg, k };
    if (SIMPLE_WITH_ARG.has(k)) {
      if (i >= keys.length) return "more";
      const a = keys[i];
      if (a === "<CR>" && k === "r") return { t: "simple", count, reg, k, arg: "\n" };
      if (a === "<Tab>" && k === "r") return { t: "simple", count, reg, k, arg: "\t" };
      if (!isChar(a!)) return null;
      return { t: "simple", count, reg, k, arg: a };
    }
    const mo = this.#parseMotion(keys, start);
    if (mo === "more" || mo === null) return mo;
    return { t: "motion", count, m: mo.m };
  }

  #parseMotion(keys: Key[], i: number): { m: Motion; next: number } | "more" | null {
    if (i >= keys.length) return "more";
    const k = keys[i];
    if (typeof k !== "string") return null;
    if (MOTIONS.has(k)) return { m: { key: k }, next: i + 1 };
    if (MOTIONS_WITH_ARG.has(k)) {
      if (i + 1 >= keys.length) return "more";
      const a = keys[i + 1]!;
      if (a === "<Tab>") return { m: { key: k, arg: "\t" }, next: i + 2 };
      if (!isChar(a)) return null;
      return { m: { key: k, arg: a }, next: i + 2 };
    }
    if (k === "g") {
      if (i + 1 >= keys.length) return "more";
      const g = `g${typeof keys[i + 1] === "string" ? keys[i + 1] : ""}`;
      return G_MOTIONS.has(g) ? { m: { key: g }, next: i + 2 } : null;
    }
    return null;
  }

  #exec(p: Parsed, keys: Key[]): void {
    const count1 = Math.max(1, p.count);
    const countLen = keys.findIndex((k) => !isDigit(k) || k === "0");
    const body = countLen < 0 ? keys : keys.slice(countLen);
    if (p.t === "motion") {
      const from = { ...this.#cur };
      const t = this.#motion(p.m, count1, p.count > 0, false);
      if (!t) return this.#bell();
      if (JUMPS.has(p.m.key)) this.#pushJump(from);
      this.#cur = t.pos;
      this.#clamp();
      if (t.want !== undefined) this.#want = t.want;
      else this.#setWant();
      return;
    }
    if (p.t === "op") {
      if (p.m && (p.m.key === "/" || p.m.key === "?")) {
        this.#cmdOp = { op: p.op, reg: p.reg, count: p.count, keys: body };
        this.#enterCmdline(p.m.key as "/" | "?");
        return;
      }
      const r = this.#operatorRange(p.op, p.m, count1, p.count > 0);
      if (!r) return this.#bell();
      this.#operate(p.op, r, p.reg);
      if (p.op !== "y") this.#recordChange(body, p.count, p.op === "c");
      return;
    }
    this.#simple(p, count1, body);
  }

  /** Remembers a change for `.`; one that enters Insert mode is completed when Insert mode ends. */
  #recordChange(keys: Key[], count: number, inserting: boolean): void {
    if (this.#replaying) return;
    if (inserting) this.#rec = { keys: [...keys], count };
    else this.#lastChange = { keys: [...keys], count };
  }

  #operatorRange(op: string, m: Motion | null, count1: number, hasCount: boolean): Range | null {
    if (m === null) {
      const s = this.#cur.line;
      const e = s + count1 - 1;
      if (e > this.#last && count1 > 1 && s === this.#last) return null;
      return { s: { line: s, col: 0 }, e: { line: Math.min(e, this.#last), col: 0 }, linewise: true, inclusive: true };
    }
    if (m.key.length === 2 && (m.key[0] === "i" || m.key[0] === "a") && OBJECTS.has(m.key[1]!)) return this.#textObject(m.key, count1);
    let t: Target | null;
    const ch = this.#line()[this.#cur.col];
    if (op === "c" && (m.key === "w" || m.key === "W") && ch !== undefined && ch !== " " && ch !== "\t") {
      // `cw` changes to the end of the word, like `ce`.
      const save = { ...this.#cur };
      const ok = this.#endWord(count1, m.key === "W", true);
      t = ok ? { pos: { ...this.#cur }, linewise: false, inclusive: true } : null;
      this.#cur = save;
    } else t = this.#motion(m, count1, hasCount, true);
    if (!t) return null;
    const a = this.#cur;
    const b = t.pos;
    const [s, e] = cmp(a, b) <= 0 ? [{ ...a }, { ...b }] : [{ ...b }, { ...a }];
    if (t.linewise) return { s: { line: s.line, col: 0 }, e: { line: e.line, col: 0 }, linewise: true, inclusive: true };
    const r: Range = { s, e, linewise: false, inclusive: t.inclusive };
    // :help exclusive-linewise: an exclusive motion ending in column 1 moves its end to the end of the line above,
    // and becomes linewise when it also started at or before the first non-blank.
    if (!r.inclusive && r.e.col === 0 && r.e.line > r.s.line) {
      if (r.s.col <= (/^[ \t]*/.exec(this.#line(r.s.line))![0].length)) {
        return { s: { line: r.s.line, col: 0 }, e: { line: r.e.line - 1, col: 0 }, linewise: true, inclusive: true };
      }
      r.e = { line: r.e.line - 1, col: this.#line(r.e.line - 1).length };
    }
    return r;
  }

  /** The end of a charwise range as an exclusive position; an inclusive end past the line takes the line break. */
  #endExclusive(r: Range): Pos {
    if (!r.inclusive) return r.e;
    const len = this.#line(r.e.line).length;
    if (r.e.col >= len) return r.e.line < this.#last ? { line: r.e.line + 1, col: 0 } : { line: r.e.line, col: len };
    return { line: r.e.line, col: r.e.col + charLen(this.#line(r.e.line), r.e.col) };
  }

  #textOf(r: Range): string {
    if (r.linewise) return this.#lines.slice(r.s.line, r.e.line + 1).join("\n");
    const e = this.#endExclusive(r);
    if (r.s.line === e.line) return this.#line(r.s.line).slice(r.s.col, e.col);
    return [this.#line(r.s.line).slice(r.s.col), ...this.#lines.slice(r.s.line + 1, e.line), this.#line(e.line).slice(0, e.col)].join("\n");
  }

  #deleteRange(r: Range): void {
    if (r.linewise) {
      this.#splice(r.s.line, r.e.line - r.s.line + 1);
      this.#cur = { line: Math.min(r.s.line, this.#last), col: 0 };
      this.#cur.col = this.#firstNonBlank(this.#cur.line);
      return;
    }
    const e = this.#endExclusive(r);
    const joined = this.#line(r.s.line).slice(0, r.s.col) + this.#line(e.line).slice(e.col);
    if (e.line === r.s.line && joined === this.#line(r.s.line)) {
      this.#cur = { ...r.s };
      return;
    }
    this.#splice(r.s.line, e.line - r.s.line + 1, joined);
    this.#cur = { ...r.s };
  }

  #setReg(reg: string, text: string, linewise: boolean, yank: boolean, blockwise = false): void {
    if (reg === "_") return;
    const value: Register = blockwise ? { text, linewise: false, blockwise: true } : { text, linewise };
    if (/^[A-Z]$/.test(reg)) {
      const old = this.#regs.get(reg.toLowerCase());
      const merged = old ? { text: old.linewise || linewise ? `${old.text}\n${text}` : old.text + text, linewise: old.linewise || linewise } : value;
      this.#regs.set(reg.toLowerCase(), merged);
      this.#regs.set('"', merged);
      return;
    }
    this.#regs.set('"', value);
    if (/^[a-z]$/.test(reg)) this.#regs.set(reg, value);
    if (yank && reg === '"') this.#regs.set("0", value);
  }

  #getReg(reg: string): Register | undefined {
    return this.#regs.get(reg === "+" || reg === "*" ? '"' : reg.toLowerCase());
  }

  #operate(op: string, r: Range, reg: string): void {
    const before = this.#lineCount();
    const nlines = r.e.line - r.s.line + 1;
    switch (op) {
      case "y": {
        this.#setReg(reg, this.#textOf(r), r.linewise, true);
        if (r.linewise) {
          this.#cur.line = r.s.line;
          this.#clamp();
        } else this.#cur = { ...r.s };
        if (nlines > 2) this.#msg = { text: `${nlines} lines yanked`, attr: null };
        break;
      }
      case "d": {
        this.#begin();
        this.#setReg(reg, this.#textOf(r), r.linewise, false);
        this.#deleteRange(r);
        this.#end();
        this.#clamp();
        this.#reportFewer(before);
        break;
      }
      case "c": {
        this.#begin();
        this.#setReg(reg, this.#textOf(r), r.linewise, false);
        if (r.linewise) {
          const indent = this.#opts.autoindent ? /^[ \t]*/.exec(this.#line(r.s.line))![0] : "";
          this.#splice(r.s.line, nlines, indent);
          this.#cur = { line: r.s.line, col: indent.length };
        } else this.#deleteRange(r);
        this.#startInsert("c", 1, false);
        return;
      }
      case "<":
      case ">": {
        this.#begin();
        for (let i = r.s.line; i <= r.e.line; i++) this.#shiftLine(i, op === ">" ? 1 : -1);
        this.#end();
        this.#cur = { line: r.s.line, col: this.#firstNonBlank(r.s.line) };
        if (nlines > 2) this.#msg = { text: `${nlines} lines ${op}ed 1 time`, attr: null };
        break;
      }
      default: {
        const f = op === "gu" ? (s: string) => s.toLowerCase() : op === "gU" ? (s: string) => s.toUpperCase() : swapCase;
        this.#begin();
        this.#mapRange(r, f);
        this.#end();
        this.#cur = r.linewise ? { line: r.s.line, col: this.#cur.col } : { ...r.s };
        this.#clamp();
        if (nlines > 2) this.#msg = { text: `${nlines} lines changed`, attr: null };
      }
    }
    this.#setWant();
  }

  #mapRange(r: Range, f: (s: string) => string): void {
    const e = r.linewise ? { line: r.e.line, col: this.#line(r.e.line).length } : this.#endExclusive(r);
    for (let i = r.s.line; i <= e.line && i <= this.#last; i++) {
      const s = this.#line(i);
      const from = r.linewise || i > r.s.line ? 0 : r.s.col;
      const to = i < e.line ? s.length : e.col;
      const next = s.slice(0, from) + f(s.slice(from, to)) + s.slice(to);
      if (next !== s) this.#setLine(i, next);
    }
  }

  #reportFewer(before: number): void {
    if (this.#empty) {
      this.#msg = { text: "--No lines in buffer--", attr: null };
      return;
    }
    const fewer = before - this.#lineCount();
    if (fewer > 2) this.#msg = { text: `${fewer} fewer lines`, attr: null };
  }

  #shiftLine(i: number, dir: 1 | -1): void {
    const s = this.#line(i);
    if (s === "") return;
    const ws = /^[ \t]*/.exec(s)![0];
    const width = this.#vcol(i, ws.length);
    const sw = this.#opts.shiftwidth || this.#opts.tabstop;
    const next = Math.max(0, width + dir * sw);
    if (next === width) return;
    const ts = this.#opts.tabstop;
    const indent = this.#opts.expandtab ? " ".repeat(next) : "\t".repeat(Math.floor(next / ts)) + " ".repeat(next % ts);
    this.#setLine(i, indent + s.slice(ws.length));
  }

  #simple(p: Extract<Parsed, { t: "simple" }>, count1: number, body: Key[]): void {
    const { k, reg } = p;
    const line = this.#line();
    const record = (): void => {
      if (REPEATABLE.has(k)) this.#recordChange(body, p.count, false);
      else if (INSERTING.has(k)) this.#recordChange(body, p.count, true);
    };
    switch (k) {
      case "x":
      case "<Del>":
      case "X": {
        if (line === "" || (k === "X" && this.#cur.col === 0)) return this.#bell();
        const s = k === "X" ? { line: this.#cur.line, col: Math.max(0, this.#cur.col - count1) } : { ...this.#cur };
        const end = k === "X" ? this.#cur.col : Math.min(line.length, this.#cur.col + count1);
        this.#operate("d", { s, e: { line: s.line, col: end }, linewise: false, inclusive: false }, reg);
        break;
      }
      case "D":
      case "C": {
        const eLine = Math.min(this.#last, this.#cur.line + count1 - 1);
        const e = { line: eLine, col: this.#line(eLine).length };
        const r: Range = { s: { ...this.#cur }, e, linewise: false, inclusive: false };
        if (k === "D") {
          this.#operate("d", r, reg);
          this.#clamp();
        } else this.#operate("c", r, reg);
        break;
      }
      case "s":
        this.#operate("c", { s: { ...this.#cur }, e: { line: this.#cur.line, col: Math.min(line.length, this.#cur.col + count1) }, linewise: false, inclusive: false }, reg);
        break;
      case "S": {
        const r = this.#operatorRange("c", null, count1, p.count > 0)!;
        this.#operate("c", r, reg);
        break;
      }
      case "Y": {
        const r = this.#operatorRange("y", null, count1, p.count > 0);
        if (!r) return this.#bell();
        this.#operate("y", r, reg);
        break;
      }
      case "p":
      case "P":
        if (!this.#put(reg, k === "p", count1)) return;
        break;
      case "J":
      case "gJ":
        if (!this.#join(this.#cur.line, Math.max(2, count1), k === "J")) return this.#bell();
        break;
      case "o":
      case "O":
        this.#begin();
        this.#openLine(k === "o");
        this.#startInsert(k, count1, false);
        break;
      case "a":
        if (line !== "") this.#cur.col += charLen(line, this.#cur.col);
        this.#startInsert(k, count1, false);
        break;
      case "A":
        this.#cur.col = line.length;
        this.#startInsert(k, count1, false);
        break;
      case "i":
      case "<Insert>":
        this.#startInsert(k, count1, false);
        break;
      case "I":
        this.#cur.col = /^[ \t]*/.exec(line)![0].length;
        this.#startInsert(k, count1, false);
        break;
      case "gI":
        this.#cur.col = 0;
        this.#startInsert(k, count1, false);
        break;
      case "R":
        this.#startInsert(k, count1, true);
        break;
      case "u":
        return this.#undoRedo(count1, true);
      case "<C-r>":
        return this.#undoRedo(count1, false);
      case ".":
        return this.#repeat(p.count);
      case "~": {
        if (line === "") return this.#bell();
        const end = Math.min(line.length, this.#cur.col + count1);
        this.#begin();
        this.#mapRange({ s: { ...this.#cur }, e: { line: this.#cur.line, col: end }, linewise: false, inclusive: false }, swapCase);
        this.#end();
        this.#cur.col = end;
        this.#clamp();
        this.#setWant();
        break;
      }
      case "r": {
        const arg = p.arg!;
        if (line.length - this.#cur.col < count1 || line === "") return this.#bell();
        this.#begin();
        if (arg === "\n") {
          this.#setLine(this.#cur.line, line.slice(0, this.#cur.col));
          this.#splice(this.#cur.line + 1, 0, line.slice(this.#cur.col + count1).replace(/^[ \t]+/, ""));
          this.#cur = { line: this.#cur.line + 1, col: 0 };
        } else {
          this.#setLine(this.#cur.line, line.slice(0, this.#cur.col) + arg.repeat(count1) + line.slice(this.#cur.col + count1));
          this.#cur.col += count1 - 1;
        }
        this.#end();
        this.#setWant();
        break;
      }
      case "m":
        if (!/^[a-z]$/.test(p.arg!)) return this.#bell();
        this.#marks.set(p.arg!, { ...this.#cur });
        return;
      case "q":
        if (!/^[a-z]$/.test(p.arg!)) return this.#bell();
        this.#recording = { reg: p.arg!, keys: [] };
        this.#msg = null;
        return;
      case "@": {
        const name = p.arg === "@" ? this.#lastMacro : p.arg!;
        if (name === null) return this.#error("E748: No previously used register");
        if (!/^[a-z]$/.test(name) || this.#macroDepth >= 100) return this.#bell();
        const r = this.#regs.get(name);
        if (!r) return;
        this.#lastMacro = name;
        const keys = r.keys ?? parseKeys(r.linewise ? `${r.text}\n` : r.text, true);
        this.#macroDepth++;
        try {
          for (let n = 0; n < count1; n++) this.#feed(keys);
        } finally {
          this.#macroDepth--;
        }
        return;
      }
      case "<C-a>":
      case "<C-x>": {
        this.#begin();
        const col = this.#addToNumber(this.#cur.line, this.#cur.col, k === "<C-a>" ? count1 : -count1);
        this.#end();
        if (col === null) return this.#bell();
        this.#cur.col = col;
        this.#setWant();
        break;
      }
      case "<C-o>":
        return this.#jump(-count1);
      case "<Tab>":
        return this.#jump(count1);
      case "v":
      case "V":
        return this.#enterVisual(k === "v" ? "visual" : "vline");
      case "<C-v>":
        return this.#enterVisual("vblock");
      case "gv": {
        const lv = this.#lastVisual;
        if (!lv) return this.#bell();
        this.#mode = lv.mode;
        this.#anchor = { ...lv.anchor };
        this.#cur = { ...lv.cur };
        this.#clamp();
        this.#msg = null;
        return;
      }
      case ":":
        return this.#enterCmdline(":", p.count > 0 ? (p.count === 1 ? "." : `.,.+${p.count - 1}`) : "");
      case "/":
      case "?":
        return this.#enterCmdline(k);
      case "ZZ":
        return this.#ex("x");
      case "ZQ":
        return this.#ex("q!");
      case "zz":
      case "z.":
        this.#scrollTo("center");
        if (k === "z.") this.#cur.col = this.#firstNonBlank(this.#cur.line);
        return;
      case "zt":
      case "z<CR>":
        this.#scrollTo("top");
        if (k === "z<CR>") this.#cur.col = this.#firstNonBlank(this.#cur.line);
        return;
      case "zb":
      case "z-":
        this.#scrollTo("bottom");
        if (k === "z-") this.#cur.col = this.#firstNonBlank(this.#cur.line);
        return;
      case "<C-g>":
        this.#msg = { text: this.#fileInfo(), attr: null };
        return;
      case "<C-l>":
        return;
      case "<C-c>":
        this.#msg = { text: this.dirty() ? "Type  :qa!  and press <Enter> to abandon all changes and exit Vim" : "Type  :qa  and press <Enter> to exit Vim", attr: null };
        return;
      case "<Esc>":
        return this.#bell();
      case "<C-e>":
      case "<C-y>":
        return this.#scrollLines(k === "<C-e>" ? count1 : -count1);
      case "<C-d>":
      case "<C-u>":
        return this.#scrollHalf(k === "<C-d>" ? 1 : -1);
      case "<C-f>":
      case "<PageDown>":
      case "<C-b>":
      case "<PageUp>":
        return this.#scrollPage(k === "<C-f>" || k === "<PageDown>" ? count1 : -count1);
      case "&":
        this.#ex("s");
        break;
    }
    record();
  }

  #pastePut(text: string): void {
    if (text === "") return;
    this.#begin();
    this.#insertText(text, false);
    this.#end();
    if (this.#cur.col > 0) this.#cur.col = prevCol(this.#line(), this.#cur.col);
    this.#setWant();
  }

  #put(reg: string, after: boolean, count: number): boolean {
    const r = this.#getReg(reg);
    if (!r) {
      this.#error(`E353: Nothing in register ${reg}`);
      return false;
    }
    this.#putText(r, after, count);
    return true;
  }

  #putText(r: Register, after: boolean, count: number): void {
    if (r.blockwise) return this.#putBlock(r, after, count);
    const before = this.#lineCount();
    this.#begin();
    if (r.linewise) {
      const lines = Array.from({ length: count }, () => r.text.split("\n")).flat();
      const at = after ? this.#cur.line + 1 : this.#cur.line;
      this.#splice(at, 0, ...lines);
      this.#cur = { line: at, col: 0 };
      this.#cur.col = this.#firstNonBlank(at);
    } else {
      const text = r.text.repeat(count);
      const line = this.#line();
      const col = after && line !== "" ? this.#cur.col + charLen(line, this.#cur.col) : this.#cur.col;
      const parts = text.split("\n");
      if (parts.length === 1) {
        this.#setLine(this.#cur.line, line.slice(0, col) + text + line.slice(col));
        this.#cur.col = Math.max(col, col + text.length - 1);
      } else {
        const lines = [line.slice(0, col) + parts[0], ...parts.slice(1, -1), parts.at(-1)! + line.slice(col)];
        this.#splice(this.#cur.line, 1, ...lines);
        this.#cur.col = col;
      }
    }
    this.#end();
    this.#clamp();
    this.#setWant();
    const more = this.#lineCount() - before;
    if (more > 2) this.#msg = { text: `${more} more lines`, attr: null };
  }

  /** Joins `n` lines from `from`; `spaces` as `J` does (one space, none before `)`), else as `gJ`. */
  #join(from: number, n: number, spaces: boolean): boolean {
    if (from >= this.#last) return false;
    const to = Math.min(this.#last, from + n - 1);
    this.#begin();
    let s = this.#line(from);
    let col = 0;
    for (let i = from + 1; i <= to; i++) {
      let next = this.#line(i);
      if (spaces) {
        next = next.replace(/^[ \t]+/, "");
        const sep = next === "" || s === "" || /[ \t]$/.test(s) || next.startsWith(")") ? "" : " ";
        // The cursor ends on the inserted space, or on the blank the line already ended in.
        col = sep || !/[ \t]$/.test(s) ? s.length : s.length - 1;
        s += sep + next;
      } else {
        col = s.length;
        s += next;
      }
    }
    this.#setLine(from, s);
    this.#splice(from + 1, to - from);
    this.#end();
    this.#cur = { line: from, col: Math.max(0, col) };
    this.#clamp();
    this.#setWant();
    return true;
  }

  #openLine(below: boolean): void {
    const indent = this.#opts.autoindent ? /^[ \t]*/.exec(this.#line())![0] : "";
    const at = below ? this.#cur.line + 1 : this.#cur.line;
    this.#splice(at, 0, indent);
    this.#cur = { line: at, col: indent.length };
  }

  #repeat(count: number): void {
    const lc = this.#lastChange;
    if (!lc) return;
    const n = count || lc.count;
    if (count) lc.count = count;
    this.#replaying = true;
    try {
      this.#feed([...(n ? String(n).split("") : []), ...lc.keys]);
    } finally {
      this.#replaying = false;
    }
  }

  /**
   * Ctrl-A/Ctrl-X: adds `delta` to the first decimal number at or after column `from` of line `i`. A `-` is a sign
   * unless a letter, digit or `_` precedes it; leading zeros keep the width. Returns the column of the last digit.
   */
  #addToNumber(i: number, from: number, delta: number): number | null {
    const s = this.#line(i);
    const re = /\d+/g;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const end = m.index + m[0].length;
      if (end <= from) continue;
      const neg = m.index > 0 && s[m.index - 1] === "-" && !/\w/.test(s[m.index - 2] ?? "");
      const value = BigInt(`${neg ? "-" : ""}${m[0]}`) + BigInt(delta);
      const abs = (value < 0n ? -value : value).toString();
      const digits = m[0].length > 1 && m[0].startsWith("0") ? abs.padStart(m[0].length, "0") : abs;
      const text = `${value < 0n ? "-" : ""}${digits}`;
      const start = neg ? m.index - 1 : m.index;
      this.#setLine(i, s.slice(0, start) + text + s.slice(end));
      return start + text.length - 1;
    }
    return null;
  }

  /** Ctrl-A/Ctrl-X in Visual mode: the first number of each selected line at or after the selection's start. */
  #visualAdd(delta: number): void {
    const block = this.#mode === "vblock" ? this.#block() : null;
    const r = this.#visualRange();
    const top = block ? block.top : r.s.line;
    const bot = block ? block.bot : r.e.line;
    const startCol = (i: number) => (block ? this.#blockCols(i, block.left, block.right).from : !r.linewise && i === r.s.line ? r.s.col : 0);
    this.#leaveVisual();
    this.#begin();
    for (let i = top; i <= bot; i++) this.#addToNumber(i, startCol(i), delta);
    this.#end();
    this.#cur = { line: top, col: startCol(top) };
    this.#clamp();
    this.#setWant();
  }

  /** Remembers `p` before a jump (an older entry on its line goes; the newest 100 stay) and sets the `'` mark. */
  #pushJump(p: Pos): void {
    this.#jumps = this.#jumps.filter((j) => j.line !== p.line);
    this.#jumps.push({ ...p });
    if (this.#jumps.length > 100) this.#jumps.shift();
    this.#jumpIdx = this.#jumps.length;
    this.#marks.set("'", { ...p });
  }

  /** Ctrl-O (`n` < 0) and Ctrl-I / Tab (`n` > 0) through the jump list. */
  #jump(n: number): void {
    if (n < 0 && this.#jumpIdx === this.#jumps.length) {
      // Leaving the newest position: remember it so Ctrl-I comes back.
      this.#pushJump(this.#cur);
      this.#jumpIdx = this.#jumps.length - 1;
    }
    const to = this.#jumpIdx + n;
    if (to < 0 || to >= this.#jumps.length) return this.#bell();
    this.#jumpIdx = to;
    const p = this.#jumps[to]!;
    this.#cur = { line: Math.min(p.line, this.#last), col: p.col };
    this.#clamp();
    this.#setWant();
  }

  #undoRedo(count: number, undo: boolean): void {
    this.#end();
    let from: Snapshot | null = null;
    let to: Snapshot | null = null;
    let entry: UndoEntry | null = null;
    for (let n = 0; n < count; n++) {
      if (undo ? this.#undoPos === 0 : this.#undoPos >= this.#undo.length) break;
      entry = undo ? this.#undo[--this.#undoPos]! : this.#undo[this.#undoPos++]!;
      from ??= undo ? entry.after : entry.before;
      to = undo ? entry.before : entry.after;
    }
    if (!entry || !from || !to) {
      this.#msg = { text: undo ? "Already at oldest change" : "Already at newest change", attr: null };
      return;
    }
    this.#lines = [...to.lines];
    this.#empty = to.empty;
    if (undo) this.#cur = { ...entry.before.cursor };
    else {
      // Redo puts the cursor on the first changed line.
      let top = 0;
      while (top < from.lines.length && top < to.lines.length && from.lines[top] === to.lines[top]) top++;
      top = Math.min(top, this.#last);
      const after = entry.after.cursor;
      this.#cur = after.line === top ? { ...after } : { line: top, col: this.#firstNonBlank(top) };
    }
    this.#clamp();
    this.#setWant();
    const fromCount = from.empty ? 0 : from.lines.length;
    const toCount = to.empty ? 0 : to.lines.length;
    const delta = toCount - fromCount;
    let what: string;
    if (delta === 1) what = "1 more line";
    else if (delta > 1) what = `${delta} more lines`;
    else if (delta === -1) what = "1 line less";
    else if (delta < -1) what = `${-delta} fewer lines`;
    else {
      let changed = 0;
      for (let i = 0; i < toCount; i++) if (from.lines[i] !== to.lines[i]) changed++;
      what = changed === 1 ? "1 change" : `${Math.max(changed, 1)} changes`;
    }
    this.#msg = { text: `${what}; ${undo ? "before" : "after"} #${entry.seq}  ${this.#ago(entry.time)}`, attr: null };
  }

  #ago(t: number): string {
    const s = Math.max(0, Math.floor((this.#now() - t) / 1000));
    if (s < 100) return `${s} ${s === 1 ? "second" : "seconds"} ago`;
    const d = new Date(t);
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
  }

  /** Ctrl-G: `"bird.conf" [Modified] 42 lines --23%--`. */
  #fileInfo(): string {
    const mod = this.dirty();
    const ro = this.#opts.readonly;
    const n = this.#lineCount();
    const flags = `${mod ? " [Modified]" : " "}${this.#isNew ? "[New]" : ""}${ro ? "[readonly]" : ""}${mod || ro || this.#isNew ? " " : ""}`;
    const rest = n === 0 ? "--No lines in buffer--" : `${plural(n, "line")} --${Math.floor(((this.#cur.line + 1) * 100) / n)}%--`;
    return `"${this.#name || "[No Name]"}"${flags}${rest}`;
  }

  // ---------------------------------------------------------------- motions

  #motion(m: Motion, n: number, hasCount: boolean, forOp: boolean): Target | null {
    const cur = this.#cur;
    const line = this.#line();
    const charwise = (col: number, inclusive = false): Target => ({ pos: { line: cur.line, col }, linewise: false, inclusive });
    const vertical = (l: number): Target => ({ pos: { line: l, col: this.#colFor(l, this.#want, false) }, linewise: true, inclusive: true, want: this.#want });
    const firstNb = (l: number): Target => ({ pos: { line: l, col: this.#firstNonBlank(l) }, linewise: true, inclusive: true });
    switch (m.key) {
      case "h":
      case "<Left>":
        if (cur.col === 0) return null;
        return charwise(Math.max(0, cur.col - n));
      case "<BS>":
      case "<C-h>": {
        const p = { ...cur };
        for (let i = 0; i < n; i++) {
          if (p.col > 0) p.col = prevCol(this.#line(p.line), p.col);
          else if (p.line > 0) {
            p.line--;
            p.col = Math.max(0, this.#line(p.line).length - (forOp ? 0 : 1));
          } else if (i === 0) return null;
        }
        return { pos: p, linewise: false, inclusive: false };
      }
      case "l":
      case "<Right>": {
        const max = forOp ? line.length : Math.max(0, line.length - 1);
        if (cur.col >= max) return forOp && line.length > 0 ? charwise(line.length) : null;
        return charwise(Math.min(max, cur.col + n));
      }
      case " ": {
        let p: Pos = { ...cur };
        for (let i = 0; i < n; i++) {
          const len = this.#line(p.line).length;
          if (p.col < len - 1) p.col++;
          else if (p.line < this.#last) p = { line: p.line + 1, col: 0 };
          else if (forOp && p.col < len) p.col = len;
          else if (i === 0) return null;
        }
        return { pos: p, linewise: false, inclusive: false };
      }
      case "j":
      case "<Down>":
      case "<C-j>":
      case "<NL>":
      case "<C-n>":
      case "gj":
      case "g<Down>":
        if (cur.line >= this.#last) return null;
        return vertical(Math.min(this.#last, cur.line + n));
      case "k":
      case "<Up>":
      case "<C-p>":
      case "gk":
      case "g<Up>":
        if (cur.line === 0) return null;
        return vertical(Math.max(0, cur.line - n));
      case "+":
      case "<CR>":
      case "<C-m>":
        if (cur.line >= this.#last) return null;
        return firstNb(Math.min(this.#last, cur.line + n));
      case "-":
        if (cur.line === 0) return null;
        return firstNb(Math.max(0, cur.line - n));
      case "_":
        return firstNb(Math.min(this.#last, cur.line + n - 1));
      case "0":
      case "<Home>":
      case "g0":
        return charwise(0);
      case "^":
        return charwise(/^[ \t]*/.exec(line)![0].length >= line.length ? Math.max(0, line.length - 1) : /^[ \t]*/.exec(line)![0].length);
      case "$":
      case "<End>":
      case "g$": {
        const l = Math.min(this.#last, cur.line + n - 1);
        const len = this.#line(l).length;
        return { pos: { line: l, col: Math.max(0, len - 1) }, linewise: false, inclusive: len > 0, want: MAXCOL };
      }
      case "g_": {
        const l = Math.min(this.#last, cur.line + n - 1);
        const s = this.#line(l);
        const t = s.replace(/[ \t]+$/, "");
        return { pos: { line: l, col: Math.max(0, t.length - 1) }, linewise: false, inclusive: t.length > 0 };
      }
      case "|":
        return { ...charwise(this.#colFor(cur.line, n - 1, false)), want: n - 1 };
      case "w":
      case "W": {
        const save = { ...cur };
        const ok = this.#fwdWord(n, m.key === "W", forOp);
        const p = { ...this.#cur };
        this.#cur = save;
        if (!ok) return null;
        let inclusive = false;
        const len = this.#line(p.line).length;
        if (p.col >= len && p.col > 0 && (p.line !== save.line || p.col !== save.col)) {
          p.col = prevCol(this.#line(p.line), len);
          if (forOp) inclusive = true;
        }
        return { pos: p, linewise: false, inclusive };
      }
      case "b":
      case "B": {
        const save = { ...cur };
        const ok = this.#bckWord(n, m.key === "B", false);
        const p = { ...this.#cur };
        this.#cur = save;
        if (!ok) return null;
        return { pos: p, linewise: false, inclusive: false };
      }
      case "e":
      case "E": {
        const save = { ...cur };
        const ok = this.#endWord(n, m.key === "E", false);
        const p = { ...this.#cur };
        this.#cur = save;
        if (!ok) return null;
        return { pos: p, linewise: false, inclusive: true };
      }
      case "ge":
      case "gE": {
        const save = { ...cur };
        const ok = this.#bckEndWord(n, m.key === "gE");
        const p = { ...this.#cur };
        this.#cur = save;
        if (!ok) return null;
        return { pos: p, linewise: false, inclusive: true };
      }
      case "gg":
        return firstNb(Math.min(this.#last, hasCount ? n - 1 : 0));
      case "G":
        return firstNb(Math.min(this.#last, hasCount ? n - 1 : this.#last));
      case "H":
      case "L":
      case "M": {
        this.#scroll();
        const so = this.#so();
        const bot = Math.max(this.#top, this.#bot - 1);
        let l: number;
        if (m.key === "H") {
          l = this.#top + n - 1;
          if (this.#top > 0) l = Math.max(l, this.#top + so);
        } else if (m.key === "L") {
          l = bot - n + 1;
          if (this.#bot <= this.#last) l = Math.min(l, bot - so);
        } else l = this.#top + Math.floor((bot - this.#top) / 2);
        return firstNb(Math.max(0, Math.min(this.#last, l)));
      }
      case "%": {
        if (hasCount) {
          if (n > 100) return null;
          return firstNb(Math.max(0, Math.floor((n * this.#lines.length + 99) / 100) - 1));
        }
        const p = this.#matchPair(cur);
        return p ? { pos: p, linewise: false, inclusive: true } : null;
      }
      case "}":
      case "{":
        return this.#paragraph(m.key === "}" ? 1 : -1, n);
      case "f":
      case "F":
      case "t":
      case "T":
        this.#lastFind = { key: m.key, arg: m.arg! };
        return this.#find(m.key, m.arg!, n, false);
      case ";":
      case ",": {
        const lf = this.#lastFind;
        if (!lf) return null;
        const flip: Record<string, string> = { f: "F", F: "f", t: "T", T: "t" };
        return this.#find(m.key === ";" ? lf.key : flip[lf.key]!, lf.arg, n, true);
      }
      case "n":
      case "N": {
        if (this.#lastPattern === null) {
          this.#error("E35: No previous regular expression");
          return null;
        }
        const dir = (m.key === "n" ? this.#lastDir : -this.#lastDir) as 1 | -1;
        const p = this.#search(this.#lastPattern, dir, n, cur);
        return p ? { pos: p, linewise: false, inclusive: false } : null;
      }
      case "*":
      case "#": {
        const word = this.#wordUnderCursor();
        if (!word) {
          this.#error("E348: No string under cursor");
          return null;
        }
        const keyword = /^[0-9A-Za-z_\u00c0-\u00ff]+$/.test(word);
        const pat = keyword ? `\\<${word.replace(/[\\/.*$^~[]/g, "\\$&")}\\>` : word.replace(/[\\/.*$^~[]/g, "\\$&");
        this.#lastPattern = pat;
        this.#lastDir = m.key === "*" ? 1 : -1;
        this.#nohl = false;
        this.#pushHistory("/", pat);
        // Start at the beginning of the word so the word under the cursor is not the first match.
        const start = { line: cur.line, col: this.#wordStart() };
        const p = this.#search(pat, this.#lastDir, n, start);
        return p ? { pos: p, linewise: false, inclusive: false } : null;
      }
      case "'":
      case "`": {
        const mark = this.#mark(m.arg!);
        if (!mark) {
          this.#error("E20: Mark not set");
          return null;
        }
        if (m.key === "'") return firstNb(Math.min(this.#last, mark.line));
        return { pos: { line: Math.min(this.#last, mark.line), col: mark.col }, linewise: false, inclusive: false };
      }
    }
    return null;
  }

  #mark(name: string): Pos | undefined {
    if (name === "<" || name === ">") {
      const lv = this.#lastVisual;
      if (!lv) return undefined;
      const [s, e] = cmp(lv.anchor, lv.cur) <= 0 ? [lv.anchor, lv.cur] : [lv.cur, lv.anchor];
      if (lv.mode === "vline") return name === "<" ? { line: s.line, col: 0 } : { line: e.line, col: Math.max(0, this.#line(e.line).length - 1) };
      return name === "<" ? s : e;
    }
    return this.#marks.get(name);
  }

  #wordStart(): number {
    const line = this.#line();
    let c = this.#cur.col;
    const cls = charClass(line[c], false);
    if (cls === 0) return c;
    while (c > 0 && charClass(line[c - 1], false) === cls) c--;
    return c;
  }

  #wordUnderCursor(): string | null {
    const line = this.#line();
    let c = this.#cur.col;
    // The keyword under or after the cursor, else any non-blank run.
    while (c < line.length && charClass(line[c], false) !== 2) c++;
    if (c >= line.length) {
      c = this.#cur.col;
      while (c < line.length && charClass(line[c], false) === 0) c++;
      if (c >= line.length) return null;
    }
    const cls = charClass(line[c], false);
    let s = c;
    while (s > 0 && charClass(line[s - 1], false) === cls) s--;
    let e = c;
    while (e < line.length && charClass(line[e], false) === cls) e++;
    return line.slice(s, e);
  }

  #find(key: string, ch: string, n: number, repeat: boolean): Target | null {
    const line = this.#line();
    let col = this.#cur.col;
    const fwd = key === "f" || key === "t";
    const till = key === "t" || key === "T";
    for (let i = 0; i < n; i++) {
      let from = fwd ? col + 1 : col - 1;
      if (till && repeat && i === 0 && line[from] === ch) from = fwd ? from + 1 : from - 1;
      const at = fwd ? line.indexOf(ch, from) : from < 0 ? -1 : line.lastIndexOf(ch, from);
      if (at < 0) return null;
      col = at;
    }
    if (till) col = fwd ? col - 1 : col + 1;
    return { pos: { line: this.#cur.line, col }, linewise: false, inclusive: fwd };
  }

  #paragraph(dir: 1 | -1, n: number): Target | null {
    let l = this.#cur.line;
    const edge = dir === 1 ? this.#last : 0;
    if (l === edge && (dir === 1 ? this.#cur.col >= Math.max(0, this.#line(l).length - 1) : this.#cur.col === 0)) return null;
    for (let i = 0; i < n; i++) {
      while (l !== edge && this.#line(l) === "") l += dir;
      while (l !== edge && this.#line(l) !== "") l += dir;
    }
    if (l === edge && this.#line(l) !== "") {
      if (dir === -1) return { pos: { line: 0, col: 0 }, linewise: false, inclusive: false };
      const len = this.#line(l).length;
      return { pos: { line: l, col: Math.max(0, len - 1) }, linewise: false, inclusive: true };
    }
    return { pos: { line: l, col: 0 }, linewise: false, inclusive: false };
  }

  #matchPair(from: Pos): Pos | null {
    const line = this.#line(from.line);
    let c = from.col;
    while (c < line.length && !"()[]{}".includes(line[c]!)) c++;
    if (c >= line.length) return null;
    const ch = line[c]!;
    const open = "([{".includes(ch);
    const pair = open ? { "(": ")", "[": "]", "{": "}" }[ch]! : { ")": "(", "]": "[", "}": "{" }[ch]!;
    let depth = 0;
    let l = from.line;
    let col = c;
    for (;;) {
      const s = this.#line(l);
      while (open ? col < s.length : col >= 0) {
        const x = s[col];
        if (x === ch) depth++;
        else if (x === pair) {
          depth--;
          if (depth === 0) return { line: l, col };
        }
        col += open ? 1 : -1;
      }
      l += open ? 1 : -1;
      if (l < 0 || l > this.#last) return null;
      col = open ? 0 : this.#line(l).length - 1;
    }
  }

  // Word motions follow vim's search.c: positions include the end of each line (a blank).

  #cls(big: boolean): number {
    const s = this.#line();
    if (this.#cur.col >= s.length) return 0;
    return charClass(s.slice(this.#cur.col, this.#cur.col + charLen(s, this.#cur.col)), big);
  }

  /** vim's inc(): -1 at the end of the buffer, 1 after moving to the next line, 2 onto the end of a line, else 0. */
  #inc(): number {
    const s = this.#line();
    if (this.#cur.col < s.length) {
      this.#cur.col += charLen(s, this.#cur.col);
      return this.#cur.col < s.length ? 0 : 2;
    }
    if (this.#cur.line < this.#last) {
      this.#cur = { line: this.#cur.line + 1, col: 0 };
      return 1;
    }
    return -1;
  }

  #dec(): number {
    if (this.#cur.col > 0) {
      this.#cur.col = prevCol(this.#line(), Math.min(this.#cur.col, this.#line().length));
      return 0;
    }
    if (this.#cur.line > 0) {
      this.#cur.line--;
      this.#cur.col = this.#line().length;
      return 1;
    }
    return -1;
  }

  #lineEmptyAtCursor(): boolean {
    return this.#cur.col === 0 && this.#line() === "";
  }

  #fwdWord(count: number, big: boolean, eol: boolean): boolean {
    while (--count >= 0) {
      const sclass = this.#cls(big);
      const lastLine = this.#cur.line === this.#last;
      let i = this.#inc();
      if (i === -1 || (i >= 1 && lastLine)) return false;
      if (i >= 1 && eol && count === 0) return true;
      if (sclass !== 0) {
        while (this.#cls(big) === sclass) {
          i = this.#inc();
          if (i === -1 || (i >= 1 && eol && count === 0)) return true;
        }
      }
      while (this.#cls(big) === 0) {
        if (this.#lineEmptyAtCursor()) break;
        i = this.#inc();
        if (i === -1 || (i >= 1 && eol && count === 0)) return true;
      }
    }
    return true;
  }

  #skipChars(cls: number, big: boolean, fwd: boolean): boolean {
    while (this.#cls(big) === cls) if ((fwd ? this.#inc() : this.#dec()) === -1) return true;
    return false;
  }

  #endWord(count: number, big: boolean, stop: boolean): boolean {
    while (--count >= 0) {
      const sclass = this.#cls(big);
      if (this.#inc() === -1) return false;
      if (this.#cls(big) === sclass && sclass !== 0) {
        if (this.#skipChars(sclass, big, true)) return false;
      } else if (!stop || sclass === 0) {
        while (this.#cls(big) === 0) {
          if (this.#inc() === -1) return false;
        }
        if (this.#skipChars(this.#cls(big), big, true)) return false;
      }
      this.#dec();
      stop = false;
    }
    return true;
  }

  #bckWord(count: number, big: boolean, stop: boolean): boolean {
    while (--count >= 0) {
      const sclass = this.#cls(big);
      if (this.#dec() === -1) return false;
      let finished = false;
      if (!stop || sclass === this.#cls(big) || sclass === 0) {
        while (this.#cls(big) === 0) {
          if (this.#lineEmptyAtCursor()) {
            finished = true;
            break;
          }
          if (this.#dec() === -1) return true;
        }
        if (!finished && this.#skipChars(this.#cls(big), big, false)) return true;
      }
      if (!finished) this.#inc();
      stop = false;
    }
    return true;
  }

  #bckEndWord(count: number, big: boolean): boolean {
    while (--count >= 0) {
      const sclass = this.#cls(big);
      if (this.#dec() === -1) return false;
      if (sclass !== 0) {
        while (this.#cls(big) === sclass) if (this.#dec() === -1) return true;
      }
      while (this.#cls(big) === 0) {
        if (this.#lineEmptyAtCursor()) break;
        if (this.#dec() === -1) return true;
      }
    }
    return true;
  }

  // ---------------------------------------------------------------- text objects

  #textObject(key: string, count: number): Range | null {
    const inner = key[0] === "i";
    const kind = key[1]!;
    if (kind === "w" || kind === "W") return this.#wordObject(inner, kind === "W", count);
    if (kind === '"' || kind === "'" || kind === "`") return this.#quoteObject(inner, kind);
    if (kind === "p") return this.#paragraphObject(inner, count);
    if (kind === "s") return this.#sentenceObject();
    const pair = BRACKETS[kind];
    return pair ? this.#blockObject(inner, pair[0], pair[1], count) : null;
  }

  #wordObject(inner: boolean, big: boolean, count: number): Range | null {
    const line = this.#line();
    if (line === "") return null;
    const cls = (c: number): number => charClass(line[c], big);
    let s = this.#cur.col;
    let e = this.#cur.col;
    const c0 = cls(s);
    while (s > 0 && cls(s - 1) === c0) s--;
    while (e + 1 < line.length && cls(e + 1) === c0) e++;
    if (!inner) {
      if (c0 !== 0) {
        let e2 = e;
        while (e2 + 1 < line.length && cls(e2 + 1) === 0) e2++;
        if (e2 > e) e = e2;
        else while (s > 0 && cls(s - 1) === 0) s--;
      } else if (e + 1 < line.length) {
        const c1 = cls(e + 1);
        e++;
        while (e + 1 < line.length && cls(e + 1) === c1) e++;
      }
    }
    for (let n = 1; n < count && e + 1 < line.length; n++) {
      const c1 = cls(e + 1);
      e++;
      while (e + 1 < line.length && cls(e + 1) === c1) e++;
      if (!inner && c1 === 0 && e + 1 < line.length) {
        const c2 = cls(e + 1);
        e++;
        while (e + 1 < line.length && cls(e + 1) === c2) e++;
      }
    }
    return { s: { line: this.#cur.line, col: s }, e: { line: this.#cur.line, col: e }, linewise: false, inclusive: true };
  }

  #quoteObject(inner: boolean, q: string): Range | null {
    const line = this.#line();
    const quotes: number[] = [];
    for (let i = 0; i < line.length; i++) if (line[i] === q && (i === 0 || line[i - 1] !== "\\")) quotes.push(i);
    const col = this.#cur.col;
    let open = -1;
    let close = -1;
    for (let i = 0; i + 1 < quotes.length; i += 2) {
      if (quotes[i]! <= col && col <= quotes[i + 1]!) {
        open = quotes[i]!;
        close = quotes[i + 1]!;
        break;
      }
    }
    if (open < 0) {
      const next = quotes.findIndex((p) => p > col);
      if (next < 0 || next + 1 >= quotes.length) return null;
      open = quotes[next]!;
      close = quotes[next + 1]!;
    }
    const L = this.#cur.line;
    if (inner) return { s: { line: L, col: open + 1 }, e: { line: L, col: close }, linewise: false, inclusive: false };
    let s = open;
    let e = close;
    if (e + 1 < line.length && /[ \t]/.test(line[e + 1]!)) while (e + 1 < line.length && /[ \t]/.test(line[e + 1]!)) e++;
    else while (s > 0 && /[ \t]/.test(line[s - 1]!)) s--;
    return { s: { line: L, col: s }, e: { line: L, col: e }, linewise: false, inclusive: true };
  }

  #paragraphObject(inner: boolean, count: number): Range | null {
    let s = this.#cur.line;
    let e = s;
    const blank = (l: number): boolean => this.#line(l) === "";
    const b0 = blank(s);
    while (s > 0 && blank(s - 1) === b0) s--;
    while (e < this.#last && blank(e + 1) === b0) e++;
    for (let n = 1; n < count && e < this.#last; n++) {
      const b = blank(e + 1);
      e++;
      while (e < this.#last && blank(e + 1) === b) e++;
    }
    if (!inner) {
      if (e < this.#last) {
        const b = blank(e + 1);
        e++;
        while (e < this.#last && blank(e + 1) === b) e++;
      } else while (s > 0 && blank(s - 1) !== b0) s--;
    }
    return { s: { line: s, col: 0 }, e: { line: e, col: 0 }, linewise: true, inclusive: true };
  }

  #sentenceObject(): Range | null {
    const line = this.#line();
    if (line === "") return null;
    return { s: { line: this.#cur.line, col: 0 }, e: { line: this.#cur.line, col: line.length - 1 }, linewise: false, inclusive: true };
  }

  #blockObject(inner: boolean, open: string, close: string, count: number): Range | null {
    let start: Pos | null = null;
    let p = { ...this.#cur };
    for (let n = 0; n < count; n++) {
      const found = this.#findOpen(p, open, close, n === 0);
      if (!found) return null;
      start = found;
      p = found.col > 0 ? { line: found.line, col: found.col - 1 } : found.line > 0 ? { line: found.line - 1, col: this.#line(found.line - 1).length } : { line: -1, col: 0 };
      if (p.line < 0 && n + 1 < count) return null;
    }
    const s = start!;
    const e = this.#findClose(s, open, close);
    if (!e) return null;
    if (!inner) return { s, e, linewise: false, inclusive: true };
    let is: Pos = { line: s.line, col: s.col + 1 };
    let ie: Pos = { ...e };
    if (is.col >= this.#line(s.line).length && s.line < e.line) is = { line: s.line + 1, col: 0 };
    const beforeClose = this.#line(e.line).slice(0, e.col);
    if (/^[ \t]*$/.test(beforeClose) && e.line > is.line) {
      if (is.col === 0) return { s: { line: is.line, col: 0 }, e: { line: e.line - 1, col: 0 }, linewise: true, inclusive: true };
      ie = { line: e.line - 1, col: this.#line(e.line - 1).length };
    }
    return { s: is, e: ie, linewise: false, inclusive: false };
  }

  #findOpen(from: Pos, open: string, close: string, atCursor: boolean): Pos | null {
    let depth = 0;
    let l = from.line;
    let c = Math.min(from.col, this.#line(l).length - 1);
    if (atCursor) {
      const ch = this.#line(l)[c];
      if (ch === open) return { line: l, col: c };
      if (ch === close) {
        const m = this.#findOpen(c > 0 ? { line: l, col: c - 1 } : { line: l - 1, col: MAXCOL }, open, close, false);
        return m;
      }
    }
    for (;;) {
      if (l < 0) return null;
      const s = this.#line(l);
      if (c >= s.length) c = s.length - 1;
      for (; c >= 0; c--) {
        if (s[c] === close) depth++;
        else if (s[c] === open) {
          if (depth === 0) return { line: l, col: c };
          depth--;
        }
      }
      l--;
      c = MAXCOL;
    }
  }

  #findClose(open: Pos, o: string, close: string): Pos | null {
    let depth = 0;
    let l = open.line;
    let c = open.col + 1;
    while (l <= this.#last) {
      const s = this.#line(l);
      for (; c < s.length; c++) {
        if (s[c] === o) depth++;
        else if (s[c] === close) {
          if (depth === 0) return { line: l, col: c };
          depth--;
        }
      }
      l++;
      c = 0;
    }
    return null;
  }

  // ---------------------------------------------------------------- insert mode

  #startInsert(kind: string, count: number, replace: boolean): void {
    this.#begin();
    this.#mode = replace ? "replace" : "insert";
    this.#ins = { count, kind, start: { ...this.#cur }, typed: [], replaced: [], ctrlR: false };
    this.#msg = null;
    this.#warnReadonly(true);
  }

  #insertKey(k: Key): void {
    const ins = this.#ins!;
    if (ins.ctrlR) {
      ins.ctrlR = false;
      ins.typed.push(k);
      if (typeof k === "string" && isChar(k)) {
        const r = this.#getReg(k);
        if (r) this.#insertText(r.linewise ? `${r.text}\n` : r.text, false);
      }
      return;
    }
    if (k !== "<Esc>" && k !== "<C-c>" && k !== "<C-[>") ins.typed.push(k);
    if (typeof k !== "string") return this.#insertText(k.paste, false);
    switch (k) {
      case "<Esc>":
      case "<C-[>":
      case "<C-c>":
        return this.#leaveInsert(k === "<C-c>");
      case "<CR>":
      case "<NL>":
      case "<C-m>":
      case "<C-j>":
        return this.#newline();
      case "<BS>":
      case "<C-h>":
        return this.#backspace();
      case "<Del>":
        return this.#deleteForward();
      case "<Tab>":
      case "<C-i>":
        return this.#insertText(this.#opts.expandtab ? " ".repeat(this.#opts.tabstop - (this.#vcol(this.#cur.line, this.#cur.col) % this.#opts.tabstop)) : "\t", false);
      case "<C-w>":
        return this.#deleteWordBack();
      case "<C-u>":
        return this.#deleteToStart();
      case "<C-r>":
        ins.ctrlR = true;
        return;
      case "<Insert>":
        this.#mode = this.#mode === "insert" ? "replace" : "insert";
        return;
      case "<Left>":
      case "<Right>":
      case "<Up>":
      case "<Down>":
      case "<Home>":
      case "<End>":
      case "<PageUp>":
      case "<PageDown>":
        return this.#insertMove(k);
    }
    if (isChar(k)) this.#insertText(k, this.#mode === "replace");
  }

  #insertText(text: string, replace: boolean): void {
    const line = this.#line();
    const col = this.#cur.col;
    if (replace && !text.includes("\n")) {
      const ins = this.#ins!;
      const old = col < line.length ? line.slice(col, col + charLen(line, col)) : null;
      ins.replaced.push(old);
      this.#setLine(this.#cur.line, line.slice(0, col) + text + line.slice(col + (old?.length ?? 0)));
      this.#cur.col += text.length;
      return;
    }
    const parts = text.split("\n");
    if (parts.length === 1) {
      this.#setLine(this.#cur.line, line.slice(0, col) + text + line.slice(col));
      this.#cur.col += text.length;
      return;
    }
    const last = parts.at(-1)!;
    this.#splice(this.#cur.line, 1, line.slice(0, col) + parts[0], ...parts.slice(1, -1), last + line.slice(col));
    this.#cur = { line: this.#cur.line + parts.length - 1, col: last.length };
  }

  #newline(): void {
    const line = this.#line();
    const col = this.#cur.col;
    const indent = this.#opts.autoindent ? /^[ \t]*/.exec(line)![0].slice(0, col) : "";
    const rest = this.#opts.autoindent ? line.slice(col).replace(/^[ \t]+/, "") : line.slice(col);
    this.#setLine(this.#cur.line, line.slice(0, col));
    this.#splice(this.#cur.line + 1, 0, indent + rest);
    this.#cur = { line: this.#cur.line + 1, col: indent.length };
    if (this.#mode === "replace") this.#ins!.replaced.push(null);
  }

  #backspace(): void {
    const ins = this.#ins!;
    if (this.#mode === "replace") {
      if (this.#cur.col === 0 || ins.replaced.length === 0) {
        if (this.#cur.col > 0) this.#cur.col = prevCol(this.#line(), this.#cur.col);
        return;
      }
      const old = ins.replaced.pop()!;
      const line = this.#line();
      const col = prevCol(line, this.#cur.col);
      this.#setLine(this.#cur.line, line.slice(0, col) + (old ?? "") + line.slice(this.#cur.col));
      this.#cur.col = col;
      return;
    }
    if (this.#cur.col > 0) {
      const line = this.#line();
      const col = prevCol(line, this.#cur.col);
      this.#setLine(this.#cur.line, line.slice(0, col) + line.slice(this.#cur.col));
      this.#cur.col = col;
    } else if (this.#cur.line > 0) {
      const prev = this.#line(this.#cur.line - 1);
      this.#setLine(this.#cur.line - 1, prev + this.#line());
      this.#splice(this.#cur.line, 1);
      this.#cur = { line: this.#cur.line - 1, col: prev.length };
    } else this.#bell();
  }

  #deleteForward(): void {
    const line = this.#line();
    if (this.#cur.col < line.length) this.#setLine(this.#cur.line, line.slice(0, this.#cur.col) + line.slice(this.#cur.col + charLen(line, this.#cur.col)));
    else if (this.#cur.line < this.#last) {
      this.#setLine(this.#cur.line, line + this.#line(this.#cur.line + 1));
      this.#splice(this.#cur.line + 1, 1);
    } else this.#bell();
  }

  #deleteWordBack(): void {
    if (this.#cur.col === 0) return this.#backspace();
    const line = this.#line();
    let c = this.#cur.col;
    while (c > 0 && charClass(line[c - 1], false) === 0) c--;
    if (c > 0) {
      const cls = charClass(line[c - 1], false);
      while (c > 0 && charClass(line[c - 1], false) === cls) c--;
    }
    this.#setLine(this.#cur.line, line.slice(0, c) + line.slice(this.#cur.col));
    this.#cur.col = c;
  }

  #deleteToStart(): void {
    const ins = this.#ins!;
    const line = this.#line();
    const from = ins.start.line === this.#cur.line && ins.start.col < this.#cur.col ? ins.start.col : 0;
    if (from === this.#cur.col) return;
    this.#setLine(this.#cur.line, line.slice(0, from) + line.slice(this.#cur.col));
    this.#cur.col = from;
    ins.start = { ...this.#cur };
  }

  /** Cursor keys in Insert mode start a new undoable change; the count and `.` text start again from here. */
  #insertMove(k: string): void {
    const line = this.#line();
    switch (k) {
      case "<Left>":
        if (this.#cur.col === 0) return this.#bell();
        this.#cur.col = prevCol(line, this.#cur.col);
        break;
      case "<Right>":
        if (this.#cur.col >= line.length) return this.#bell();
        this.#cur.col += charLen(line, this.#cur.col);
        break;
      case "<Up>":
      case "<Down>": {
        const l = this.#cur.line + (k === "<Up>" ? -1 : 1);
        if (l < 0 || l > this.#last) return this.#bell();
        this.#cur = { line: l, col: this.#colFor(l, this.#want, true) };
        break;
      }
      case "<Home>":
        this.#cur.col = 0;
        break;
      case "<End>":
        this.#cur.col = line.length;
        break;
      default:
        this.#scrollPage(k === "<PageDown>" ? 1 : -1);
    }
    if (k !== "<Up>" && k !== "<Down>") this.#setWant();
    this.#end();
    this.#begin();
    const ins = this.#ins!;
    ins.start = { ...this.#cur };
    ins.typed = [];
    ins.count = 1;
    ins.replaced = [];
    if (this.#rec && !this.#replaying) this.#rec = { keys: [this.#mode === "replace" ? "R" : "i"], count: 0 };
  }

  #leaveInsert(ctrlC: boolean): void {
    const ins = this.#ins!;
    const block = ins.block !== undefined && !ctrlC;
    if (block) this.#replicate(ins.start, ins.block!);
    else if (!ctrlC && ins.count > 1) {
      const typed = [...ins.typed];
      const wasReplaying = this.#replaying;
      this.#replaying = true;
      for (let n = 1; n < ins.count; n++) {
        if (ins.kind === "o" || ins.kind === "O") this.#openLine(true);
        for (const k of typed) this.#insertKey(k);
      }
      this.#replaying = wasReplaying;
    }
    this.#ins = null;
    this.#mode = "normal";
    // A block insert leaves the cursor at the block's start.
    if (block) this.#cur = { ...ins.start };
    else if (this.#cur.col > 0) this.#cur.col = prevCol(this.#line(), this.#cur.col);
    this.#end();
    this.#clamp();
    this.#setWant();
    this.#msg = null;
    if (this.#rec && !this.#replaying) {
      this.#lastChange = { keys: this.#rec.keys, count: this.#rec.count };
      this.#rec = null;
    }
  }

  /** After `I`, `A` or `c` on a block: the text typed on its first line goes into the other lines (`A` pads short ones). */
  #replicate(start: Pos, b: { top: number; bot: number; left: number; append: boolean }): void {
    if (this.#cur.line !== start.line || this.#cur.col <= start.col) return;
    const text = this.#line(start.line).slice(start.col, this.#cur.col);
    for (let i = b.top + 1; i <= b.bot; i++) {
      if (b.left === MAXCOL) {
        this.#setLine(i, this.#line(i) + text);
        continue;
      }
      if (this.#vcol(i, this.#line(i).length) < b.left) {
        if (!b.append) continue;
        this.#padTo(i, b.left);
      }
      const at = this.#colFor(i, b.left, true);
      const s = this.#line(i);
      this.#setLine(i, s.slice(0, at) + text + s.slice(at));
    }
  }

  // ---------------------------------------------------------------- visual mode

  #enterVisual(mode: VisualMode): void {
    this.#mode = mode;
    this.#anchor = { ...this.#cur };
    this.#msg = null;
  }

  #leaveVisual(): void {
    this.#lastVisual = { anchor: { ...this.#anchor }, cur: { ...this.#cur }, mode: this.#mode as VisualMode };
    this.#mode = "normal";
    this.#msg = null;
    this.#clamp();
  }

  #visualRange(): Range {
    const [s, e] = cmp(this.#anchor, this.#cur) <= 0 ? [{ ...this.#anchor }, { ...this.#cur }] : [{ ...this.#cur }, { ...this.#anchor }];
    if (this.#mode === "vline") return { s: { line: s.line, col: 0 }, e: { line: e.line, col: 0 }, linewise: true, inclusive: true };
    if (this.#want === MAXCOL && cmp(e, this.#cur) === 0) e.col = this.#line(e.line).length;
    return { s, e, linewise: false, inclusive: true };
  }

  #visualKey(k: Key): void {
    if (typeof k !== "string") return;
    this.#pending.push(k);
    const keys = this.#pending;
    let i = 0;
    let count = "";
    while (isDigit(keys[i]) && (count !== "" || keys[i] !== "0")) count += keys[i++];
    if (i >= keys.length) return;
    let reg = '"';
    if (keys[i] === '"') {
      if (i + 1 >= keys.length) return;
      reg = keys[i + 1] as string;
      i += 2;
      if (i >= keys.length) return;
    }
    const n = Math.max(1, Number(count) || 1);
    let c = keys[i] as string;
    if ((c === "g" || c === "r" || c === "i" || c === "a") && i + 1 >= keys.length) return;
    const done = (): void => {
      this.#pending = [];
    };
    if (c === "i" || c === "a") {
      const o = keys[i + 1] as string;
      done();
      const r = OBJECTS.has(o) ? this.#textObject(c + o, n) : null;
      if (!r) return this.#bell();
      if (r.linewise && this.#mode === "visual") this.#mode = "vline";
      this.#anchor = r.s;
      const end = r.inclusive ? r.e : { line: r.e.line, col: Math.max(0, r.e.col - 1) };
      this.#cur = r.linewise ? { line: r.e.line, col: 0 } : end;
      return;
    }
    if (c === "r") {
      const arg = keys[i + 1];
      done();
      if (!isChar(arg!) && (arg as Key) !== "<CR>") return this.#bell();
      return this.#visualReplace(arg === "<CR>" ? "\n" : (arg as string));
    }
    if (c === "g") {
      const g = `g${keys[i + 1] as string}`;
      if (g === "gv") {
        done();
        const lv = this.#lastVisual;
        if (!lv) return this.#bell();
        const now = { anchor: { ...this.#anchor }, cur: { ...this.#cur }, mode: this.#mode as VisualMode };
        this.#anchor = { ...lv.anchor };
        this.#cur = { ...lv.cur };
        this.#mode = lv.mode;
        this.#lastVisual = now;
        return;
      }
      if (g === "gJ" || g === "g~" || g === "gu" || g === "gU") {
        done();
        return this.#visualOp(g, reg);
      }
      c = g;
    }
    const mo = this.#parseMotion(keys, i);
    if (mo === "more") return;
    if (mo !== null) {
      done();
      const t = this.#motion(mo.m, n, count !== "", false);
      if (!t) return this.#bell();
      this.#cur = t.pos;
      this.#clamp(t.want === MAXCOL);
      if (t.want !== undefined) this.#want = t.want;
      else this.#setWant();
      if (t.want === MAXCOL) this.#cur.col = Math.max(0, this.#line().length - 1);
      return;
    }
    done();
    if (this.#mode === "vblock") {
      if (c === "O") return this.#blockCorner();
      if (BLOCK_OPS.has(c)) return this.#blockOp(c, reg);
      if (!BLOCK_KEYS.has(c)) return this.#bell();
    }
    switch (c) {
      case "<Esc>":
      case "<C-c>":
        return this.#leaveVisual();
      case "v":
      case "V":
      case "<C-v>": {
        const mode = c === "v" ? "visual" : c === "V" ? "vline" : "vblock";
        if (this.#mode === mode) return this.#leaveVisual();
        this.#mode = mode;
        return;
      }
      case "o":
      case "O": {
        const a = this.#anchor;
        this.#anchor = this.#cur;
        this.#cur = a;
        this.#setWant();
        return;
      }
      case ":":
        this.#leaveVisual();
        return this.#enterCmdline(":", "'<,'>");
      case "d":
      case "x":
      case "<Del>":
      case "X":
      case "D":
      case "y":
      case "Y":
      case "c":
      case "s":
      case "C":
      case "S":
      case "R":
      case ">":
      case "<":
      case "~":
      case "u":
      case "U":
      case "J":
      case "p":
      case "P":
        return this.#visualOp(c, reg);
      case "<C-g>":
        this.#msg = { text: this.#fileInfo(), attr: null };
        return;
      case "<C-a>":
      case "<C-x>":
        return this.#visualAdd(c === "<C-a>" ? n : -n);
      default:
        return this.#bell();
    }
  }

  #visualOp(c: string, reg: string): void {
    let r = this.#visualRange();
    const linewiseOps = new Set(["X", "D", "Y", "C", "S", "R"]);
    if (linewiseOps.has(c) && !r.linewise) r = { s: { line: r.s.line, col: 0 }, e: { line: r.e.line, col: 0 }, linewise: true, inclusive: true };
    const nlines = r.e.line - r.s.line + 1;
    const chars = r.linewise ? 0 : [...this.#textOf(r)].length;
    this.#leaveVisual();
    this.#cur = { ...r.s };
    const repeat = (keys: Key[], inserting = false): void => {
      if (!this.#replaying) this.#recordChange(keys, r.linewise || nlines > 1 ? nlines : chars, inserting);
    };
    switch (c) {
      case "d":
      case "x":
      case "<Del>":
      case "X":
      case "D":
        this.#operate("d", r, reg);
        repeat(r.linewise ? ["d", "d"] : nlines === 1 ? ["d", "l"] : []);
        return;
      case "y":
      case "Y":
        this.#operate("y", r, reg);
        this.#cur = r.linewise ? { line: r.s.line, col: this.#cur.col } : { ...r.s };
        this.#clamp();
        return;
      case "c":
      case "s":
      case "C":
      case "S":
      case "R":
        repeat(r.linewise ? ["c", "c"] : ["c", "l"], true);
        this.#operate("c", r, reg);
        return;
      case ">":
      case "<":
        this.#operate(c, { ...r, linewise: true }, reg);
        repeat([c, c]);
        return;
      case "~":
      case "u":
      case "U":
      case "g~":
      case "gu":
      case "gU": {
        const op = c.length === 2 ? c : c === "~" ? "g~" : c === "u" ? "gu" : "gU";
        this.#operate(op, r, reg);
        return;
      }
      case "J":
      case "gJ":
        if (!this.#join(r.s.line, Math.max(2, nlines), c === "J")) this.#bell();
        return;
      case "p":
      case "P": {
        const put = this.#getReg(reg);
        if (!put) return this.#error(`E353: Nothing in register ${reg}`);
        this.#begin();
        this.#setReg('"', this.#textOf(r), r.linewise, false);
        this.#deleteRange(r);
        if (put.linewise && !r.linewise) this.#splitForLinewisePut(put);
        else this.#putText(put, (r.linewise && r.s.line > this.#last) || (!r.linewise && this.#cur.col >= this.#line().length && this.#line() !== ""), 1);
        this.#end();
        return;
      }
    }
  }

  #splitForLinewisePut(put: Register): void {
    const line = this.#line();
    const col = this.#cur.col;
    this.#splice(this.#cur.line, 1, line.slice(0, col), ...put.text.split("\n"), line.slice(col));
    this.#cur = { line: this.#cur.line + 1, col: 0 };
    this.#cur.col = this.#firstNonBlank(this.#cur.line);
  }

  #visualReplace(ch: string): void {
    if (this.#mode === "vblock") return this.#blockReplace(ch);
    const r = this.#visualRange();
    this.#leaveVisual();
    this.#begin();
    const e = r.linewise ? { line: r.e.line, col: this.#line(r.e.line).length } : this.#endExclusive(r);
    for (let i = r.s.line; i <= e.line && i <= this.#last; i++) {
      const s = this.#line(i);
      const from = r.linewise || i > r.s.line ? 0 : r.s.col;
      const to = i < e.line ? s.length : Math.min(e.col, s.length);
      if (to > from) this.#setLine(i, s.slice(0, from) + (ch === "\n" ? "" : [...s.slice(from, to)].map(() => ch).join("")) + s.slice(to));
    }
    this.#end();
    this.#cur = { ...r.s, col: r.linewise ? 0 : r.s.col };
    this.#clamp();
  }

  /** The block a blockwise selection covers: lines `top`..`bot`, virtual columns `left`..`right` (MAXCOL after `$`). */
  #block(): { top: number; bot: number; left: number; right: number } {
    const a = this.#anchor;
    const c = this.#cur;
    const start = (p: Pos) => this.#vcol(p.line, p.col);
    const end = (p: Pos) => {
      const s = this.#line(p.line);
      return p.col < s.length ? this.#vcol(p.line, p.col + charLen(s, p.col)) - 1 : start(p);
    };
    return {
      top: Math.min(a.line, c.line),
      bot: Math.max(a.line, c.line),
      left: Math.min(start(a), start(c)),
      right: this.#want === MAXCOL ? MAXCOL : Math.max(end(a), end(c)),
    };
  }

  /** Character columns of line `i` inside virtual columns `left`..`right`: [from, to). */
  #blockCols(i: number, left: number, right: number): { from: number; to: number } {
    const from = this.#colFor(i, left, true);
    const to = right === MAXCOL ? this.#line(i).length : this.#colFor(i, right + 1, true);
    return { from, to: Math.max(from, to) };
  }

  /** Cells `s` takes from column 0. */
  #width(s: string): number {
    let v = 0;
    for (let c = 0; c < s.length; ) {
      const len = charLen(s, c);
      v += charCells(s.slice(c, c + len), v, this.#opts.tabstop, false);
      c += len;
    }
    return v;
  }

  /** Pads line `i` with spaces up to virtual column `v`. */
  #padTo(i: number, v: number): void {
    const width = this.#vcol(i, this.#line(i).length);
    if (width < v) this.#setLine(i, this.#line(i) + " ".repeat(v - width));
  }

  #cutBlock(b: { top: number; bot: number; left: number; right: number }): void {
    for (let i = b.top; i <= b.bot; i++) {
      const { from, to } = this.#blockCols(i, b.left, b.right);
      const s = this.#line(i);
      if (to > from) this.#setLine(i, s.slice(0, from) + s.slice(to));
    }
  }

  /** An operator on a block selection. */
  #blockOp(c: string, reg: string): void {
    const b = this.#block();
    const cols = (i: number) => this.#blockCols(i, b.left, b.right);
    const pieces = (): string => {
      const out: string[] = [];
      for (let i = b.top; i <= b.bot; i++) {
        const { from, to } = cols(i);
        out.push(this.#line(i).slice(from, to));
      }
      return out.join("\n");
    };
    this.#leaveVisual();
    const topLeft = { line: b.top, col: cols(b.top).from };
    switch (c) {
      case "y":
        this.#setReg(reg, pieces(), false, true, true);
        this.#cur = topLeft;
        break;
      case "d":
      case "x":
      case "<Del>":
        this.#begin();
        this.#setReg(reg, pieces(), false, false, true);
        this.#cutBlock(b);
        this.#end();
        this.#cur = topLeft;
        break;
      case "c":
      case "s":
        this.#begin();
        this.#setReg(reg, pieces(), false, false, true);
        this.#cutBlock(b);
        this.#cur = topLeft;
        this.#startInsert("c", 1, false);
        this.#ins!.block = { top: b.top, bot: b.bot, left: b.left, append: false };
        return;
      case "I":
        this.#cur = topLeft;
        this.#startInsert("I", 1, false);
        this.#ins!.block = { top: b.top, bot: b.bot, left: b.left, append: false };
        return;
      case "A": {
        this.#begin();
        if (b.right !== MAXCOL) this.#padTo(b.top, b.right + 1);
        this.#cur = { line: b.top, col: b.right === MAXCOL ? this.#line(b.top).length : cols(b.top).to };
        this.#startInsert("A", 1, false);
        this.#ins!.block = { top: b.top, bot: b.bot, left: b.right === MAXCOL ? MAXCOL : b.right + 1, append: true };
        return;
      }
      default: {
        const f = c === "u" ? (s: string) => s.toLowerCase() : c === "U" ? (s: string) => s.toUpperCase() : swapCase;
        this.#begin();
        for (let i = b.top; i <= b.bot; i++) {
          const { from, to } = cols(i);
          const s = this.#line(i);
          const next = s.slice(0, from) + f(s.slice(from, to)) + s.slice(to);
          if (next !== s) this.#setLine(i, next);
        }
        this.#end();
        this.#cur = topLeft;
      }
    }
    this.#clamp();
    this.#setWant();
  }

  /** `r` on a block: every character in it becomes `ch`. */
  #blockReplace(ch: string): void {
    const b = this.#block();
    this.#leaveVisual();
    if (ch === "\n") return this.#bell();
    this.#begin();
    for (let i = b.top; i <= b.bot; i++) {
      const { from, to } = this.#blockCols(i, b.left, b.right);
      const s = this.#line(i);
      if (to > from) this.#setLine(i, s.slice(0, from) + [...s.slice(from, to)].map(() => ch).join("") + s.slice(to));
    }
    this.#end();
    this.#cur = { line: b.top, col: this.#blockCols(b.top, b.left, b.right).from };
    this.#clamp();
    this.#setWant();
  }

  /** `O` in a block: the cursor goes to the other corner on its own line. */
  #blockCorner(): void {
    const av = this.#vcol(this.#anchor.line, this.#anchor.col);
    const cv = this.#vcol(this.#cur.line, this.#cur.col);
    this.#anchor = { line: this.#anchor.line, col: this.#colFor(this.#anchor.line, cv, false) };
    this.#cur = { line: this.#cur.line, col: this.#colFor(this.#cur.line, av, false) };
    this.#setWant();
  }

  /** Puts a block register: line k of the block into line cursor+k at the cursor's column, padding short lines. */
  #putBlock(r: Register, after: boolean, count: number): void {
    const pieces = r.text.split("\n");
    const width = Math.max(...pieces.map((p) => this.#width(p)));
    const line = this.#line();
    const col = after && line !== "" ? this.#cur.col + charLen(line, this.#cur.col) : this.#cur.col;
    const v = this.#vcol(this.#cur.line, col);
    this.#begin();
    pieces.forEach((p, k) => {
      const i = this.#cur.line + k;
      if (i > this.#last) this.#splice(this.#lines.length, 0, "");
      this.#padTo(i, v);
      const at = this.#colFor(i, v, true);
      const s = this.#line(i);
      const padded = (p + " ".repeat(width - this.#width(p))).repeat(count);
      // No padding where the piece ends the line.
      this.#setLine(i, s.slice(0, at) + (at < s.length ? padded : padded.replace(/ +$/, "")) + s.slice(at));
    });
    this.#end();
    this.#cur = { line: this.#cur.line, col };
    this.#clamp();
    this.#setWant();
  }

  // ---------------------------------------------------------------- command line

  #enterCmdline(type: ":" | "/" | "?", initial = ""): void {
    this.#mode = "cmdline";
    this.#cmdType = type;
    this.#cmdText = initial;
    this.#cmdCur = initial.length;
    const hist = this.#history[type === ":" ? ":" : "/"];
    this.#histIdx = hist.length;
    this.#histPrefix = "";
    this.#cmdSaved = { cur: { ...this.#cur }, top: this.#top, left: this.#left, want: this.#want };
    this.#incMatch = null;
    this.#msg = null;
  }

  #cmdKey(k: Key): void {
    if (typeof k !== "string") {
      this.#cmdInsert(k.paste.split("\n")[0]!);
      return;
    }
    const t = this.#cmdText;
    const c = this.#cmdCur;
    switch (k) {
      case "<Esc>":
      case "<C-c>":
        return this.#cmdCancel();
      case "<CR>":
      case "<NL>":
      case "<C-m>":
      case "<C-j>":
        return this.#cmdRun();
      case "<BS>":
      case "<C-h>":
        if (t === "") return this.#cmdCancel();
        if (c === 0) return;
        this.#cmdText = t.slice(0, prevCol(t, c)) + t.slice(c);
        this.#cmdCur = prevCol(t, c);
        break;
      case "<Del>":
        if (t === "") return this.#cmdCancel();
        if (c >= t.length) {
          if (c > 0) {
            this.#cmdText = t.slice(0, prevCol(t, c));
            this.#cmdCur = this.#cmdText.length;
          }
        } else this.#cmdText = t.slice(0, c) + t.slice(c + charLen(t, c));
        break;
      case "<Left>":
        this.#cmdCur = prevCol(t, c);
        return;
      case "<Right>":
        this.#cmdCur = Math.min(t.length, c + charLen(t, c));
        return;
      case "<Home>":
      case "<C-b>":
        this.#cmdCur = 0;
        return;
      case "<End>":
      case "<C-e>":
        this.#cmdCur = t.length;
        return;
      case "<Up>":
      case "<Down>":
        return this.#cmdHistory(k === "<Up>" ? -1 : 1);
      case "<C-u>":
        this.#cmdText = t.slice(c);
        this.#cmdCur = 0;
        break;
      case "<C-w>": {
        let s = c;
        while (s > 0 && t[s - 1] === " ") s--;
        const cls = charClass(t[s - 1], false);
        while (s > 0 && charClass(t[s - 1], false) === cls && t[s - 1] !== " ") s--;
        this.#cmdText = t.slice(0, s) + t.slice(c);
        this.#cmdCur = s;
        break;
      }
      case "<Tab>":
        return;
      default:
        if (!isChar(k)) return;
        this.#cmdInsert(k);
        return;
    }
    this.#incsearch();
  }

  #cmdInsert(s: string): void {
    this.#cmdText = this.#cmdText.slice(0, this.#cmdCur) + s + this.#cmdText.slice(this.#cmdCur);
    this.#cmdCur += s.length;
    this.#incsearch();
  }

  #cmdHistory(dir: 1 | -1): void {
    const hist = this.#history[this.#cmdType === ":" ? ":" : "/"];
    if (this.#histIdx === hist.length) this.#histPrefix = this.#cmdText;
    let i = this.#histIdx;
    for (;;) {
      i += dir;
      if (i < 0) return this.#bell();
      if (i >= hist.length) {
        i = hist.length;
        break;
      }
      if (hist[i]!.startsWith(this.#histPrefix)) break;
    }
    this.#histIdx = i;
    this.#cmdText = i === hist.length ? this.#histPrefix : hist[i]!;
    this.#cmdCur = this.#cmdText.length;
    this.#incsearch();
  }

  /** 'incsearch': while a search pattern is typed, the first match is shown and highlighted. */
  #incsearch(): void {
    if (this.#cmdType === ":" || !this.#opts.incsearch || !this.#cmdSaved) return;
    const saved = this.#cmdSaved;
    this.#cur = { ...saved.cur };
    this.#top = saved.top;
    this.#left = saved.left;
    this.#incMatch = null;
    const pat = this.#searchPattern(this.#cmdText);
    if (pat === "") return;
    let re: RegExp;
    try {
      re = this.#compile(pat);
    } catch {
      return;
    }
    const dir = this.#cmdType === "/" ? 1 : -1;
    const r = searchLines(this.#lines, re, saved.cur.line, saved.cur.col, dir);
    if (!r || (r.wrapped && !this.#opts.wrapscan)) return;
    this.#incMatch = r.match;
    this.#cur = { line: r.match.line, col: r.match.col };
  }

  #cmdCancel(): void {
    if (this.#cmdSaved) {
      this.#cur = this.#cmdSaved.cur;
      this.#top = this.#cmdSaved.top;
      this.#left = this.#cmdSaved.left;
      this.#want = this.#cmdSaved.want;
    }
    this.#cmdSaved = null;
    this.#cmdOp = null;
    this.#incMatch = null;
    this.#mode = "normal";
    this.#msg = null;
  }

  #pushHistory(type: ":" | "/", text: string): void {
    if (text === "") return;
    const hist = this.#history[type];
    const at = hist.indexOf(text);
    if (at >= 0) hist.splice(at, 1);
    hist.push(text);
    if (hist.length > 200) hist.shift();
  }

  #cmdRun(): void {
    const type = this.#cmdType;
    const text = this.#cmdText;
    const saved = this.#cmdSaved;
    this.#cmdSaved = null;
    this.#incMatch = null;
    this.#mode = "normal";
    if (saved) {
      this.#cur = saved.cur;
      this.#top = saved.top;
      this.#left = saved.left;
      this.#want = saved.want;
    }
    if (type === ":") {
      this.#pushHistory(":", text);
      this.#msg = text === "" ? null : { text: `:${text}`, attr: null };
      this.#ex(text);
      return;
    }
    this.#pushHistory("/", text);
    let pat = this.#searchPattern(text);
    const op = this.#cmdOp;
    this.#cmdOp = null;
    if (pat === "") {
      if (this.#lastPattern === null) return this.#error("E35: No previous regular expression");
      pat = this.#lastPattern;
    }
    this.#lastPattern = pat;
    this.#lastDir = type === "/" ? 1 : -1;
    this.#nohl = false;
    const p = this.#search(pat, this.#lastDir, 1, this.#cur);
    if (!p) return;
    if (op) {
      const [s, e] = cmp(this.#cur, p) <= 0 ? [{ ...this.#cur }, p] : [p, { ...this.#cur }];
      const r = this.#operatorRangeFrom({ s, e, linewise: false, inclusive: false });
      this.#operate(op.op, r, op.reg);
      if (op.op !== "y") this.#recordChange([...op.keys, ...text.split(""), "<CR>"], op.count, op.op === "c");
      return;
    }
    this.#pushJump(this.#cur);
    this.#cur = p;
    this.#clamp();
    this.#setWant();
  }

  #operatorRangeFrom(r: Range): Range {
    if (!r.inclusive && r.e.col === 0 && r.e.line > r.s.line) {
      if (r.s.col <= /^[ \t]*/.exec(this.#line(r.s.line))![0].length) return { s: { line: r.s.line, col: 0 }, e: { line: r.e.line - 1, col: 0 }, linewise: true, inclusive: true };
      return { ...r, e: { line: r.e.line - 1, col: this.#line(r.e.line - 1).length } };
    }
    return r;
  }

  /** The pattern of a typed search, without a trailing unescaped delimiter (`/foo/`). */
  #searchPattern(text: string): string {
    const d = this.#cmdType;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "\\") i++;
      else if (text[i] === d) return text.slice(0, i);
    }
    return text;
  }

  #compile(pat: string): RegExp {
    const ic = this.#opts.ignorecase && !(this.#opts.smartcase && /[A-Z]/.test(pat.replace(/\\./g, "")));
    return compilePattern(pat, ic);
  }

  /** Searches `count` times from `from`; sets the message vim gives (the pattern, a wrap warning, or an error). */
  #search(pat: string, dir: 1 | -1, count: number, from: Pos): Pos | null {
    let re: RegExp;
    try {
      re = this.#compile(pat);
    } catch (e) {
      this.#error(e instanceof PatternError ? e.message : `E486: Pattern not found: ${pat}`);
      return null;
    }
    let p = from;
    let wrapped = false;
    for (let i = 0; i < count; i++) {
      const r = searchLines(this.#lines, re, p.line, p.col, dir);
      if (!r) {
        this.#error(`E486: Pattern not found: ${pat}`);
        return null;
      }
      if (r.wrapped && !this.#opts.wrapscan) {
        this.#error(dir === 1 ? `E385: Search hit BOTTOM without match for: ${pat}` : `E384: Search hit TOP without match for: ${pat}`);
        return null;
      }
      wrapped ||= r.wrapped;
      p = { line: r.match.line, col: r.match.col };
    }
    this.#msg = wrapped
      ? { text: dir === 1 ? "search hit BOTTOM, continuing at TOP" : "search hit TOP, continuing at BOTTOM", attr: HL.WarningMsg }
      : { text: `${dir === 1 ? "/" : "?"}${pat}`, attr: null };
    return p;
  }

  // ---------------------------------------------------------------- ex commands

  #error(text: string): void {
    this.#errors++;
    this.#setMsg({ text, attr: HL.ErrorMsg });
  }

  /** Shows a message; one too long for the command line scrolls up and asks to press ENTER, as vim does. */
  #setMsg(m: Msg): void {
    if ([...m.text].length >= this.#cols) {
      this.#hitEnter = { lines: [m], echo: this.#msg?.text ?? "" };
      this.#mode = "hitenter";
      this.#msg = null;
      return;
    }
    this.#msg = m;
  }

  #hitEnterKey(k: Key): void {
    this.#hitEnter = null;
    this.#mode = "normal";
    this.#msg = null;
    if (k === "<CR>" || k === " " || k === "<NL>" || k === "<Esc>" || k === "<C-c>") return;
    this.#handle(k);
  }

  /** `:w` and friends: true when written (or nothing to write). Asynchronous; `then` runs after the write. */
  #write(force: boolean, then?: () => void): void {
    if (this.#opts.readonly && !force) return this.#error("E45: 'readonly' option is set (add ! to override)");
    if (this.#diskChanged && !force) {
      this.#confirmWrite = () => {
        this.#diskChanged = false;
        this.#write(force, then);
      };
      this.#hitEnter = {
        lines: [{ text: "WARNING: The file has been changed since reading it!!!", attr: HL.WarningMsg }],
        echo: this.#msg?.text ?? "",
        prompt: "Do you really want to write to it (y/n)?",
      };
      this.#mode = "hitenter";
      this.#msg = null;
      return;
    }
    const text = this.text();
    const wasNew = this.#isNew;
    const seq = this.#curSeq();
    const name = this.#name;
    this.#busy = true;
    this.host.save(text).then(
      (err) => this.#written(err, text, wasNew, seq, name, then),
      (e: unknown) => this.#written(e instanceof Error ? e.message : String(e), text, wasNew, seq, name, then),
    );
  }

  #written(err: string | null, text: string, wasNew: boolean, seq: number, name: string, then?: () => void): void {
    this.#busy = false;
    if (err !== null) this.#error(`"${name}" E212: Can't open file for writing: ${err}`);
    else {
      this.#savedText = text;
      this.#savedSeq = seq;
      this.#isNew = false;
      this.#diskChanged = false;
      const lines = this.#lineCount();
      this.#msg = { text: this.#truncate(`"${name}" ${wasNew ? "[New] " : ""}${lines}L, ${utf8Length(text)}B written`), attr: null };
      then?.();
    }
    this.#drain();
  }

  /** Feeds the keys typed while a write or read was pending. */
  #drain(): void {
    const queued = this.#queue;
    this.#queue = [];
    this.#feed(queued);
  }

  /**
   * `:w FILE`: writes the buffer to another file. An existing one needs `!` (E13). An unnamed buffer takes the name;
   * a named one keeps its own.
   */
  #writeAs(name: string, force: boolean, then?: () => void): void {
    const text = this.text();
    const lines = this.#lineCount();
    const adopt = this.#name === "";
    const seq = this.#curSeq();
    this.#busy = true;
    void (async (): Promise<{ existed: boolean; error: string | null } | null> => {
      const existed = (await this.host.read(name)) !== null;
      if (existed && !force) return null;
      return { existed, error: await this.host.saveAs(name, text, adopt) };
    })().then((r) => {
      this.#busy = false;
      if (r === null) this.#error("E13: File exists (add ! to override)");
      else if (r.error !== null) this.#error(`"${name}" E212: Can't open file for writing: ${r.error}`);
      else {
        if (adopt) {
          this.#name = name;
          this.#savedText = text;
          this.#savedSeq = seq;
          this.#isNew = false;
        }
        this.#msg = { text: this.#truncate(`"${name}" ${r.existed ? "" : "[New] "}${lines}L, ${utf8Length(text)}B written`), attr: null };
        then?.();
      }
      this.#drain();
    });
  }

  /** `:r FILE`: the file's lines below line `after` (-1: above the first), the cursor on the first of them. */
  #readInto(name: string, after: number): void {
    this.#busy = true;
    void this.host.read(name).then((text) => {
      this.#busy = false;
      if (text === null) this.#error(`E484: Can't open file ${name}`);
      else {
        const lines = text === "" ? [] : (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
        if (lines.length > 0) {
          this.#begin();
          this.#splice(after + 1, 0, ...lines);
          this.#end();
          this.#cur = { line: after + 1, col: this.#firstNonBlank(after + 1) };
          this.#setWant();
        }
        this.#msg = { text: this.#truncate(`"${name}" ${lines.length}L, ${utf8Length(text)}B`), attr: null };
      }
      this.#drain();
    });
  }

  /** shortmess `t`: a file message too long for the command line loses its start, marked with `<`. */
  #truncate(text: string): string {
    const sc = this.#cols - (this.#opts.ruler ? 18 : 0) - (this.#opts.showcmd ? (this.#opts.ruler ? 10 : 11) : 0);
    const room = Math.max(1, sc - 1);
    const chars = [...text];
    return chars.length > room ? `<${chars.slice(chars.length - room + 1).join("")}` : text;
  }

  #quit(): void {
    this.#done = true;
    this.host.exit();
  }

  #ex(input: string): void {
    let s = input.replace(/^[\s:]+/, "");
    if (s.startsWith('"')) return;
    // Range.
    const addrs: number[] = [];
    let cur = this.#cur.line;
    if (s.startsWith("%")) {
      addrs.push(0, this.#last);
      s = s.slice(1);
    } else {
      for (;;) {
        const a = this.#parseAddress(s, cur);
        if (a === null) return;
        if (a === undefined) {
          if (s.startsWith(",") || s.startsWith(";")) addrs.push(cur);
          else break;
        } else {
          addrs.push(a.line);
          s = a.rest;
        }
        if (s.startsWith(",") || s.startsWith(";")) {
          if (s[0] === ";") cur = addrs.at(-1)!;
          s = s.slice(1);
          if (this.#parseAddress(s, cur) === undefined) {
            addrs.push(cur);
            break;
          }
          continue;
        }
        break;
      }
    }
    s = s.replace(/^\s+/, "");
    const nameMatch = /^([a-zA-Z]+|&&?|[<>!=#@~])(!?)/.exec(s);
    if (!nameMatch) {
      if (s !== "") return this.#error(`E492: Not an editor command: ${input.replace(/^[\s:]+/, "")}`);
      if (addrs.length === 0) return;
      const target = addrs.at(-1)!;
      if (target < 0) return this.#error("E16: Invalid range");
      this.#pushJump(this.#cur);
      this.#cur = { line: Math.min(this.#last, target), col: 0 };
      this.#cur.col = this.#firstNonBlank(this.#cur.line);
      this.#setWant();
      return;
    }
    let rawName = nameMatch[1]!;
    let bang = nameMatch[2] === "!";
    let rest = s.slice(nameMatch[0].length);
    // `:s/a/b/`, `:sno`: the letters after `s` belong to the command only when they spell one.
    if (/^s[^a-z]/.test(rawName + (rest[0] ?? " ").replace(/[a-zA-Z]/, "a")) === false && rawName.startsWith("s") && !this.#resolve(rawName)) {
      rest = rawName.slice(1) + (bang ? "!" : "") + rest;
      rawName = "s";
      bang = false;
    }
    const name = rawName === "&" || rawName === "&&" ? "&" : this.#resolve(rawName);
    if (!name) return this.#error(`E492: Not an editor command: ${input.replace(/^[\s:]+/, "")}`);
    const arg = rest.trim();
    // `:0r FILE` reads above the first line.
    for (const a of addrs) if (a < (name === "read" ? -1 : 0) || a > this.#last) return this.#error("E16: Invalid range");
    let [l1, l2] = addrs.length === 0 ? [this.#cur.line, this.#cur.line] : addrs.length === 1 ? [addrs[0]!, addrs[0]!] : [addrs.at(-2)!, addrs.at(-1)!];
    if (l1 > l2) [l1, l2] = [l2, l1];
    // The buffer's own file typed another way (`/root/x` for `x`) is not another file.
    const otherFile = arg !== "" && (this.#name === "" || this.host.resolve(arg) !== this.host.resolve(this.#name));
    switch (name) {
      case "write":
      case "update":
        if (otherFile) return this.#writeAs(arg, bang);
        if (this.#name === "") return this.#error("E32: No file name");
        if (name === "update" && !this.dirty()) return;
        return this.#write(bang);
      case "wall":
        if (this.dirty() && this.#name !== "") this.#write(bang);
        return;
      case "wq":
      case "wqall":
        if (otherFile) return this.#writeAs(arg, bang, () => this.#quit());
        if (this.#name === "") return this.#error("E32: No file name");
        return this.#write(bang, () => this.#quit());
      case "xit":
      case "exit":
      case "xall":
        if (!this.dirty()) return this.#quit();
        if (otherFile) return this.#writeAs(arg, bang, () => this.#quit());
        if (this.#name === "") return this.#error("E32: No file name");
        return this.#write(bang, () => this.#quit());
      case "quit":
      case "qall":
      case "quitall":
        if (!bang && this.dirty()) {
          return this.#error(name === "quit" ? "E37: No write since last change (add ! to override)" : `E162: No write since last change for buffer "${this.#name}"`);
        }
        return this.#quit();
      case "read": {
        const file = arg || this.#name;
        if (file === "") return this.#error("E32: No file name");
        return this.#readInto(file, addrs.length === 0 ? this.#cur.line : l2);
      }
      case "edit":
        if (otherFile) return this.#error(`E492: Not an editor command: ${input.replace(/^[\s:]+/, "")}`);
        if (!bang && this.dirty()) return this.#error("E37: No write since last change (add ! to override)");
        return this.#reload();
      case "substitute":
        return this.#substitute(l1, l2, rest, false);
      case "&":
        return this.#substitute(l1, l2, rawName === "&&" ? "&" + rest : rest, true);
      case "set":
        return this.#set(arg);
      case "nohlsearch":
        this.#nohl = true;
        return;
      case "delete":
      case "yank": {
        const reg = /^[a-zA-Z"_]/.test(arg) ? arg[0]! : '"';
        const r: Range = { s: { line: l1, col: 0 }, e: { line: l2, col: 0 }, linewise: true, inclusive: true };
        if (name === "yank") {
          this.#setReg(reg, this.#textOf(r), true, true);
          const n = l2 - l1 + 1;
          if (n > 2) this.#msg = { text: `${n} lines yanked`, attr: null };
          return;
        }
        this.#cur = { line: l1, col: 0 };
        this.#operate("d", r, reg);
        return;
      }
      case "undo":
        return this.#undoRedo(1, true);
      case "redo":
        return this.#undoRedo(1, false);
      case "help":
        return this.#error(`E149: Sorry, no help for ${arg || "help.txt"}`);
      case "syntax":
        if (arg === "on" || arg === "enable") this.#syntaxOn = true;
        else if (arg === "off" || arg === "clear") this.#syntaxOn = false;
        return;
      case "join": {
        const to = addrs.length >= 2 ? l2 : l1 + 1;
        if (to > this.#last) return this.#bell();
        this.#join(l1, to - l1 + 1, !bang);
        return;
      }
      case "global":
      case "vglobal":
        return this.#global(addrs.length === 0 ? 0 : l1, addrs.length === 0 ? this.#last : l2, rest, name === "vglobal" || bang, input);
      case "move":
      case "copy":
      case "t": {
        const a = this.#parseAddress(arg, this.#cur.line);
        if (a === null) return;
        if (a === undefined || a.rest.trim() !== "") return this.#error("E14: Invalid address");
        if (a.line < -1 || a.line > this.#last) return this.#error("E16: Invalid range");
        if (name === "move" && a.line >= l1 && a.line < l2) return this.#error("E134: Cannot move a range of lines into itself");
        return this.#grouped(() => (name === "move" ? this.#moveLines(l1, l2, a.line) : this.#copyLines(l1, l2, a.line)));
      }
      case "sort":
        if (!/^[nu\s]*$/.test(arg)) return this.#error(`E474: Invalid argument: ${arg}`);
        return this.#grouped(() => this.#sort(addrs.length === 0 ? 0 : l1, addrs.length === 0 ? this.#last : l2, arg.includes("n"), arg.includes("u"), bang));
      case "normal": {
        const keys = parseKeys(rest.replace(/^\s+/, ""));
        if (keys.length === 0) return this.#error("E471: Argument required");
        return this.#grouped(() => {
          if (addrs.length === 0) return this.#normalRun(keys);
          for (let k = l1; k <= l2 && k <= this.#last; k++) {
            this.#cur = { line: k, col: 0 };
            this.#normalRun(keys);
          }
        });
      }
      case "print": {
        const out: string[] = [];
        for (let k = l1; k <= l2; k++) out.push(this.#line(k));
        this.#cur = { line: l2, col: this.#firstNonBlank(l2) };
        if (this.#printing) this.#printing.push(...out);
        else this.#show(out, input);
        return;
      }
    }
  }

  #resolve(name: string): string | undefined {
    const exact = EX_COMMANDS.find(([full]) => full === name);
    if (exact) return exact[0];
    return EX_COMMANDS.find(([full, min]) => name.length >= min && full.startsWith(name))?.[0];
  }

  /** One address of a range, with `+N`/`-N` offsets; undefined when there is none, null after an error. */
  #parseAddress(s: string, cur: number): { line: number; rest: string } | undefined | null {
    const m = /^(\d+|\.|\$|'[a-z<>]|\/(?:[^/\\]|\\.)*\/?|\?(?:[^?\\]|\\.)*\??)?((?:\s*[+-]\d*)*)/.exec(s)!;
    if (!m[1] && !m[2]) return undefined;
    let line = cur;
    const base = m[1];
    if (base === undefined || base === ".") line = cur;
    else if (base === "$") line = this.#last;
    else if (base.startsWith("'")) {
      const mark = this.#mark(base[1]!);
      if (!mark) {
        this.#error("E20: Mark not set");
        return null;
      }
      line = mark.line;
    } else if (base.startsWith("/") || base.startsWith("?")) {
      const fwd = base[0] === "/";
      let pat = base.slice(1);
      if (pat.endsWith(base[0]!) && !pat.endsWith(`\\${base[0]}`)) pat = pat.slice(0, -1);
      if (pat === "") pat = this.#lastPattern ?? "";
      const p = this.#search(pat, fwd ? 1 : -1, 1, fwd ? { line: cur, col: MAXCOL } : { line: cur, col: 0 });
      if (!p) return null;
      this.#lastPattern = pat;
      line = p.line;
    } else line = Number(base) - 1;
    for (const off of m[2]!.matchAll(/([+-])(\d*)/g)) line += (off[1] === "+" ? 1 : -1) * (off[2] === "" ? 1 : Number(off[2]));
    return { line, rest: s.slice(m[0].length) };
  }

  #reload(): void {
    const { lines, empty } = Vim.#split(this.#savedText);
    this.#lines = lines;
    this.#empty = empty;
    this.#undo = [];
    this.#undoPos = 0;
    this.#savedSeq = 0;
    this.#before = null;
    this.#changed = false;
    this.#clamp();
    this.#msg = { text: this.#truncate(this.#fileMessage(this.#savedText, this.#isNew)), attr: null };
  }

  #substitute(l1: number, l2: number, rest: string, repeatOnly: boolean): void {
    let pat: string;
    let rep: string;
    let tail: string;
    const d = rest[0];
    if (!repeatOnly && d !== undefined && !/[\sA-Za-z0-9\\"|]/.test(d)) {
      const parts: string[] = [];
      let i = 1;
      let part = "";
      while (i < rest.length && parts.length < 2) {
        const c = rest[i]!;
        if (c === "\\" && i + 1 < rest.length) {
          part += rest[i + 1] === d ? d : c + rest[i + 1];
          i += 2;
          continue;
        }
        if (c === d) {
          parts.push(part);
          part = "";
          i++;
          continue;
        }
        part += c;
        i++;
      }
      // `:s/pat` deletes the match; `:s/pat/rep` needs no closing delimiter.
      if (parts.length === 0) {
        parts.push(part);
        part = "";
      }
      pat = parts[0]!;
      rep = parts.length === 1 ? part : parts[1]!;
      tail = parts.length === 2 ? rest.slice(i) : "";
      if (pat === "") {
        if (this.#lastPattern === null) return this.#error("E35: No previous regular expression");
        pat = this.#lastPattern;
      }
      rep = rep.replace(/(^|[^\\])~/g, (_, pre: string) => pre + (this.#lastSub?.rep ?? ""));
    } else {
      if (!this.#lastSub) return this.#error("E35: No previous regular expression");
      pat = this.#lastSub.pattern;
      rep = this.#lastSub.rep;
      tail = rest;
    }
    // Flags, then an optional count: `:s/a/b/gc 3`.
    let flags = /^\s*(&?[cegiInp#lr]*)/.exec(tail)![1]!;
    let after = tail.slice(tail.indexOf(flags) + flags.length).trim();
    if (flags.startsWith("&")) flags = (this.#lastSub?.flags ?? "") + flags.slice(1);
    if (/^\d+/.test(after)) {
      const count = Number(/^\d+/.exec(after)![0]);
      after = after.replace(/^\d+\s*/, "");
      if (count === 0) return this.#error("E939: Positive count required");
      l1 = l2;
      l2 = Math.min(this.#last, l2 + count - 1);
    }
    if (after !== "") return this.#error(`E488: Trailing characters: ${after}`);
    let re: RegExp;
    try {
      const ic = flags.includes("i") ? true : flags.includes("I") ? false : this.#opts.ignorecase && !(this.#opts.smartcase && /[A-Z]/.test(pat));
      re = compilePattern(pat, ic);
    } catch (e) {
      return this.#error(e instanceof PatternError ? e.message : `E486: Pattern not found: ${pat}`);
    }
    this.#lastPattern = pat;
    this.#lastSub = { pattern: pat, rep, flags };
    this.#nohl = false;
    const print = flags.includes("l") ? "l" : flags.includes("#") ? "#" : flags.includes("p") ? "p" : null;
    this.#sub = {
      re,
      rep,
      pat,
      global: flags.includes("g"),
      count: flags.includes("n"),
      confirm: flags.includes("c") && !flags.includes("n"),
      all: false,
      noError: flags.includes("e"),
      print,
      line: l1,
      col: 0,
      end: l2,
      skipEmptyAt: -1,
      found: 0,
      subs: 0,
      lines: 0,
      hitLine: -1,
      lastLine: -1,
      start: { ...this.#cur },
      match: null,
    };
    this.#begin();
    this.#subRun();
  }

  /** Works through the matches of the running `:s`; stops at one that waits for its y/n/a/q/l answer. */
  #subRun(): void {
    const job = this.#sub!;
    while (job.line <= job.end && job.line <= this.#last) {
      const text = this.#line(job.line);
      const m = matchesIn(job.re, text).find((x) => x.col >= job.col && !(x.len === 0 && x.col === job.skipEmptyAt));
      if (!m) {
        job.line++;
        job.col = 0;
        job.skipEmptyAt = -1;
        continue;
      }
      job.found++;
      if (job.count) {
        if (job.hitLine !== job.line) job.lines++;
        job.hitLine = job.line;
        job.subs++;
        this.#subSkip(m);
        continue;
      }
      if (job.confirm && !job.all) {
        job.match = m;
        this.#mode = "confirm";
        this.#cur = { line: job.line, col: m.col };
        this.#incMatch = { line: job.line, col: m.col, len: m.len };
        this.#msg = { text: `replace with ${job.rep} (y/n/a/q/l/^E/^Y)?`, attr: HL.MoreMsg };
        return;
      }
      this.#subApply(m);
    }
    this.#subFinish();
  }

  #subApply(m: { col: number; len: number; m: RegExpExecArray }): void {
    const job = this.#sub!;
    const text = this.#line(job.line);
    const r = expandReplacement(job.rep, m.m);
    const parts = (text.slice(0, m.col) + r + text.slice(m.col + m.len)).split("\n");
    this.#splice(job.line, 1, ...parts);
    if (job.hitLine !== job.line) job.lines++;
    job.subs++;
    const breaks = parts.length - 1;
    const endCol = breaks > 0 ? r.split("\n").at(-1)!.length : m.col + r.length;
    job.end += breaks;
    job.line += breaks;
    job.hitLine = job.line;
    job.lastLine = job.line;
    if (!job.global) {
      job.line++;
      job.col = 0;
      job.skipEmptyAt = -1;
    } else {
      job.col = endCol + (m.len === 0 ? 1 : 0);
      job.skipEmptyAt = m.len === 0 ? -1 : endCol;
    }
  }

  #subSkip(m: { col: number; len: number }): void {
    const job = this.#sub!;
    if (!job.global) {
      job.line++;
      job.col = 0;
      job.skipEmptyAt = -1;
    } else {
      job.col = m.col + Math.max(1, m.len);
      job.skipEmptyAt = m.len === 0 ? -1 : job.col;
    }
  }

  /** An answer to `replace with ... (y/n/a/q/l/^E/^Y)?`. */
  #confirmKey(k: Key): void {
    const job = this.#sub!;
    const m = job.match!;
    switch (k) {
      case "y":
      case "l":
      case "a":
        this.#subApply(m);
        if (k === "a") job.all = true;
        if (k === "l") return this.#subFinish();
        break;
      case "n":
        this.#subSkip(m);
        break;
      case "q":
      case "<Esc>":
      case "<C-c>":
        return this.#subFinish();
      case "<C-e>":
      case "<C-y>":
        this.#top = Math.max(0, Math.min(this.#last, this.#top + (k === "<C-e>" ? 1 : -1)));
        return;
      default:
        return;
    }
    job.match = null;
    this.#subRun();
  }

  #subFinish(): void {
    const job = this.#sub!;
    this.#sub = null;
    this.#mode = "normal";
    this.#incMatch = null;
    this.#msg = null;
    this.#end();
    if (job.found === 0) {
      this.#cur = job.start;
      if (!job.noError) this.#error(`E486: Pattern not found: ${job.pat}`);
      return;
    }
    if (job.count) {
      this.#cur = job.start;
      this.#msg = { text: `${job.subs} ${job.subs === 1 ? "match" : "matches"} on ${plural(job.lines, "line")}`, attr: null };
      return;
    }
    if (job.subs === 0) {
      this.#cur = job.start;
      this.#clamp();
      return;
    }
    this.#cur = { line: job.lastLine, col: this.#firstNonBlank(job.lastLine) };
    this.#setWant();
    if (job.subs > 2) this.#msg = { text: `${plural(job.subs, "substitution")} on ${plural(job.lines, "line")}`, attr: null };
    if (job.print) {
      const s = this.#line(job.lastLine);
      const shown = job.print === "l" ? `${s.replace(/\t/g, "^I")}$` : s;
      this.#setMsg({ text: job.print === "#" ? `${String(job.lastLine + 1).padStart(3)} ${shown}` : shown, attr: null });
    }
  }

  /** `:g/pat/cmd` (`:v`, `:g!`: lines that do not match): runs the Ex command `cmd` on each such line, as one undo step. */
  #global(l1: number, l2: number, rest: string, invert: boolean, input: string): void {
    if (this.#printing) return this.#error("E147: Cannot do :global recursive");
    const d = rest[0];
    if (d === undefined || /[\sA-Za-z0-9\\"|]/.test(d)) return this.#error("E146: Regular expressions can't be delimited by letters");
    let i = 1;
    let pat = "";
    while (i < rest.length && rest[i] !== d) {
      if (rest[i] === "\\" && i + 1 < rest.length) pat += rest[i++];
      pat += rest[i++];
    }
    const cmd = rest.slice(i + 1).trim() || "p";
    if (pat === "") {
      if (this.#lastPattern === null) return this.#error("E35: No previous regular expression");
      pat = this.#lastPattern;
    }
    let re: RegExp;
    try {
      re = this.#compile(pat);
    } catch (e) {
      return this.#error(e instanceof PatternError ? e.message : String(e));
    }
    this.#lastPattern = pat;
    const targets: number[] = [];
    for (let k = l1; k <= l2; k++) {
      re.lastIndex = 0;
      if (re.test(this.#line(k)) !== invert) targets.push(k);
    }
    if (targets.length === 0) {
      this.#msg = { text: invert ? `Pattern found in every line: ${pat}` : `Pattern not found: ${pat}`, attr: null };
      return;
    }
    const printed: string[] = [];
    this.#printing = printed;
    // The undo step starts on the first matching line, so undoing it returns there.
    this.#cur = { line: targets[0]!, col: 0 };
    try {
      this.#grouped(() => {
        for (let t = 0; t < targets.length; t++) {
          const line = targets[t]!;
          if (line > this.#last) break;
          this.#cur = { line, col: 0 };
          const shift = this.#shiftAfter(cmd, line);
          const before = this.#lines.length;
          const errors = this.#errors;
          this.#ex(cmd);
          if (this.#errors !== errors) break;
          for (let u = t + 1; u < targets.length; u++) targets[u] = shift(targets[u]!, this.#lines.length - before);
        }
      });
    } finally {
      this.#printing = null;
    }
    this.#show(printed, input);
  }

  /**
   * Where `cmd` run on `line` moves a later line `t`: `:m` and `:t` move or copy to their address; anything else changes
   * lines at `line`, shifting the later ones by the change in the line count (`delta`).
   */
  #shiftAfter(cmd: string, line: number): (t: number, delta: number) => number {
    const m = /^(?:move|mov|mo|m|copy|cop|co|t)\s*(.*)$/.exec(cmd);
    const a = m ? this.#parseAddress(m[1]!, line) : undefined;
    if (!m || !a) return (t, delta) => t + delta;
    const dest = a.line;
    if (/^(?:t|co)/.test(cmd)) return (t) => (t > dest ? t + 1 : t);
    const destAfter = dest > line ? dest - 1 : dest;
    return (t) => {
      const u = t > line ? t - 1 : t;
      return u > destAfter ? u + 1 : u;
    };
  }

  /** Lines an Ex command prints: one on the command line, more above the press-ENTER prompt. */
  #show(lines: string[], input: string): void {
    if (lines.length === 1) this.#msg = { text: lines[0]!, attr: null };
    else if (lines.length > 1) {
      this.#hitEnter = { lines: lines.map((text) => ({ text, attr: null })), echo: `:${input.replace(/^[\s:]+/, "")}` };
      this.#mode = "hitenter";
    }
  }

  /** `:m`: lines `l1`..`l2` go below line `dest` (-1: to the top); the cursor ends on the last of them. */
  #moveLines(l1: number, l2: number, dest: number): void {
    const n = l2 - l1 + 1;
    if (dest >= l1 - 1 && dest <= l2) {
      this.#cur = { line: l2, col: this.#firstNonBlank(l2) };
      return;
    }
    const block = this.#lines.slice(l1, l2 + 1);
    this.#splice(l1, n);
    const at = dest > l2 ? dest - n + 1 : dest + 1;
    this.#splice(at, 0, ...block);
    this.#cur = { line: at + n - 1, col: this.#firstNonBlank(at + n - 1) };
    if (n > 2) this.#msg = { text: `${n} lines moved`, attr: null };
  }

  /** `:t`/`:co`: a copy of lines `l1`..`l2` below line `dest`; the cursor ends on the last copied line. */
  #copyLines(l1: number, l2: number, dest: number): void {
    const block = this.#lines.slice(l1, l2 + 1);
    this.#splice(dest + 1, 0, ...block);
    const last = dest + block.length;
    this.#cur = { line: last, col: this.#firstNonBlank(last) };
    if (block.length > 2) this.#msg = { text: `${block.length} more lines`, attr: null };
  }

  /** `:sort [n][u][!]`: byte order, or by each line's first number (lines without one first); `u` drops equal lines, `!` reverses. */
  #sort(l1: number, l2: number, numeric: boolean, unique: boolean, reverse: boolean): void {
    const lines = this.#lines.slice(l1, l2 + 1);
    const num = (s: string): number | null => {
      const m = /-?\d+/.exec(s);
      return m ? Number(m[0]) : null;
    };
    const compare = (a: string, b: string): number => {
      if (!numeric) return a < b ? -1 : a > b ? 1 : 0;
      const x = num(a);
      const y = num(b);
      if (x === null || y === null) return (x === null ? 0 : 1) - (y === null ? 0 : 1);
      return x - y;
    };
    const sorted = lines.map((s, i) => ({ s, i })).sort((a, b) => compare(a.s, b.s) || a.i - b.i).map((x) => x.s);
    if (reverse) sorted.reverse();
    const out = unique ? sorted.filter((s, k) => k === 0 || compare(s, sorted[k - 1]!) !== 0) : sorted;
    this.#cur = { line: l1, col: 0 };
    if (out.length === lines.length && out.every((s, k) => s === lines[k])) return;
    this.#splice(l1, lines.length, ...out);
    const fewer = lines.length - out.length;
    if (fewer > 2) this.#msg = { text: `${fewer} fewer lines`, attr: null };
  }

  /** `:normal`: runs `keys` in Normal mode; an unfinished command ends as with Esc. */
  #normalRun(keys: Key[]): void {
    this.#mode = "normal";
    this.#feed(keys);
    // `#feed` changes the mode; TypeScript still narrows it to "normal".
    const mode = this.#mode as Mode;
    if (mode === "insert" || mode === "replace") this.#leaveInsert(false);
    else if (mode === "visual" || mode === "vline" || mode === "vblock") this.#leaveVisual();
    else if (mode === "cmdline") this.#cmdCancel();
    this.#pending = [];
  }

  #set(arg: string): void {
    if (arg === "" || arg === "all") return;
    const shown: string[] = [];
    for (const tok of arg.split(/\s+/)) {
      const ft = /^(?:filetype|ft)(\?|=(.*))?$/.exec(tok);
      if (ft) {
        if (ft[2] === undefined) {
          shown.push(`  filetype=${this.#syntax}`);
          continue;
        }
        if (!SYNTAXES.has(ft[2] as Syntax)) return this.#error(`E474: Invalid argument: ${tok}`);
        this.#syntax = ft[2] as Syntax;
        continue;
      }
      const m = /^(no|inv)?([a-z]+)(\?|!|&|([+^-]?=)(.*))?$/.exec(tok);
      const find = (n: string) => OPTION_NAMES.find(([full, short]) => full === n || short === n)?.[0];
      let name = m ? find(m[2]!) : undefined;
      let prefix = m?.[1];
      if (m && !name && prefix) {
        // `nonumber` vs an option starting with `no`/`inv`.
        name = find(prefix + m[2]!);
        if (name) prefix = undefined;
      }
      if (!m || !name) return this.#error(`E518: Unknown option: ${tok}`);
      const value = this.#opts[name];
      const op = m[3];
      if (typeof value === "boolean") {
        if (op === "?") shown.push(value ? `  ${name}` : `no${name}`);
        else if (op && op !== "!" && op !== "&") return this.#error(`E474: Invalid argument: ${tok}`);
        else {
          const v = prefix === "inv" || op === "!" ? !value : prefix !== "no";
          (this.#opts[name] as boolean) = op === "&" ? (name === "incsearch" || name === "wrapscan" || name === "ruler" || name === "showcmd" || name === "showmode" || name === "wrap") : v;
          if (name === "readonly" && !this.#opts.readonly) this.#warned = false;
          if (name === "hlsearch") this.#nohl = false;
        }
        continue;
      }
      if (prefix) return this.#error(`E474: Invalid argument: ${tok}`);
      if (!op || op === "?") {
        shown.push(`  ${name}=${value}`);
        continue;
      }
      if (!m[4]) return this.#error(`E474: Invalid argument: ${tok}`);
      if (!/^\d+$/.test(m[5]!)) return this.#error(`E521: Number required after =: ${tok}`);
      const n = Number(m[5]);
      const next = m[4] === "+=" ? value + n : m[4] === "-=" ? value - n : m[4] === "^=" ? value * n : n;
      if (name === "tabstop" && next <= 0) return this.#error(`E487: Argument must be positive: ${tok}`);
      (this.#opts[name] as number) = next;
    }
    if (shown.length) this.#msg = { text: shown.join(" "), attr: null };
  }

  // ---------------------------------------------------------------- scrolling

  #so(): number {
    return Math.min(this.#opts.scrolloff, Math.floor((this.#rows - 2) / 2));
  }

  #textWidth(): number {
    return Math.max(1, this.#cols - this.#numberWidth());
  }

  #numberWidth(): number {
    if (!this.#opts.number && !this.#opts.relativenumber) return 0;
    return Math.max(3, String(this.#lines.length).length) + 1;
  }

  /** Screen rows line `i` takes. */
  #height(i: number): number {
    if (!this.#opts.wrap) return 1;
    return Math.max(1, Math.ceil(this.#cellsOf(i).length / this.#textWidth()));
  }

  #rowsBetween(a: number, b: number): number {
    let n = 0;
    for (let i = a; i <= b; i++) n += this.#height(i);
    return n;
  }

  /** Keeps the cursor line on screen with 'scrolloff' lines around it, as vim's update_topline(). */
  #scroll(): void {
    const h = this.#rows - 1;
    const so = this.#so();
    const c = this.#cur.line;
    if (this.#top > this.#last) this.#top = this.#last;
    if (c < this.#top + so && (this.#top > 0 || c < this.#top)) {
      const want = Math.max(0, c - so);
      if (this.#top - want >= Math.floor(h / 2)) this.#center();
      else this.#top = want;
    } else {
      const last = Math.min(this.#last, c + so);
      if (this.#rowsBetween(this.#top, last) > h) {
        let top = this.#top;
        while (top < c && this.#rowsBetween(top, last) > h) top++;
        if (top - this.#top > h + 1) this.#center();
        else this.#top = top;
      }
    }
    // The cursor line itself must fit.
    while (this.#top < c && this.#rowsBetween(this.#top, c) > h) this.#top++;
    // 'nowrap' with sidescroll=0: a cursor off the side puts it in the middle of the screen.
    if (this.#opts.wrap) this.#left = 0;
    else {
      const W = this.#textWidth();
      const cell = this.#vcol(c, this.#cur.col);
      if (cell < this.#left || cell >= this.#left + W) this.#left = Math.max(0, cell - Math.floor(W / 2));
    }
    this.#computeBot();
  }

  #computeBot(): void {
    const h = this.#rows - 1;
    let used = 0;
    let i = this.#top;
    while (i <= this.#last && used + this.#height(i) <= h) used += this.#height(i++);
    this.#bot = i;
  }

  /** vim's scroll_cursor_halfway(): the cursor line in the middle, without empty rows after the last line. */
  #center(): void {
    const h = this.#rows - 1;
    const c = this.#cur.line;
    let top = c;
    let bot = c;
    let used = this.#height(c);
    let above = 0;
    let below = 0;
    for (;;) {
      const canBelow = bot < this.#last && used + this.#height(bot + 1) <= h;
      const canAbove = top > 0 && used + this.#height(top - 1) <= h;
      if (canBelow && (below <= above || !canAbove)) {
        bot++;
        used += this.#height(bot);
        below += this.#height(bot);
      } else if (canAbove) {
        top--;
        used += this.#height(top);
        above += this.#height(top);
      } else break;
    }
    this.#top = top;
  }

  #scrollTo(where: "top" | "center" | "bottom"): void {
    const h = this.#rows - 1;
    const c = this.#cur.line;
    if (where === "top") this.#top = Math.max(0, c - this.#so());
    else {
      const room = where === "center" ? Math.floor((h - this.#height(c)) / 2) : h - this.#height(c);
      let top = c;
      let used = 0;
      while (top > 0 && used + this.#height(top - 1) <= room) used += this.#height(--top);
      this.#top = top;
    }
  }

  #scrollLines(n: number): void {
    const so = this.#so();
    this.#top = Math.max(0, Math.min(this.#last, this.#top + n));
    this.#computeBot();
    if (this.#cur.line < this.#top + so && this.#top > 0) this.#cur.line = Math.min(this.#last, this.#top + so);
    const bot = this.#bot - 1;
    if (this.#cur.line > bot - so && this.#bot <= this.#last) this.#cur.line = Math.max(this.#top, bot - so);
    this.#cur.col = this.#colFor(this.#cur.line, this.#want, false);
  }

  #scrollHalf(dir: 1 | -1): void {
    if ((dir === 1 && this.#cur.line >= this.#last) || (dir === -1 && this.#cur.line === 0)) return this.#bell();
    const amount = Math.max(1, Math.floor((this.#rows - 1) / 2));
    if (dir === 1) {
      this.#computeBot();
      if (this.#bot <= this.#last) this.#top = Math.min(this.#top + amount, this.#last);
    } else this.#top = Math.max(0, this.#top - amount);
    this.#cur.line = Math.max(0, Math.min(this.#last, this.#cur.line + dir * amount));
    this.#cur.col = this.#firstNonBlank(this.#cur.line);
    this.#setWant();
  }

  #scrollPage(n: number): void {
    const h = this.#rows - 1;
    this.#computeBot();
    if (n > 0) {
      if (this.#top >= this.#last) return this.#bell();
      for (let i = 0; i < n; i++) {
        this.#top = Math.min(this.#last, Math.max(this.#top + 1, this.#bot - 2));
        this.#computeBot();
      }
      if (this.#cur.line < this.#top + this.#so()) this.#cur.line = Math.min(this.#last, this.#top + this.#so());
    } else {
      if (this.#top === 0) return this.#bell();
      for (let i = 0; i < -n; i++) this.#top = Math.max(0, this.#top - (h - 2));
      this.#computeBot();
      const bot = this.#bot - 1;
      if (this.#cur.line > bot - this.#so()) this.#cur.line = Math.max(0, bot - this.#so());
    }
    this.#cur.col = this.#firstNonBlank(this.#cur.line);
    this.#setWant();
  }

  // ---------------------------------------------------------------- drawing

  /** Display cells of line `i` (tabs expanded, control characters as `^X`), with each character's first cell. */
  #cellsOf(i: number, attrs?: (Attr | null)[]): Cell[] & { starts?: number[] } {
    const s = this.#line(i);
    const cells: Cell[] & { starts?: number[] } = [];
    const starts: number[] = [];
    const ts = this.#opts.tabstop;
    const list = this.#opts.list;
    for (let c = 0; c < s.length; ) {
      const len = charLen(s, c);
      const ch = s.slice(c, c + len);
      const attr = attrs?.[c] ?? null;
      starts[c] = cells.length;
      const cp = ch.codePointAt(0)!;
      if (ch === "\t" && !list) {
        const w = ts - (cells.length % ts);
        for (let k = 0; k < w; k++) cells.push({ ch: " ", attr });
      } else if (cp < 0x20 || cp === 0x7f) {
        const special = { ...HL.SpecialKey, ...(attr ?? {}), fg: HL.SpecialKey.fg };
        cells.push({ ch: "^", attr: special }, { ch: cp === 0x7f ? "?" : String.fromCharCode(cp + 64), attr: special });
      } else if (charCells(ch, cells.length, ts, list) === 2) cells.push({ ch, attr }, { ch: "", attr });
      else cells.push({ ch, attr });
      c += len;
    }
    starts[s.length] = cells.length;
    if (list) cells.push({ ch: "$", attr: HL.NonText });
    cells.starts = starts;
    return cells;
  }

  /** Per-character attributes of line `i`: syntax, then search, selection and matching paren on top. */
  #attrsOf(i: number, spans: { from: number; to: number; group: Group }[], hls: RegExp | null, paren: Pos[]): (Attr | null)[] {
    const s = this.#line(i);
    const attrs: (Attr | null)[] = new Array(s.length + 1).fill(null);
    const paint = (from: number, to: number, a: Attr, merge = true): void => {
      for (let c = from; c < to && c <= s.length; c++) attrs[c] = merge ? { ...(attrs[c] ?? {}), ...a } : a;
    };
    for (const sp of spans) paint(sp.from, sp.to, HL[sp.group], false);
    if (hls) for (const m of matchesIn(hls, s)) paint(m.col, m.col + Math.max(1, m.len), HL.Search);
    const inc = this.#incMatch;
    if (inc && inc.line === i) paint(inc.col, inc.col + Math.max(1, inc.len), HL.IncSearch);
    if (this.#mode === "vblock") {
      const b = this.#block();
      if (i >= b.top && i <= b.bot) {
        const { from, to } = this.#blockCols(i, b.left, b.right);
        paint(from, to, HL.Visual);
      }
    } else if (this.#mode === "visual" || this.#mode === "vline") {
      const r = this.#visualRange();
      if (i >= r.s.line && i <= r.e.line) {
        if (r.linewise) paint(0, Math.max(1, s.length), HL.Visual);
        else {
          const from = i === r.s.line ? r.s.col : 0;
          const to = i === r.e.line ? Math.min(s.length + 1, r.e.col + (r.e.col < s.length ? charLen(s, r.e.col) : 1)) : s.length + 1;
          paint(from, to, HL.Visual);
        }
      }
    }
    for (const p of paren) if (p.line === i) paint(p.col, p.col + 1, HL.MatchParen);
    return attrs;
  }

  /** The matchparen plugin: the bracket under the cursor and its match. */
  #parens(): Pos[] {
    if (this.#mode !== "normal" && this.#mode !== "insert" && this.#mode !== "replace") return [];
    const line = this.#line();
    let col = this.#cur.col;
    if (!"()[]{}".includes(line[col] ?? " ")) {
      if ((this.#mode === "insert" || this.#mode === "replace") && col > 0 && "()[]{}".includes(line[col - 1]!)) col--;
      else return [];
    }
    const at = { line: this.#cur.line, col };
    const m = this.#matchPair(at);
    if (!m || m.line < this.#top || m.line >= this.#bot) return [];
    return [at, m];
  }

  render(): string {
    this.#scroll();
    const cols = this.#cols;
    const h = this.#rows - 1;
    const nuw = this.#numberWidth();
    const W = this.#textWidth();
    const spans = this.#syntaxOn ? highlight(this.#lines, this.#syntax) : null;
    let hls: RegExp | null = null;
    if (this.#opts.hlsearch && !this.#nohl && this.#lastPattern) {
      try {
        hls = this.#compile(this.#lastPattern);
      } catch {
        hls = null;
      }
    }
    const parens = this.#parens();
    const screen: Cell[][] = [];
    let cursor: [number, number] = [0, 0];
    const normalCursor = this.#mode === "normal" || this.#mode === "visual" || this.#mode === "vline" || this.#mode === "vblock";
    for (let i = this.#top; i <= this.#last && screen.length < h; i++) {
      const attrs = this.#attrsOf(i, spans?.[i] ?? [], hls, parens);
      const cells = this.#cellsOf(i, attrs);
      const starts = cells.starts!;
      const s = this.#line(i);
      // A selected line break shows as one selected cell.
      if ((this.#mode === "visual" || this.#mode === "vline") && attrs[s.length] && (s.length === 0 || this.#mode === "visual")) {
        if (attrs[s.length]!.bg === HL.Visual.bg) cells.push({ ch: " ", attr: HL.Visual });
      }
      const segs: Cell[][] = [];
      if (this.#opts.wrap) {
        for (let k = 0; k < cells.length || k === 0; k += W) segs.push(cells.slice(k, k + W));
      } else segs.push(cells.slice(this.#left, this.#left + W));
      const number = (k: number): Cell[] => {
        if (!nuw) return [];
        if (k > 0) return Array.from({ length: nuw }, () => ({ ch: " ", attr: null }));
        let n = i + 1;
        if (this.#opts.relativenumber && i !== this.#cur.line) n = Math.abs(i - this.#cur.line);
        else if (this.#opts.relativenumber && !this.#opts.number) n = 0;
        const left = this.#opts.relativenumber && this.#opts.number && i === this.#cur.line;
        const txt = left ? `${n}`.padEnd(nuw - 1) : `${n}`.padStart(nuw - 1);
        return [...`${txt} `].map((ch) => ({ ch, attr: HL.LineNr }));
      };
      if (i === this.#cur.line) {
        let cell = this.#cur.col >= s.length ? cells.length - (this.#opts.list ? 1 : 0) : starts[this.#cur.col]!;
        if (this.#cur.col < s.length && normalCursor) {
          const next = starts[this.#cur.col + charLen(s, this.#cur.col)] ?? cell + 1;
          if (s[this.#cur.col] === "\t" && !this.#opts.list) cell = next - 1;
        }
        if (this.#mode !== "cmdline" || this.#incMatch) {
          if (this.#opts.wrap) {
            const row = Math.min(segs.length - 1, Math.floor(cell / W));
            cursor = [screen.length + row, nuw + Math.min(W - 1, cell - row * W)];
          } else cursor = [screen.length, nuw + Math.max(0, Math.min(W - 1, cell - this.#left))];
        }
      }
      if (screen.length + segs.length > h && i !== this.#top) {
        // display=truncate: as much as fits, then "@@@" in the last line.
        for (let k = 0; screen.length < h - 1; k++) screen.push([...number(k), ...segs[k]!]);
        screen.push([..."@@@"].map((ch) => ({ ch, attr: HL.NonText })));
        break;
      }
      segs.forEach((seg, k) => screen.length < h && screen.push([...number(k), ...seg]));
    }
    while (screen.length < h) screen.push([{ ch: "~", attr: HL.NonText }]);
    let last: Cell[];
    let lastCursor: number | null = null;
    if (this.#mode === "hitenter" && this.#hitEnter) {
      return this.#renderHitEnter(screen);
    }
    if (this.#mode === "cmdline") {
      const text = this.#cmdType + this.#cmdText;
      const all = textCells(text, null);
      const curCell = textCells(this.#cmdType + this.#cmdText.slice(0, this.#cmdCur), null).length;
      const shift = curCell >= cols ? curCell - cols + 1 : 0;
      last = all.slice(shift, shift + cols);
      lastCursor = curCell - shift;
    } else {
      last = this.#statusLine();
      // `:s///c` waits with the cursor after its question.
      if (this.#mode === "confirm" && this.#msg) lastCursor = Math.min(cols - 1, textCells(this.#msg.text, null).length);
    }
    let out = "\x1b[?25l";
    screen.forEach((row, r) => (out += rowAnsi(r, row, cols)));
    out += rowAnsi(h, last, cols);
    const [cr, cc] = lastCursor !== null ? [h, lastCursor] : cursor;
    out += `\x1b[${cr + 1};${Math.min(cols, cc + 1)}H\x1b[?25h`;
    return out;
  }

  #renderHitEnter(screen: Cell[][]): string {
    const cols = this.#cols;
    const he = this.#hitEnter!;
    const rows: Cell[][] = [...screen, textCells(he.echo, null)];
    const wrapped = (cells: Cell[]): void => {
      for (let k = 0; k < cells.length; k += cols) rows.push(cells.slice(k, k + cols));
    };
    for (const m of he.lines) wrapped(textCells(m.text, m.attr));
    const prompt = he.prompt !== undefined ? textCells(he.prompt, null) : textCells("Press ENTER or type command to continue", HL.MoreMsg);
    wrapped(prompt);
    const shown = rows.slice(-this.#rows);
    let out = "\x1b[?25l";
    shown.forEach((row, r) => (out += rowAnsi(r, row, cols)));
    const end = prompt.length % cols || cols;
    out += `\x1b[${this.#rows};${Math.min(cols, end + 1)}H\x1b[?25h`;
    return out;
  }

  /** The last line outside the command line: message or mode, 'showcmd' and the ruler. */
  #statusLine(): Cell[] {
    const cols = this.#cols;
    const row: Cell[] = [];
    const put = (col: number, text: string, attr: Attr | null): void => {
      for (const c of textCells(text, attr)) {
        if (col >= cols) break;
        row[col++] = c;
      }
    };
    let used = 0;
    const modeText =
      this.#mode === "insert"
        ? "-- INSERT --"
        : this.#mode === "replace"
          ? "-- REPLACE --"
          : this.#mode === "visual"
            ? "-- VISUAL --"
            : this.#mode === "vline"
              ? "-- VISUAL LINE --"
              : this.#mode === "vblock"
                ? "-- VISUAL BLOCK --"
                : "";
    const rec = this.#recording ? `recording @${this.#recording.reg}` : "";
    const msg = this.#msg;
    if (msg && (!modeText || msg.afterMode)) {
      let col = 0;
      if (msg.afterMode && modeText && this.#opts.showmode) {
        put(0, modeText, HL.ModeMsg);
        col = modeText.length;
      }
      put(col, msg.text, msg.attr);
      used = col + textCells(msg.text, null).length;
    } else if ((modeText || rec) && this.#opts.showmode) {
      put(0, modeText + rec, HL.ModeMsg);
      used = modeText.length + rec.length;
    }
    const scCol = cols - (this.#opts.ruler ? 18 : 0) - (this.#opts.showcmd ? (this.#opts.ruler ? 10 : 11) : 0);
    if (this.#opts.showcmd) {
      let sc = this.#pending.map(keyText).join("");
      if (this.#mode === "vblock") {
        const b = this.#block();
        let w = b.right - b.left + 1;
        if (b.right === MAXCOL) {
          w = 0;
          for (let i = b.top; i <= b.bot; i++) w = Math.max(w, this.#vcol(i, this.#line(i).length) - b.left);
        }
        sc = `${b.bot - b.top + 1}x${w}`;
      } else if (this.#mode === "visual" || this.#mode === "vline") {
        const r = this.#visualRange();
        const len = this.#line(r.s.line).length;
        sc =
          r.s.line !== r.e.line || this.#mode === "vline"
            ? String(r.e.line - r.s.line + 1)
            : String([...this.#line(r.s.line).slice(r.s.col, Math.min(len, r.e.col + 1))].length + (r.e.col >= len ? 1 : 0));
      }
      if (sc && scCol >= used) put(Math.max(0, scCol), sc.slice(-10), null);
    }
    if (this.#opts.ruler) {
      const rc = Math.max(cols - 18, Math.floor((cols + 1) / 2));
      if (used <= rc) put(rc, this.#ruler(cols - rc), null);
    }
    for (let c = 0; c < row.length; c++) row[c] ??= { ch: " ", attr: null };
    return row;
  }

  /** `42,7-14       23%`: line, byte column and screen column, and the position in the file. */
  #ruler(width: number): string {
    const s = this.#line();
    const lnum = this.#empty ? 0 : this.#cur.line + 1;
    let col: string;
    if (s === "") col = "0-1";
    else {
      const byte = utf8Length(s.slice(0, this.#cur.col)) + 1;
      let v = this.#vcol(this.#cur.line, this.#cur.col) + 1;
      const normal = this.#mode !== "insert" && this.#mode !== "replace";
      if (normal && this.#cur.col < s.length) v += charCells(s.slice(this.#cur.col, this.#cur.col + charLen(s, this.#cur.col)), v - 1, this.#opts.tabstop, this.#opts.list) - 1;
      col = byte === v ? `${byte}` : `${byte}-${v}`;
    }
    const left = `${lnum},${col}`;
    const above = this.#top;
    const below = this.#lines.length - this.#bot;
    const rel = below <= 0 ? (above === 0 ? "All" : "Bot") : above <= 0 ? "Top" : `${String(Math.floor((above * 100) / (above + below))).padStart(2)}%`;
    const pad = width - 1 - left.length - rel.length;
    return pad >= 1 ? left + " ".repeat(pad) + rel : left;
  }
}

function swapCase(s: string): string {
  let out = "";
  for (const ch of s) out += ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase();
  return out;
}

/** `:s` replacement text: `&`, `\0`-`\9`, `\r` (line break), `\n` (NUL), `\t`, and `\u` `\l` `\U` `\L` `\E`. */
export function expandReplacement(rep: string, m: RegExpExecArray): string {
  let out = "";
  let one: "u" | "l" | null = null;
  let all: "U" | "L" | null = null;
  const add = (s: string): void => {
    for (const ch of s) {
      let c = all === "U" ? ch.toUpperCase() : all === "L" ? ch.toLowerCase() : ch;
      if (one) {
        c = one === "u" ? c.toUpperCase() : c.toLowerCase();
        one = null;
      }
      out += c;
    }
  };
  for (let i = 0; i < rep.length; i++) {
    const c = rep[i]!;
    if (c === "\\" && i + 1 < rep.length) {
      const n = rep[++i]!;
      if (/[0-9]/.test(n)) add(n === "0" ? m[0] : (m[Number(n)] ?? ""));
      else if (n === "r") out += "\n";
      else if (n === "n") out += "\u0000";
      else if (n === "t") add("\t");
      else if (n === "u" || n === "l") one = n;
      else if (n === "U" || n === "L") all = n;
      else if (n === "E" || n === "e") all = null;
      else add(n);
    } else if (c === "&") add(m[0]);
    else if (c === "\r") out += "\n";
    else add(c);
  }
  return out;
}

/** Cells of plain text (messages, the command line); control characters as `^X`. */
function textCells(text: string, attr: Attr | null): Cell[] {
  const cells: Cell[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x20 || cp === 0x7f) cells.push({ ch: "^", attr: attr ?? HL.SpecialKey }, { ch: cp === 0x7f ? "?" : String.fromCharCode(cp + 64), attr: attr ?? HL.SpecialKey });
    else if (charCells(ch, 0, 8, false) === 2) cells.push({ ch, attr }, { ch: "", attr });
    else cells.push({ ch, attr });
  }
  return cells;
}

function sgr(a: Attr | null): string {
  let s = "\x1b[0";
  if (a) {
    if (a.bold) s += ";1";
    if (a.underline) s += ";4";
    if (a.reverse) s += ";7";
    if (a.fg !== undefined) s += a.fg < 8 ? `;${30 + a.fg}` : a.fg < 16 ? `;${90 + a.fg - 8}` : `;38;5;${a.fg}`;
    if (a.bg !== undefined) s += a.bg < 8 ? `;${40 + a.bg}` : a.bg < 16 ? `;${100 + a.bg - 8}` : `;48;5;${a.bg}`;
  }
  return `${s}m`;
}

/** One screen row: its cells from column 1, then the rest of the row erased. */
function rowAnsi(r: number, cells: Cell[], cols: number): string {
  let out = `\x1b[${r + 1};1H\x1b[0m`;
  let current = sgr(null);
  let width = 0;
  for (const c of cells) {
    if (width >= cols) break;
    if (c.ch === "") continue;
    const code = sgr(c.attr);
    if (code !== current) {
      out += code;
      current = code;
    }
    out += c.ch;
    width += charCells(c.ch, 0, 8, false) === 2 ? 2 : 1;
  }
  out += "\x1b[0m";
  if (width < cols) out += "\x1b[K";
  return out;
}
