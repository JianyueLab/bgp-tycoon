import { describe, expect, test } from "bun:test";
import { compileRegex } from "./regex.ts";

const m = (re: string, s: string, extended = false): boolean => compileRegex(re, { extended }).test(s);

describe("POSIX regex translation", () => {
  test("BRE: backslashed ( ) { } | + ? are operators, bare ones literal", () => {
    expect(m("a\\(b\\)\\{2\\}", "abb")).toBe(true);
    expect(m("(x)", "(x)")).toBe(true);
    expect(m("(x)", "x")).toBe(false);
    expect(m("a\\|b", "b")).toBe(true);
    expect(m("a|b", "a|b")).toBe(true);
    expect(m("a|b", "a")).toBe(false);
    expect(m("ab\\+c", "abbc")).toBe(true);
    expect(m("ab+c", "ab+c")).toBe(true);
    expect(m("ab+c", "abbc")).toBe(false);
    expect(m("colou\\?r", "color")).toBe(true);
    expect(m("x\\{2,\\}", "xx")).toBe(true);
    expect(m("x{2}", "x{2}")).toBe(true);
  });

  test("ERE: the other way round", () => {
    expect(m("(ab)+", "abab", true)).toBe(true);
    expect(m("a|b", "b", true)).toBe(true);
    expect(m("\\(x\\)", "(x)", true)).toBe(true);
    expect(m("x{2}", "xx", true)).toBe(true);
    expect(m("x{", "x{", true)).toBe(true);
  });

  test("anchors, leading star, back-references, word boundaries", () => {
    expect(m("^a", "ab")).toBe(true);
    expect(m("a^", "a^")).toBe(true);
    expect(m("a$b", "a$b")).toBe(true);
    expect(m("b$", "ab")).toBe(true);
    expect(m("*a", "*a")).toBe(true);
    expect(m("\\(a\\)\\1", "aa")).toBe(true);
    expect(m("\\<eth", "x eth1")).toBe(true);
    expect(m("\\<th", "eth")).toBe(false);
    expect(m("eth1\\>", "eth1 up")).toBe(true);
  });

  test("bracket expressions and classes", () => {
    expect(m("[[:digit:]]\\+", "AS64500")).toBe(true);
    expect(m("^[[:upper:]]", "abc")).toBe(false);
    expect(m("[]x]", "]")).toBe(true);
    expect(m("[^a-c]", "abc")).toBe(false);
    expect(m("[a\\]", "\\")).toBe(true);
  });

  test("GNU error messages", () => {
    expect(() => compileRegex("a\\(b")).toThrow("Unmatched ( or \\(");
    expect(() => compileRegex("a\\)")).toThrow("Unmatched ) or \\)");
    expect(() => compileRegex("[abc")).toThrow("Unmatched [, [^, [:, [., or [=");
    expect(() => compileRegex("[[:nope:]]")).toThrow("Invalid character class name");
    expect(() => compileRegex("a\\")).toThrow("Trailing backslash");
    expect(() => compileRegex("(a", { extended: true })).toThrow("Unmatched ( or \\(");
  });
});
