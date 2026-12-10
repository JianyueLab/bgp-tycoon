import { describe, expect, test } from "bun:test";
import { sh } from "../../testing/sh.ts";

const R = "eth1 up 1500\neth2 down 9000\nlo up 65536\n";

function setup() {
  const t = sh();
  t.host.fs["/root/r.txt"] = R;
  return t;
}

describe("sed", () => {
  test("s with flags, delimiters, & and groups", () => {
    const { run } = setup();
    expect(run("sed 's/up/UP/' r.txt")).toBe("eth1 UP 1500\neth2 down 9000\nlo UP 65536");
    expect(run("sed 's|\\(eth\\)\\([0-9]\\)|\\2-\\1|' r.txt")).toBe("1-eth up 1500\n2-eth down 9000\nlo up 65536");
    expect(run("sed -E 's/([a-z]+)([0-9])/[&]/g' r.txt")).toBe("[eth1] up 1500\n[eth2] down 9000\nlo up 65536");
    expect(run("sed 's/0/X/2' r.txt")).toBe("eth1 up 150X\neth2 down 90X0\nlo up 65536");
    expect(run("sed 's/0/X/2g' r.txt")).toBe("eth1 up 150X\neth2 down 90XX\nlo up 65536");
    expect(run("sed 's/ETH/if/i' r.txt")).toBe("if1 up 1500\nif2 down 9000\nlo up 65536");
    expect(run("sed 's/ /\\n/' r.txt | head -n 2")).toBe("eth1\nup 1500");
    // GNU skips an empty match right after the previous match.
    expect(run("echo abc | sed 's/b*/X/g'")).toBe("XaXcX");
    expect(run("echo abc | sed 's/b*/X/3'")).toBe("abcX");
    // `.` matches the newline a replacement put in the pattern space.
    expect(run("sed 's/ /\\n/;s/.*/X/' r.txt")).toBe("X\nX\nX");
  });

  test("p d q, -n, addresses, ranges and !", () => {
    const { run } = setup();
    expect(run("sed -n '2p' r.txt")).toBe("eth2 down 9000");
    expect(run("sed '1d;$d' r.txt")).toBe("eth2 down 9000");
    expect(run("sed -n '/eth/p' r.txt")).toBe("eth1 up 1500\neth2 down 9000");
    expect(run("sed '/eth2/!d' r.txt")).toBe("eth2 down 9000");
    expect(run("sed -n '2,3p' r.txt")).toBe("eth2 down 9000\nlo up 65536");
    expect(run("sed -n '3,1p' r.txt")).toBe("lo up 65536");
    expect(run("sed -n '/eth1/,/eth2/p' r.txt")).toBe("eth1 up 1500\neth2 down 9000");
    expect(run("sed -n '\\%lo%p' r.txt")).toBe("lo up 65536");
    expect(run("sed '2q' r.txt")).toBe("eth1 up 1500\neth2 down 9000");
    expect(run("sed -n -e 's/down/DOWN/p' -e '/lo/p' r.txt")).toBe("eth2 DOWN 9000\nlo up 65536");
    expect(run("cat r.txt | sed -n '$p'")).toBe("lo up 65536");
  });

  test("-i edits in place through the write rules", () => {
    const { run, host } = setup();
    expect(run("sed -i 's/1500/9000/' r.txt")).toBe("");
    expect(host.fs["/root/r.txt"]).toBe("eth1 up 9000\neth2 down 9000\nlo up 65536\n");
    host.fs["/run/bird/bird.conf"] = "x\n";
    expect(run("sed -i 's/x/y/' /run/bird/bird.conf")).toBe("sed: couldn't edit /run/bird/bird.conf: Read-only file system");
    expect(run("sed -i 's/x/y/' /nope")).toBe("sed: can't read /nope: No such file or directory");
    expect(run("sed -i 's/x/y/'")).toBe("sed: no input files");
  });

  test("errors", () => {
    const { run, s } = setup();
    expect(run("sed 'a foo' r.txt")).toBe("sed: -e expression #1, char 1: 'a' is not supported by the game");
    expect(s.lastStatus).toBe(1);
    expect(run("sed -e p -e 'y/a/b/' r.txt")).toBe("sed: -e expression #2, char 1: 'y' is not supported by the game");
    expect(run("sed 's/x/y/w out' r.txt")).toBe("sed: -e expression #1, char 7: 's///w' is not supported by the game");
    expect(run("sed 's/x/y' r.txt")).toBe("sed: -e expression #1, char 5: unterminated `s' command");
    expect(run("sed 'k' r.txt")).toBe("sed: -e expression #1, char 1: unknown command: `k'");
    expect(run("sed 's/x/y/z' r.txt")).toBe("sed: -e expression #1, char 7: unknown option to `s'");
    expect(run("sed 's/x/\\1/' r.txt")).toBe("sed: -e expression #1, char 7: invalid reference \\1 on `s' command's RHS");
    expect(run("sed '0p' r.txt")).toBe("sed: -e expression #1, char 1: invalid usage of line address 0");
    expect(run("sed '2' r.txt")).toBe("sed: -e expression #1, char 1: missing command");
    expect(run("sed p /nope")).toBe("sed: can't read /nope: No such file or directory");
    expect(run("sed")).toBe("Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...");
    expect(run("sed p")).toBe("sed: reading from the terminal is not supported by the game");
  });
});
