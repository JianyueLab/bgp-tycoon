// Screens here were checked cell by cell against GNU nano 8.4 running in a pseudo-terminal.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { grid } from "../testgrid.ts";
import type { EditorFile } from "../types.ts";
import { helpLines } from "./help.ts";
import { nano } from "./index.ts";

const BIRD = [
  "# bird.conf",
  "router id 10.0.0.1;",
  "",
  "protocol device {",
  "\tscan time 10;",
  "}",
  "",
  "protocol kernel {",
  "\tipv4 { export all; };",
  "}",
  ...Array.from({ length: 32 }, (_, i) => `# filler line ${i + 11}`),
].join("\n").concat("\n");

const MAIN_BARS = [
  "^G Help      ^O Write Out ^F Where Is  ^K Cut       ^T Execute   ^C Location",
  "^X Exit      ^R Read File ^\\ Replace   ^U Paste     ^J Justify   ^/ Go To Line",
];

function open(over: Partial<EditorFile> = {}, cols = 80, rows = 24, saveResult: string | null = null, files: Record<string, string> = {}) {
  const file: EditorFile = { path: "f/bird.conf", text: BIRD, isNew: false, readOnly: false, syntax: "bird", ...over };
  const saves: string[] = [];
  const savedAs: string[] = [];
  let last: Promise<unknown> = Promise.resolve(null);
  let exited = 0;
  let bells = 0;
  const settle = <T,>(value: T): Promise<T> => {
    const p = Promise.resolve(value);
    last = p;
    return p;
  };
  const host = {
    save: (text: string) => {
      saves.push(text);
      return settle(saveResult);
    },
    saveAs: (name: string, text: string) => {
      saves.push(text);
      savedAs.push(name);
      if (saveResult === null) files[name] = text;
      return settle(saveResult);
    },
    read: (name: string) => settle(files[name] ?? null),
    resolve: (name: string) => (name.startsWith("/") ? name : `/root/${name}`),
    exit: () => void exited++,
    bell: () => void bells++,
  };
  const ed = nano(file, host, cols, rows);
  return {
    ed,
    saves,
    savedAs,
    files,
    /** Settles after the editor has handled the last save's or read's result, which it chained first. */
    saved: () => last,
    exited: () => exited,
    bells: () => bells,
    screen: () => grid(ed.render(), cols, rows),
    lines: () => grid(ed.render(), cols, rows).lines(),
  };
}

describe("nano screen", () => {
  test("opening a file: title bar, text, the Read message and the two shortcut rows", () => {
    const { screen } = open();
    const g = screen();
    expect(g.text(0)).toBe("  GNU nano 8.4                      f/bird.conf");
    expect(g.text(1)).toBe("# bird.conf");
    expect(g.text(5)).toBe("        scan time 10;");
    expect(g.text(20)).toBe("# filler line 20");
    expect(g.text(21)).toBe("                               [ Read 42 lines ]");
    expect([g.text(22), g.text(23)]).toEqual(MAIN_BARS);
    expect(g.cursor).toEqual([1, 0]);
    expect(g.cursorVisible).toBe(true);
    // The title bar and the message are in reverse video over their width; keys are reversed, their tags not.
    expect(g.cell(0, 79).reverse).toBe(true);
    expect(g.cell(21, 31).reverse).toBe(true);
    expect(g.cell(21, 30).reverse).toBe(false);
    expect(g.cell(22, 0).reverse && g.cell(22, 1).reverse).toBe(true);
    expect(g.cell(22, 3).reverse).toBe(false);
  });

  test("typing marks the buffer Modified; the Read message lasts for twenty keystrokes", () => {
    const { ed, lines } = open();
    ed.key("x");
    expect(lines()[0]).toBe("  GNU nano 8.4                      f/bird.conf                       Modified");
    expect(lines()[1]).toBe("x# bird.conf");
    expect(lines()[21]).toBe("                               [ Read 42 lines ]");
    ed.key("\x1b[D".repeat(18));
    expect(lines()[21]).toBe("                               [ Read 42 lines ]");
    ed.key("\x1b[C");
    expect(lines()[21]).toBe("");
    expect(ed.dirty()).toBe(true);
  });

  test("^C and F11 report the cursor position", () => {
    const { ed, lines } = open();
    ed.key("x\x03");
    expect(lines()[21]).toBe("           [ line  1/43 ( 2%), col  2/13 ( 15%), char   1/657 ( 0%) ]");
    ed.key("\x1b[B\x1b[B\x1b[B\x1b[B\x1b[F\x1b[23~");
    expect(lines()[21]).toBe("           [ line  5/43 (11%), col 22/22 (100%), char  66/657 (10%) ]");
  });

  test("a long line ends in > and scrolls sideways with < when the cursor goes near its end", () => {
    const long = Array.from({ length: 40 }, (_, i) => `word${String(i).padStart(2, "0")}`).join(" ");
    const { ed, screen } = open({ text: `short\n${long}\nend\n` });
    let g = screen();
    expect(g.text(2)).toBe("word00 word01 word02 word03 word04 word05 word06 word07 word08 word09 word10 wo>");
    expect(g.cell(2, 79).reverse).toBe(true);
    ed.key("\x1b[B\x1b[F\x1b[D");
    g = screen();
    expect(g.text(2)).toBe("<word31 word32 word33 word34 word35 word36 word37 word38 word39");
    expect(g.cursor).toEqual([2, 62]);
    ed.key("\x1b[B");
    expect(screen().text(2)).toBe("word00 word01 word02 word03 word04 word05 word06 word07 word08 word09 word10 wo>");
  });

  test("a narrow screen shortens the bars and drops the version from the title", () => {
    const { lines } = open({ path: "a/rather/long/path/to/bird.conf" }, 40, 12);
    const l = lines();
    expect(l[0]).toBe("    a/rather/long/path/to/bird.conf");
    expect(l[10]).toBe("^G Help   ^O Write O^F Where I^K Cut");
    expect(l[11]).toBe("^X Exit   ^R Read Fi^\\ Replace^U Paste");
  });
});

