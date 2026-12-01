import type { Diagnostic, DiagnosticKind, IpAddr, Prefix } from "@bgp-tycoon/core";
import { IpError, formatPrefix, parseIp, parsePrefix, prefixOf } from "@bgp-tycoon/core";

interface TokenBase { line: number; col: number; text: string }
export type Token =
  | (TokenBase & { kind: "ident" | "punct" | "eof" })
  | (TokenBase & { kind: "number"; value: number })
  | (TokenBase & { kind: "ip"; value: IpAddr })
  | (TokenBase & { kind: "prefix"; value: Prefix })
  | (TokenBase & { kind: "string"; value: string });

export interface LexResult { tokens: Token[]; diagnostics: Diagnostic[] }

/** Longest first: `[=` and `=]` open and close BGP path masks, as in BIRD's lexer. */
const PUNCT = ["[=", "=]", "..", "==", "!=", "<=", ">=", "!~", "&&", "||", "->", "{", "}", "(", ")", "[", "]", ";", ",", ".", "=", "<", ">", "~", "!", "+", "-", "*", "/", ":", "?"];
const IDENT = /[A-Za-z_][A-Za-z0-9_]*/y;
/** At least two colons; the parse decides validity. A trailing dotted quad is allowed (`::ffff:1.2.3.4`). */
const IP6 = /(?:[0-9A-Fa-f]{0,4}:){2,7}(?:\d+\.\d+\.\d+\.\d+|[0-9A-Fa-f]{0,4})/y;
const DOTTED = /\d+(?:\.\d+)+/y;
const HEX = /0[xX][0-9A-Fa-f]+/y;
const DEC = /\d+/y;
const PXLEN = /\/(\d+)/y;
const ZONE = /%[A-Za-z0-9_.-]*/y;

function match(re: RegExp, text: string, at: number): string | null {
  re.lastIndex = at;
  const m = re.exec(text);
  return m ? m[0] : null;
}

