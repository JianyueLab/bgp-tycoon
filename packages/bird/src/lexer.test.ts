import { expect, test } from "bun:test";
import { formatIp, formatPrefix } from "@bgp-tycoon/core";
import { lex, type Token } from "./lexer.ts";

const show = (t: Token): string => {
  switch (t.kind) {
    case "ip": return `ip:${formatIp(t.value)}`;
    case "prefix": return `prefix:${formatPrefix(t.value)}`;
    case "number": return `num:${t.value}`;
    case "string": return `str:${t.value}`;
    default: return `${t.kind}:${t.text}`;
  }
};
const kinds = (src: string) => lex(src, "bird.conf").tokens.map(show);
const diags = (src: string) => lex(src, "bird.conf").diagnostics.map((d) => `${d.line}:${d.col} ${d.kind} ${d.message}`);

test("12-line sample: every token kind with positions", () => {
  const src = [
    "# comment line",
    "router id 192.0.2.1;",
    "define ASN = 0x10;   /* block",
    "   comment */",
    'filter f { if net ~ [ 10.0.0.0/8+, 2001:db8::/32{48,64} ] then accept "ok"; }',
    "x = (1, 2) && a || !b;",
    "a == b != c <= d >= e < f > g;",
    "p ~ [= * 64600 ? 3..5 * =]; q !~ r;",
    "a + b - c * d / e;",
    "function g() -> int { return 1; }",
    "c: d.len ;",
    "",
  ].join("\n");
  const { tokens, diagnostics } = lex(src, "bird.conf");
  expect(diagnostics).toEqual([]);
  const at = (text: string) => tokens.filter((t) => t.text === text).map((t) => `${t.line}:${t.col}`);
  expect(at("router")).toEqual(["2:1"]);
  expect(at("192.0.2.1")).toEqual(["2:11"]);
  expect(tokens.find((t) => t.text === "0x10")).toMatchObject({ kind: "number", value: 16, line: 3, col: 14 });
  expect(at("filter")).toEqual(["5:1"]);
  expect(at("2001:db8::/32")).toEqual(["5:36"]);
  expect(at('"ok"')).toEqual(["5:71"]);
  expect(at("->")).toEqual(["10:14"]);
  expect(at("[=")).toEqual(["8:5"]);
  expect(at("=]")).toEqual(["8:25"]);
  expect(tokens.at(-1)).toMatchObject({ kind: "eof", line: 12, col: 1 });
  const all = new Set(tokens.map((t) => (t.kind === "punct" ? t.text : t.kind)));
  for (const k of ["ident", "number", "ip", "prefix", "string", "eof", "{", "}", "(", ")", "[", "]", ";", ",", ".", "=", "==", "!=", "<", ">", "<=", ">=", "~", "!~", "&&", "||", "!", "+", "-", "*", "/", ":", "..", "?", "[=", "=]", "->"]) {
    expect(all.has(k)).toBe(true);
  }
});

test("IPv6 forms", () => {
  expect(kinds("2001:db8::1 :: fe80::1 ::ffff:1.2.3.4 2001:db8:0:0:0:0:0:1")).toEqual([
    "ip:2001:db8::1", "ip:::", "ip:fe80::1", "ip:::ffff:102:304", "ip:2001:db8::1", "eof:",
  ]);
});

test("IPv6 zone suffix is unsupported", () => {
  const r = lex("neighbor fe80::1%eth0 as 1;", "bird.conf");
  expect(r.diagnostics).toEqual([{ file: "bird.conf", line: 1, col: 17, severity: "error", kind: "unsupported", message: "IPv6 zone identifiers are not supported by the game" }]);
  expect(r.tokens.map(show)).toEqual(["ident:neighbor", "ip:fe80::1", "ident:as", "num:1", "punct:;", "eof:"]);
});

test("prefixes and prefix-set modifiers", () => {
  expect(kinds("10.0.0.0/8 2001:db8::/32")).toEqual(["prefix:10.0.0.0/8", "prefix:2001:db8::/32", "eof:"]);
  expect(kinds("10.0.0.0/8+ 10.0.0.0/8- 10.0.0.0/8{24,32}")).toEqual([
    "prefix:10.0.0.0/8", "punct:+", "prefix:10.0.0.0/8", "punct:-",
    "prefix:10.0.0.0/8", "punct:{", "num:24", "punct:,", "num:32", "punct:}", "eof:",
  ]);
});

test("ranges, method calls on literals and case labels", () => {
  expect(kinds("5..10 1.2.3.4.mask(8) 1: else:")).toEqual([
    "num:5", "punct:..", "num:10", "ip:1.2.3.4", "punct:.", "ident:mask", "punct:(", "num:8", "punct:)",
    "num:1", "punct::", "ident:else", "punct::", "eof:",
  ]);
});

test("comment forms", () => {
  expect(kinds("a # x y\nb /* c\n d */ c")).toEqual(["ident:a", "ident:b", "ident:c", "eof:"]);
});

test("string escapes", () => {
  expect(kinds('"a\\"b"')).toEqual(['str:a"b', "eof:"]);
});

test("unterminated string and comment", () => {
  expect(diags('x = "abc\ny;')).toEqual(["1:5 syntax unterminated string"]);
  expect(diags("a\n  /* never closed")).toEqual(["2:3 syntax unterminated comment"]);
});

test("invalid addresses and prefixes", () => {
  expect(diags("router id 1.2.3;")).toEqual(["1:11 syntax invalid IPv4 address"]);
  expect(diags("1.2.3.256")).toEqual(["1:1 syntax invalid IPv4 address"]);
  expect(diags("10.0.0.0/33")).toEqual(["1:1 syntax Invalid prefix length 33"]);
  expect(diags("10.0.0.1/8")).toEqual(["1:1 syntax Invalid IPv4 prefix 10.0.0.1/8, maybe you wanted 10.0.0.0/8"]);
  expect(diags("1:2:3::4::5")).toEqual(["1:1 syntax invalid IPv6 address"]);
});

test("invalid literals leave a placeholder token so the parser does not report them twice", () => {
  expect(kinds("1.2.3; 1:2:3::4::5; 10.0.0.0/33; 10.0.0.1/8;")).toEqual([
    "ip:0.0.0.0", "punct:;", "ip:::", "punct:;", "prefix:10.0.0.0/32", "punct:;", "prefix:10.0.0.0/8", "punct:;", "eof:",
  ]);
});

test("unknown characters", () => {
  expect(diags("a $ b")).toEqual(["1:3 syntax unexpected character '$'"]);
});
