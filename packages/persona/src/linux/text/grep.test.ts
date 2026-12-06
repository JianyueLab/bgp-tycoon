import { describe, expect, test } from "bun:test";
import { sh } from "../../testing/sh.ts";

const T = "alpha\nbeta (1)\ngamma+\nAlpha beta\ndelta\nbetamax\n";

function setup() {
  const t = sh();
  t.host.fs["/root/t.txt"] = T;
  t.host.fs["/root/u.txt"] = "zeta\n";
  t.host.fs["/root/d/a.conf"] = "x=1\n";
  t.host.fs["/root/d/sub/b.conf"] = "x=2\n";
  return t;
}

describe("grep", () => {
  test("basic regex by default, -E extended, -F fixed", () => {
    const { run } = setup();
    expect(run("grep 'beta (1)' t.txt")).toBe("beta (1)");
    expect(run("grep 'a\\+$' t.txt")).toBe("alpha\nAlpha beta\ndelta");
    expect(run("grep 'gamma+' t.txt")).toBe("gamma+");
    expect(run("grep -E 'ga(m)+a' t.txt")).toBe("gamma+");
    expect(run("grep -F 'a+' t.txt")).toBe("gamma+");
  });

  test("-i -w -x -o -c -v", () => {
    const { run } = setup();
    expect(run("grep -i '^alpha' t.txt")).toBe("alpha\nAlpha beta");
    expect(run("grep -w beta t.txt")).toBe("beta (1)\nAlpha beta");
    expect(run("grep -x delta t.txt")).toBe("delta");
    expect(run("grep -o 'beta[a-z]*' t.txt")).toBe("beta\nbeta\nbetamax");
    expect(run("grep -vc beta t.txt")).toBe("3");
  });

  test("-l -L -q -s -h -H and the exit status", () => {
    const { run } = setup();
    expect(run("grep -l beta t.txt u.txt")).toBe("t.txt");
    expect(run("grep -L beta t.txt u.txt")).toBe("u.txt");
    expect(run("grep -q delta t.txt; echo $?")).toBe("0");
    expect(run("grep -q nope t.txt; echo $?")).toBe("1");
    expect(run("grep x /nope")).toBe("grep: /nope: No such file or directory");
    expect(run("grep -s x /nope; echo $?")).toBe("2");
    expect(run("grep zeta /nope u.txt; echo $?")).toBe("grep: /nope: No such file or directory\nu.txt:zeta\n2");
    expect(run("grep -H delta t.txt")).toBe("t.txt:delta");
    expect(run("grep -h zeta t.txt u.txt")).toBe("zeta");
  });

  test("-e repeated; options after the pattern and files; --color accepted", () => {
    const { run } = setup();
    expect(run("grep -e alpha -e delta t.txt -n")).toBe("1:alpha\n5:delta");
    expect(run("grep --color=auto delta t.txt")).toBe("delta");
    expect(run("grep --colour delta t.txt")).toBe("delta");
  });

  test("context: -A -B -C with -- between groups", () => {
    const { run } = setup();
    expect(run("grep -i -A1 alpha t.txt")).toBe("alpha\nbeta (1)\n--\nAlpha beta\ndelta");
    expect(run("grep -n -B1 delta t.txt")).toBe("4-Alpha beta\n5:delta");
    expect(run("grep -C1 gamma t.txt")).toBe("beta (1)\ngamma+\nAlpha beta");
  });

  test("-r searches directories; with no file it searches . without the ./ prefix", () => {
    const { run } = setup();
    expect(run("grep -r x= d")).toBe("d/a.conf:x=1\nd/sub/b.conf:x=2");
    expect(run("grep x= d")).toBe("grep: d: Is a directory");
    expect(run("cd d; grep -R 'x=2'")).toBe("sub/b.conf:x=2");
  });

  test("errors", () => {
    const { run, s } = setup();
    expect(run("grep 'a\\(' t.txt")).toBe("grep: Unmatched ( or \\(");
    expect(s.lastStatus).toBe(2);
    expect(run("grep -A x a t.txt")).toBe("grep: x: invalid context length argument");
    expect(run("grep -Z a t.txt")).toBe("grep: invalid option -- 'Z'\nUsage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.");
    expect(run("grep")).toBe("Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.");
    expect(run("grep x")).toBe("grep: reading from the terminal is not supported by the game");
  });

  test("reads standard input", () => {
    const { run } = setup();
    expect(run("cat t.txt | grep -c beta")).toBe("3");
  });
});
