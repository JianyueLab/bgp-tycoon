import type { Command, CommandOut } from "../host.ts";
import { compileRegex, RegexError } from "../regex.ts";
import { fileLines, inputOf } from "./input.ts";

/** A subset of POSIX awk with mawk's messages; everything else is refused with status 2. */

class AwkError extends Error {}
const unsupported = (what: string): AwkError => new AwkError(`awk: ${what} is not supported by the game`);
const syntax = (near: string): AwkError => new AwkError(`awk: line 1: syntax error at or near ${near}`);

/** A field or `-v` value: compares as a number when it looks like one. */
class StrNum {
  constructor(readonly s: string) {}
}
type Val = number | string | StrNum | undefined;

type Expr =
  | { k: "num"; v: number }
  | { k: "str"; v: string }
  | { k: "re"; re: RegExp }
  | { k: "var"; name: string }
  | { k: "field"; e: Expr }
  | { k: "un"; op: string; e: Expr }
  | { k: "bin"; op: string; a: Expr; b: Expr }
  | { k: "match"; neg: boolean; a: Expr; re: Expr }
  | { k: "assign"; op: string; name: string; e: Expr }
  | { k: "incr"; name: string; delta: 1 | -1; prefix: boolean };
type Stmt = { k: "print" | "printf"; args: Expr[] } | { k: "expr"; e: Expr };
interface Item {
  pattern: "BEGIN" | "END" | Expr | null;
  action: Stmt[] | null;
}

type Tok = { t: "num"; v: number } | { t: "str"; v: string } | { t: "re"; v: string } | { t: "name"; v: string } | { t: "op"; v: string } | { t: "nl" } | { t: "eof" };

const KEYWORDS = new Set(["if", "else", "while", "for", "do", "break", "continue", "next", "nextfile", "exit", "return", "delete", "getline", "function", "func", "in"]);
/** Built-in functions; `length` is valid without parentheses, so each is refused even as a bare name. */
const BUILTINS = new Set(["length", "substr", "index", "split", "sub", "gsub", "match", "sprintf", "sin", "cos", "atan2", "exp", "log", "sqrt", "int", "rand", "srand", "tolower", "toupper", "system", "close", "fflush"]);
/** Built-in variables the game does not set; read as user variables they would silently be empty. */
const SPECIAL_VARS = new Set(["FILENAME", "FNR", "RS", "RSTART", "RLENGTH", "SUBSEP", "CONVFMT", "OFMT", "ENVIRON", "ARGC", "ARGV"]);
const OPS = ["+=", "-=", "*=", "/=", "%=", "^=", "==", "!=", "<=", ">=", "&&", "||", "!~", "++", "--", ">>", "{", "}", "(", ")", "[", "]", ";", ",", "+", "-", "*", "/", "%", "^", "!", "<", ">", "~", "=", "?", ":", "|", "$"];
const ESC: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", '"': '"', "/": "/" };
const NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;

class Lexer {
  private i = 0;
  constructor(private readonly src: string) {}

  next(regexOk: boolean): Tok {
    const s = this.src;
    while (this.i < s.length && (s[this.i] === " " || s[this.i] === "\t" || (s[this.i] === "\\" && s[this.i + 1] === "\n"))) this.i += s[this.i] === "\\" ? 2 : 1;
    if (s[this.i] === "#") while (this.i < s.length && s[this.i] !== "\n") this.i++;
    if (this.i >= s.length) return { t: "eof" };
    const c = s[this.i]!;
    const rest = s.slice(this.i);
    if (c === "\n") {
      this.i++;
      return { t: "nl" };
    }
    const num = NUMBER.exec(rest);
    if (num) {
      this.i += num[0].length;
      return { t: "num", v: Number(num[0]) };
    }
    const name = /^[A-Za-z_]\w*/.exec(rest);
    if (name) {
      this.i += name[0].length;
      return { t: "name", v: name[0] };
    }
    if (c === '"' || (c === "/" && regexOk)) {
      let v = "";
      let j = this.i + 1;
      for (; j < s.length && s[j] !== c; j++) {
        if (s[j] === "\\" && j + 1 < s.length) {
          j++;
          // In a regex, keep escapes for the regex translator; only \/ becomes /.
          v += c === '"' ? (ESC[s[j]!] ?? `\\${s[j]}`) : s[j] === "/" ? "/" : `\\${s[j]}`;
        } else v += s[j];
      }
      if (j >= s.length) throw new AwkError(c === '"' ? `awk: line 1: runaway string constant "${v.slice(0, 10)} ...` : `awk: line 1: runaway regular expression /${v.slice(0, 10)} ...`);
      this.i = j + 1;
      return c === '"' ? { t: "str", v } : { t: "re", v };
    }
    for (const o of OPS) {
      if (s.startsWith(o, this.i)) {
        this.i += o.length;
        return { t: "op", v: o };
      }
    }
    throw syntax(c);
  }
}

