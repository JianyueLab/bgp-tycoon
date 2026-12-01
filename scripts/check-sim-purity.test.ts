import { expect, test } from "bun:test";
import { checkSource } from "./check-sim-purity.ts";

const f = "packages/sim/src/x.ts";

test("flags float literals but not integers or hex", () => {
  expect(checkSource(f, "const a = 1.5; const b = 2e3; const c = 42; const d = 0xe5;")).toEqual([
    `${f}:1: float literal 1.5`,
    `${f}:1: float literal 2e3`,
  ]);
});

test("flags division outside fixed.ts", () => {
  expect(checkSource(f, "let a = 6;\na = a / 2;\na /= 3;")).toEqual([`${f}:2: use idiv() instead of /`, `${f}:3: use idiv() instead of /`]);
  expect(checkSource("packages/sim/src/fixed.ts", "const a = 6 / 2;")).toEqual([]);
});

test("flags Math.random and other float Math, allows integer helpers", () => {
  expect(checkSource(f, "Math.random(); Math.sqrt(4); Math.trunc(1); Math.imul(2, 3);")).toEqual([
    `${f}:1: Math.random is not allowed`,
    `${f}:1: Math.sqrt is not allowed`,
  ]);
});

test("flags wall-clock globals", () => {
  expect(checkSource(f, "const t = Date.now();\nperformance.now();")).toEqual([`${f}:1: Date is not allowed`, `${f}:2: performance is not allowed`]);
});

test("ignores numbers inside strings and comments", () => {
  expect(checkSource(f, "// 1.5 / 2\nconst s = `10.0.0.0/16`;")).toEqual([]);
});
