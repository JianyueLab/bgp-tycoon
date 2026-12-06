import { describe, expect, test } from "bun:test";
import { formatList, type List } from "./ast.ts";
import { expandRedirect, expandWord, expandWords, SHELL_PID, type ExpandEnv } from "./expand.ts";
import { globRegExp } from "./glob.ts";
import { parse } from "./parse.ts";

const FS = { "/etc/hostname": "r1\n", "/etc/bird/bird.conf": "x", "/root/a.txt": "", "/root/b.txt": "", "/root/.hidden": "", "/root/c.log": "", "/root/dir/x": "" };
const env = (over: Partial<ExpandEnv> = {}): ExpandEnv => ({
  vars: { HOME: "/root", X: "a  b", E: "", G: "*.txt" },
  lastStatus: 3,
  fs: FS,
  cwd: "/root",
  substitute: (l) => (l ? `<${formatList(l)}>` : ""),
  ...over,
});
const cmd = (src: string) => (parse(src) as List).first.commands[0]!;
const words = (src: string, e = env()): string[] => expandWords(cmd(src).words, e);

describe("expansion", () => {
  test("tilde at the start of a word", () => {
    expect(words("echo ~ ~/x a~ '~'")).toEqual(["echo", "/root", "/root/x", "a~", "~"]);
  });

  test("parameters: unset is empty, unquoted results split, quoted kept whole", () => {
    expect(words(`echo $X "$X" $E "$E" $? $$ $0 $# $1 \${X} $NOPE`)).toEqual(["echo", "a", "b", "a  b", "", "3", String(SHELL_PID), "bash", "0", "a", "b"]);
    expect(words(`echo '$X' "\\$X" a$E"b"`)).toEqual(["echo", "$X", "$X", "ab"]);
  });

  test("command substitution, split when unquoted", () => {
    expect(words("echo $(pwd) `hostname`")).toEqual(["echo", "<pwd>", "<hostname>"]);
    expect(words(`echo $(x) "$(x)"`, env({ substitute: () => "one two" }))).toEqual(["echo", "one", "two", "one two"]);
    expect(words("echo $()")).toEqual(["echo"]);
  });

  test("globs: sorted, dot files only explicitly, no match keeps the word", () => {
    expect(words("ls *.txt")).toEqual(["ls", "a.txt", "b.txt"]);
    expect(words("ls ?.log")).toEqual(["ls", "c.log"]);
    expect(words("ls [ab].txt [!a].txt [a-b]*")).toEqual(["ls", "a.txt", "b.txt", "b.txt", "a.txt", "b.txt"]);
    expect(words("ls .h*")).toEqual(["ls", ".hidden"]);
    expect(words("ls *")).toEqual(["ls", "a.txt", "b.txt", "c.log", "dir"]);
    expect(words("ls /etc/*")).toEqual(["ls", "/etc/bird", "/etc/hostname", "/etc/systemd"]);
    expect(words("ls */x */")).toEqual(["ls", "dir/x", "dir/"]);
    expect(words("ls *.none")).toEqual(["ls", "*.none"]);
    expect(words(`ls "*.txt" \\*.txt`)).toEqual(["ls", "*.txt", "*.txt"]);
    expect(words(`echo $G "$G"`)).toEqual(["echo", "a.txt", "b.txt", "*.txt"]);
  });

  test("assignment values and redirect targets", () => {
    expect(cmd("A=$X B=*.txt env").assigns.map((a) => expandWord(a.value, env()))).toEqual(["a  b", "*.txt"]);
    expect(expandRedirect(cmd("echo out.txt").words[1]!, env())).toBe("out.txt");
    expect(expandRedirect(cmd("echo $X").words[1]!, env())).toBeNull();
    expect(expandRedirect(cmd("echo *.txt").words[1]!, env())).toBeNull();
    expect(expandRedirect(cmd("echo $E").words[1]!, env())).toBeNull();
  });

  test("globRegExp", () => {
    expect(globRegExp("*.conf").test("bird.conf")).toBe(true);
    expect(globRegExp("*").test("a/b")).toBe(false);
    expect(globRegExp("a?c").test("abc")).toBe(true);
    expect(globRegExp("[]a]").test("]")).toBe(true);
    expect(globRegExp("x\\*").test("x*")).toBe(true);
    expect(globRegExp("x\\*").test("xy")).toBe(false);
    expect(globRegExp("[!0-9]").test("a")).toBe(true);
    expect(globRegExp("[!0-9]").test("5")).toBe(false);
    expect(globRegExp("[abc").test("[abc")).toBe(true);
    expect(globRegExp("*.CONF", true).test("bird.conf")).toBe(true);
    // A range out of order is no error: it matches nothing, so the word stays as typed (bash) and find finds nothing.
    expect(globRegExp("[z-a]*").test("zebra")).toBe(false);
    expect(globRegExp("[z-a]*").test("[z-a]x")).toBe(false);
    expect(words("echo [z-a]* b[z-a]")).toEqual(["echo", "[z-a]*", "b[z-a]"]);
  });
});
