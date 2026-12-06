import { describe, expect, test } from "bun:test";
import { sh } from "../../testing/sh.ts";

const N = `${Array.from({ length: 12 }, (_, i) => i + 1).join("\n")}\n`;
const NOTES = "upstream A: 198.51.100.0 AS64600\nupstream B: pending";

function setup() {
  const t = sh();
  t.host.fs["/root/n.txt"] = N;
  return t;
}

describe("head and tail", () => {
  test("-n N, -N, -n +N, -n -N", () => {
    const { run } = setup();
    expect(run("head -n 3 n.txt")).toBe("1\n2\n3");
    expect(run("head -3 n.txt")).toBe("1\n2\n3");
    expect(run("head -n3 n.txt")).toBe("1\n2\n3");
    expect(run("head -n -10 n.txt")).toBe("1\n2");
    expect(run("tail -n 2 n.txt")).toBe("11\n12");
    expect(run("tail -3 n.txt")).toBe("10\n11\n12");
    expect(run("tail -n +11 n.txt")).toBe("11\n12");
    expect(run("cat n.txt | tail -n 1")).toBe("12");
  });

  test("-c N counts bytes; a cut line has no newline", () => {
    const { run, res } = setup();
    expect(run("head -c 4 n.txt")).toBe("1\n2");
    expect(res("head -c 3 n.txt")).toEqual({ output: "1\n2", effects: [], noNewline: true });
    expect(run("tail -c 3 n.txt")).toBe("12");
  });

  test("several files get headers", () => {
    const { run } = setup();
    expect(run("head -n 1 n.txt notes.txt")).toBe("==> n.txt <==\n1\n\n==> notes.txt <==\nupstream A: 198.51.100.0 AS64600");
  });

  test("errors", () => {
    const { run } = setup();
    expect(run("head -n x n.txt")).toBe("head: invalid number of lines: 'x'");
    expect(run("tail -n x n.txt")).toBe("tail: invalid number of lines: 'x'");
    expect(run("head -c x n.txt")).toBe("head: invalid number of bytes: 'x'");
    expect(run("head /nope")).toBe("head: cannot open '/nope' for reading: No such file or directory");
    expect(run("tail /etc")).toBe("tail: error reading '/etc': Is a directory");
    expect(run("head -x")).toBe("head: invalid option -- 'x'\nTry 'head --help' for more information.");
    expect(run("head -n")).toBe("head: option requires an argument -- 'n'\nTry 'head --help' for more information.");
    expect(run("tail -f /var/log/bird.log")).toBe("tail: following a file is not supported by the game");
  });
});

describe("cat", () => {
  test("-n numbers lines across files; - and no file read standard input", () => {
    const { run } = setup();
    expect(run("cat -n notes.txt")).toBe("     1\tupstream A: 198.51.100.0 AS64600\n     2\tupstream B: pending");
    expect(run("echo hi | cat")).toBe("hi");
    expect(run("echo hi | cat - notes.txt")).toBe(`hi\n${NOTES}`);
    expect(run("echo x | cat -n - notes.txt")).toBe("     1\tx\n     2\tupstream A: 198.51.100.0 AS64600\n     3\tupstream B: pending");
  });

  test("errors keep their place between files", () => {
    const { run } = setup();
    expect(run("cat notes.txt /nope n.txt | head -n 3")).toBe("cat: /nope: No such file or directory\nupstream A: 198.51.100.0 AS64600\nupstream B: pending\n1");
    expect(run("cat -x")).toBe("cat: invalid option -- 'x'\nTry 'cat --help' for more information.");
    expect(run("cat")).toBe("cat: reading from the terminal is not supported by the game");
  });
});
