import { describe, expect, test } from "bun:test";
import { grid } from "../testgrid.ts";
import type { Syntax } from "../types.ts";
import { keyBytes, parseKeys } from "./keys.ts";
import { compilePattern, matchesIn } from "./regex.ts";
import { Vim } from "./vim.ts";

const BIRD = `# BIRD config
router id 10.0.0.1;

protocol bgp up1 {
  local as 65000;
  neighbor 192.0.2.1 as 64500;
  ipv4 { import all; export none; };
}
`;

interface Opts {
  cols?: number;
  rows?: number;
  readOnly?: boolean;
  isNew?: boolean;
  syntax?: Syntax;
  path?: string;
  saveError?: string | null;
  files?: Record<string, string>;
  line?: number;
}

/** vim on `text` in a cols x rows terminal; `type` feeds keys as xterm sends them, `screen` renders a frame. */
function open(text: string, { cols = 60, rows = 12, readOnly = false, isNew = false, syntax = "text", path = "bird.conf", saveError = null, files = {}, line }: Opts = {}) {
  const saves: string[] = [];
  let exited = 0;
  let bells = 0;
  let clock = 1_000_000;
  const vim = new Vim(
    { path, text, readOnly, isNew, syntax, ...(line !== undefined ? { line } : {}) },
    {
      save: async (t) => {
        saves.push(t);
        return saveError;
      },
      saveAs: async (name, t) => {
        saves.push(t);
        if (saveError === null) files[name] = t;
        return saveError;
      },
      read: async (name) => files[name] ?? null,
      resolve: (name) => (name.startsWith("/") ? name : `/root/${name}`),
      exit: () => void exited++,
      bell: () => void bells++,
    },
    cols,
    rows,
    { now: () => clock },
  );
  const screen = () => grid(vim.render(), cols, rows);
  return {
    vim,
    saves,
    files,
    exited: () => exited,
    bells: () => bells,
    tick: (ms: number) => void (clock += ms),
    type: (keys: string) => vim.key(keys),
    screen,
    lines: () => screen().lines(),
    /** The command line (last row). */
    status: () => screen().text(rows - 1),
    text: () => vim.text(),
    cursor: () => screen().cursor,
  };
}

/** Lets the editor handle a settled `save` (it resolves at once; the editor continues in its `then`). */
async function flush() {
  for (let i = 0; i < 10; i++) await null;
}
const ESC = "\x1b";

