import { describe, expect, test } from "bun:test";
import { sh } from "../../testing/sh.ts";

function setup() {
  const t = sh();
  t.host.fs["/root/s.txt"] = "b 10\na 9\nc 100\nB 2\na 9\n";
  t.host.fs["/root/c.csv"] = "x,3,a\ny,1,b\nnodelim\n";
  t.host.fs["/root/h.txt"] = "1G\n10K\n2M\n512\n";
  t.host.fs["/root/q.txt"] = "a\na\nB\nb\nc\na\n";
  t.host.fs["/root/u8.txt"] = "héllo\n";
  return t;
}

describe("wc", () => {
  test("counts and GNU widths", () => {
    const { run } = setup();
    expect(run("wc notes.txt")).toBe(" 2  7 53 notes.txt");
    expect(run("wc -l notes.txt")).toBe("2 notes.txt");
    expect(run("cat notes.txt | wc -l")).toBe("2");
    expect(run("cat notes.txt | wc")).toBe("      2       7      53");
    expect(run("wc -l notes.txt /etc/hostname")).toBe(" 2 notes.txt\n 1 /etc/hostname\n 3 total");
    expect(run("wc -m u8.txt")).toBe("6 u8.txt");
    expect(run("wc -c u8.txt")).toBe("7 u8.txt");
    expect(run("wc -c /nope")).toBe("wc: /nope: No such file or directory");
  });
});

describe("sort", () => {
  test("byte order, -f -u -r -n -k -t -h", () => {
    const { run } = setup();
    expect(run("sort s.txt")).toBe("B 2\na 9\na 9\nb 10\nc 100");
    expect(run("sort -f s.txt")).toBe("a 9\na 9\nb 10\nB 2\nc 100");
    expect(run("sort -u s.txt")).toBe("B 2\na 9\nb 10\nc 100");
    expect(run("sort -r s.txt")).toBe("c 100\nb 10\na 9\na 9\nB 2");
    expect(run("sort -k2 s.txt")).toBe("b 10\nc 100\nB 2\na 9\na 9");
    expect(run("sort -n -k2 s.txt")).toBe("B 2\na 9\na 9\nb 10\nc 100");
    expect(run("sort -k2,2nr s.txt")).toBe("c 100\nb 10\na 9\na 9\nB 2");
    expect(run("sort -t, -k2 c.csv")).toBe("nodelim\ny,1,b\nx,3,a");
    expect(run("sort -h h.txt")).toBe("512\n10K\n2M\n1G");
    expect(run("cat s.txt | sort -u | head -n 1")).toBe("B 2");
  });

  test("clustered options: -k and -t take the rest of the cluster or the next argument", () => {
    const { run } = setup();
    expect(run("sort -nk2 s.txt")).toBe("B 2\na 9\na 9\nb 10\nc 100");
    expect(run("sort -rnk2 s.txt")).toBe("c 100\nb 10\na 9\na 9\nB 2");
    expect(run("sort -nt, -k2 c.csv")).toBe("nodelim\ny,1,b\nx,3,a");
    expect(run("sort -nk s.txt")).toBe("sort: invalid number at field start: invalid count at start of 's.txt'");
    expect(run("sort -nk")).toBe("sort: option requires an argument -- 'k'\nTry 'sort --help' for more information.");
    expect(run("sort -nx s.txt")).toBe("sort: invalid option -- 'x'\nTry 'sort --help' for more information.");
  });

  test("errors", () => {
    const { run } = setup();
    expect(run("sort -t ab s.txt")).toBe("sort: multi-character tab 'ab'");
    expect(run("sort /nope")).toBe("sort: cannot read: /nope: No such file or directory");
    expect(run("sort -k x s.txt")).toBe("sort: invalid number at field start: invalid count at start of 'x'");
  });
});

describe("uniq", () => {
  test("-c -d -u -i", () => {
    const { run, host } = setup();
    expect(run("uniq q.txt")).toBe("a\nB\nb\nc\na");
    expect(run("uniq -c q.txt")).toBe("      2 a\n      1 B\n      1 b\n      1 c\n      1 a");
    expect(run("uniq -d q.txt")).toBe("a");
    expect(run("uniq -u q.txt")).toBe("B\nb\nc\na");
    expect(run("uniq -i -c q.txt")).toBe("      2 a\n      2 B\n      1 c\n      1 a");
    expect(run("sort q.txt | uniq -c")).toBe("      1 B\n      3 a\n      1 b\n      1 c");
    expect(run("uniq q.txt out.txt")).toBe("");
    expect(host.fs["/root/out.txt"]).toBe("a\nB\nb\nc\na\n");
    expect(run("uniq q.txt a b")).toBe("uniq: extra operand 'b'\nTry 'uniq --help' for more information.");
  });
});