describe("writing and exiting", () => {
  test("^O asks for the file name with the Write Out bar, then writes and reports the lines", async () => {
    const { ed, lines, saves, saved } = open();
    ed.key("x\x0f");
    let l = lines();
    expect(l[21]).toBe("Write to File: f/bird.conf");
    expect(l[22]).toBe("^G Help             M-D DOS Format      M-A Append          M-B Backup File");
    expect(l[23]).toBe("^C Cancel           M-M Mac Format      M-P Prepend         ^T Browse");
    ed.key("\r");
    await saved();
    expect(saves).toEqual([`x${BIRD}`]);
    l = lines();
    expect(l[21]).toBe("                               [ Wrote 42 lines ]");
    expect(l[0]).toBe("  GNU nano 8.4                      f/bird.conf");
    expect(ed.dirty()).toBe(false);
  });

  test("F3 is Write Out and M-D toggles DOS format, written with CR LF", async () => {
    const { ed, lines, saves, saved } = open({ text: "a\nb\n" });
    ed.key("\x1b[13~\x1bd");
    expect(lines()[21]).toBe("Write to File [DOS Format]: f/bird.conf");
    ed.key("\r");
    await saved();
    expect(saves).toEqual(["a\r\nb\r\n"]);
  });

  test("markSaved: the host wrote the buffer, so the title bar drops Modified", () => {
    const { ed, lines } = open();
    ed.key("x");
    expect(lines()[0]).toEndWith("Modified");
    ed.markSaved(ed.text());
    expect(ed.dirty()).toBe(false);
    expect(lines()[0]).not.toContain("Modified");
  });

  test("a different name asks before saving under it; ^C at the name prompt cancels", () => {
    const { ed, lines } = open();
    ed.key("\x0fx\r");
    expect(lines().slice(21)).toEqual(["Save file under DIFFERENT NAME?", " Y Yes", " N No           ^C Cancel"]);
    ed.key("n");
    expect(lines()[21]).toBe("Write to File: f/bird.confx");
    ed.key("\x03");
    expect(lines()[21]).toBe("                                 [ Cancelled ]");
  });

  test("^X on a modified buffer asks Save modified buffer?; ^C cancels, N leaves without saving", () => {
    const { ed, lines, exited, saves } = open();
    ed.key("x\x18");
    expect(lines().slice(21)).toEqual(["Save modified buffer?", " Y Yes", " N No           ^C Cancel"]);
    expect(open().screen().cursor).toEqual([1, 0]);
    ed.key("\x03");
    expect(lines()[21]).toBe("                                 [ Cancelled ]");
    ed.key("\x18n");
    expect(exited()).toBe(1);
    expect(saves).toEqual([]);
  });

  test("^X, Y and Enter write the file and then leave", async () => {
    const { ed, lines, exited, saves, saved } = open();
    ed.key("x\x18y");
    expect(lines()[21]).toBe("Write to File: f/bird.conf");
    ed.key("\r");
    await saved();
    expect(saves.length).toBe(1);
    expect(exited()).toBe(1);
  });

  test("an unmodified buffer leaves at once with ^X or F2", () => {
    const a = open();
    a.ed.key("\x18");
    expect(a.exited()).toBe(1);
    const b = open();
    b.ed.key("\x1bOQ");
    expect(b.exited()).toBe(1);
  });

  test("an unwritable file warns on opening and refuses to be written", () => {
    const { ed, lines, screen, saves, bells } = open({ path: "f/ro.conf", readOnly: true });
    const g = screen();
    expect(g.text(21)).toBe("                       [ File 'f/ro.conf' is unwritable ]");
    // Error messages are bold white on red.
    expect(g.cell(21, 30)).toMatchObject({ fg: 7, bg: 1, bold: true });
    expect(bells()).toBe(1);
    ed.key("x\x0f\r");
    expect(lines()[21]).toBe("                 [ Error writing f/ro.conf: Permission denied ]");
    expect(saves).toEqual([]);
    expect(ed.dirty()).toBe(true);
  });

  test("a save that fails reports the host's error and keeps the buffer modified", async () => {
    const { ed, lines, saved } = open({}, 80, 24, "No space left on device");
    ed.key("x\x13");
    await saved();
    expect(lines()[21]).toBe("             [ Error writing f/bird.conf: No space left on device ]");
    expect(ed.dirty()).toBe(true);
  });

  test("keys typed while a save is in flight run after it", async () => {
    const { ed, lines, saved } = open();
    ed.key("x\x13yz");
    await saved();
    expect(lines()[1]).toBe("xyz# bird.conf");
  });

  test("a new file says New File; text() is what a save writes, with the final newline", () => {
    const { ed, lines } = open({ path: "f/new.conf", text: "", isNew: true });
    expect(lines()[21]).toBe("                                  [ New File ]");
    ed.key("abc\rdef");
    expect(ed.text()).toBe("abc\ndef\n");
    expect(open({ text: "no newline" }).ed.text()).toBe("no newline\n");
  });
});

