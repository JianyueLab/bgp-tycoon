import { expect, test } from "bun:test";
import { KeyReader } from "./keys.ts";

const read = (...chunks: string[]) => {
  const r = new KeyReader();
  return chunks.flatMap((c) => r.read(c));
};

test("text, control characters and the keys xterm sends", () => {
  expect(read("ab\x0f\r\t\x7f\n")).toEqual([{ text: "ab" }, { key: "^O" }, { key: "Enter" }, { key: "Tab" }, { key: "Bsp" }, { key: "^J" }]);
  expect(read("\x1b[A\x1bOB\x1b[5~\x1b[3~\x1b[H\x1bOF")).toEqual([{ key: "Up" }, { key: "Down" }, { key: "PgUp" }, { key: "Del" }, { key: "Home" }, { key: "End" }]);
  expect(read("\x1bOP\x1bOQ\x1b[13~\x1b[17~\x1b[20~\x1b[24~")).toEqual([{ key: "F1" }, { key: "F2" }, { key: "F3" }, { key: "F6" }, { key: "F9" }, { key: "F12" }]);
});

test("modifiers: Ctrl and Alt arrows, Meta letters, Esc Esc for Ctrl", () => {
  expect(read("\x1b[1;5C\x1b[1;3A\x1b[3;5~\x1b[Z")).toEqual([{ key: "^Right" }, { key: "M-Up" }, { key: "^Del" }, { key: "Sh-Tab" }]);
  expect(read("\x1bu\x1bE\x1b\x7f\x1b ")).toEqual([{ key: "M-U" }, { key: "M-E" }, { key: "M-Bsp" }, { key: "M-Space" }]);
  expect(read("\x1b\x1bx")).toEqual([{ key: "^X" }]);
});

test("an escape sequence split across chunks, and a lone Esc that makes the next key Meta", () => {
  expect(read("\x1b[", "6~")).toEqual([{ key: "PgDn" }]);
  expect(read("\x1b", "w")).toEqual([{ key: "M-W" }]);
});

test("a bracketed paste is text, its newlines Enter", () => {
  expect(read("\x1b[200~a\r\nb\x1b[201~c")).toEqual([{ text: "a" }, { key: "Enter" }, { text: "bc" }]);
});

test("SGR mouse reports, also split across chunks", () => {
  expect(read("\x1b[<0;6;3M\x1b[<0;6;3m")).toEqual([{ mouse: { button: 0, col: 6, row: 3, press: true } }, { mouse: { button: 0, col: 6, row: 3, press: false } }]);
  expect(read("\x1b[<0;1", "2;4M")).toEqual([{ mouse: { button: 0, col: 12, row: 4, press: true } }]);
});
