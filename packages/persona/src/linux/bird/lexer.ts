import { parseIpv4, parseIpv6, type IpAddr } from "@bgp-tycoon/net";
import { BIRD_CONF, dirOf, isDir, resolvePath, type Files } from "../fs.ts";

/** A BIRD-style diagnostic: the first problem stops compilation, as in BIRD. */
export interface Diagnostic {
  /** The included file the problem is in; absent for the main file. */
  file?: string;
  line: number;
  col: number;
  /** `unsupported`: valid BIRD the game does not model. */
  kind: "syntax" | "semantic" | "unsupported";
  message: string;
}

export class BirdError extends Error {
  constructor(readonly diag: Diagnostic) {
    super(`${diag.file === undefined ? "" : `${diag.file}:`}${diag.line}:${diag.col} ${diag.message}`);
  }
}

export interface Pos {
  /** The included file; absent for the main file. */
  file?: string;
  line: number;
  col: number;
}

export type Token = Pos &
  (
    | { t: "num"; v: number; text: string }
    | { t: "ip"; v: IpAddr; text: string }
    /** Address with length; host bits are checked where a network is expected. */
    | { t: "prefix"; addr: IpAddr; len: number; text: string }
    | { t: "str"; v: string; text: string }
    | { t: "sym"; v: string; text: string }
    | { t: "punct"; v: string; text: string }
    | { t: "eof"; text: "" }
  );

const PUNCT2 = ["!~", "!=", "==", "<=", ">=", "&&", "||", "[=", "=]", "->"];
const PUNCT1 = ";{}()[],=~!<>+-*?./:%";
/** BIRD's MAX_INCLUDE_DEPTH: files open at once, the main file included. */
const MAX_INCLUDE_DEPTH = 8;

export const fail = (pos: Pos, message: string, kind: Diagnostic["kind"] = "semantic"): never => {
  throw new BirdError({ ...(pos.file === undefined ? {} : { file: pos.file }), line: pos.line, col: pos.col, kind, message });
};

/** Where `include` reads from: the main file's path (relative includes resolve against its directory) and the files. */
export interface IncludeSource {
  path: string;
  files: Readonly<Files>;
}

export interface Lexed {
  tokens: Token[];
  /** Files read by `include`, in first-read order. */
  included: string[];
}