describe("searching and replacing", () => {
  test("^W shows the search prompt and bar; Enter finds and highlights the match", () => {
    const { ed, lines, screen } = open();
    ed.key("\x17");
    let l = lines();
    expect(l[21]).toBe("Search:");
    expect(l[22]).toBe("^G Help         M-C Case Sens   M-B Backwards   ^P Older        ^T Go To Line");
    expect(l[23]).toBe("^C Cancel       M-R Reg.exp.    ^R Replace      ^N Newer");
    ed.key("filler\r");
    const g = screen();
    expect(g.cursor).toEqual([11, 2]);
    expect(g.cursorVisible).toBe(false);
    // The match is black on bright yellow.
    expect(g.cell(11, 2)).toMatchObject({ fg: 0, bg: 11 });
    expect(g.cell(11, 8).bg).toBe(null);
    ed.key("\x1bw");
    expect(screen().cursor).toEqual([12, 2]);
    ed.key("\x17");
    l = lines();
    expect(l[21]).toBe("Search [filler]:");
  });

  test("F6 searches too; wrapping around says Search Wrapped, a single hit says so, a miss is an error", () => {
    const { ed, lines, screen } = open();
    ed.key("\x1b[17~zzz\r");
    expect(lines()[21]).toBe('                              [ "zzz" not found ]');
    expect(screen().cell(21, 30).bg).toBe(1);
    ed.key("\x1f30\r\x1b[17~router\r");
    expect(lines()[21]).toBe("                               [ Search Wrapped ]");
    expect(screen().cursor).toEqual([2, 0]);
    ed.key("\x17\r");
    expect(lines()[21]).toBe("                        [ This is the only occurrence ]");
  });

  test("search toggles change the prompt: case, regexp, backwards", () => {
    const { ed, lines } = open();
    ed.key("\x17\x1bc\x1br\x1bb");
    expect(lines()[21]).toBe("Search [Case Sensitive] [Regexp] [Backwards]:");
    ed.key("\x03");
    expect(lines()[21]).toBe("                                 [ Cancelled ]");
  });

  test("^\\ asks what to replace and with what, then each instance, and counts the replacements", () => {
    const { ed, lines, screen } = open();
    ed.key("\x1c");
    expect(lines()[21]).toBe("Search (to replace):");
    expect(lines()[23]).toBe("^C Cancel           M-R Reg.exp.        ^R No Replace       ^N Newer");
    ed.key("filler\r");
    expect(lines().slice(21)).toEqual(["Replace with:", "^G Help                                 ^P Older", "^C Cancel                               ^N Newer"]);
    ed.key("LINE\r");
    expect(lines().slice(21)).toEqual(["Replace this instance?", " Y Yes           A All", " N No           ^C Cancel"]);
    expect(screen().cursorVisible).toBe(false);
    ed.key("n");
    ed.key("y");
    expect(lines()[12]).toBe("# LINE line 12");
    ed.key("a");
    expect(lines()[21]).toBe("                          [ Replaced 31 occurrences ]");
    expect(lines()[20]).toBe("# LINE line 20");
    expect(screen().cursor).toEqual([1, 0]);
  });

  test("M-R is Replace in the edit window", () => {
    const { ed, lines } = open();
    ed.key("\x1br");
    expect(lines()[21]).toBe("Search (to replace):");
  });
});

