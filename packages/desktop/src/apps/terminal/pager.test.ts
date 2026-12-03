import { expect, test } from "bun:test";
import { Pager, wrapLines } from "./pager.ts";

const text = Array.from({ length: 30 }, (_, i) => `line ${i + 1}${i === 20 ? " needle" : ""}`).join("\n");
const text_ = (k: string) => ({ kind: "text", text: k }) as const;

test("wrapLines breaks at spaces, keeps indentation, cuts long words and drops a trailing newline", () => {
  expect(wrapLines("abcdef\nxy\n", 4)).toEqual(["abcd", "ef", "xy"]);
  expect(wrapLines("  one two three four", 10)).toEqual(["  one two", "  three", "  four"]);
  expect(wrapLines("  abcdefghijkl", 8)).toEqual(["  abcdef", "  ghijkl"]);
  expect(wrapLines("", 4)).toEqual([""]);
});

test("wrapLines hangs continuation rows under a help table's second column", () => {
  expect(wrapLines("  configure [check]  apply the file now and more", 40)).toEqual(["  configure [check]  apply the file now", "                     and more"]);
  // A second column too far right keeps the line's indentation.
  expect(wrapLines("  a                       b c d e", 30)).toEqual(["  a                       b c", "  d e"]);
});

test("wrapLines counts wide characters as two cells and breaks between them, never before closing punctuation", () => {
  expect(wrapLines("漢字かなカナ", 6)).toEqual(["漢字か", "なカナ"]);
  expect(wrapLines("ab 漢字漢字", 6)).toEqual(["ab 漢", "字漢字"]);
  expect(wrapLines("漢字、漢字", 4)).toEqual(["漢", "字、", "漢字"]);
  expect(wrapLines("  設定は rm -r で消えます", 12)).toEqual(["  設定は rm", "  -r で消え", "  ます"]);
});

test("the status line is cut to the terminal width in cells", () => {
  expect(new Pager("漢字漢字", "x", 10, 3).open()).toEndWith("\x1b[7m漢字漢字 l\x1b[0m");
});

test("paging stays within the text; end shows (END)", () => {
  const p = new Pager("T", text, 40, 11);
  expect(p.open()).toStartWith("\x1b[?1049h");
  p.key(text_(" "));
  expect(p.top).toBe(10);
  p.key(text_(" "));
  expect(p.top).toBe(20);
  const r = p.key(text_(" "));
  expect(p.top).toBe(20);
  expect(r.out).toContain("T lines 21-30/30 (END)");
  p.key(text_("b"));
  expect(p.top).toBe(10);
  p.key({ kind: "enter" });
  p.key({ kind: "down" });
  expect(p.top).toBe(12);
  p.key({ kind: "up" });
  expect(p.top).toBe(11);
  p.key(text_("g"));
  expect(p.top).toBe(0);
  p.key(text_("G"));
  expect(p.top).toBe(20);
});

test("search moves to the match and highlights it; n repeats; an empty search repeats the last pattern", () => {
  const p = new Pager("T", text, 40, 6);
  p.key(text_("/"));
  // Backspace on an empty search leaves search mode.
  expect(p.key({ kind: "backspace" }).out).toContain("T lines 1-5/30");
  expect(p.key(text_("x")).out).toBe("");
  p.key(text_("/line 1"));
  const r = p.key({ kind: "enter" });
  // From the second line on: "line 10" is the next line containing "line 1".
  expect(p.top).toBe(9);
  expect(r.out).toContain("\x1b[7mline 1\x1b[0m0");
  p.key(text_("n"));
  expect(p.top).toBe(10);
  p.key(text_("N"));
  expect(p.top).toBe(9);
  p.key(text_("/needle"));
  p.key({ kind: "enter" });
  expect(p.top).toBe(20);
  expect(p.key(text_("n")).out).toContain("Pattern not found");
  p.key(text_("/"));
  p.key({ kind: "enter" });
  expect(p.top).toBe(20);
});

test("several keys at once keep the last redraw when a later key draws nothing", () => {
  const p = new Pager("T", text, 40, 6);
  const r = p.key(text_(" x"));
  expect(p.top).toBe(5);
  expect(r.out).toContain("T lines 6-10/30");
});

test("q and Ctrl+C leave the alternate screen; Ctrl+C while typing a search only cancels it", () => {
  const p = new Pager("T", text, 40, 6);
  p.key(text_("/abc"));
  expect(p.key({ kind: "ctrl", char: "c" }).done).toBe(false);
  expect(p.key(text_("q"))).toEqual({ out: "\x1b[?1049l", done: true });
  expect(new Pager("T", text, 40, 6).key({ kind: "ctrl", char: "c" }).done).toBe(true);
});