describe("screen", () => {
  test("opens like vim: the file, ~ for lines past the end, the file message and the ruler", () => {
    const v = open(BIRD);
    const s = v.screen();
    expect(s.lines()).toEqual([
      "# BIRD config",
      "router id 10.0.0.1;",
      "",
      "protocol bgp up1 {",
      "  local as 65000;",
      "  neighbor 192.0.2.1 as 64500;",
      "  ipv4 { import all; export none; };",
      "}",
      "~",
      "~",
      "~",
      `"bird.conf" 8L, ${BIRD.length}B`.padEnd(42) + "1,1           All",
    ]);
    // `~` is NonText: bold blue.
    expect(s.cell(8, 0)).toMatchObject({ fg: 12, bold: true });
    // Ruler at column cols-18, 17 cells wide.
    expect(s.text(11).indexOf("1,1")).toBe(60 - 18);
    expect(s.cursor).toEqual([0, 0]);
  });

  test("file messages: [New], [readonly], [noeol], empty files", () => {
    expect(open("", { isNew: true }).status()).toStartWith('"bird.conf" [New]');
    expect(open("a\n", { readOnly: true }).status()).toStartWith('"bird.conf" [readonly] 1L, 2B');
    expect(open("a\nb").status()).toStartWith('"bird.conf" [noeol] 2L, 3B');
    expect(open("").status()).toStartWith('"bird.conf" 0L, 0B');
  });

  test("the ruler shows byte and screen column, a tab ends under the cursor, and the position in the file", () => {
    const v = open("\tx\n\nlast\n");
    // vim starts on the first non-blank.
    expect(v.status()).toEndWith("1,2-9         All");
    v.type("0");
    expect(v.status()).toEndWith("1,1-8         All");
    expect(v.cursor()).toEqual([0, 7]);
    v.type("l");
    expect(v.status()).toEndWith("1,2-9         All");
    v.type("j");
    expect(v.status()).toEndWith("2,0-1         All");
    const long = open(Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n") + "\n", { rows: 12 });
    expect(long.status()).toEndWith("Top");
    long.type("50G");
    expect(long.status()).toMatch(/50,1 +\d\d%$/);
    long.type("G");
    expect(long.status()).toEndWith("100,1         Bot");
    // G puts the last line at the bottom, not in the middle.
    expect(long.lines()[10]).toBe("line 100");
  });

  test("long lines wrap; one that does not fit at the bottom shows @@@ (display=truncate)", () => {
    const v = open(`short\n${"x".repeat(25)}\n${"y".repeat(100)}\n`, { cols: 20, rows: 6 });
    expect(v.lines().slice(0, 5)).toEqual(["short", "x".repeat(20), "xxxxx", "y".repeat(20), "@@@"]);
    expect(v.screen().cell(4, 0)).toMatchObject({ fg: 12, bold: true });
  });

  test(":set nu shows line numbers in a 4-wide column, :set nonu hides them", () => {
    const v = open("a\nb\n");
    v.type(":set nu\r");
    expect(v.lines().slice(0, 2)).toEqual(["  1 a", "  2 b"]);
    expect(v.screen().cell(0, 2)).toMatchObject({ fg: 11 });
    expect(v.status()).toStartWith(":set nu");
    expect(v.cursor()).toEqual([0, 4]);
    v.type(":set nu?\r");
    expect(v.status()).toStartWith("  number");
    v.type(":set nonu\r");
    expect(v.lines()[0]).toBe("a");
    v.type(":set bogus\r");
    expect(v.status()).toStartWith("E518: Unknown option: bogus");
  });

  test("bird syntax highlighting in vim's default dark colours", () => {
    const v = open(BIRD, { syntax: "bird" });
    const s = v.screen();
    expect(s.cell(0, 0)).toMatchObject({ fg: 14 }); // Comment
    expect(s.cell(3, 0)).toMatchObject({ fg: 11 }); // protocol: Statement
    expect(s.cell(3, 9)).toMatchObject({ fg: 10 }); // bgp: Type
    expect(s.cell(1, 10)).toMatchObject({ fg: 13 }); // 10.0.0.1: Constant
    expect(s.cell(3, 13)).toMatchObject({ fg: null }); // up1: plain
  });

  test("networkd and sh highlighting", () => {
    const n = open("[Match]\nName=eth1\n# comment\n", { syntax: "networkd" }).screen();
    expect(n.cell(0, 0)).toMatchObject({ fg: 9 });
    expect(n.cell(1, 0)).toMatchObject({ fg: 10 });
    expect(n.cell(1, 5)).toMatchObject({ fg: 13 });
    expect(n.cell(2, 0)).toMatchObject({ fg: 14 });
    const sh = open('if [ "$X" ]; then echo hi; fi\n', { syntax: "sh" }).screen();
    expect(sh.cell(0, 0)).toMatchObject({ fg: 11 });
    expect(sh.cell(0, 5)).toMatchObject({ fg: 13 });
  });

  test("plain text and vendor-x", () => {
    expect(open("protocol bgp\n").screen().cell(0, 0)).toMatchObject({ fg: null });
    const vx = open("set protocols bgp group up neighbor 192.0.2.1\n", { syntax: "vx" }).screen();
    expect(vx.cell(0, 0)).toMatchObject({ fg: 11 });
    expect(vx.cell(0, 4)).toMatchObject({ fg: 10 });
  });
});

describe("modes", () => {
  test("insert mode shows -- INSERT -- in bold; Esc leaves it and moves the cursor back", () => {
    const v = open("abc\n");
    v.type("A");
    expect(v.status()).toStartWith("-- INSERT --");
    expect(v.screen().cell(11, 0)).toMatchObject({ bold: true });
    expect(v.status()).toEndWith("1,4           All");
    v.type("def\x7f\x7fx");
    expect(v.text()).toBe("abcdx\n");
    v.type(ESC);
    expect(v.status().trim()).toBe("1,5           All");
    expect(v.cursor()).toEqual([0, 4]);
  });

  test("insert: Enter splits, Backspace joins lines (backspace=eol), Tab inserts a tab", () => {
    const v = open("abcd\n");
    v.type("ll" + "i\r\tX" + ESC);
    expect(v.text()).toBe("ab\n\tXcd\n");
    v.type("I\x7f\x7f" + ESC);
    expect(v.text()).toBe("abXcd\n");
  });

  test("o, O, a, A, I, i and counts on inserts", () => {
    const v = open("  one\n");
    v.type("ox" + ESC);
    v.type("Oy" + ESC);
    v.type("3Az" + ESC);
    v.type("gg");
    v.type("Ia" + ESC);
    expect(v.text()).toBe("  aone\nyzzz\nx\n");
    v.type("3ox" + ESC);
    expect(v.text()).toBe("  aone\nx\nx\nx\nyzzz\nx\n");
  });

  test("replace mode overwrites, Backspace restores", () => {
    const v = open("abcdef\n");
    v.type("Rxyz");
    expect(v.status()).toStartWith("-- REPLACE --");
    v.type("\x7f" + ESC);
    expect(v.text()).toBe("xycdef\n");
    v.type("$Rlong" + ESC);
    expect(v.text()).toBe("xycdelong\n");
  });

  test("visual charwise and linewise select and operate; the size shows in showcmd", () => {
    const v = open("one two three\nfour\nfive\n");
    v.type("wve");
    expect(v.status()).toStartWith("-- VISUAL --");
    expect(v.status()).toContain("3");
    // The selection is highlighted.
    expect(v.screen().cell(0, 5)).toMatchObject({ bg: 8 });
    v.type("y");
    expect(v.status().trim()).toBe("1,5           All");
    v.type("$p");
    expect(v.text()).toBe("one two threetwo\nfour\nfive\n");
    v.type("jVj");
    expect(v.status()).toStartWith("-- VISUAL LINE --");
    v.type("d");
    expect(v.text()).toBe("one two threetwo\n");
    v.type("0vex");
    expect(v.text()).toBe(" two threetwo\n");
    v.type("vU");
    expect(v.text()).toBe(" two threetwo\n");
    v.type("wv$~");
    expect(v.text()).toBe(" TWO THREETWO\n");
  });

  test("visual c, >, J and o", () => {
    const v = open("a\nb\nc\n");
    v.type("Vj>");
    expect(v.text()).toBe("\ta\n\tb\nc\n");
    v.type("ggVjJ");
    expect(v.text()).toBe("\ta b\nc\n");
    v.type("jvcX" + ESC);
    expect(v.text()).toBe("\ta b\nX\n");
    v.type("gg0vllo");
    // Back on the tab, which the Normal mode cursor shows at its end.
    expect(v.cursor()).toEqual([0, 7]);
  });

  test("visual : starts the command line with '<,'>", () => {
    const v = open("a\na\na\n");
    v.type("Vj:");
    expect(v.status()).toBe(":'<,'>");
    v.type("s/a/b/\r");
    expect(v.text()).toBe("b\nb\na\n");
  });
});

describe("motions", () => {
  const T = "alpha beta.gamma  delta\n  indented line (with (parens)) end\n\nlast line\n";

  test("h l w b e W B E 0 ^ $ and counts", () => {
    const v = open(T);
    const at = () => v.cursor()[1];
    v.type("w");
    expect(at()).toBe(6);
    v.type("w");
    expect(at()).toBe(10);
    v.type("e");
    expect(at()).toBe(15);
    v.type("b");
    expect(at()).toBe(11);
    v.type("0W");
    expect(at()).toBe(6);
    v.type("E");
    expect(at()).toBe(15);
    v.type("B");
    expect(at()).toBe(6);
    v.type("$");
    expect(at()).toBe(22);
    v.type("3h");
    expect(at()).toBe(19);
    v.type("2l");
    expect(at()).toBe(21);
    v.type("j^");
    expect(v.cursor()).toEqual([1, 2]);
    v.type("0");
    expect(at()).toBe(0);
    v.type("3w");
    expect(at()).toBe(16);
  });

  test("j and k keep the wanted column; $ sticks to the end", () => {
    const v = open("long line here\nab\nanother long line\n");
    v.type("10l");
    v.type("j");
    expect(v.cursor()).toEqual([1, 1]);
    v.type("j");
    expect(v.cursor()).toEqual([2, 10]);
    v.type("$k");
    expect(v.cursor()).toEqual([1, 1]);
    v.type("k");
    expect(v.cursor()).toEqual([0, 13]);
  });

  test("gg, G, {count}G, :{n}, f t F T ; , and %", () => {
    const v = open(T);
    v.type("G");
    expect(v.cursor()).toEqual([3, 0]);
    v.type("gg");
    expect(v.cursor()).toEqual([0, 0]);
    v.type("2G");
    expect(v.cursor()).toEqual([1, 2]);
    v.type(":4\r");
    expect(v.cursor()).toEqual([3, 0]);
    v.type("2gg");
    v.type("fi");
    expect(v.cursor()).toEqual([1, 12]);
    v.type(";");
    expect(v.cursor()).toEqual([1, 18]);
    v.type(",");
    expect(v.cursor()).toEqual([1, 12]);
    v.type("t(");
    expect(v.cursor()).toEqual([1, 15]);
    v.type("l%");
    expect(v.cursor()).toEqual([1, 30]);
    v.type("%");
    expect(v.cursor()).toEqual([1, 16]);
    v.type("F ");
    expect(v.cursor()).toEqual([1, 15]);
    v.type("T ");
    expect(v.cursor()).toEqual([1, 11]);
  });

  test("{ and } move by paragraphs", () => {
    const v = open("a\nb\n\nc\nd\n\ne\n");
    v.type("}");
    expect(v.cursor()).toEqual([2, 0]);
    v.type("}");
    expect(v.cursor()).toEqual([5, 0]);
    v.type("{");
    expect(v.cursor()).toEqual([2, 0]);
  });

  test("a failed motion rings the bell", () => {
    const v = open("ab\n");
    v.type("k");
    v.type("h");
    expect(v.bells()).toBe(2);
  });
});

describe("operators", () => {
  test("d with motions, dd, D, counts, and the 'fewer lines' report", () => {
    const v = open("one two three\nfour\nfive\nsix\nseven\neight\n");
    v.type("dw");
    expect(v.text()).toStartWith("two three\n");
    v.type("d2w");
    expect(v.text()).toStartWith("\nfour");
    v.type("dd");
    expect(v.text()).toStartWith("four\n");
    v.type("3dd");
    expect(v.text()).toBe("seven\neight\n");
    expect(v.status()).toStartWith("3 fewer lines");
    v.type("lD");
    expect(v.text()).toBe("s\neight\n");
    v.type("jdd");
    v.type("dd");
    expect(v.status()).toStartWith("--No lines in buffer--");
    expect(v.text()).toBe("");
    expect(v.status()).toEndWith("0,0-1         All");
  });

  test("dw on the last word of a line keeps the line break; dj, dk, dG, dgg, d}", () => {
    const v = open("a b\nc d\ne f\ng h\n");
    v.type("wdw");
    expect(v.text()).toBe("a \nc d\ne f\ng h\n");
    v.type("jdj");
    expect(v.text()).toBe("a \ng h\n");
    v.type("dk");
    expect(v.text()).toBe("");
    const p = open("x\ny\n\nz\n");
    p.type("d}");
    expect(p.text()).toBe("\nz\n");
  });

  test("c and cw (like ce), cc, C, s, S", () => {
    const v = open("foo bar baz\nline two\n");
    v.type("cwX" + ESC);
    expect(v.text()).toBe("X bar baz\nline two\n");
    v.type("wc$Y" + ESC);
    expect(v.text()).toBe("X Y\nline two\n");
    v.type("jccnew" + ESC);
    expect(v.text()).toBe("X Y\nnew\n");
    v.type("0sN" + ESC);
    expect(v.text()).toBe("X Y\nNew\n");
    v.type("SZ" + ESC);
    expect(v.text()).toBe("X Y\nZ\n");
    v.type("kCq" + ESC);
    expect(v.text()).toBe("q\nZ\n");
  });

  test("y, yy, p, P with lines and characters; 'lines yanked'", () => {
    const v = open("a\nb\nc\n");
    v.type("yyp");
    expect(v.text()).toBe("a\na\nb\nc\n");
    v.type("ggy3j");
    expect(v.status()).toStartWith("4 lines yanked");
    v.type("GP");
    expect(v.text()).toBe("a\na\nb\na\na\nb\nc\nc\n");
    expect(v.status()).toStartWith("4 more lines");
    const w = open("hello world\n");
    w.type("yiwwP");
    expect(w.text()).toBe("hello helloworld\n");
    w.type("0xp");
    expect(w.text()).toBe("ehllo helloworld\n");
  });

  test("x, X, r, J, ~, >> and <<", () => {
    const v = open("abcdef\nghi\n  jkl\n");
    v.type("3x");
    expect(v.text()).toStartWith("def\n");
    v.type("$X");
    expect(v.text()).toStartWith("df\n");
    v.type("0rZ");
    expect(v.text()).toStartWith("Zf\n");
    v.type("J");
    expect(v.text()).toStartWith("Zf ghi\n");
    expect(v.cursor()).toEqual([0, 2]);
    v.type("J");
    expect(v.text()).toBe("Zf ghi jkl\n");
    v.type("0~~");
    expect(v.text()).toBe("zF ghi jkl\n");
    v.type(">>");
    expect(v.text()).toBe("\tzF ghi jkl\n");
    v.type("<<");
    expect(v.text()).toBe("zF ghi jkl\n");
  });

  test("text objects: iw aw i\" a\" i( a( i{", () => {
    const v = open('say "hello there" (a (b) c) end\n');
    v.type("fhdi\"");
    expect(v.text()).toBe('say "" (a (b) c) end\n');
    v.type("da\"");
    expect(v.text()).toBe("say (a (b) c) end\n");
    v.type("fbdi(");
    expect(v.text()).toBe("say (a () c) end\n");
    v.type("ca(X" + ESC);
    expect(v.text()).toBe("say (a X c) end\n");
    v.type("di(");
    expect(v.text()).toBe("say () end\n");
    // The last word has no white space after it: aw takes the space before.
    v.type("wdaw");
    expect(v.text()).toBe("say ()\n");
    const b = open("protocol bgp {\n  one;\n  two;\n}\n");
    b.type("jdi{");
    expect(b.text()).toBe("protocol bgp {\n}\n");
  });

  test(". repeats the last change, with a new count", () => {
    const v = open("a b c d e f\n");
    v.type("dw..");
    expect(v.text()).toBe("d e f\n");
    v.type("cwX" + ESC + "w.");
    expect(v.text()).toBe("X X f\n");
    const l = open("1\n2\n3\n4\n5\n6\n");
    l.type("dd2.");
    expect(l.text()).toBe("4\n5\n6\n");
    l.type("Ax" + ESC + "j.");
    expect(l.text()).toBe("4x\n5x\n6\n");
  });
});

describe("undo", () => {
  test("u and Ctrl-R undo and redo whole changes, with vim's messages", () => {
    const v = open("one\ntwo\n");
    v.tick(1000);
    v.type("ddu");
    expect(v.text()).toBe("one\ntwo\n");
    expect(v.status()).toStartWith("1 more line; before #1  0 seconds ago");
    v.tick(5000);
    v.type("\x12");
    expect(v.status()).toStartWith("1 line less; after #1  5 seconds ago");
    v.type("\x12");
    expect(v.status()).toStartWith("Already at newest change");
    v.type("ifoo bar" + ESC + "u");
    expect(v.text()).toBe("two\n");
    expect(v.status()).toStartWith("1 change; before #2");
    v.type("uu");
    expect(v.status()).toStartWith("Already at oldest change");
  });

  test("undoing back to the written text clears the modified state", async () => {
    const v = open("a\n");
    v.type("xu");
    expect(v.vim.dirty()).toBe(false);
    v.type("ib" + ESC);
    expect(v.vim.dirty()).toBe(true);
    v.type("x");
    // The text is back as it was, but vim still counts it as changed.
    expect(v.text()).toBe("a\n");
    expect(v.vim.dirty()).toBe(true);
    v.type(":w\r");
    await flush();
    expect(v.vim.dirty()).toBe(false);
    v.type("u");
    expect(v.vim.dirty()).toBe(true);
  });
});

describe("search", () => {
  test("/ ? n N with incsearch highlighting while typing and wrap messages", () => {
    const v = open("foo\nbar foo\nbaz\nfoo end\n");
    v.type("/fo");
    expect(v.status()).toBe("/fo");
    // incsearch: the match is highlighted (reverse) and the cursor sits in the command line.
    const s = v.screen();
    expect(s.cell(1, 4)).toMatchObject({ reverse: true });
    expect(s.cursor).toEqual([11, 3]);
    v.type("o\r");
    expect(v.cursor()).toEqual([1, 4]);
    expect(v.status()).toStartWith("/foo");
    expect(v.screen().cell(1, 4)).toMatchObject({ reverse: false });
    v.type("n");
    expect(v.cursor()).toEqual([3, 0]);
    v.type("n");
    expect(v.cursor()).toEqual([0, 0]);
    expect(v.status()).toStartWith("search hit BOTTOM, continuing at TOP");
    expect(v.screen().cell(11, 0)).toMatchObject({ fg: 9 });
    v.type("N");
    expect(v.cursor()).toEqual([3, 0]);
    expect(v.status()).toStartWith("search hit TOP, continuing at BOTTOM");
    v.type("?bar\r");
    expect(v.cursor()).toEqual([1, 0]);
    v.type("/nope\r");
    expect(v.status()).toStartWith("E486: Pattern not found: nope");
    expect(v.screen().cell(11, 0)).toMatchObject({ fg: 15, bg: 1 });
  });

  test(":set hlsearch highlights every match; :noh hides them; Esc cancels a search", () => {
    const v = open("ab ab\nab\n");
    v.type("/ab\r");
    expect(v.screen().cell(1, 0)).toMatchObject({ bg: null });
    v.type(":set hls\r");
    expect(v.screen().cell(1, 0)).toMatchObject({ fg: 0, bg: 11 });
    v.type(":noh\r");
    expect(v.screen().cell(1, 0)).toMatchObject({ bg: null });
    v.type("gg/ab" + ESC);
    expect(v.cursor()).toEqual([0, 0]);
    expect(v.status().trim()).toBe("1,1           All");
  });

  test("* searches the word under the cursor", () => {
    const v = open("bgp x\nbgpx\nbgp\n");
    v.type("*");
    expect(v.cursor()).toEqual([2, 0]);
    expect(v.status()).toStartWith("/\\<bgp\\>");
  });

  test("vim regex: magic, \\v, groups, alternation, \\< \\>, \\{n,m}", () => {
    const m = (p: string, s: string) => matchesIn(compilePattern(p), s).map((x) => s.slice(x.col, x.col + x.len));
    expect(m("a\\+", "baaab")).toEqual(["aaa"]);
    expect(m("\\(ab\\)\\{2}", "abababx")).toEqual(["abab"]);
    expect(m("foo\\|bar", "foo bar")).toEqual(["foo", "bar"]);
    expect(m("\\<as\\>", "as has as")).toEqual(["as", "as"]);
    expect(m("\\v(a|b)+", "xabbax")).toEqual(["abba"]);
    expect(m("1.2", "1x2 1.2")).toEqual(["1x2", "1.2"]);
    expect(m("1\\.2", "1x2 1.2")).toEqual(["1.2"]);
    expect(m("(x)", "(x)")).toEqual(["(x)"]);
    expect(m("foo\\zsbar", "foobar")).toEqual(["bar"]);
    expect(m("[[:digit:]]\\+", "as 65000;")).toEqual(["65000"]);
  });
});

describe("ex commands", () => {
  test(":s, :%s and line ranges, with & and groups; substitution reports", () => {
    const v = open("as 1\nas 2\nas 3\nas 4\n");
    v.type(":s/as/AS/\r");
    expect(v.text()).toBe("AS 1\nas 2\nas 3\nas 4\n");
    v.type(":2,3s/\\(as\\) \\(\\d\\)/\\2 \\1/\r");
    expect(v.text()).toBe("AS 1\n2 as\n3 as\nas 4\n");
    v.type(":%s/s/[&]/g\r");
    expect(v.text()).toBe("AS 1\n2 a[s]\n3 a[s]\na[s] 4\n");
    expect(v.status()).toStartWith("3 substitutions on 3 lines");
    expect(v.cursor()[0]).toBe(3);
    v.type(":%s/zzz/y/\r");
    expect(v.status()).toStartWith("E486: Pattern not found: zzz");
    v.type(":%s/a\\[s]/x\\ry/\r");
    expect(v.text()).toBe("AS 1\n2 x\ny\n3 x\ny\nx\ny 4\n");
  });

  test(":s///c asks at every match with the match highlighted: y, n, l, a, q", () => {
    const v = open("as as\nas\nas\nas\n", { cols: 80 });
    v.type(":%s/as/AS/gc\r");
    expect(v.status()).toStartWith("replace with AS (y/n/a/q/l/^E/^Y)?");
    expect(v.screen().cell(11, 0)).toMatchObject({ fg: 10 });
    // The match is highlighted; the cursor waits after the question.
    expect(v.screen().cell(0, 0)).toMatchObject({ reverse: true });
    expect(v.screen().cell(0, 3)).toMatchObject({ reverse: false });
    expect(v.cursor()).toEqual([11, 34]);
    v.type("y");
    expect(v.screen().cell(0, 3)).toMatchObject({ reverse: true });
    v.type("n");
    expect(v.screen().cell(1, 0)).toMatchObject({ reverse: true });
    v.type("x");
    expect(v.status()).toStartWith("replace with AS");
    v.type("l");
    expect(v.text()).toBe("AS as\nAS\nas\nas\n");
    expect(v.status().trim()).toBe("2,1           All");
    v.type(":%s/as/AS/gc\rna");
    expect(v.text()).toBe("AS as\nAS\nAS\nAS\n");
    // Two substitutions stay under 'report': no message.
    expect(v.status().trim()).toBe("4,1           All");
    v.type("u");
    expect(v.text()).toBe("AS as\nAS\nas\nas\n");
    v.type(":%s/as/X/c\rq");
    expect(v.text()).toBe("AS as\nAS\nas\nas\n");
    expect(v.cursor()[0]).toBe(1);
  });

  test(":s flags: n counts, & keeps the flags, a count, empty matches, unknown flags are errors", () => {
    const v = open("aaa b\naaa\nc\n", { cols: 80 });
    v.type(":%s/a//gn\r");
    expect(v.status()).toStartWith("6 matches on 2 lines");
    expect(v.text()).toBe("aaa b\naaa\nc\n");
    v.type(":s/a/x/g\r");
    expect(v.text()).toBe("xxx b\naaa\nc\n");
    v.type("j:&&\r");
    expect(v.text()).toBe("xxx b\nxxx\nc\n");
    v.type("gg:s/x/y/ 2\r");
    expect(v.text()).toBe("yxx b\nyxx\nc\n");
    v.type(":s/b*/-/g\r");
    expect(v.text()).toBe("yxx b\n-y-x-x-\nc\n");
    v.type(":s/y/z/q\r");
    expect(v.status()).toStartWith("E488: Trailing characters: q");
    v.type("gg:s/b/B/p\r");
    expect(v.status()).toStartWith("yxx B");
  });

  test(":w writes the buffer with a final newline and reports it; :w on a new file says [New]", async () => {
    const v = open("a\nb", { cols: 80 });
    v.type("x:w\r");
    await flush();
    expect(v.saves).toEqual(["\nb\n"]);
    expect(v.status()).toStartWith('"bird.conf" 2L, 3B written');
    expect(v.vim.dirty()).toBe(false);
    const n = open("", { isNew: true, cols: 80 });
    n.type("ihi" + ESC + ":w\r");
    await flush();
    expect(n.status()).toStartWith('"bird.conf" [New] 1L, 3B written');
  });

  test(":q refuses with changes (E37), :q! and ZQ quit, :wq, :x and ZZ save and quit", async () => {
    const v = open("a\n", { cols: 80 });
    v.type("x:q\r");
    expect(v.status()).toStartWith("E37: No write since last change (add ! to override)");
    expect(v.exited()).toBe(0);
    v.type(":q!\r");
    expect(v.exited()).toBe(1);
    expect(v.saves).toEqual([]);
    const z = open("a\n");
    z.type("ZQ");
    expect(z.exited()).toBe(1);
    const w = open("a\n");
    w.type("xib" + ESC + ":wq\r");
    expect(w.exited()).toBe(0);
    await flush();
    expect(w.saves).toEqual(["b\n"]);
    expect(w.exited()).toBe(1);
    const x = open("a\n");
    x.type(":x\r");
    expect(x.saves).toEqual([]);
    expect(x.exited()).toBe(1);
    const zz = open("a\n");
    zz.type("ddZZ");
    await flush();
    expect(zz.saves).toEqual([""]);
    expect(zz.exited()).toBe(1);
  });

  test("keys typed while a write is pending wait for it", async () => {
    const v = open("a\n");
    v.type(":w\rx");
    expect(v.text()).toBe("a\n");
    await flush();
    expect(v.text()).toBe("\n");
  });

  test("a failed write keeps the editor open with vim's E212", async () => {
    const v = open("a\n", { cols: 80, saveError: "Permission denied" });
    v.type(":wq\r");
    await flush();
    expect(v.exited()).toBe(0);
    expect(v.status()).toStartWith(`"bird.conf" E212: Can't open file for writing: Permission denied`);
  });

  test(":e! reverts to the file; :e refuses with changes", () => {
    const v = open("a\nb\n", { cols: 80 });
    v.type("dd:e\r");
    expect(v.status()).toStartWith("E37: No write since last change (add ! to override)");
    v.type(":e!\r");
    expect(v.text()).toBe("a\nb\n");
    expect(v.status()).toStartWith('"bird.conf" 2L, 4B');
    expect(v.vim.dirty()).toBe(false);
  });

  test("unknown commands and long messages press for ENTER", () => {
    const v = open("a\n", { cols: 30, rows: 6 });
    v.type(":frobnicate\r");
    const l = v.lines();
    expect(l.slice(-2).join("")).toBe("Press ENTER or type command to continue");
    expect(l.slice(-4, -2).join("")).toBe("E492: Not an editor command: frobnicate");
    v.type("\r");
    expect(v.lines().at(-1)).not.toContain("Press ENTER");
  });

  test("Ctrl-G shows the file, its state and the position", () => {
    const v = open("a\nb\nc\nd\n");
    v.type("j\x07");
    expect(v.status()).toStartWith('"bird.conf" 4 lines --50%--');
    v.type("x\x07");
    expect(v.status()).toStartWith('"bird.conf" [Modified] 4 lines --50%--');
    expect(open("a\n", { readOnly: true }).vim.key("\x07") ?? null).toBeNull();
  });

  test("Ctrl-C in Normal mode says how to quit", () => {
    const v = open("a\n", { cols: 80 });
    v.type("\x03");
    expect(v.status()).toStartWith("Type  :qa  and press <Enter> to exit Vim");
    v.type("x\x03");
    expect(v.status()).toStartWith("Type  :qa!  and press <Enter> to abandon all changes and exit Vim");
  });
});

describe("read-only files", () => {
  test("changing one warns W10 once (after -- INSERT --); :w refuses with E45; :w! tries", async () => {
    const v = open("log\n", { readOnly: true, cols: 80, saveError: "Permission denied" });
    v.type("i");
    expect(v.status()).toStartWith("-- INSERT --W10: Warning: Changing a readonly file");
    expect(v.screen().cell(11, 12)).toMatchObject({ fg: 9 });
    v.type("x" + ESC + ":w\r");
    expect(v.status()).toStartWith("E45: 'readonly' option is set (add ! to override)");
    expect(v.saves).toEqual([]);
    v.type(":wq\r");
    expect(v.status()).toStartWith("E45:");
    v.type(":w!\r");
    await flush();
    expect(v.saves).toEqual(["xlog\n"]);
    expect(v.status()).toContain("E212");
    const n = open("log\n", { readOnly: true, cols: 80 });
    n.type("x");
    expect(n.status()).toStartWith("W10: Warning: Changing a readonly file");
    n.type("\x07");
    expect(n.status()).toStartWith('"bird.conf" [Modified][readonly] 1 lines --100%--'.replace("1 lines", "1 line"));
  });
});

describe("scrolling", () => {
  const many = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n") + "\n";

  test("scrolloff keeps 5 lines below the cursor; Ctrl-D, Ctrl-U, Ctrl-F, Ctrl-B, Ctrl-E, zt", () => {
    const v = open(many, { rows: 12 });
    v.type("6j");
    expect(v.lines()[0]).toBe("line 2");
    v.type("\x04");
    expect(v.cursor()[0]).toBeGreaterThan(0);
    expect(v.lines()[0]).toBe("line 7");
    v.type("\x15");
    expect(v.lines()[0]).toBe("line 2");
    v.type("\x06");
    expect(v.lines()[0]).toBe("line 11");
    v.type("\x02");
    expect(v.lines()[0]).toBe("line 2");
    v.type("\x05");
    expect(v.lines()[0]).toBe("line 3");
    // zt keeps 'scrolloff' lines above the cursor.
    v.type("20Gzt");
    expect(v.lines()[0]).toBe("line 15");
  });

  test("a search far away centres the match", () => {
    const v = open(many, { rows: 12 });
    v.type("/line 30\r");
    const l = v.lines();
    expect(l.indexOf("line 30")).toBe(5);
  });

  test("resize redraws for the new size", () => {
    const v = open(many, { cols: 40, rows: 12 });
    v.vim.resize(30, 6);
    const s = grid(v.vim.render(), 30, 6);
    expect(s.lines()).toHaveLength(6);
    expect(s.text(5)).toEndWith("Top");
  });
});

describe("keys", () => {
  test("arrow keys, Home, End and Delete work in every mode", () => {
    const v = open("abc\ndef\n");
    v.type("\x1b[B\x1b[C");
    expect(v.cursor()).toEqual([1, 1]);
    v.type("\x1b[F");
    expect(v.cursor()).toEqual([1, 2]);
    v.type("\x1b[H\x1b[3~");
    expect(v.text()).toBe("abc\nef\n");
    v.type("i\x1b[Ax" + ESC);
    expect(v.text()).toBe("xabc\nef\n");
  });

  test("bracketed paste inserts text literally", () => {
    const v = open("\n");
    v.type("i\x1b[200~line 1\r  line 2\x1b[201~" + ESC);
    expect(v.text()).toBe("line 1\n  line 2\n");
  });

  test("showcmd shows a pending command", () => {
    const v = open("a\n");
    v.type("2d");
    expect(v.status()).toContain("2d");
    v.type(ESC);
    expect(v.status()).not.toContain("2d");
  });
});

describe("changed on disk", () => {
  test("markSaved: the host wrote the buffer, so it is no longer modified", () => {
    const v = open("a\n");
    v.type("x");
    expect(v.vim.dirty()).toBe(true);
    v.vim.markSaved(v.text());
    expect(v.vim.dirty()).toBe(false);
    v.type("u");
    expect(v.vim.dirty()).toBe(true);
  });

  test("another editor's save makes :w ask first; y writes, any other key does not; :w! does not ask", async () => {
    const v = open("a\n");
    v.vim.changedOnDisk();
    v.type(":w\r");
    // Two rows, as vim shows it, so the question is never cut off.
    const rows = v.lines();
    expect(rows.at(-2)).toBe("WARNING: The file has been changed since reading it!!!");
    expect(rows.at(-1)).toBe("Do you really want to write to it (y/n)?");
    v.type("n");
    await flush();
    expect(v.saves).toEqual([]);
    expect(v.lines()[0]).toBe("a");
    v.type(":w\ry");
    await flush();
    expect(v.saves).toEqual(["a\n"]);
    v.vim.changedOnDisk();
    v.type(":w!\r");
    await flush();
    expect(v.saves).toEqual(["a\n", "a\n"]);
  });
});

describe("file names and other files", () => {
  test(":w with the buffer's own file named another way writes it, as vim does, without E13", async () => {
    const v = open("a\n", { path: "bird.conf", files: { "/root/bird.conf": "a\n" } });
    v.type("x:w /root/bird.conf\r");
    await flush();
    expect(v.saves).toEqual(["\n"]);
    expect(v.status()).not.toContain("E13");
    expect(v.vim.dirty()).toBe(false);
  });

  test("+N opens on line N and + on the last; :w FILE writes elsewhere and refuses an existing file without !", async () => {
    // Wide enough that `"other.conf" [New] 8L, 142B written` is not shortened with `<`.
    const v = open(BIRD, { line: 4, cols: 80 });
    expect(v.cursor()).toEqual([3, 0]);
    expect(open(BIRD, { line: Number.MAX_SAFE_INTEGER }).cursor()[0]).toBe(7);
    v.type(":w other.conf\r");
    await flush();
    expect(v.files["other.conf"]).toBe(BIRD);
    expect(v.status()).toStartWith('"other.conf" [New] 8L, ');
    v.type(":w other.conf\r");
    await flush();
    expect(v.status()).toStartWith("E13: File exists (add ! to override)");
    v.type(":w! other.conf\r");
    await flush();
    expect(v.status()).toStartWith('"other.conf" 8L, ');
    expect(v.saves).toEqual([BIRD, BIRD]);
  });

  test("an unnamed buffer: :w is E32, :r FILE reads below the cursor, a missing file is E484, :w FILE names the buffer", async () => {
    const v = open("", { path: "", isNew: true, files: { "/etc/x": "a\nb\n" } });
    v.type(":w\r");
    expect(v.status()).toStartWith("E32: No file name");
    v.type(":r /etc/x\r");
    await flush();
    expect(v.text()).toBe("\na\nb\n");
    expect(v.cursor()).toEqual([1, 0]);
    expect(v.status()).toStartWith('"/etc/x" 2L, 4B');
    v.type(":r /nope\r");
    await flush();
    expect(v.status()).toStartWith("E484: Can't open file /nope");
    v.type(":w new.txt\r");
    await flush();
    expect(v.files["new.txt"]).toBe("\na\nb\n");
    expect(v.vim.dirty()).toBe(false);
    v.type("\x07");
    expect(v.status()).toStartWith('"new.txt"');
    v.type("uu");
    expect(v.text()).toBe("");
  });
});

describe("visual block", () => {
  test("Ctrl-V selects a block; d and y take it blockwise and P and p put it back as a block", () => {
    const v = open("abcd\nefgh\nijkl\n");
    v.type("l\x16jl");
    expect(v.status()).toStartWith("-- VISUAL BLOCK --");
    expect(v.screen().cell(0, 1)).toMatchObject({ bg: 8 });
    expect(v.screen().cell(0, 3)).toMatchObject({ bg: null });
    v.type("d");
    expect(v.text()).toBe("ad\neh\nijkl\n");
    expect(v.cursor()).toEqual([0, 1]);
    v.type("P");
    expect(v.text()).toBe("abcd\nefgh\nijkl\n");
    v.type("gg0\x16jjy$p");
    expect(v.text()).toBe("abcda\nefghe\nijkli\n");
    v.type("u");
    expect(v.text()).toBe("abcd\nefgh\nijkl\n");
  });

  test("I and A insert on every line of the block; $ appends at each line's end; c changes the block", () => {
    const v = open("one\ntwo\nthree\n");
    v.type("\x16jjI# \x1b");
    expect(v.text()).toBe("# one\n# two\n# three\n");
    expect(v.cursor()).toEqual([0, 0]);
    v.type("gg\x16jj$A;\x1b");
    expect(v.text()).toBe("# one;\n# two;\n# three;\n");
    v.type("gg\x16jjlc--\x1b");
    expect(v.text()).toBe("--one;\n--two;\n--three;\n");
    v.type("u");
    expect(v.text()).toBe("# one;\n# two;\n# three;\n");
  });

  test("r replaces every character of the block; A pads short lines; O moves to the other corner on the same line", () => {
    const v = open("abc\nx\nabc\n");
    v.type("l\x16jjlrZ");
    expect(v.text()).toBe("aZZ\nx\naZZ\n");
    v.type("ggll\x16jjA!\x1b");
    expect(v.text()).toBe("aZZ!\nx  !\naZZ!\n");
    v.type("gg$\x16jjA.\x1b");
    expect(v.text()).toBe("aZZ!.\nx  !.\naZZ!.\n");
    v.type("gg0\x16jlO");
    expect(v.cursor()).toEqual([1, 0]);
    v.type("d");
    expect(v.text()).toBe("Z!.\n !.\naZZ!.\n");
  });
});

describe("macros, numbers and jumps", () => {
  test("keyBytes turns keys back into what xterm sends", () => {
    const keys = parseKeys("Ix\x1b\r\t\x7f\x17\x1b[A\x1b[3~");
    expect(parseKeys(keys.map(keyBytes).join(""))).toEqual(keys);
    expect(keyBytes({ paste: "a" })).toBe("\x1b[200~a\x1b[201~");
  });

  test("q records into a register, @ replays it with a count, @@ repeats; the status line says recording", () => {
    const v = open("a\nb\nc\nd\ne\n");
    v.type("qq");
    expect(v.status()).toStartWith("recording @q");
    v.type("I- ");
    expect(v.status()).toStartWith("-- INSERT --recording @q");
    v.type("\x1bjq");
    expect(v.status()).not.toContain("recording");
    v.type("2@q");
    expect(v.text()).toBe("- a\n- b\n- c\nd\ne\n");
    v.type("@@");
    expect(v.text()).toBe("- a\n- b\n- c\n- d\ne\n");
  });

  test("a macro with Esc then O or [ replays those keys, not an escape sequence; a yanked one reads Esc literally", () => {
    const v = open("a\nb\n");
    for (const k of ["q", "a", "A", "1", ESC, "O", "z", ESC, "j", "j", "q"]) v.type(k);
    expect(v.text()).toBe("z\na1\nb\n");
    v.type("@a");
    expect(v.text()).toBe("z\na1\nz\nb1\n");
    const w = open(`ix${ESC}Oy${ESC}\nq\n`);
    w.type('"ay$j');
    w.type("@a");
    expect(w.text()).toBe(`ix${ESC}Oy${ESC}\ny\nxq\n`);
  });

  test("Ctrl-A and Ctrl-X change the number at or after the cursor: counts, a minus sign, leading zeros; and on each selected line", () => {
    const v = open("port 8 x\nid -5\nn 007\nab-1\n");
    v.type("\x01");
    expect(v.text().split("\n")[0]).toBe("port 9 x");
    expect(v.cursor()).toEqual([0, 5]);
    v.type("10\x18");
    expect(v.text().split("\n")[0]).toBe("port -1 x");
    expect(v.cursor()).toEqual([0, 6]);
    v.type("j0\x01j0\x01j0\x01");
    expect(v.text()).toBe("port -1 x\nid -4\nn 008\nab-2\n");
    v.type("ggVG\x01");
    expect(v.text()).toBe("port 0 x\nid -3\nn 009\nab-3\n");
    v.type("u");
    expect(v.text()).toBe("port -1 x\nid -4\nn 008\nab-2\n");
  });

  test("the jump list: G, searches and :N are jumps; Ctrl-O goes back, Tab (Ctrl-I) forward; '' returns", () => {
    const v = open(`${Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n")}\n`, { rows: 40 });
    v.type("5G");
    v.type("/line 20\r");
    v.type(":25\r");
    expect(v.cursor()[0]).toBe(24);
    v.type("\x0f");
    expect(v.cursor()[0]).toBe(19);
    v.type("\x0f\x0f");
    expect(v.cursor()[0]).toBe(0);
    v.type("\x0f");
    expect(v.bells()).toBe(1);
    v.type("\t");
    expect(v.cursor()[0]).toBe(4);
    v.type("\t\t");
    expect(v.cursor()[0]).toBe(24);
    v.type("gg''");
    expect(v.cursor()[0]).toBe(24);
  });
});

describe("ex: global, move, copy, sort, normal, filetype", () => {
  test(":g and :v run d, s, m, t and normal on matching lines; each is one undo step", () => {
    const v = open("b 2\n# x\na 1\n# y\nc 3\n");
    v.type(":g/^#/d\r");
    expect(v.text()).toBe("b 2\na 1\nc 3\n");
    v.type("u");
    expect(v.text()).toBe("b 2\n# x\na 1\n# y\nc 3\n");
    // Undo puts the cursor on the first line it restored.
    expect(v.cursor()).toEqual([1, 0]);
    v.type(":v/^#/s/ /=/\r");
    expect(v.text()).toBe("b=2\n# x\na=1\n# y\nc=3\n");
    v.type(":g/^#/m0\r");
    expect(v.text()).toBe("# y\n# x\nb=2\na=1\nc=3\n");
    v.type(":g/=/normal A;\r");
    expect(v.text()).toBe("# y\n# x\nb=2;\na=1;\nc=3;\n");
    v.type(":g/x/t$\r");
    expect(v.text()).toBe("# y\n# x\nb=2;\na=1;\nc=3;\n# x\n");
    v.type("u");
    expect(v.text()).toBe("# y\n# x\nb=2;\na=1;\nc=3;\n");
    v.type(":g/nothing/d\r");
    expect(v.status()).toStartWith("Pattern not found: nothing");
    v.type(":g/=/p\r");
    expect(v.lines().slice(-4)).toEqual(["b=2;", "a=1;", "c=3;", "Press ENTER or type command to continue"]);
  });

  test(":m, :t and :co move and copy ranges; moving a range into itself is E134", () => {
    const v = open("1\n2\n3\n4\n");
    v.type(":1,2m$\r");
    expect(v.text()).toBe("3\n4\n1\n2\n");
    v.type(":1t.\r");
    expect(v.text()).toBe("3\n4\n1\n2\n3\n");
    v.type(":2,3co0\r");
    expect(v.text()).toBe("4\n1\n3\n4\n1\n2\n3\n");
    v.type(":1,3m2\r");
    expect(v.status()).toStartWith("E134: Cannot move a range of lines into itself");
  });

  test(":sort sorts the file or a range; n numerically, u drops duplicates, ! reverses", () => {
    const v = open("b10\na2\nb10\nc\na1\n");
    v.type(":sort\r");
    expect(v.text()).toBe("a1\na2\nb10\nb10\nc\n");
    v.type(":sort n\r");
    expect(v.text()).toBe("c\na1\na2\nb10\nb10\n");
    v.type(":sort! nu\r");
    expect(v.text()).toBe("b10\na2\na1\nc\n");
    v.type(":2,3sort\r");
    expect(v.text()).toBe("b10\na1\na2\nc\n");
  });

  test(":normal runs keys on each line of a range; :set ft switches the highlighting and :set ft? reports it", () => {
    const v = open("a\nb\nc\n");
    v.type(":%norm Ax\r");
    expect(v.text()).toBe("ax\nbx\ncx\n");
    v.type("u");
    expect(v.text()).toBe("a\nb\nc\n");
    const s = open("protocol bgp x {\n}\n", { syntax: "text" });
    expect(s.screen().cell(0, 0)).toMatchObject({ fg: null });
    s.type(":set ft=bird\r");
    expect(s.screen().cell(0, 0)).toMatchObject({ fg: 11 });
    s.type(":set ft?\r");
    expect(s.status()).toStartWith("  filetype=bird");
    s.type(":set ft=cobol\r");
    expect(s.status()).toStartWith("E474: Invalid argument: ft=cobol");
  });
});