/** Files matching a shell pattern with `*` and `?`, sorted by path. Wildcards never match `/` or a leading `.`. */
function globFiles(files: Readonly<Files>, pattern: string): string[] {
  const body = pattern
    .split("/")
    .map((seg) => (/^[*?]/.test(seg) ? "(?!\\.)" : "") + seg.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]"))
    .join("/");
  const re = new RegExp(`^${body}$`);
  return Object.keys(files)
    .filter((k) => !k.endsWith("/") && re.test(k))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Tokenises a BIRD configuration. Comments: `#` to end of line, and `/* … *\/`. As in BIRD, a line that starts with
 * `include "PATH";` is replaced by the tokens of the files PATH names: relative to the including file's directory,
 * with `*` and `?` wildcards (no match is fine; a missing plain path is an error).
 */
export function lex(src: string, source: IncludeSource = { path: BIRD_CONF, files: {} }): Lexed {
  const out: Token[] = [];
  const included: string[] = [];
  /** `stack`: files being read, the main file first; `file` is absent for the main file. */
  const lexFile = (src: string, file: string | undefined, stack: string[]): void => {
    let i = 0;
    let line = 1;
    let lineStart = 0;
    const pos = (at: number): Pos => (file === undefined ? { line, col: at - lineStart + 1 } : { file, line, col: at - lineStart + 1 });
    const advanceLines = (from: number, to: number): void => {
      for (let k = from; k < to; k++) {
        if (src[k] === "\n") {
          line++;
          lineStart = k + 1;
        }
      }
    };
    const include = (arg: string, p: Pos): void => {
      if (arg === "") fail(p, "Include with empty argument");
      if (stack.length >= MAX_INCLUDE_DEPTH) fail(p, "Max include depth reached");
      if (arg.includes("[")) fail(p, "include patterns with [ ]: not supported by the game; use * or ?", "unsupported");
      const pattern = resolvePath("/", arg.startsWith("/") ? arg : `${dirOf(stack.at(-1)!)}/${arg}`);
      const paths = /[*?]/.test(arg) ? globFiles(source.files, pattern) : [pattern];
      for (const path of paths) {
        if (stack.includes(path)) fail(p, `Max include depth reached (include loop through ${path})`);
        const text = Object.hasOwn(source.files, path) ? source.files[path] : undefined;
        if (text === undefined) fail(p, `Unable to open included file ${path}: ${isDir(source.files, path) ? "Is a directory" : "No such file or directory"}`);
        if (!included.includes(path)) included.push(path);
        lexFile(text!, path, [...stack, path]);
      }
    };
    while (i < src.length) {
      const c = src[i]!;
      if (c === "\n" || c === " " || c === "\t" || c === "\r") {
        advanceLines(i, i + 1);
        i++;
        continue;
      }
      if (c === "#") {
        while (i < src.length && src[i] !== "\n") i++;
        continue;
      }
      if (c === "/" && src[i + 1] === "*") {
        const start = pos(i);
        const end = src.indexOf("*/", i + 2);
        if (end === -1) fail(start, "Unclosed comment", "syntax");
        advanceLines(i, end + 2);
        i = end + 2;
        continue;
      }
      const p = pos(i);
      // BIRD's lexer rule: `^{WHITE}*include{WHITE}*\".*\"{WHITE}*;`, so only at the start of a line.
      if (c === "i" && /^[ \t]*$/.test(src.slice(lineStart, i))) {
        const eol = src.indexOf("\n", i);
        const inc = /^include[ \t]*"(.*)"[ \t]*;/.exec(src.slice(i, eol === -1 ? src.length : eol));
        if (inc) {
          include(inc[1]!, p);
          i += inc[0].length;
          continue;
        }
      }
      if (c === '"') {
        let j = i + 1;
        let v = "";
        for (; j < src.length && src[j] !== '"' && src[j] !== "\n"; j++) {
          if (src[j] === "\\" && j + 1 < src.length) j++;
          v += src[j];
        }
        if (src[j] !== '"') fail(p, "Unterminated string", "syntax");
        out.push({ ...p, t: "str", v, text: src.slice(i, j + 1) });
        i = j + 1;
        continue;
      }
      const rest = src.slice(i);
      // IPv6 needs a colon after only hex digits; this cannot collide with symbols in BIRD syntax.
      const v6 = /^[0-9a-fA-F]*:[0-9a-fA-F:.]*/.exec(rest);
      const v4 = /^\d+\.\d+\.\d+\.\d+/.exec(rest);
      let addr: { v: IpAddr; text: string } | null = null;
      // A word with one trailing colon (`1:` in a case label) is a number or symbol and a ':', not an address.
      if (v6 && v6[0].length > 1 && !/^[0-9a-fA-F]*:$/.test(v6[0])) {
        const text = v6[0];
        const a = parseIpv6(text);
        if (a === null) fail(p, `Invalid IPv6 address ${text}`);
        addr = { v: a!, text };
      }
      if (!addr && v4) {
        const a = parseIpv4(v4[0]);
        if (a === null) fail(p, `Invalid IPv4 address ${v4[0]}`);
        addr = { v: a!, text: v4[0] };
      }
      if (addr) {
        i += addr.text.length;
        const len = /^\/(\d+)/.exec(src.slice(i));
        if (len) {
          const n = Number(len[1]);
          if (n > (typeof addr.v === "number" ? 32 : 128)) fail(p, `Invalid prefix length ${n}`);
          out.push({ ...p, t: "prefix", addr: addr.v, len: n, text: addr.text + len[0] });
          i += len[0].length;
        } else out.push({ ...p, t: "ip", v: addr.v, text: addr.text });
        continue;
      }
      const num = /^(0x[0-9a-fA-F]+|\d+)/.exec(rest);
      if (num) {
        out.push({ ...p, t: "num", v: Number(num[0]), text: num[0] });
        i += num[0].length;
        continue;
      }
      const sym = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
      if (sym) {
        out.push({ ...p, t: "sym", v: sym[0], text: sym[0] });
        i += sym[0].length;
        continue;
      }
      const two = rest.slice(0, 2);
      if (PUNCT2.includes(two)) {
        out.push({ ...p, t: "punct", v: two, text: two });
        i += 2;
        continue;
      }
      if (PUNCT1.includes(c)) {
        out.push({ ...p, t: "punct", v: c, text: c });
        i++;
        continue;
      }
      fail(p, `syntax error, unexpected '${c}'`, "syntax");
    }
    if (file === undefined) out.push({ ...pos(i), t: "eof", text: "" });
  };
  lexFile(src, undefined, [source.path]);
  return { tokens: out, included };
}
