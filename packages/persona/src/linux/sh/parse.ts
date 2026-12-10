import type { List, ListItem, ListOp, ParseError, Pipeline, RedirectOp, SimpleCommand, Word, WordPart } from "./ast.ts";

type Tok = { t: "word"; word: Word } | { t: "op"; op: string };
type Lit = (text: string, quoted: boolean) => void;

const EOF: ParseError = { error: "bash: syntax error: unexpected end of file" };
const near = (tok: string): ParseError => ({ error: `bash: syntax error near unexpected token \`${tok}'` });
const unsupported = (op: string): ParseError => ({ error: `bash: '${op}' is not supported by the game` });

/** Operators, longest first; `1>`/`1>>` are read as `>`/`>>`, and `1>&`/`2>&` other than `2>&1` as `>&`. */
const OPS = ["2>&1", "1>&", "2>&", "2>>", "1>>", "&&", "||", ";;", "&>", "2>", "1>", ">>", ">&", "<<", "|", "&", ";", ">", "<", "(", ")"];
/** Operators the game leaves out: background jobs, subshells, here-documents, fd duplication other than 2>&1. */
const UNSUPPORTED_OPS = new Set(["&", "(", ")", "<<", ">&"]);
const REDIRECTS = new Set(["<", ">", ">>", "2>", "2>>", "&>"]);
const LIST_OPS = new Set([";", "&&", "||"]);
/** Reserved words that open compound commands the game leaves out. */
const UNSUPPORTED_WORDS = new Set(["if", "for", "while", "until", "case", "select", "function", "{", "[[", "!"]);
/** Reserved words that cannot start a command. */
const MISPLACED_WORDS = new Set(["then", "else", "elif", "fi", "do", "done", "esac", "}"]);

const isBlank = (c: string): boolean => c === " " || c === "\t";
const isMeta = (c: string): boolean => c !== "" && " \t|&;<>()".includes(c);

/** Index of the `)` closing a `$(` whose body starts at `from`, skipping quotes and nested parentheses; -1 if none. */
function closeParen(s: string, from: number): number {
  let depth = 1;
  for (let i = from; i < s.length; i++) {
    const c = s[i]!;
    if (c === "\\") i++;
    else if (c === "'") {
      i = s.indexOf("'", i + 1);
      if (i === -1) return -1;
    } else if (c === '"') {
      for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === "\\") i++;
      if (i >= s.length) return -1;
    } else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return -1;
}

class Lexer {
  private i = 0;
  constructor(private readonly src: string) {}

  tokens(): Tok[] | ParseError {
    const out: Tok[] = [];
    const s = this.src;
    while (this.i < s.length) {
      const c = s[this.i]!;
      if (isBlank(c)) {
        this.i++;
        continue;
      }
      if (c === "#") break;
      const op = this.op();
      if (op !== null) {
        out.push({ t: "op", op });
        continue;
      }
      const w = this.word();
      if ("error" in w) return w;
      out.push({ t: "word", word: w });
    }
    return out;
  }

  /** An operator at a token start, consumed; digits count only directly before `>`. */
  private op(): string | null {
    for (const o of OPS) {
      if (!this.src.startsWith(o, this.i)) continue;
      this.i += o.length;
      return o === "1>" ? ">" : o === "1>>" ? ">>" : o === "1>&" || o === "2>&" ? ">&" : o;
    }
    return null;
  }

  private word(): Word | ParseError {
    const s = this.src;
    const start = this.i;
    const parts: WordPart[] = [];
    const lit: Lit = (text, quoted) => {
      const last = parts.at(-1);
      if (last?.kind === "lit" && last.quoted === quoted) last.text += text;
      else parts.push({ kind: "lit", text, quoted });
    };
    if (s[this.i] === "~" && (this.i + 1 === s.length || s[this.i + 1] === "/" || isMeta(s[this.i + 1]!))) {
      parts.push({ kind: "tilde" });
      this.i++;
    }
    while (this.i < s.length && !isMeta(s[this.i]!)) {
      const c = s[this.i]!;
      let err: ParseError | null = null;
      if (c === "'") {
        const end = s.indexOf("'", this.i + 1);
        if (end === -1) return EOF;
        lit(s.slice(this.i + 1, end), true);
        this.i = end + 1;
      } else if (c === '"') err = this.double(parts, lit);
      else if (c === "\\" && this.i + 1 < s.length) {
        lit(s[this.i + 1]!, true);
        this.i += 2;
      } else if (c === "$") err = this.dollar(parts, lit, false);
      else if (c === "`") err = this.backquote(parts, false);
      else {
        lit(c, false);
        this.i++;
      }
      if (err) return err;
    }
    return { parts, src: s.slice(start, this.i) };
  }

  /** `"…"`: `\` escapes `$ \` " \\`; `$` and backquotes expand. */
  private double(parts: WordPart[], lit: Lit): ParseError | null {
    const s = this.src;
    this.i++;
    lit("", true);
    while (this.i < s.length && s[this.i] !== '"') {
      const c = s[this.i]!;
      let err: ParseError | null = null;
      if (c === "\\" && "$`\"\\".includes(s[this.i + 1] ?? "x")) {
        lit(s[this.i + 1]!, true);
        this.i += 2;
      } else if (c === "$") err = this.dollar(parts, lit, true);
      else if (c === "`") err = this.backquote(parts, true);
      else {
        lit(c, true);
        this.i++;
      }
      if (err) return err;
    }
    if (this.i >= s.length) return EOF;
    this.i++;
    return null;
  }

