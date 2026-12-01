import { expect, test } from "bun:test";
import { FIX, assertInt, fmul, idiv } from "./fixed.ts";

test("idiv truncates toward zero", () => {
  expect(idiv(7, 2)).toBe(3);
  expect(idiv(-7, 2)).toBe(-3);
  expect(idiv(6, 3)).toBe(2);
  expect(() => idiv(1, 0)).toThrow(RangeError);
});

test("fmul multiplies fixed-point values", () => {
  expect(fmul(1500, 2000)).toBe(3000); // 1.5 × 2.0 = 3.0
  expect(fmul(333, 3 * FIX)).toBe(999);
  expect(fmul(-1500, 1500)).toBe(-2250);
});

test("assertInt rejects non-integers and unsafe integers", () => {
  expect(assertInt(42, "x")).toBe(42);
  expect(() => assertInt(Number.MAX_SAFE_INTEGER + 1, "x")).toThrow(RangeError);
  expect(() => assertInt(Number.NaN, "x")).toThrow(RangeError);
});
