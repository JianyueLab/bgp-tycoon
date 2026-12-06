import { describe, expect, test } from "bun:test";
import { formatList, type List } from "./ast.ts";
import { parse } from "./parse.ts";

const fmt = (src: string): string => {
  const r = parse(src);
  if (r === null) return "<empty>";
  return "error" in r ? r.error : formatList(r);
};
const EOF = "bash: syntax error: unexpected end of file";
const near = (t: string) => `bash: syntax error near unexpected token \`${t}'`;
const unsupported = (op: string) => `bash: '${op}' is not supported by the game`;

describe("parse", () => {
  test("words, quotes, escapes and comments", () => {
    expect(fmt(`echo hello   "quoted  words" 'single' a\\ b`)).toBe(`echo hello 'quoted  words' 'single' a' 'b`);
    expect(fmt(`echo "" ''`)).toBe(`echo '' ''`);
    expect(fmt(`echo "a\\"b\\\\c\\x"`)).toBe(`echo 'a"b\\c\\x'`);
    expect(fmt("ls # comment")).toBe("ls");
    expect(fmt("   # only a comment")).toBe("<empty>");
    expect(fmt("")).toBe("<empty>");
    expect(fmt("echo a#b")).toBe("echo a#b");
  });

  test("lists and pipelines", () => {
    expect(fmt("ls; pwd")).toBe("ls ; pwd");
    expect(fmt("a && b || c")).toBe("a && b || c");
    expect(fmt("ls;")).toBe("ls");
    expect(fmt("cat f | grep x | head -1")).toBe("cat f | grep x | head -1");
  });

  test("redirects anywhere among the words", () => {
    expect(fmt("echo hi >f 2>>e <in")).toBe("echo hi >f 2>>e <in");
    expect(fmt("echo hi > f")).toBe("echo hi >f");
    expect(fmt("cmd 2>&1 &>all 1>o 1>>p")).toBe("cmd 2>&1 &>all >o >>p");
    expect(fmt(">f echo hi")).toBe("echo hi >f");
    expect(fmt("echo a2>f")).toBe("echo a2 >f");
    expect(fmt("> f")).toBe(">f");
  });

  test("parameters, substitutions and tildes", () => {
    expect(fmt("echo $HOME ${PWD} $? $$ $0 $# $1 a$")).toBe("echo ${HOME} ${PWD} ${?} ${$} ${0} ${#} ${1} a$");
    expect(fmt(`echo "$X"`)).toBe(`echo ''"\${X}"`);
    expect(fmt("echo '$X'")).toBe("echo '$X'");
    expect(fmt("echo $(hostname -s) `pwd`")).toBe("echo $(hostname -s) $(pwd)");
    expect(fmt("echo $(echo $(pwd))")).toBe("echo $(echo $(pwd))");
    expect(fmt(`echo "x $(pwd)"`)).toBe(`echo 'x '"$(pwd)"`);
    expect(fmt("echo $()")).toBe("echo $()");
    expect(fmt("cd ~/x ~ a~ '~'")).toBe("cd ~/x ~ a~ '~'");
  });

  test("leading NAME=value words are assignments", () => {
    const c = (parse("A=1 B=$x env A=2") as List).first.commands[0]!;
    expect(c.assigns.map((a) => a.name)).toEqual(["A", "B"]);
    expect(c.words).toHaveLength(2);
    expect((parse("echo A=1") as List).first.commands[0]!.assigns).toEqual([]);
    expect((parse("'A'=1") as List).first.commands[0]!.assigns).toEqual([]);
  });

  test("syntax errors use bash's text", () => {
    for (const s of [`echo "x`, "echo 'x", "echo $(pwd", "echo `pwd", "echo ${X"]) expect(fmt(s)).toBe(EOF);
    expect(fmt("ls |")).toBe(near("|"));
    expect(fmt("| ls")).toBe(near("|"));
    expect(fmt("; ls")).toBe(near(";"));
    expect(fmt("ls ;; pwd")).toBe(near(";;"));
    expect(fmt("ls &&")).toBe(near("&&"));
    expect(fmt("ls && || pwd")).toBe(near("||"));
    expect(fmt("echo >")).toBe(near("newline"));
    expect(fmt("echo > ;")).toBe(near(";"));
    expect(fmt("fi")).toBe(near("fi"));
    expect(fmt("echo ${1a}")).toBe("bash: ${1a}: bad substitution");
  });

  test("constructs the game leaves out", () => {
    expect(fmt("sleep 1 &")).toBe(unsupported("&"));
    expect(fmt("(ls)")).toBe(unsupported("("));
    expect(fmt("{ ls; }")).toBe(unsupported("{"));
    expect(fmt("cat <<EOF")).toBe(unsupported("<<"));
    expect(fmt("if true; then ls; fi")).toBe(unsupported("if"));
    expect(fmt("for i in a; do echo; done")).toBe(unsupported("for"));
    expect(fmt("while true; do ls; done")).toBe(unsupported("while"));
    expect(fmt("case x in esac")).toBe(unsupported("case"));
    expect(fmt("f() { ls; }")).toBe(unsupported("("));
    expect(fmt("function f { ls; }")).toBe(unsupported("function"));
    expect(fmt("echo $((1+2))")).toBe(unsupported("$(("));
    expect(fmt("echo ${X:-y}")).toBe(unsupported("${X:-y}"));
    expect(fmt("echo hi >&2")).toBe(unsupported(">&"));
    // Duplicating into standard error says what is left out, not the `&` after `1>`.
    expect(fmt("echo hi 1>&2")).toBe(unsupported(">&"));
    expect(fmt("ls 2>&-")).toBe(unsupported(">&"));
    expect(fmt("ls 2>&1")).toBe("ls 2>&1");
  });
});