const show = (t: Tok): string =>
  t.t === "eof" ? "end of file" : t.t === "nl" ? "end of line" : t.t === "num" ? String(t.v) : t.t === "str" ? `"${t.v}"` : t.t === "re" ? `/${t.v}/` : t.v;

function regex(src: string): RegExp {
  try {
    return compileRegex(src, { extended: true });
  } catch (e) {
    if (e instanceof RegexError) throw new AwkError(`awk: regular expression compile failed (${e.message})`);
    throw e;
  }
}

class Parser {
  private tok: Tok;
  private endsOperand = false;
  /** `print (a) …`: the parenthesised first operand, already parsed, that `primary` returns next. */
  private grouped: Expr | null = null;
  constructor(private readonly lx: Lexer) {
    this.tok = this.lex();
  }

  private lex(): Tok {
    const t = this.lx.next(!this.endsOperand);
    this.endsOperand = t.t === "num" || t.t === "str" || t.t === "name" || t.t === "re" || (t.t === "op" && [")", "]", "++", "--"].includes(t.v));
    return t;
  }
  private advance(): Tok {
    const t = this.tok;
    this.tok = this.lex();
    return t;
  }
  private is(v: string): boolean {
    return this.tok.t === "op" && this.tok.v === v;
  }
  private expect(v: string): void {
    if (!this.is(v)) throw syntax(show(this.tok));
    this.advance();
  }
  private skipTerms(): void {
    while (this.tok.t === "nl" || this.is(";")) this.advance();
  }
  private skipNl(): void {
    while (this.tok.t === "nl") this.advance();
  }

  program(): Item[] {
    const items: Item[] = [];
    this.skipTerms();
    while (this.tok.t !== "eof") {
      items.push(this.item());
      this.skipTerms();
    }
    return items;
  }

  private item(): Item {
    let pattern: Item["pattern"] = null;
    if (this.tok.t === "name" && (this.tok.v === "BEGIN" || this.tok.v === "END")) pattern = (this.advance() as { v: "BEGIN" | "END" }).v;
    else if (!this.is("{")) {
      pattern = this.expr(false);
      if (this.is(",")) throw unsupported("range patterns");
    }
    if (!this.is("{")) {
      if (pattern === "BEGIN" || pattern === "END") throw syntax(show(this.tok));
      if (this.tok.t !== "nl" && this.tok.t !== "eof" && !this.is(";")) throw syntax(show(this.tok));
      return { pattern, action: null };
    }
    this.advance();
    const action: Stmt[] = [];
    this.skipTerms();
    while (!this.is("}")) {
      if (this.tok.t === "eof") throw syntax("end of file");
      action.push(this.stmt());
      if (!this.is("}") && this.tok.t !== "nl" && !this.is(";")) throw syntax(show(this.tok));
      this.skipTerms();
    }
    this.advance();
    return { pattern, action };
  }

  private stmt(): Stmt {
    const t = this.tok;
    if (t.t === "op" && t.v === "{") throw unsupported("nested blocks");
    if (t.t === "name" && (t.v === "print" || t.v === "printf")) {
      this.advance();
      const redirect = (): boolean => this.is(">") || this.is(">>") || this.is("|");
      if (redirect()) throw unsupported("output redirection");
      const args: Expr[] = [];
      const end = (): boolean => this.tok.t === "nl" || this.tok.t === "eof" || this.is(";") || this.is("}");
      if (this.is("(")) {
        // `print (a, b)` puts the whole list in parentheses; `print (a) b` only groups the start of the first argument.
        this.advance();
        const group = this.exprList(false);
        this.expect(")");
        if (group.length === 1) this.grouped = group[0]!;
        else if (end() || redirect()) args.push(...group);
        else throw syntax(show(this.tok));
      }
      if (this.grouped !== null || (args.length === 0 && !end())) args.push(...this.exprList(true));
      if (redirect()) throw unsupported("output redirection");
      if (t.v === "printf" && args.length === 0) throw syntax(show(this.tok));
      return { k: t.v, args };
    }
    return { k: "expr", e: this.expr(false) };
  }

