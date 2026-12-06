import { describe, expect, test } from "bun:test";
import { sh } from "../../testing/sh.ts";

const NOTES = "upstream A: 198.51.100.0 AS64600\nupstream B: pending";

describe("less and more", () => {
  test("open the pager with the file name or (standard input)", () => {
    const { res } = sh();
    expect(res("less notes.txt")).toEqual({ output: "", effects: [{ kind: "pager", title: "notes.txt", text: NOTES }] });
    expect(res("cat notes.txt | more").effects).toEqual([{ kind: "pager", title: "(standard input)", text: NOTES }]);
    expect(res("less -N notes.txt").effects).toHaveLength(1);
  });

  test("not the last command, or redirected: pass the text through", () => {
    const { res, run, host } = sh();
    expect(res("less notes.txt | grep pending")).toEqual({ output: "upstream B: pending", effects: [] });
    expect(run("more notes.txt > copy.txt")).toBe("");
    expect(host.fs["/root/copy.txt"]).toBe(`${NOTES}\n`);
  });

  test("errors", () => {
    const { run } = sh();
    expect(run("less")).toBe('Missing filename ("less --help" for help)');
    expect(run("more")).toBe("more: bad usage\nTry 'more --help' for more information.");
    expect(run("less /nope")).toBe("/nope: No such file or directory");
    expect(run("more /nope")).toBe("more: cannot open /nope: No such file or directory");
    expect(run("less /etc")).toBe("/etc is a directory");
  });

  test("-i and -I set the pager's case rule; man takes them too", () => {
    const { res } = sh();
    expect(res("less -i notes.txt").effects).toEqual([{ kind: "pager", title: "notes.txt", text: NOTES, caseless: "smart" }]);
    expect(res("less -NI notes.txt").effects[0]).toMatchObject({ caseless: "always" });
    expect(res("man -i ls").effects[0]).toMatchObject({ kind: "pager", caseless: "smart" });
    expect(res("man ls").effects[0]).not.toHaveProperty("caseless");
  });
});

describe("find", () => {
  test("paths, -name, -iname, -type, -maxdepth, -mindepth", () => {
    const { run } = sh();
    expect(run("find /etc/systemd -name '*.network'")).toBe("/etc/systemd/network/05-lo.network\n/etc/systemd/network/10-eth1.network");
    expect(run("find /etc -maxdepth 1 -type d")).toBe("/etc\n/etc/bird\n/etc/systemd");
    expect(run("find . -type f")).toBe("./notes.txt");
    expect(run("find")).toBe(".\n./notes.txt");
    expect(run("find /etc -mindepth 2 -iname 'BIRD*'")).toBe("/etc/bird/bird.conf");
    expect(run("find /etc/ -maxdepth 1 -name hostname")).toBe("/etc/hostname");
    expect(run("find /etc -name '*.conf' | wc -l")).toBe("1");
  });

  test("errors", () => {
    const { run, s } = sh();
    expect(run("find /nope")).toBe("find: '/nope': No such file or directory");
    expect(s.lastStatus).toBe(1);
    expect(run("find . -foo")).toBe("find: unknown predicate `-foo'");
    expect(run("find . -exec ls")).toBe("find: '-exec' is not supported by the game");
    expect(run("find . -name")).toBe("find: missing argument to `-name'");
    expect(run("find . -type x")).toBe("find: Unknown argument to -type: x");
    expect(run("find . -maxdepth x")).toBe("find: Expected a positive decimal integer argument to -maxdepth, but got 'x'");
    expect(run("find . -name a b")).toBe("find: paths must precede expression: `b'");
    expect(run("find . ! -name x")).toBe("find: '!' is not supported by the game");
    expect(run("find . \\( -name x \\)")).toBe("find: '(' is not supported by the game");
    expect(run("find . -name '[z-a]'; echo $?")).toBe("0");
  });
});
