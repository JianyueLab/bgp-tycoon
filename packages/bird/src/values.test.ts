import { describe, expect, test } from "bun:test";
import { parseIp, parsePrefix } from "@bgp-tycoon/core";
import type { PrefixMod } from "./ast.ts";
import { FilterError, type MaskPart, type Pair, type Value } from "./types.ts";
import {
  compareValues, formatValue, globMatch, inLcSet, inPairSet, inPrefixSet, listAdd, listRemove, maskMatches, matchTypesOk, matchValues,
  prefixPattern, valuesEqual,
} from "./values.ts";

const pat = (text: string) => {
  const m = /^([^+{-]+)(\+|-|\{(\d+),(\d+)\})?$/.exec(text)!;
  let mod: PrefixMod = { k: "exact" };
  if (m[2] === "+") mod = { k: "plus" };
  else if (m[2] === "-") mod = { k: "minus" };
  else if (m[2] !== undefined) mod = { k: "range", lo: Number(m[3]), hi: Number(m[4]) };
  return prefixPattern(parsePrefix(m[1]!), mod);
};

describe("prefix sets", () => {
  const cases: [string, string, boolean][] = [
    ["10.0.0.0/8", "10.0.0.0/8", true],
    ["10.0.0.0/8", "10.0.0.0/9", false],
    ["10.0.0.0/8", "11.0.0.0/8", false],
    ["10.0.0.0/8+", "10.0.0.0/8", true],
    ["10.0.0.0/8+", "10.20.0.0/16", true],
    ["10.0.0.0/8+", "10.1.2.3/32", true],
    ["10.0.0.0/8+", "10.0.0.0/7", false],
    ["10.0.0.0/8+", "11.0.0.0/16", false],
    ["10.0.0.0/8-", "10.0.0.0/8", true],
    ["10.0.0.0/8-", "10.0.0.0/7", true],
    ["10.0.0.0/8-", "0.0.0.0/0", true],
    ["10.0.0.0/8-", "10.0.0.0/9", false],
    ["1.0.0.0/8-", "1.0.0.0/16", false],
    ["1.2.3.4/32-", "1.2.0.0/16", true],
    ["1.2.3.4/32-", "1.3.0.0/16", false],
    ["10.0.0.0/8{16,24}", "10.1.0.0/16", true],
    ["10.0.0.0/8{16,24}", "10.1.1.0/24", true],
    ["10.0.0.0/8{16,24}", "10.0.0.0/15", false],
    ["10.0.0.0/8{16,24}", "10.1.1.0/25", false],
    ["10.0.0.0/8{16,24}", "10.0.0.0/8", false],
    ["1.0.0.0/8{15,17}", "1.2.0.0/16", true],
    ["0.0.0.0/0{20,24}", "192.0.2.0/24", true],
    ["0.0.0.0/0{20,24}", "192.0.2.0/25", false],
    ["0.0.0.0/0+", "0.0.0.0/0", true],
    ["0.0.0.0/0+", "203.0.113.7/32", true],
    ["0.0.0.0/0", "10.0.0.0/8", false],
    ["2001:db8::/32", "2001:db8::/32", true],
    ["2001:db8::/32+", "2001:db8:1::/48", true],
    ["2001:db8::/32+", "2001:db9::/48", false],
    ["2001:db8::/32{48,64}", "2001:db8:ff::/48", true],
    ["2001:db8::/32{48,64}", "2001:db8::/40", false],
    ["2001:db8::/32-", "2000::/3", true],
    ["::/0+", "2001:db8::1/128", true],
    ["::/0+", "10.0.0.0/8", false],
    ["0.0.0.0/0+", "2001:db8::/32", false],
  ];
  for (const [p, net, want] of cases) {
    test(`${net} ~ [${p}] is ${want}`, () => {
      expect(inPrefixSet(parsePrefix(net), [pat(p)])).toBe(want);
    });
  }
  test("a net matches a set when it matches any pattern", () => {
    expect(inPrefixSet(parsePrefix("2.0.0.0/7"), [pat("1.0.0.0/8"), pat("2.0.0.0/8+"), pat("3.0.0.0/8-")])).toBe(true);
    expect(inPrefixSet(parsePrefix("3.0.0.0/9"), [pat("1.0.0.0/8"), pat("2.0.0.0/8+"), pat("3.0.0.0/8-")])).toBe(false);
  });
});

describe("path masks", () => {
  const n = (v: number): MaskPart => ({ k: "asn", set: [[v, v]], plus: false });
  const any: MaskPart = { k: "any" };
  const one: MaskPart = { k: "one" };
  const cases: [string, MaskPart[], number[], boolean][] = [
    ["[= * 64600 * =]", [any, n(64600), any], [1, 64600, 2], true],
    ["[= * 64600 * =]", [any, n(64600), any], [64600], true],
    ["[= * 64600 * =]", [any, n(64600), any], [1, 2], false],
    ["[= 64512 ? =]", [n(64512), one], [64512, 7], true],
    ["[= 64512 ? =]", [n(64512), one], [64512], false],
    ["[= 64512 ? =]", [n(64512), one], [64512, 7, 8], false],
    ["[= * 3..5 =]", [any, { k: "asn", set: [[3, 5]], plus: false }], [9, 4], true],
    ["[= * 3..5 =]", [any, { k: "asn", set: [[3, 5]], plus: false }], [4, 9], false],
    ["[= =]", [], [], true],
    ["[= =]", [], [1], false],
    ["[= * =]", [any], [], true],
    ["[= 4 3 * =] (anchored at both ends)", [n(4), n(3), any], [4, 3, 2, 1], true],
    ["[= 3 * =]", [n(3), any], [4, 3, 2, 1], false],
    ["[= * 4 3 * =]", [any, n(4), n(3), any], [4, 3, 2, 1], true],
    ["[= * 4 5 * =]", [any, n(4), n(5), any], [4, 3, 2, 1], false],
    ["[= 1 2+ 3 =]", [n(1), { k: "asn", set: [[2, 2]], plus: true }, n(3)], [1, 2, 2, 2, 3], true],
    ["[= 1 2+ 3 =]", [n(1), { k: "asn", set: [[2, 2]], plus: true }, n(3)], [1, 3], false],
    ["[= 1 2+ 3 =]", [n(1), { k: "asn", set: [[2, 2]], plus: true }, n(3)], [1, 2, 4, 3], false],
    ["[= 1 2 [3, 5, 7] * =]", [n(1), n(2), { k: "asn", set: [[3, 3], [5, 5], [7, 7]], plus: false }, any], [1, 2, 5, 9], true],
    ["[= 1 2 [3, 5, 7] * =]", [n(1), n(2), { k: "asn", set: [[3, 3], [5, 5], [7, 7]], plus: false }, any], [1, 2, 4], false],
  ];
  for (const [name, mask, path, want] of cases) {
    test(`(${path.join(" ")}) ~ ${name} is ${want}`, () => {
      expect(maskMatches(path, mask)).toBe(want);
    });
  }
});

describe("community lists", () => {
  test("add keeps the list sorted and unique", () => {
    const l: Pair[] = [[65000, 2], [64512, 9]];
    expect(listAdd(l, [[65000, 1]])).toEqual([[64512, 9], [65000, 1], [65000, 2]]);
    expect(listAdd(l, [[65000, 2]])).toEqual([[64512, 9], [65000, 2]]);
    expect(listAdd([], [[3, 1], [1, 2], [3, 1]])).toEqual([[1, 2], [3, 1]]);
    expect(l).toEqual([[65000, 2], [64512, 9]]);
  });
  test("large communities compare all three fields", () => {
    expect(listAdd([[1, 2, 3]], [[1, 1, 9], [1, 2, 3], [0, 9, 9]])).toEqual([[0, 9, 9], [1, 1, 9], [1, 2, 3]]);
  });
  test("delete and filter keep order", () => {
    const l: Pair[] = [[1, 1], [2, 5], [2, 150], [3, 1]];
    const set = [{ a: [2, 2] as const, b: [100, 200] as const }];
    expect(listRemove(l, (p) => inPairSet(p, set))).toEqual([[1, 1], [2, 5], [3, 1]]);
    expect(listRemove(l, (p) => !inPairSet(p, set))).toEqual([[2, 150]]);
  });
});

describe("pair and lc sets", () => {
  test("pair set ranges and wildcards", () => {
    const set = [
      { a: [64512, 64512] as const, b: [0, 65535] as const },
      { a: [64513, 64513] as const, b: [100, 200] as const },
      { a: [0, 65535] as const, b: [7, 7] as const },
    ];
    expect(inPairSet([64512, 0], set)).toBe(true);
    expect(inPairSet([64512, 65535], set)).toBe(true);
    expect(inPairSet([64513, 150], set)).toBe(true);
    expect(inPairSet([64513, 201], set)).toBe(false);
    expect(inPairSet([1, 7], set)).toBe(true);
    expect(inPairSet([1, 8], set)).toBe(false);
  });
  test("lc sets", () => {
    const set = [{ a: [10, 10] as const, b: [20, 30] as const, c: [0, 0xffffffff] as const }];
    expect(inLcSet([10, 25, 99], set)).toBe(true);
    expect(inLcSet([10, 31, 99], set)).toBe(false);
  });
});

describe("comparison and match operators", () => {
  const int = (v: number): Value => ({ t: "int", v });
  const ip = (s: string): Value => ({ t: "ip", v: parseIp(s) });
  const px = (s: string): Value => ({ t: "prefix", v: parsePrefix(s) });
  test("equality is structural and type-checked", () => {
    expect(valuesEqual(int(1), int(1))).toBe(true);
    expect(valuesEqual({ t: "pair", v: [1, 2] }, { t: "pair", v: [1, 2] })).toBe(true);
    expect(valuesEqual({ t: "bgppath", v: [1, 2] }, { t: "bgppath", v: [1] })).toBe(false);
    expect(valuesEqual({ t: "enum", kind: "rts", v: "RTS_BGP" }, { t: "enum", kind: "rts", v: "RTS_BGP" })).toBe(true);
    expect(() => valuesEqual(int(1), { t: "bool", v: true })).toThrow(FilterError);
    expect(() => valuesEqual({ t: "enum", kind: "rts", v: "RTS_BGP" }, { t: "enum", kind: "roa", v: "ROA_VALID" })).toThrow(FilterError);
  });
  test("ordering", () => {
    expect(compareValues(int(1), int(2))).toBeLessThan(0);
    expect(compareValues(ip("10.0.0.2"), ip("10.0.0.1"))).toBeGreaterThan(0);
    expect(compareValues({ t: "string", v: "a" }, { t: "string", v: "b" })).toBeLessThan(0);
    expect(compareValues({ t: "pair", v: [1, 9] }, { t: "pair", v: [2, 0] })).toBeLessThan(0);
    expect(() => compareValues({ t: "bool", v: true }, { t: "bool", v: false })).toThrow(FilterError);
  });
  test("match combinations from BIRD 2 user guide §5.3", () => {
    expect(matchValues(ip("10.1.2.3"), px("10.0.0.0/8"))).toBe(true);
    expect(matchValues(px("10.1.0.0/16"), px("10.0.0.0/8"))).toBe(true);
    expect(matchValues(px("10.0.0.0/8"), px("10.1.0.0/16"))).toBe(false);
    expect(matchValues(int(5), { t: "int set", v: [[1, 1], [5, 10]] })).toBe(true);
    expect(matchValues(int(4), { t: "int set", v: [[1, 1], [5, 10]] })).toBe(false);
    expect(matchValues(int(3), { t: "bgppath", v: [1, 3] })).toBe(true);
    expect(matchValues({ t: "bgppath", v: [1, 3] }, { t: "int set", v: [[3, 3]] })).toBe(true);
    expect(matchValues({ t: "pair", v: [1, 2] }, { t: "clist", v: [[1, 2]] })).toBe(true);
    expect(matchValues({ t: "clist", v: [[1, 2], [5, 5]] }, { t: "pair set", v: [{ a: [5, 5], b: [0, 65535] }] })).toBe(true);
    expect(matchValues({ t: "lc", v: [1, 2, 3] }, { t: "lclist", v: [[1, 2, 3]] })).toBe(true);
    expect(matchValues({ t: "lclist", v: [[1, 2, 3]] }, { t: "lc set", v: [{ a: [1, 1], b: [0, 9], c: [0, 9] }] })).toBe(true);
    expect(matchValues({ t: "string", v: "eth0" }, { t: "string", v: "eth*" })).toBe(true);
    expect(matchValues({ t: "enum", kind: "rts", v: "RTS_BGP" }, { t: "enum set", kind: "rts", v: ["RTS_STATIC", "RTS_BGP"] })).toBe(true);
    expect(() => matchValues(px("10.0.0.0/8"), int(5))).toThrow("~ applied on unknown type pair");
  });
  test("static match table agrees with the run-time operator", () => {
    expect(matchTypesOk("prefix", "prefix set")).toBe(true);
    expect(matchTypesOk("enum:rts", "enum set")).toBe(true);
    expect(matchTypesOk("prefix", "int")).toBe(false);
    expect(matchTypesOk("any", "int")).toBe(true);
  });
  test("shell-like string patterns", () => {
    expect(globMatch("eth0", "eth?")).toBe(true);
    expect(globMatch("eth10", "eth?")).toBe(false);
    expect(globMatch("a.b", "a.*")).toBe(true);
    expect(globMatch("axb", "a.b")).toBe(false);
  });
  test("formatting for print", () => {
    expect(formatValue({ t: "bgppath", v: [3, 2, 1] })).toBe("(path 3 2 1)");
    expect(formatValue({ t: "clist", v: [[1, 2], [3, 4]] })).toBe("(clist (1,2) (3,4))");
    expect(formatValue({ t: "lc", v: [1, 2, 3] })).toBe("(1, 2, 3)");
    expect(formatValue({ t: "bool", v: true })).toBe("TRUE");
    expect(formatValue(px("10.0.0.0/8"))).toBe("10.0.0.0/8");
    expect(formatValue({ t: "enum", kind: "roa", v: "ROA_VALID" })).toBe("ROA_VALID");
  });
});