  /** Comma-separated expressions; a newline may follow each comma. */
  private exprList(inPrint: boolean): Expr[] {
    const list = [this.expr(inPrint)];
    while (this.is(",")) {
      this.advance();
      this.skipNl();
      list.push(this.expr(inPrint));
    }
    return list;
  }

  /** `inPrint`: a bare `>` is output redirection, not a comparison. */
  private expr(inPrint: boolean): Expr {
    const left = this.or(inPrint);
    if (this.is("?")) throw unsupported("?:");
    // Outside print, `|` can only start `cmd | getline`.
    if (!inPrint && this.is("|")) throw unsupported("getline");
    if (this.tok.t === "op" && ["=", "+=", "-=", "*=", "/=", "%="].includes(this.tok.v)) {
      const op = this.tok.v;
      if (left.k === "field") throw unsupported("assignment to fields");
      if (left.k !== "var") throw syntax(op);
      this.advance();
      this.skipNl();
      return { k: "assign", op, name: left.name, e: this.expr(inPrint) };
    }
    if (this.is("^=")) throw unsupported("^");
    return left;
  }
  private or(p: boolean): Expr {
    let a = this.and(p);
    while (this.is("||")) {
      this.advance();
      this.skipNl();
      a = { k: "bin", op: "||", a, b: this.and(p) };
    }
    return a;
  }
  private and(p: boolean): Expr {
    let a = this.matchExpr(p);
    while (this.is("&&")) {
      this.advance();
      this.skipNl();
      a = { k: "bin", op: "&&", a, b: this.matchExpr(p) };
    }
    return a;
  }
  private matchExpr(p: boolean): Expr {
    let a = this.compare(p);
    while (this.is("~") || this.is("!~")) {
      const neg = (this.advance() as { v: string }).v === "!~";
      a = { k: "match", neg, a, re: this.compare(p) };
    }
    return a;
  }
  private compare(p: boolean): Expr {
    const a = this.concat();
    const t = this.tok;
    if (t.t === "op" && ["<", "<=", "==", "!=", ">="].concat(p ? [] : [">"]).includes(t.v)) {
      this.advance();
      return { k: "bin", op: t.v, a, b: this.concat() };
    }
    return a;
  }
  private startsOperand(): boolean {
    const t = this.tok;
    if (t.t === "num" || t.t === "str") return true;
    if (t.t === "name") return !["print", "printf", "BEGIN", "END"].includes(t.v);
    return t.t === "op" && (t.v === "$" || t.v === "(");
  }
  private concat(): Expr {
    let a = this.additive();
    while (this.startsOperand()) a = { k: "bin", op: "concat", a, b: this.additive() };
    return a;
  }
  private additive(): Expr {
    let a = this.mult();
    while (this.is("+") || this.is("-")) {
      const op = (this.advance() as { v: string }).v;
      a = { k: "bin", op, a, b: this.mult() };
    }
    return a;
  }
  private mult(): Expr {
    let a = this.unary();
    while (this.is("*") || this.is("/") || this.is("%")) {
      const op = (this.advance() as { v: string }).v;
      a = { k: "bin", op, a, b: this.unary() };
    }
    return a;
  }
  private unary(): Expr {
    if (this.grouped === null && (this.is("!") || this.is("-") || this.is("+"))) {
      const op = (this.advance() as { v: string }).v;
      return { k: "un", op, e: this.unary() };
    }
    return this.postfix();
  }
  private postfix(): Expr {
    if (this.grouped === null && (this.is("++") || this.is("--"))) {
      const delta = (this.advance() as { v: string }).v === "++" ? 1 : -1;
      const e = this.postfix();
      if (e.k === "field") throw unsupported("assignment to fields");
      if (e.k !== "var") throw syntax(show(this.tok));
      return { k: "incr", name: e.name, delta, prefix: true };
    }
    const e = this.primary();
    if (this.is("^")) throw unsupported("^");
    if (this.is("++") || this.is("--")) {
      if (e.k === "field") throw unsupported("assignment to fields");
      if (e.k === "var") return { k: "incr", name: e.name, delta: (this.advance() as { v: string }).v === "++" ? 1 : -1, prefix: false };
    }
    return e;
  }
  private primary(): Expr {
    if (this.grouped !== null) {
      const e = this.grouped;
      this.grouped = null;
      return e;
    }
    const shown = show(this.tok);
    const t = this.advance();
    if (t.t === "num") return { k: "num", v: t.v };
    if (t.t === "str") return { k: "str", v: t.v };
    if (t.t === "re") return { k: "re", re: regex(t.v) };
    if (t.t === "op" && t.v === "$") return { k: "field", e: this.primary() };
    if (t.t === "op" && t.v === "(") {
      const e = this.expr(false);
      this.expect(")");
      return e;
    }
    if (t.t === "op" && t.v === "[") throw unsupported("arrays");
    if (t.t === "name") {
      if (KEYWORDS.has(t.v)) throw unsupported(t.v);
      if (BUILTINS.has(t.v)) throw unsupported(`${t.v}()`);
      if (SPECIAL_VARS.has(t.v)) throw unsupported(t.v);
      if (["print", "printf", "BEGIN", "END"].includes(t.v)) throw syntax(t.v);
      if (this.is("(")) throw unsupported(`${t.v}()`);
      if (this.is("[")) throw unsupported("arrays");
      return { k: "var", name: t.v };
    }
    throw syntax(shown);
  }
}