describe("cutting, pasting, undo", () => {
  test("^K cuts lines into the cutbuffer, ^U pastes them; M-U and M-E undo and redo", () => {
    const { ed, lines } = open();
    ed.key("\x0b\x0b");
    expect(lines()[1]).toBe("");
    ed.key("\x15");
    expect(lines().slice(1, 4)).toEqual(["# bird.conf", "router id 10.0.0.1;", ""]);
    ed.key("\x1bu");
    expect(lines()[21]).toBe("                                [ Undid paste ]");
    ed.key("\x1bu");
    expect(lines()[21]).toBe("                                 [ Undid cut ]");
    expect(lines()[1]).toBe("# bird.conf");
    // Back where the file was read, it is no longer modified.
    expect(lines()[0]).toBe("  GNU nano 8.4                      f/bird.conf");
    ed.key("\x1bu");
    expect(lines()[21]).toBe("                              [ Nothing to undo ]");
    ed.key("\x1be");
    expect(lines()[21]).toBe("                                 [ Redid cut ]");
  });

  test("F9 and F10 cut and paste; ^U on an empty cutbuffer complains", () => {
    const { ed, lines } = open();
    ed.key("\x15");
    expect(lines()[21]).toBe("                             [ Cutbuffer is empty ]");
    ed.key("\x1b[20~\x1b[B\x1b[21~");
    expect(lines().slice(1, 4)).toEqual(["router id 10.0.0.1;", "# bird.conf", ""]);
  });

  test("typing is undone as one addition", () => {
    const { ed, lines } = open();
    ed.key("abc\x1bu");
    expect(lines()[1]).toBe("# bird.conf");
    expect(lines()[21]).toBe("                               [ Undid addition ]");
  });
});

