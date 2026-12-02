import { parseIpv4, parseIpv6, type IpAddr } from "@bgp-tycoon/net";

/** A BIRD-style diagnostic: the first problem stops compilation, as in BIRD. */
export interface Diagnostic {
  line: number;
  col: number;
  /** `unsupported`: valid BIRD the game does not model. */
  kind: "syntax" | "semantic" | "unsupported";
  message: string;
}

export class BirdError extends Error {
  constructor(readonly diag: Diagnostic) {
    super(`${diag.line}:${diag.col} ${diag.message}`);
  }
}

export interface Pos {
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
const PUNCT1 = ";{}()[],=~!<>+-*?./:";

export const fail = (pos: Pos, message: string, kind: Diagnostic["kind"] = "semantic"): never => {
  throw new BirdError({ line: pos.line, col: pos.col, kind, message });
};

/** Tokenises a BIRD configuration. Comments: `#` to end of line, and `/* … *\/`. */
export function lex(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const pos = (at: number): Pos => ({ line, col: at - lineStart + 1 });
  const advanceLines = (from: number, to: number): void => {
    for (let k = from; k < to; k++) {
      if (src[k] === "\n") {
        line++;
        lineStart = k + 1;
      }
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
  out.push({ ...pos(i), t: "eof", text: "" });
  return out;
}
