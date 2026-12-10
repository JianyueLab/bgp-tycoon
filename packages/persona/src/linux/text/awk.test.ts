import { describe, expect, test } from "bun:test";
import { sh } from "../../testing/sh.ts";

function setup() {
  const t = sh();
  t.host.fs["/root/r.txt"] = "eth1 up 1500\neth2 down 9000\nlo up 65536\n";
  t.host.fs["/root/t.tsv"] = "a\tb\n";
  return t;
}

describe("awk", () => {
  test("fields, print with commas and concatenation", () => {
    const { run } = setup();
    expect(run("awk '{print $1}' r.txt")).toBe("eth1\neth2\nlo");
    expect(run("awk '{print $1, $3}' r.txt")).toBe("eth1 1500\neth2 9000\nlo 65536");
    expect(run("awk '{print $1 $2}' r.txt")).toBe("eth1up\neth2down\nloup");
    expect(run("awk '{print NF, $NF, $(NF-1)}' r.txt")).toBe("3 1500 up\n3 9000 down\n3 65536 up");
    expect(run("awk '{print}' r.txt | head -n 1")).toBe("eth1 up 1500");
  });

  test("patterns: regex, negated regex, comparisons, && || !", () => {
    const { run } = setup();
    expect(run("awk '$2 == \"up\" {print $1}' r.txt")).toBe("eth1\nlo");
    expect(run("awk '/eth/' r.txt")).toBe("eth1 up 1500\neth2 down 9000");
    expect(run("awk '!/eth/' r.txt")).toBe("lo up 65536");
    expect(run("awk '$3 > 2000 && $2 ~ /up/ {print NR\": \"$1}' r.txt")).toBe("3: lo");
    expect(run("awk '$3 < 9000 {print $1}' r.txt")).toBe("eth1");
    expect(run("awk '$2 !~ /up/ || NR == 1 {print $1}' r.txt")).toBe("eth1\neth2");
  });

  test("BEGIN, END, variables, += and ++", () => {
    const { run } = setup();
    expect(run("awk 'BEGIN {n = 0} {n += $3; c++} END {print c, n}' r.txt")).toBe("3 76036");
    expect(run("awk 'BEGIN {print 1+2, 7/2, 10%3}'")).toBe("3 3.5 1");
    expect(run("awk 'END {print $1, NR}' r.txt")).toBe("lo 3");
  });

  test("printf with widths", () => {
    const { run } = setup();
    expect(run("awk '{printf \"%-5s|%6d|%x\\n\", $1, $3, $3}' r.txt")).toBe("eth1 |  1500|5dc\neth2 |  9000|2328\nlo   | 65536|10000");
    expect(run("awk 'BEGIN {printf \"%.2f %5.1f %05d %s%%\\n\", 2/3, 1.26, 42, \"x\"}'")).toBe("0.67   1.3 00042 x%");
  });

  test("-F and -v", () => {
    const { run } = setup();
    expect(run("awk -F: -v p=AS '{print p $2}' notes.txt")).toBe("AS 198.51.100.0 AS64600\nAS pending");
    expect(run("awk -F'\\t' '{print $2}' t.tsv")).toBe("b");
    expect(run("awk -F , '{print $2}' r.txt")).toBe("\n\n");
  });

  test("-F with a group in the regex splits only at its matches", () => {
    const { run } = setup();
    expect(run("echo 'a, b;c' | awk -F'(, |;)' '{print $2, $3}'")).toBe("b c");
  });

  test("print and printf with a parenthesised argument list", () => {
    const { run } = setup();
    expect(run("awk '{printf(\"%s=%d\\n\", $1, $3)}' r.txt")).toBe("eth1=1500\neth2=9000\nlo=65536");
    expect(run("awk 'NR == 1 {print($1, $2)}' r.txt")).toBe("eth1 up");
    expect(run("awk 'NR == 1 {print ($3) - 500}' r.txt")).toBe("1000");
    expect(run("awk 'NR == 1 {print ($1)($2), $3}' r.txt")).toBe("eth1up 1500");
    expect(run("awk '{print ($1, $2) > \"x\"}' r.txt")).toBe("awk: output redirection is not supported by the game");
    expect(run("awk '{print ($1, $2) $3}' r.txt")).toBe("awk: line 1: syntax error at or near $");
  });

  test("standard input", () => {
    const { run } = setup();
    expect(run("cat r.txt | awk '{print $2}' | sort | uniq -c")).toBe("      1 down\n      2 up");
  });

  test("constructs outside the subset", () => {
    const { run, s } = setup();
    expect(run("awk '{if ($1) print}' r.txt")).toBe("awk: if is not supported by the game");
    expect(s.lastStatus).toBe(2);
    expect(run("awk '{print length($1)}' r.txt")).toBe("awk: length() is not supported by the game");
    expect(run("awk '{a[$1] = 1}' r.txt")).toBe("awk: arrays is not supported by the game");
    expect(run("awk '{print > \"x\"}' r.txt")).toBe("awk: output redirection is not supported by the game");
    expect(run("awk '{$1 = \"x\"}' r.txt")).toBe("awk: assignment to fields is not supported by the game");
    expect(run("awk '/a/,/b/' r.txt")).toBe("awk: range patterns is not supported by the game");
    expect(run("awk '{print $1 ? 1 : 0}' r.txt")).toBe("awk: ?: is not supported by the game");
    expect(run("awk 'BEGIN {printf \"%e\", 1}'")).toBe("awk: printf %e is not supported by the game");
    expect(run("awk '{print length}' r.txt")).toBe("awk: length() is not supported by the game");
    expect(run("awk '{print FILENAME}' r.txt")).toBe("awk: FILENAME is not supported by the game");
    expect(run("awk '\"date\" | getline' r.txt")).toBe("awk: getline is not supported by the game");
  });

  test("syntax errors, unreadable files, usage", () => {
    const { run, s } = setup();
    expect(run("awk '{print $1' r.txt")).toBe("awk: line 1: syntax error at or near end of file");
    expect(run("awk '{print $1 }}' r.txt")).toBe("awk: line 1: syntax error at or near }");
    expect(run("awk '{print}' /nope")).toBe("awk: cannot open /nope (No such file or directory)");
    expect(s.lastStatus).toBe(2);
    expect(run("awk")).toBe("usage: awk [-F value] [-v var=value] [--] 'program text' [file ...]");
    expect(run("awk -v x '{print}' r.txt")).toBe("awk: improper assignment: -v x");
    expect(run("awk '{print}'")).toBe("awk: reading from the terminal is not supported by the game");
    expect(run("awk 'BEGIN {print 1/0}'")).toBe("awk: division by zero");
  });
});