// --- values ---

const NUMERIC = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?\s*$/;
const strOf = (v: Val): string => (v === undefined ? "" : typeof v === "string" ? v : v instanceof StrNum ? v.s : Number.isInteger(v) && Math.abs(v) < 1e16 ? String(v) : String(Number(v.toPrecision(6))));
function numOf(v: Val): number {
  if (typeof v === "number") return v;
  const m = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(strOf(v));
  return m ? Number(m[0]) : 0;
}
const numLike = (v: Val): boolean => typeof v === "number" || v === undefined || (v instanceof StrNum && NUMERIC.test(v.s));
function truthy(v: Val): boolean {
  if (typeof v === "number") return v !== 0;
  if (v instanceof StrNum) return NUMERIC.test(v.s) ? numOf(v) !== 0 : v.s !== "";
  return v !== undefined && v !== "";
}
function compare(a: Val, b: Val): number {
  if (numLike(a) && numLike(b)) return Math.sign(numOf(a) - numOf(b));
  const x = strOf(a);
  const y = strOf(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
function arith(op: string, a: Val, b: Val): number {
  const x = numOf(a);
  const y = numOf(b);
  if ((op === "/" || op === "%") && y === 0) throw new AwkError("awk: division by zero");
  return op === "+" ? x + y : op === "-" ? x - y : op === "*" ? x * y : op === "/" ? x / y : x % y;
}

/** printf: `%s %d %i %f %x %X %c %%` with flags `- 0 + space`, width and precision. */
function sprintf(fmt: string, args: Val[]): string {
  let k = 0;
  return fmt.replace(/%([-0 +#]*)(\d*)(?:\.(\d+))?([a-zA-Z%])/g, (_all, flags: string, width: string, prec: string | undefined, conv: string) => {
    if (conv === "%") return "%";
    if (!"sdifxXc".includes(conv)) throw unsupported(`printf %${conv}`);
    const v = args[k++];
    let body: string;
    if (conv === "s") body = prec === undefined ? strOf(v) : strOf(v).slice(0, Number(prec));
    else if (conv === "c") body = typeof v === "number" ? String.fromCharCode(v) : strOf(v).slice(0, 1);
    else if (conv === "f") {
      const n = numOf(v);
      body = `${n < 0 ? "-" : flags.includes("+") ? "+" : flags.includes(" ") ? " " : ""}${Math.abs(n).toFixed(prec === undefined ? 6 : Number(prec))}`;
    } else if (conv === "x" || conv === "X") {
      const hex = (Math.trunc(numOf(v)) >>> 0).toString(16);
      body = conv === "X" ? hex.toUpperCase() : hex;
    } else {
      const n = Math.trunc(numOf(v));
      body = `${n < 0 ? "-" : flags.includes("+") ? "+" : flags.includes(" ") ? " " : ""}${String(Math.abs(n)).padStart(Number(prec ?? 0), "0")}`;
    }
    const w = Number(width || 0);
    if (body.length >= w) return body;
    if (flags.includes("-")) return body.padEnd(w);
    if (flags.includes("0") && conv !== "s" && conv !== "c") {
      const sign = /^[-+ ]/.test(body) ? body[0]! : "";
      return sign + body.slice(sign.length).padStart(w - sign.length, "0");
    }
    return body.padStart(w);
  });
}

function splitFields(line: string, fs: string): string[] {
  if (fs === " ") {
    const t = line.trim();
    return t === "" ? [] : t.split(/[ \t\n]+/);
  }
  if (line === "") return [];
  if (fs.length === 1 && fs !== "\\") return line.split(fs);
  return splitAt(line, regex(fs));
}

/** The text between matches of `re`; unlike `String.split`, groups in `re` are not spliced into the result. */
function splitAt(line: string, re: RegExp): string[] {
  const fields: string[] = [];
  let from = 0;
  for (const m of line.matchAll(new RegExp(re.source, `${re.flags}g`))) {
    if (m[0] === "") continue;
    fields.push(line.slice(from, m.index));
    from = m.index + m[0].length;
  }
  fields.push(line.slice(from));
  return fields;
}

class Interp {
  private vars = new Map<string, Val>([["FS", " "], ["OFS", " "], ["ORS", "\n"]]);
  private fields: string[] = [""];
  private nr = 0;
  out = "";

  set(name: string, v: Val): void {
    if (name === "NF") throw unsupported("assignment to NF");
    if (name === "NR") this.nr = numOf(v);
    else this.vars.set(name, v);
  }
  get(name: string): Val {
    if (name === "NR") return this.nr;
    if (name === "NF") return this.fields.length - 1;
    return this.vars.get(name);
  }
  record(line: string): void {
    this.nr++;
    this.fields = [line, ...splitFields(line, strOf(this.vars.get("FS")))];
  }
  printRecord(): void {
    this.out += this.fields[0]! + strOf(this.get("ORS"));
  }

  eval(e: Expr): Val {
    switch (e.k) {
      case "num":
      case "str":
        return e.v;
      case "re":
        return e.re.test(this.fields[0]!) ? 1 : 0;
      case "var":
        return this.get(e.name);
      case "field": {
        const n = Math.trunc(numOf(this.eval(e.e)));
        if (n < 0) throw new AwkError(`awk: trying to access out of range field ${n}`);
        return new StrNum(this.fields[n] ?? "");
      }
      case "un": {
        const v = this.eval(e.e);
        return e.op === "!" ? (truthy(v) ? 0 : 1) : e.op === "-" ? -numOf(v) : numOf(v);
      }
      case "match": {
        const s = strOf(this.eval(e.a));
        const re = e.re.k === "re" ? e.re.re : regex(strOf(this.eval(e.re)));
        return re.test(s) !== e.neg ? 1 : 0;
      }
      case "assign": {
        const v = this.eval(e.e);
        const nv = e.op === "=" ? v : arith(e.op[0]!, this.get(e.name), v);
        this.set(e.name, nv);
        return nv;
      }
      case "incr": {
        const old = numOf(this.get(e.name));
        this.set(e.name, old + e.delta);
        return e.prefix ? old + e.delta : old;
      }
      case "bin": {
        if (e.op === "&&") return truthy(this.eval(e.a)) && truthy(this.eval(e.b)) ? 1 : 0;
        if (e.op === "||") return truthy(this.eval(e.a)) || truthy(this.eval(e.b)) ? 1 : 0;
        const a = this.eval(e.a);
        const b = this.eval(e.b);
        if (e.op === "concat") return strOf(a) + strOf(b);
        if ("+-*/%".includes(e.op)) return arith(e.op, a, b);
        const c = compare(a, b);
        const r = e.op === "<" ? c < 0 : e.op === "<=" ? c <= 0 : e.op === ">" ? c > 0 : e.op === ">=" ? c >= 0 : e.op === "==" ? c === 0 : c !== 0;
        return r ? 1 : 0;
      }
    }
  }

  exec(stmts: readonly Stmt[]): void {
    for (const s of stmts) {
      if (s.k === "expr") this.eval(s.e);
      else if (s.k === "print") this.out += (s.args.length === 0 ? this.fields[0]! : s.args.map((a) => strOf(this.eval(a))).join(strOf(this.get("OFS")))) + strOf(this.get("ORS"));
      else {
        const [fmt, ...rest] = s.args.map((a) => this.eval(a));
        this.out += sprintf(strOf(fmt), rest);
      }
    }
  }
}

function run(items: readonly Item[], fs: string | null, assigns: readonly [string, string][], lines: readonly string[]): string {
  const it = new Interp();
  if (fs !== null) it.set("FS", fs);
  for (const [n, v] of assigns) it.set(n, new StrNum(v));
  for (const i of items) if (i.pattern === "BEGIN") it.exec(i.action!);
  const main = items.filter((i) => i.pattern !== "BEGIN" && i.pattern !== "END");
  const ends = items.filter((i) => i.pattern === "END");
  if (main.length > 0 || ends.length > 0) {
    for (const line of lines) {
      it.record(line);
      for (const i of main) {
        if (i.pattern !== null && !truthy(it.eval(i.pattern as Expr))) continue;
        if (i.action) it.exec(i.action);
        else it.printRecord();
      }
    }
  }
  for (const i of ends) it.exec(i.action!);
  return it.out;
}

/** `\t`, `\n`, `\\` in -F and -v values; `-Ft` is a tab (POSIX). */
const unescape = (s: string): string => s.replace(/\\([nt\\])/g, (_m, c: string) => ESC[c]!);
const USAGE: CommandOut = { out: [], err: ["usage: awk [-F value] [-v var=value] [--] 'program text' [file ...]"], code: 2 };
const failed = (e: unknown): CommandOut => {
  if (e instanceof AwkError) return { out: [], err: [e.message], code: 2 };
  throw e;
};

export const awk: Command = (args, ctx, input) => {
  let fs: string | null = null;
  const assigns: [string, string][] = [];
  let program: string | undefined;
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (program !== undefined) files.push(a);
    else if (a === "--") {
      program = args[++i];
      if (program === undefined) return USAGE;
    } else if (a.startsWith("-F")) {
      const v = a.length > 2 ? a.slice(2) : args[++i];
      if (v === undefined) return USAGE;
      fs = v === "t" ? "\t" : unescape(v);
    } else if (a.startsWith("-v")) {
      const v = a.length > 2 ? a.slice(2) : args[++i];
      const m = v === undefined ? null : /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(v);
      if (!m) return { out: [], err: [`awk: improper assignment: -v ${v ?? ""}`], code: 2 };
      assigns.push([m[1]!, unescape(m[2]!)]);
    } else if (a.startsWith("-") && a.length > 1) return { out: [], err: [`awk: not an option: ${a}`], code: 2 };
    else program = a;
  }
  if (program === undefined) return USAGE;
  let items: Item[];
  try {
    items = new Parser(new Lexer(program)).program();
  } catch (e) {
    return failed(e);
  }
  let lines: string[] = [];
  if (items.some((i) => i.pattern !== "BEGIN")) {
    const src = inputOf("awk", files, ctx, input, (name, why) => `awk: cannot open ${name} (${why})`);
    if (typeof src === "string") return { out: [], err: [src], code: 2 };
    if (src.errors.length > 0) return { out: [], err: src.errors.slice(0, 1), code: 2 };
    lines = src.sources.flatMap((s) => s.lines);
  }
  try {
    const text = run(items, fs, assigns, lines);
    return { out: fileLines(text), err: [], code: 0, ...(text !== "" && !text.endsWith("\n") ? { noNewline: true } : {}) };
  } catch (e) {
    return failed(e);
  }
};
