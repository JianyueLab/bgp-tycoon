import { expect, test } from "bun:test";
import { applyCompletion, commonPrefix, editLine, formatCandidates, parseKeys, type Line } from "./line.ts";

test("parseKeys splits text, control keys and escape sequences", () => {
  expect(parseKeys("ls -l\r")).toEqual([{ kind: "text", text: "ls -l" }, { kind: "enter" }]);
  expect(parseKeys("\x1b[A\x1b[B\x1b[C\x1b[D\x1bOH\x1b[F\x1b[3~")).toEqual([
    { kind: "up" },
    { kind: "down" },
    { kind: "right" },
    { kind: "left" },
    { kind: "home" },
    { kind: "end" },
    { kind: "delete" },
  ]);
  expect(parseKeys("\x1b[1;5D\x1bf\x7f\t\x03\x15")).toEqual([
    { kind: "wordLeft" },
    { kind: "wordRight" },
    { kind: "backspace" },
    { kind: "tab" },
    { kind: "ctrl", char: "c" },
    { kind: "ctrl", char: "u" },
  ]);
  // Pasted lines: CRLF is one enter; unknown sequences and control characters vanish.
  expect(parseKeys("a\r\nb\x1b[99Zc\x07")).toEqual([{ kind: "text", text: "a" }, { kind: "enter" }, { kind: "text", text: "bc" }]);
});

test("editLine inserts, deletes and moves", () => {
  let l: Line = { buf: "", cur: 0 };
  for (const k of parseKeys("ip a\x1b[D\x1b[Dr")) l = editLine(l, k)!;
  expect(l).toEqual({ buf: "ipr a", cur: 3 });
  l = editLine(l, { kind: "backspace" })!;
  expect(l).toEqual({ buf: "ip a", cur: 2 });
  expect(editLine({ buf: "birdc show route", cur: 16 }, { kind: "ctrl", char: "w" })).toEqual({ buf: "birdc show ", cur: 11 });
  expect(editLine({ buf: "birdc show route", cur: 6 }, { kind: "ctrl", char: "u" })).toEqual({ buf: "show route", cur: 0 });
  expect(editLine({ buf: "birdc show route", cur: 6 }, { kind: "ctrl", char: "k" })).toEqual({ buf: "birdc ", cur: 6 });
  expect(editLine({ buf: "birdc show route", cur: 16 }, { kind: "wordLeft" })).toEqual({ buf: "birdc show route", cur: 11 });
  expect(editLine({ buf: "a", cur: 1 }, { kind: "enter" })).toBeNull();
});

test("completion: single candidate, common prefix, listing", () => {
  expect(commonPrefix(["/etc/bird/", "/etc/bash.bashrc"])).toBe("/etc/b");
  // One command gets a trailing space; one directory does not.
  expect(applyCompletion({ buf: "bir", cur: 3 }, ["birdc"])).toEqual({ line: { buf: "birdc ", cur: 6 }, list: null });
  expect(applyCompletion({ buf: "cat /etc/bi", cur: 11 }, ["/etc/bird/"])).toEqual({ line: { buf: "cat /etc/bird/", cur: 14 }, list: null });
  // Several extend to their common prefix; when that adds nothing they are listed.
  expect(applyCompletion({ buf: "cat /etc/", cur: 9 }, ["/etc/bird/", "/etc/bash.bashrc"]).line.buf).toBe("cat /etc/b");
  expect(applyCompletion({ buf: "cat /etc/b", cur: 10 }, ["/etc/bird/", "/etc/bash.bashrc"])).toEqual({
    line: { buf: "cat /etc/b", cur: 10 },
    list: ["/etc/bird/", "/etc/bash.bashrc"],
  });
  // Completing mid-line keeps the rest.
  expect(applyCompletion({ buf: "vi /etc/ho x", cur: 10 }, ["/etc/hostname"]).line).toEqual({ buf: "vi /etc/hostname x", cur: 16 });
  expect(applyCompletion({ buf: "zz", cur: 2 }, []).line).toEqual({ buf: "zz", cur: 2 });
  expect(formatCandidates(["/etc/bird/", "/etc/bash.bashrc", "/etc/hostname"], 30)).toBe("bird/        bash.bashrc\nhostname");
});
