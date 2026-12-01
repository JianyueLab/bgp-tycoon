import { describe, expect, test } from "bun:test";
import { diffLines } from "./diff.ts";

describe("diffLines", () => {
  test("identical texts give an empty diff", () => {
    expect(diffLines("a\nb\n", "a\nb\n")).toBe("");
  });

  test("insert", () => {
    expect(diffLines("a\nc\n", "a\nb\nc\n")).toBe("--- a\n+++ b\n@@ -1,2 +1,3 @@\n a\n+b\n c\n");
  });

  test("delete", () => {
    expect(diffLines("a\nb\nc\n", "a\nc\n")).toBe("--- a\n+++ b\n@@ -1,3 +1,2 @@\n a\n-b\n c\n");
  });

  test("change", () => {
    expect(diffLines("a\nb\nc", "a\nx\nc")).toBe("--- a\n+++ b\n@@ -1,3 +1,3 @@\n a\n-b\n+x\n c\n");
  });

  test("from and to empty", () => {
    expect(diffLines("", "x\n")).toBe("--- a\n+++ b\n@@ -0,0 +1 @@\n+x\n");
    expect(diffLines("x\n", "")).toBe("--- a\n+++ b\n@@ -1 +0,0 @@\n-x\n");
  });

  test("distant changes split into hunks with 3 lines of context", () => {
    const a = Array.from({ length: 20 }, (_, i) => `l${i}`).join("\n");
    const b = a.replace("l1\n", "L1\n").replace("l18", "L18");
    expect(diffLines(a, b)).toBe(
      "--- a\n+++ b\n" +
        "@@ -1,5 +1,5 @@\n l0\n-l1\n+L1\n l2\n l3\n l4\n" +
        "@@ -16,5 +16,5 @@\n l15\n l16\n l17\n-l18\n+L18\n l19\n",
    );
  });

  test("minimal edit script", () => {
    const out = diffLines("a\nb\nc\na\nb\nb\na", "c\nb\na\nb\na\nc");
    const edits = out.split("\n").filter((l) => /^[+-][^+-]/.test(l) || l === "+" || l === "-");
    expect(edits.length).toBe(5);
  });
});