export function lex(text: string, file: string): LexResult {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const diag = (l: number, c: number, kind: DiagnosticKind, message: string) =>
    diagnostics.push({ file, line: l, col: c, severity: "error", kind, message });
  const advance = (to: number) => {
    for (let k = i; k < to; k++) {
      if (text.charCodeAt(k) === 10) { line++; lineStart = k + 1; }
    }
    i = to;
  };
  const isIdentChar = (k: number) => k < text.length && /[A-Za-z0-9_]/.test(text[k]!);

  while (i < text.length) {
    const ch = text[i]!;
    const col = i - lineStart + 1;
    const startLine = line;
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") { advance(i + 1); continue; }
    if (ch === "#") {
      let k = text.indexOf("\n", i);
      if (k < 0) k = text.length;
      advance(k);
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const k = text.indexOf("*/", i + 2);
      if (k < 0) { diag(startLine, col, "syntax", "unterminated comment"); advance(text.length); break; }
      advance(k + 2);
      continue;
    }
    if (ch === '"') {
      let k = i + 1;
      let value = "";
      let closed = false;
      while (k < text.length) {
        const c = text[k]!;
        if (c === "\n") break;
        if (c === "\\" && k + 1 < text.length && text[k + 1] !== "\n") { value += text[k + 1]; k += 2; continue; }
        if (c === '"') { closed = true; k++; break; }
        value += c;
        k++;
      }
      if (!closed) { diag(startLine, col, "syntax", "unterminated string"); advance(k); continue; }
      tokens.push({ kind: "string", text: text.slice(i, k), value, line: startLine, col });
      advance(k);
      continue;
    }
    // IPv6 before numbers and identifiers: `2001:db8::1`, `fe80::1`, `::`.
    const v6 = /[0-9A-Fa-f:]/.test(ch) ? match(IP6, text, i) : null;
    if (v6 !== null && !(v6.startsWith(":") && !v6.startsWith("::"))) {
      let end = i + v6.length;
      let addr: IpAddr | null = null;
      try { addr = parseIp(v6); } catch (e) { if (!(e instanceof IpError)) throw e; }
      if (addr === null || addr.af !== 6 || isIdentChar(end)) {
        while (isIdentChar(end) || text[end] === ":") end++;
        diag(startLine, col, "syntax", "invalid IPv6 address");
        // A placeholder keeps the parser from reporting a second error for the same text.
        tokens.push({ kind: "ip", text: text.slice(i, end), value: { af: 6, v: 0n }, line: startLine, col });
        advance(end);
        continue;
      }
      const zone = match(ZONE, text, end);
      if (zone !== null) {
        diagnostics.push({ file, line: startLine, col: col + v6.length, severity: "error", kind: "unsupported", message: "IPv6 zone identifiers are not supported by the game" });
        tokens.push({ kind: "ip", text: v6, value: addr, line: startLine, col });
        advance(end + zone.length);
        continue;
      }
      pushAddr(v6, addr, end, startLine, col);
      continue;
    }
    if (ch >= "0" && ch <= "9") {
      const dotted = match(DOTTED, text, i);
      if (dotted !== null) {
        const end = i + dotted.length;
        let addr: IpAddr | null = null;
        if (dotted.split(".").length === 4) {
          try { addr = parseIp(dotted); } catch (e) { if (!(e instanceof IpError)) throw e; }
        }
        if (addr === null) {
          diag(startLine, col, "syntax", "invalid IPv4 address");
          tokens.push({ kind: "ip", text: dotted, value: { af: 4, v: 0 }, line: startLine, col });
          advance(end);
          continue;
        }
        pushAddr(dotted, addr, end, startLine, col);
        continue;
      }
      const num = match(HEX, text, i) ?? match(DEC, text, i)!;
      const value = Number(num);
      if (value > 0xffffffff) diag(startLine, col, "syntax", "Number out of range");
      tokens.push({ kind: "number", text: num, value: value >>> 0, line: startLine, col });
      advance(i + num.length);
      continue;
    }
    const id = match(IDENT, text, i);
    if (id !== null) {
      tokens.push({ kind: "ident", text: id, line: startLine, col });
      advance(i + id.length);
      continue;
    }
    const p = PUNCT.find((s) => text.startsWith(s, i));
    if (p !== undefined) {
      tokens.push({ kind: "punct", text: p, line: startLine, col });
      advance(i + p.length);
      continue;
    }
    diag(startLine, col, "syntax", `unexpected character '${ch}'`);
    advance(i + 1);
  }
  tokens.push({ kind: "eof", text: "", line, col: i - lineStart + 1 });
  return { tokens, diagnostics };

  /** An address, or a prefix when `/len` follows. */
  function pushAddr(addrText: string, addr: IpAddr, end: number, l: number, c: number): void {
    const px = match(PXLEN, text, end);
    if (px === null) {
      tokens.push({ kind: "ip", text: addrText, value: addr, line: l, col: c });
      advance(end);
      return;
    }
    const full = addrText + px;
    const len = Number(px.slice(1));
    const max = addr.af === 4 ? 32 : 128;
    advance(end + px.length);
    if (len > max) {
      diag(l, c, "syntax", `Invalid prefix length ${len}`);
      tokens.push({ kind: "prefix", text: full, value: prefixOf(addr, max), line: l, col: c });
      return;
    }
    try {
      tokens.push({ kind: "prefix", text: full, value: parsePrefix(full), line: l, col: c });
    } catch (e) {
      if (!(e instanceof IpError)) throw e;
      const fixed = parsePrefix(full, { normalize: true });
      diag(l, c, "syntax", `Invalid IPv${addr.af} prefix ${full}, maybe you wanted ${formatPrefix(fixed)}`);
      tokens.push({ kind: "prefix", text: full, value: fixed, line: l, col: c });
    }
  }
}