describe("moving", () => {
  test("^_ asks for a line and column and centres the line", () => {
    const { ed, lines, screen } = open();
    ed.key("\x1f");
    expect(lines()[21]).toBe("Enter line number, column number:");
    expect(lines()[22]).toBe("^G Help             ^W Begin of Paragr. ^Y First Line       ^T Go To Text");
    ed.key("30\r");
    expect(lines()[11]).toBe("# filler line 30");
    expect(screen().cursor).toEqual([11, 0]);
    ed.key("\x1f4,3\r");
    expect(screen().cursor).toEqual([4, 2]);
    // Column 3 of a line that starts with a tab is inside the tab: the cursor sits on it.
    ed.key("\x1f5,3\r");
    expect(screen().cursor).toEqual([5, 0]);
    ed.key("\x1fabc\r");
    expect(lines()[21]).toBe("                       [ Invalid line or column number ]");
  });

  test("PgDn and PgUp keep the cursor row; near the end PgDn goes to the last line", () => {
    const { ed, screen, lines } = open();
    ed.key("\x1b[6~");
    expect(screen().cursor).toEqual([1, 0]);
    expect(lines()[1]).toBe("# filler line 19");
    ed.key("\x1b[6~\x1b[6~");
    // The last line is already on screen, so the view stays put.
    expect(screen().cursor).toEqual([7, 0]);
    expect(lines()[1]).toBe("# filler line 37");
    ed.key("\x1b[5~");
    expect(screen().cursor).toEqual([7, 0]);
  });

  test("Down on the bottom row scrolls one line", () => {
    const { ed, lines } = open();
    ed.key("\x1b[B".repeat(20));
    expect(lines()[1]).toBe("router id 10.0.0.1;");
    expect(lines()[20]).toBe("# filler line 21");
  });
});

describe("help and odd keys", () => {
  test("^G shows the help text with its own title and bar; ^X closes it", () => {
    const { ed, lines, screen } = open();
    ed.key("\x07");
    const g = screen();
    expect(g.text(0)).toBe("                               Main nano help text");
    expect(g.text(2)).toBe(" The nano editor is designed to emulate the functionality and ease-of-use");
    expect(g.text(19)).toBe("^G     (F1)      Display this help text");
    expect(g.text(22)).toBe("^L Refresh   ^F Where Is  M-B Previous ^P Prev Line ^Y Prev Page M-\\ First Line");
    expect(g.text(23)).toBe("^X Close     ^B Where Was M-F Next     ^N Next Line ^V Next Page M-/ Last Line");
    expect(g.cursorVisible).toBe(false);
    // Key combos are cyan, as Debian's nanohelp syntax colours them.
    expect(g.cell(19, 0).fg).toBe(6);
    ed.key("\x1b[6~");
    expect(lines()[1]).toBe("^G     (F1)      Display this help text");
    ed.key("\x18");
    expect(lines()[0]).toBe("  GNU nano 8.4                      f/bird.conf");
  });

  test("the help text wraps exactly as nano wraps it at 80 and 50 columns", () => {
    const expand = (l: string) => {
      let o = "";
      for (const c of l) o += c === "\t" ? " ".repeat(8 - (o.length % 8)) : c;
      return o.trimEnd();
    };
    for (const cols of [80, 50]) {
      const want = readFileSync(new URL(`fixtures/help-${cols}.txt`, import.meta.url), "utf8").replace(/\n$/, "").split("\n");
      expect(helpLines(cols, 200).map(expand)).toEqual(want);
    }
  });

  test("unbound keys are named on the status bar", () => {
    const { ed, lines } = open();
    ed.key("\x1b1");
    expect(lines()[21]).toBe("                              [ Unbound key: M-1 ]");
    ed.key("\x1b[1;3P");
    expect(lines()[21]).toBe("                              [ Unknown sequence ]");
  });

  test("toggles report themselves", () => {
    const { ed, lines } = open();
    ed.key("\x1bi");
    expect(lines()[21]).toBe("                            [ Auto indent enabled ]");
    ed.key("\x1bx");
    expect(lines()[23]).toBe("                             [ Help mode disabled ]");
    expect(lines()[22]).toBe("# filler line 22");
  });
});

