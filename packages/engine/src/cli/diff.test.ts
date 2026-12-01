import { describe, expect, test } from "bun:test";
import { diffLines, formatUnified } from "./diff.ts";

const unified = (a: string, b: string) => formatUnified(diffLines(a, b));

describe("diffLines", () => {
  test("returns every line as an edit script", () => {
    expect(diffLines("a\nb\nc", "a\nx\nc\n")).toEqual([
      { op: " ", text: "a" },
      { op: "-", text: "b" },
      { op: "+", text: "x" },
      { op: " ", text: "c" },
    ]);
    expect(diffLines("", "")).toEqual([]);
  });

  test("minimal edit script", () => {
    const ops = diffLines("a\nb\nc\na\nb\nb\na", "c\nb\na\nb\na\nc");
    expect(ops.filter((o) => o.op !== " ")).toHaveLength(5);
    expect(ops.filter((o) => o.op !== "+").map((o) => o.text)).toEqual(["a", "b", "c", "a", "b", "b", "a"]);
    expect(ops.filter((o) => o.op !== "-").map((o) => o.text)).toEqual(["c", "b", "a", "b", "a", "c"]);
  });
});

describe("formatUnified", () => {
  test("identical texts give an empty diff", () => {
    expect(unified("a\nb\n", "a\nb\n")).toBe("");
  });

  test("insert", () => {
    expect(unified("a\nc\n", "a\nb\nc\n")).toBe("--- a\n+++ b\n@@ -1,2 +1,3 @@\n a\n+b\n c\n");
  });

  test("delete", () => {
    expect(unified("a\nb\nc\n", "a\nc\n")).toBe("--- a\n+++ b\n@@ -1,3 +1,2 @@\n a\n-b\n c\n");
  });

  test("change", () => {
    expect(unified("a\nb\nc", "a\nx\nc")).toBe("--- a\n+++ b\n@@ -1,3 +1,3 @@\n a\n-b\n+x\n c\n");
  });

  test("from and to empty", () => {
    expect(unified("", "x\n")).toBe("--- a\n+++ b\n@@ -0,0 +1 @@\n+x\n");
    expect(unified("x\n", "")).toBe("--- a\n+++ b\n@@ -1 +0,0 @@\n-x\n");
  });

  test("distant changes split into hunks with 3 lines of context", () => {
    const a = Array.from({ length: 20 }, (_, i) => `l${i}`).join("\n");
    const b = a.replace("l1\n", "L1\n").replace("l18", "L18");
    expect(unified(a, b)).toBe(
      "--- a\n+++ b\n" +
        "@@ -1,5 +1,5 @@\n l0\n-l1\n+L1\n l2\n l3\n l4\n" +
        "@@ -16,5 +16,5 @@\n l15\n l16\n l17\n-l18\n+L18\n l19\n",
    );
  });
});