describe("tee", () => {
  test("writes through the redirect rules and passes input on", () => {
    const { run, host } = setup();
    expect(run("echo hi | tee a.txt")).toBe("hi");
    expect(run("echo again | tee -a a.txt /dev/null")).toBe("again");
    expect(host.fs["/root/a.txt"]).toBe("hi\nagain\n");
    expect(run("echo x | tee /run/x")).toBe("tee: /run/x: Read-only file system\nx");
    expect(run("tee a.txt")).toBe("tee: reading from the terminal is not supported by the game");
  });
});

describe("cut", () => {
  test("-d -f -s -c and lists", () => {
    const { run } = setup();
    expect(run("cut -d, -f2 c.csv")).toBe("3\n1\nnodelim");
    expect(run("cut -d , -f1,3 -s c.csv")).toBe("x,a\ny,b");
    expect(run("cut -d, -f2- c.csv")).toBe("3,a\n1,b\nnodelim");
    expect(run("cut -c 1-3 notes.txt")).toBe("ups\nups");
    expect(run("cut -c -2,4 c.csv")).toBe("x,,\ny,,\nnoe");
    expect(run("echo a:b | cut -d: -f2")).toBe("b");
  });

  test("clustered options", () => {
    const { run } = setup();
    expect(run("cut -sf1 -d, c.csv")).toBe("x\ny");
    expect(run("cut -sd, -f2 c.csv")).toBe("3\n1");
    expect(run("cut -sd, -f2,3 c.csv")).toBe("3,a\n1,b");
    expect(run("cut -sx -f1 c.csv")).toBe("cut: invalid option -- 'x'\nTry 'cut --help' for more information.");
  });

  test("errors", () => {
    const { run } = setup();
    const hint = "Try 'cut --help' for more information.";
    expect(run("cut c.csv")).toBe(`cut: you must specify a list of bytes, characters, or fields\n${hint}`);
    expect(run("cut -f 0 c.csv")).toBe(`cut: fields are numbered from 1\n${hint}`);
    expect(run("cut -f x c.csv")).toBe(`cut: invalid field value 'x'\n${hint}`);
    expect(run("cut -f 3-1 c.csv")).toBe(`cut: invalid decreasing range\n${hint}`);
    expect(run("cut -d ab -f1 c.csv")).toBe(`cut: the delimiter must be a single character\n${hint}`);
    expect(run("cut -c1 -f1 c.csv")).toBe(`cut: only one list may be specified\n${hint}`);
    expect(run("cut -d, -c1 c.csv")).toBe(`cut: an input delimiter may be specified only when operating on fields\n${hint}`);
  });
});

describe("tr", () => {
  test("translate, delete, squeeze, ranges, classes, escapes", () => {
    const { run, res } = setup();
    expect(run("echo Hello | tr a-z A-Z")).toBe("HELLO");
    expect(run("echo Hello | tr '[:lower:]' '[:upper:]'")).toBe("HELLO");
    expect(run("echo hello | tr -d l")).toBe("heo");
    expect(run("echo a1b2 | tr -d '[:digit:]'")).toBe("ab");
    expect(run("echo 'a  b   c' | tr -s ' '")).toBe("a b c");
    expect(run("echo aabbcc | tr -s a-c x")).toBe("x");
    expect(run("echo abc | tr abc x")).toBe("xxx");
    expect(res("cat notes.txt | tr '\\n' ' '")).toEqual({ output: "upstream A: 198.51.100.0 AS64600 upstream B: pending ", effects: [], noNewline: true });
    expect(run("echo 'a\tb' | tr '\\t' ,")).toBe("a,b");
  });

  test("errors", () => {
    const { run } = setup();
    const hint = "Try 'tr --help' for more information.";
    expect(run("echo a | tr")).toBe(`tr: missing operand\n${hint}`);
    expect(run("echo a | tr ab")).toBe(`tr: missing operand after 'ab'\nTwo strings must be given when translating.\n${hint}`);
    expect(run("echo a | tr -d a b")).toBe(`tr: extra operand 'b'\nOnly one string may be given when deleting without squeezing repeats.\n${hint}`);
    expect(run("echo a | tr z-a x")).toBe("tr: range-endpoints of 'z-a' are in reverse collating sequence order");
    expect(run("tr a b")).toBe("tr: reading from the terminal is not supported by the game");
  });
});