describe("file names and other files", () => {
  test("an unnamed buffer: New Buffer in the title; ^R inserts a file at the cursor; saving asks File Name to Write and takes the name", async () => {
    const t = open({ path: "", text: "", isNew: true }, 80, 24, null, { "/root/a": "one\ntwo\n" });
    expect(t.lines()[0]).toBe(`${"  GNU nano 8.4".padEnd(37)}New Buffer`);
    t.ed.key("\x12/root/a\r");
    await t.saved();
    expect(t.lines().slice(1, 3)).toEqual(["one", "two"]);
    expect(t.lines()[21]!.trim()).toBe("[ Read 2 lines ]");
    t.ed.key("\x13");
    expect(t.lines()[21]).toStartWith("File Name to Write:");
    t.ed.key("b\r");
    await t.saved();
    expect(t.savedAs).toEqual(["b"]);
    expect(t.files.b).toBe("one\ntwo\n");
    expect(t.lines()[0]).toMatch(/^ {2}GNU nano 8\.4 +b$/);
    expect(t.ed.dirty()).toBe(false);
  });

  test("^O under a different name saves there and nano takes that name", async () => {
    const t = open();
    t.ed.key("\x0fx\ry");
    await t.saved();
    expect(t.savedAs).toEqual(["f/bird.confx"]);
    expect(t.lines()[0]).toContain("f/bird.confx");
  });

  test("+LINE,COLUMN puts the cursor there; a missing file to insert is not found; a file changed on disk asks first", async () => {
    const t = open({ line: 2, col: 8 });
    expect(t.screen().cursor).toEqual([2, 7]);
    t.ed.key("\x12nope\r");
    await t.saved();
    expect(t.lines()[21]!.trim()).toBe('[ File "nope" not found ]');
    t.ed.changedOnDisk();
    t.ed.key("x\x13");
    expect(t.lines()[21]).toBe("File was modified since you opened it; continue saving?");
    t.ed.key("n");
    expect(t.saves).toEqual([]);
    t.ed.key("\x13");
    expect(t.lines()[21]).toBe("File was modified since you opened it; continue saving?");
    t.ed.key("y");
    await t.saved();
    expect(t.saves).toHaveLength(1);
    t.ed.key("x\x13");
    await t.saved();
    expect(t.saves).toHaveLength(2);
  });
});

describe("highlighting and toggles", () => {
  test("an unnamed buffer saved as a shell script is coloured as one from then on", async () => {
    const t = open({ path: "", text: "# note\n", isNew: true, syntax: "text" });
    expect(t.screen().cell(1, 0).fg).toBeNull();
    t.ed.key("\x13x.sh\r");
    await t.saved();
    expect(t.screen().cell(1, 0).fg).not.toBeNull();
  });

  test("a bird file is coloured by default; M-Y turns colouring off and on", () => {
    const { ed, screen, lines } = open();
    const g = screen();
    expect(g.cell(1, 0).fg).toBe(6); // "# bird.conf": comment
    expect(g.cell(4, 0).fg).toBe(2); // protocol: keyword
    expect(g.cell(4, 9).fg).toBe(12); // device: type
    expect(g.cell(2, 10).fg).toBe(3); // 10.0.0.1: constant
    ed.key("\x1by");
    expect(lines()[21]!.trim()).toBe("[ Color syntax highlighting disabled ]");
    expect(screen().cell(4, 0).fg).toBeNull();
    ed.key("\x1by");
    expect(screen().cell(4, 0).fg).toBe(2);
    expect(open({ syntax: "text" }).screen().cell(4, 0).fg).toBeNull();
  });

  test("M-N and -l show line numbers in a gutter as wide as the last line's number plus one", () => {
    const { ed, lines } = open();
    ed.key("\x1bn");
    expect(lines()[1]).toBe(" 1 # bird.conf");
    expect(lines()[21]!.trim()).toBe("[ Line numbering enabled ]");
    expect(open({ lineNumbers: true }).lines()[10]).toBe("10 }");
  });

  test("M-S continues long lines on the next rows; the cursor moves by buffer line", () => {
    const { ed, lines, screen } = open({ text: `${"x".repeat(100)}\nend\n` });
    ed.key("\x1bs");
    expect(lines().slice(1, 4)).toEqual(["x".repeat(80), "x".repeat(20), "end"]);
    expect(lines()[21]!.trim()).toBe("[ Soft wrapping of overlong lines enabled ]");
    ed.key("\x1b[B");
    expect(screen().cursor).toEqual([3, 0]);
  });

  test("M-M turns mouse reporting on (once) and off; a left click moves the cursor", () => {
    const { ed, screen } = open();
    expect(ed.render()).not.toContain("\x1b[?1000h");
    ed.key("\x1bm");
    expect(ed.render()).toStartWith("\x1b[?1000h\x1b[?1006h");
    expect(ed.render()).not.toContain("\x1b[?1000h");
    ed.key("\x1b[<0;6;3M\x1b[<0;6;3m");
    expect(screen().cursor).toEqual([2, 5]);
    ed.key("\x1bm");
    expect(ed.render()).toStartWith("\x1b[?1000l\x1b[?1006l");
  });
});