  private dollar(parts: WordPart[], lit: Lit, quoted: boolean): ParseError | null {
    const s = this.src;
    const next = s[this.i + 1] ?? "";
    if (next === "(") {
      if (s[this.i + 2] === "(") return unsupported("$((");
      const end = closeParen(s, this.i + 2);
      if (end === -1) return EOF;
      const inner = parse(s.slice(this.i + 2, end));
      if (inner !== null && "error" in inner) return inner;
      parts.push({ kind: "subst", list: inner, quoted });
      this.i = end + 1;
      return null;
    }
    if (next === "{") {
      const end = s.indexOf("}", this.i + 2);
      if (end === -1) return EOF;
      const body = s.slice(this.i + 2, end);
      if (/^(?:[A-Za-z_]\w*|[?$#@*]|\d+)$/.test(body)) parts.push({ kind: "param", name: body, quoted });
      else if (/^[A-Za-z_]\w*[:#%/^,@-]/.test(body) || /^[#!][A-Za-z_]/.test(body)) return unsupported(`\${${body}}`);
      else return { error: `bash: \${${body}}: bad substitution` };
      this.i = end + 1;
      return null;
    }
    const name = /^(?:[A-Za-z_]\w*|[?$#@*0-9])/.exec(s.slice(this.i + 1));
    if (name) {
      parts.push({ kind: "param", name: name[0], quoted });
      this.i += 1 + name[0].length;
      return null;
    }
    lit("$", quoted);
    this.i++;
    return null;
  }

  /** `` `…` ``: inside, `\` escapes only `` ` ``, `$` and `\`. */
  private backquote(parts: WordPart[], quoted: boolean): ParseError | null {
    const s = this.src;
    let body = "";
    let i = this.i + 1;
    for (; i < s.length && s[i] !== "`"; i++) {
      if (s[i] === "\\" && "`$\\".includes(s[i + 1] ?? "x")) i++;
      body += s[i];
    }
    if (i >= s.length) return EOF;
    const inner = parse(body);
    if (inner !== null && "error" in inner) return inner;
    parts.push({ kind: "subst", list: inner, quoted });
    this.i = i + 1;
    return null;
  }
}

/** A word that is one unquoted literal, else null. */
const plain = (w: Word): string | null => {
  const p = w.parts[0];
  return w.parts.length === 1 && p?.kind === "lit" && !p.quoted ? p.text : null;
};

/** `NAME=value` with an unquoted `NAME=`. */
function assignment(w: Word): { name: string; value: Word } | null {
  const first = w.parts[0];
  if (first?.kind !== "lit" || first.quoted) return null;
  const m = /^([A-Za-z_]\w*)=/.exec(first.text);
  if (!m) return null;
  const rest = first.text.slice(m[0].length);
  const parts: WordPart[] = [...(rest === "" ? [] : [{ kind: "lit" as const, text: rest, quoted: false }]), ...w.parts.slice(1)];
  return { name: m[1]!, value: { parts, src: w.src.slice(m[0].length) } };
}

class Parser {
  private k = 0;
  constructor(private readonly toks: Tok[]) {}

  private peek(): Tok | undefined {
    return this.toks[this.k];
  }

  list(): List | ParseError {
    const first = this.pipeline();
    if ("error" in first) return first;
    const rest: ListItem[] = [];
    while (this.k < this.toks.length) {
      const t = this.toks[this.k++]!;
      // A pipeline stops only at an operator; anything but ; && || here is out of place.
      if (t.t !== "op" || !LIST_OPS.has(t.op)) return near(t.t === "op" ? t.op : "newline");
      if (this.k === this.toks.length) {
        if (t.op === ";") break;
        return near(t.op);
      }
      const p = this.pipeline();
      if ("error" in p) return p;
      rest.push({ op: t.op as ListOp, pipeline: p });
    }
    return { first, rest };
  }

  private pipeline(): Pipeline | ParseError {
    const commands: SimpleCommand[] = [];
    for (;;) {
      const c = this.command();
      if ("error" in c) return c;
      commands.push(c);
      const t = this.peek();
      if (t?.t !== "op" || t.op !== "|") return { commands };
      this.k++;
      if (this.k === this.toks.length) return near("|");
    }
  }

  private command(): SimpleCommand | ParseError {
    const cmd: SimpleCommand = { assigns: [], words: [], redirects: [] };
    for (let t = this.peek(); t; t = this.peek()) {
      if (t.t === "op") {
        if (UNSUPPORTED_OPS.has(t.op)) return unsupported(t.op);
        if (t.op === "2>&1") {
          cmd.redirects.push({ op: "2>&1" });
          this.k++;
          continue;
        }
        if (!REDIRECTS.has(t.op)) break;
        this.k++;
        const target = this.peek();
        if (!target) return near("newline");
        if (target.t === "op") return UNSUPPORTED_OPS.has(target.op) ? unsupported(target.op) : near(target.op);
        this.k++;
        cmd.redirects.push({ op: t.op as RedirectOp, target: target.word });
        continue;
      }
      this.k++;
      if (cmd.words.length === 0) {
        const a = assignment(t.word);
        if (a) {
          cmd.assigns.push(a);
          continue;
        }
        const bare = plain(t.word);
        if (bare !== null && UNSUPPORTED_WORDS.has(bare)) return unsupported(bare);
        if (bare !== null && MISPLACED_WORDS.has(bare)) return near(bare);
      }
      cmd.words.push(t.word);
    }
    if (cmd.words.length + cmd.assigns.length + cmd.redirects.length === 0) {
      const t = this.peek();
      return near(t?.t === "op" ? t.op : "newline");
    }
    return cmd;
  }
}

/** Parses one command line; null for a blank line or a comment. */
export function parse(src: string): List | null | ParseError {
  const toks = new Lexer(src).tokens();
  if ("error" in toks) return toks;
  if (toks.length === 0) return null;
  return new Parser(toks).list();
}
