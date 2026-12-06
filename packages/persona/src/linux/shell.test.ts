import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { shortHelp } from "@bgp-tycoon/manual";
import { formatIp, type IpAddr } from "@bgp-tycoon/net";
import { fixtureHost, stubNet } from "../testing/fixture.ts";
import { golden, goldenFiles, readText, UPDATE } from "../testing/golden.ts";
import { sh } from "../testing/sh.ts";
import { newSession, type Effect } from "./host.ts";
import { COMMAND_NAMES, continueShell, prompt, runShell } from "./shell.ts";

const DIR = join(import.meta.dir, "../golden/shell");

const effectText = (e: Effect): string =>
  `@ ${JSON.stringify(e, (k, v: unknown) => (k === "dst" ? formatIp(v as IpAddr) : v))}`;

/**
 * Transcript goldens: `$ command` lines followed by the expected output and `@ {effect}` lines.
 * Each file runs in one session on a fresh fixture host.
 */
describe("shell transcripts", () => {
  for (const path of goldenFiles(DIR, ".txt")) {
    test(path.slice(DIR.length + 1), () => {
      const commands = readText(path)
        .split("\n")
        .filter((l) => l.startsWith("$ "))
        .map((l) => l.slice(2));
      const host = fixtureHost();
      const session = newSession();
      const net = stubNet();
      const out: string[] = [];
      for (const c of commands) {
        const res = runShell(host, session, c, net);
        out.push(`$ ${c}`, ...(res.output === "" ? [] : [res.output]), ...res.effects.map(effectText));
      }
      const actual = `${out.join("\n")}\n`;
      expect(actual).toBe(golden(path, actual));
    });
  }
  test("golden files exist", () => {
    expect(UPDATE || goldenFiles(DIR, ".txt").length).toBeTruthy();
  });
});

describe("shell", () => {
  test("history records lines and history -c clears them", () => {
    const host = fixtureHost();
    const s = newSession();
    runShell(host, s, "pwd", stubNet());
    runShell(host, s, "  ls  ", stubNet());
    expect(runShell(host, s, "history", stubNet()).output).toBe("    1  pwd\n    2  ls\n    3  history");
    runShell(host, s, "history -c", stubNet());
    expect(s.history).toEqual([]);
    expect(runShell(host, s, "", stubNet()).output).toBe("");
    expect(s.history).toEqual([]);
  });

  test("history expansion: the expanded line is echoed, run and stored; an unknown event runs nothing", () => {
    const host = fixtureHost();
    const s = newSession();
    runShell(host, s, "ls /etc", stubNet());
    expect(runShell(host, s, "cd !$", stubNet()).output).toBe("cd /etc");
    expect(s.cwd).toBe("/etc");
    expect(runShell(host, s, "!!", stubNet()).output).toBe("cd /etc");
    expect(runShell(host, s, "!zz", stubNet()).output).toBe("bash: !zz: event not found");
    expect(s.history).toEqual(["ls /etc", "cd /etc", "cd /etc"]);
    expect(runShell(host, s, "echo '!!'", stubNet()).output).toBe("!!");
  });

  test("prompt shows short hostname and cwd", () => {
    const host = fixtureHost();
    const s = newSession();
    expect(prompt(host, s)).toBe("root@r1:~# ");
    runShell(host, s, "cd /etc/bird", stubNet());
    expect(prompt(host, s)).toBe("root@r1:/etc/bird# ");
  });

  test("vi on a snapshot under /run is read-only; vi of a new file in an existing dir is allowed", () => {
    const host = fixtureHost();
    host.fs["/run/bird/bird.conf"] = "x";
    const s = newSession();
    expect(runShell(host, s, "vi /run/bird/bird.conf", stubNet()).effects).toEqual([
      { kind: "openEditor", path: "/run/bird/bird.conf", name: "/run/bird/bird.conf", readOnly: true, editor: "vim", cwd: "/root" },
    ]);
    expect(runShell(host, s, "vi /etc/systemd/network/20-eth2.network", stubNet()).effects).toEqual([
      { kind: "openEditor", path: "/etc/systemd/network/20-eth2.network", name: "/etc/systemd/network/20-eth2.network", readOnly: false, editor: "vim", cwd: "/root" },
    ]);
  });

  test("nano and editor open nano on the file as typed", () => {
    const host = fixtureHost();
    const s = newSession();
    runShell(host, s, "cd /etc/bird", stubNet());
    for (const cmd of ["nano", "editor"]) {
      expect(runShell(host, s, `${cmd} bird.conf`, stubNet()).effects).toEqual([{ kind: "openEditor", path: "/etc/bird/bird.conf", name: "bird.conf", readOnly: false, editor: "nano", cwd: "/etc/bird" }]);
    }
    expect(runShell(host, s, "nano /nope/x", stubNet()).output).toBe("nano: /nope/x: No such file or directory");
  });

  test("commands do not change files they only read", () => {
    const host = fixtureHost();
    const before = structuredClone(host.fs);
    const s = newSession();
    for (const c of ["ls -la /etc", "cat /etc/bird/bird.conf", "ip a", "birdc show route all", "networkctl status"]) runShell(host, s, c, stubNet());
    expect(host.fs).toEqual(before);
  });

  test("birdc joins its arguments and splits them again, as real birdc does", () => {
    const { run } = sh();
    expect(run("birdc 'show protocols'")).toBe(run("birdc show protocols"));
    expect(run('birdc "show route" for 192.0.2.1')).toBe(run("birdc show route for 192.0.2.1"));
  });
});

describe("lists, expansion and redirects", () => {
  test("; && || bind equally, left to right; $? is the last pipeline's status", () => {
    const { run, s } = sh();
    expect(run("pwd; cd /etc; pwd")).toBe("/root\n/etc");
    expect(run("ls /nope && echo yes || echo no")).toBe("ls: cannot access '/nope': No such file or directory\nno");
    expect(run("pwd && echo a")).toBe("/etc\na");
    expect(run("cd /nope || echo fallback; echo $?")).toBe("bash: cd: /nope: No such file or directory\nfallback\n0");
    expect(run("ls /nope; echo $?")).toBe("ls: cannot access '/nope': No such file or directory\n2");
    run("cat notes.txt | nosuch");
    expect(s.lastStatus).toBe(127);
    expect(run("ls ;; pwd")).toBe("bash: syntax error near unexpected token `;;'");
    expect(s.lastStatus).toBe(2);
  });

  test("each command expands just before it runs", () => {
    const { run } = sh();
    expect(run("cd /etc/bird; echo $PWD $OLDPWD")).toBe("/etc/bird /root");
    expect(run("echo ${HOME}/x ~ '$HOME' \"$HOME\"")).toBe("/root/x /root $HOME /root");
  });

  test("assignments: alone they set a variable, before a command only for it", () => {
    const { run, s } = sh();
    expect(run("X=1; echo $X")).toBe("1");
    expect(run("X=5 pwd; echo $X")).toBe("/root\n1");
    expect(run("Y=2 echo $Y")).toBe("");
    expect(Object.hasOwn(s.env, "Y")).toBe(false);
    expect(run("__proto__=x; echo $__proto__")).toBe("x");
  });

  test("command substitution: nested, effects apply, exit inside is ignored", () => {
    const { run, res, s } = sh();
    expect(run("echo $(hostname)")).toBe("r1.city1");
    expect(run("echo `pwd`")).toBe("/root");
    expect(run("echo $(echo $(pwd))")).toBe("/root");
    expect(run("echo a$(exit)b")).toBe("ab");
    expect(res("echo $(exit)").effects).toEqual([]);
    expect(run("echo $(cd /etc; pwd)")).toBe("/etc");
    expect(s.cwd).toBe("/etc");
    expect(run("X=$(ls /nope); echo $?")).toBe("ls: cannot access '/nope': No such file or directory\n2");
  });

  test("globs on the virtual filesystem", () => {
    const { run } = sh();
    expect(run("cd /etc/systemd/network; echo *.network")).toBe("05-lo.network 10-eth1.network");
    expect(run("echo /nope/*")).toBe("/nope/*");
  });

  test("redirects write through the write rules", () => {
    const { run, host, s } = sh();
    expect(run("echo hello > /root/a.txt")).toBe("");
    expect(host.fs["/root/a.txt"]).toBe("hello\n");
    run("echo again >> a.txt");
    expect(host.fs["/root/a.txt"]).toBe("hello\nagain\n");
    expect(run("grep a < a.txt")).toBe("again");
    expect(run("echo x > /run/x")).toBe("bash: /run/x: Read-only file system");
    expect(s.lastStatus).toBe(1);
    expect(run("echo x > /nope/x")).toBe("bash: /nope/x: No such file or directory");
    expect(run("echo x > /etc")).toBe("bash: /etc: Is a directory");
    expect(run("grep x < /nope")).toBe("bash: /nope: No such file or directory");
    expect(s.lastStatus).toBe(1);
    expect(run("echo x > $NOPE")).toBe("bash: $NOPE: ambiguous redirect");
    expect(run("ls /nope 2> err.txt")).toBe("");
    expect(host.fs["/root/err.txt"]).toBe("ls: cannot access '/nope': No such file or directory\n");
    expect(run("ls /nope 2>&1 | grep -c cannot")).toBe("1");
    expect(run("ls /nope /etc/hostname &> all.txt")).toBe("");
    expect(host.fs["/root/all.txt"]).toBe("ls: cannot access '/nope': No such file or directory\n/etc/hostname\n");
    expect(run("> empty")).toBe("");
    expect(host.fs["/root/empty"]).toBe("");
    expect(run("nosuch > made.txt")).toBe("bash: nosuch: command not found");
    expect(host.fs["/root/made.txt"]).toBe("");
  });

  test("a file written under /etc applies nothing until it is reloaded", () => {
    const { res, host } = sh();
    const applied = host.applied;
    expect(res("echo '[Match]' > /etc/systemd/network/20-eth2.network").effects).toEqual([]);
    expect(host.fs["/etc/systemd/network/20-eth2.network"]).toBe("[Match]\n");
    expect(host.applied).toBe(applied);
  });

  test("/dev/null swallows writes and reads as empty", () => {
    const { run, host } = sh();
    expect(run("ls /nope 2>/dev/null")).toBe("");
    expect(run("echo hi >/dev/null")).toBe("");
    expect(run("grep -c x < /dev/null")).toBe("0");
    expect(run("cat /dev/null")).toBe("");
    expect(Object.hasOwn(host.fs, "/dev/null")).toBe(false);
  });

  test("every command reads standard input; one that does not need it just runs", () => {
    const { run, s } = sh();
    expect(run("echo hi | pwd")).toBe("/root");
    expect(run("echo hi | grep hi")).toBe("hi");
    expect(run("echo hi | nosuch")).toBe("bash: nosuch: command not found");
    expect(s.lastStatus).toBe(127);
    expect(run("cat")).toBe("cat: reading from the terminal is not supported by the game");
  });
});

describe("several commands on one line", () => {
  test("a command that changes the network refreshes it for the rest of the line", () => {
    const host = fixtureHost();
    const s = newSession();
    const later = stubNet({ ifaces: () => [] });
    const calls: Effect["kind"][][] = [];
    const refresh = (effects: Effect[]) => {
      calls.push(effects.map((e) => e.kind));
      return later;
    };
    const out = runShell(host, s, "ip -br addr; networkctl reload && ip -br addr; birdc configure", stubNet(), undefined, refresh).output;
    expect(calls).toEqual([["applied"], ["applied"]]);
    const before = runShell(fixtureHost(), newSession(), "ip -br addr", stubNet()).output;
    expect(before).not.toBe("");
    expect(out.startsWith(`${before}\n`)).toBe(true);
    expect(out.slice(before.length + 1)).not.toContain(before);
  });

  test("an editor or pager stops the line; the rest runs once it is closed", () => {
    const { res, host, s } = sh();
    const r = res("echo a; nano /root/f && echo b; echo c");
    expect(r.output).toBe("a");
    expect(r.effects).toHaveLength(1);
    const e = r.effects[0]!;
    expect(e.kind).toBe("openEditor");
    if (e.kind !== "openEditor") return;
    expect(JSON.parse(JSON.stringify(e.rest)) as unknown).toEqual(e.rest);
    expect(continueShell(host, s, e.rest!, stubNet()).output).toBe("b\nc");
    const man = res("man ls; man ls || echo no; echo after").effects[0]!;
    expect(man.kind === "pager" && man.rest).toHaveLength(3);
    if (man.kind !== "pager") return;
    const next = continueShell(host, s, man.rest!, stubNet());
    expect(next.output).toBe("");
    const last = next.effects[0]!;
    expect(last.kind === "pager" && last.rest).toHaveLength(2);
    if (last.kind !== "pager") return;
    expect(continueShell(host, s, last.rest!, stubNet()).output).toBe("after");
    // At the end of the line, or inside $(…), nothing is carried.
    expect(res("echo x; vi /root/f").effects).toEqual([{ kind: "openEditor", path: "/root/f", name: "/root/f", readOnly: false, editor: "vim", cwd: "/root" }]);
    expect(res("echo $(vi /root/f); echo y").output).toBe("\ny");
  });

  test("clear drops the text before it: clear; ls shows the listing", () => {
    const { res } = sh();
    expect(res("echo a; clear; echo b")).toEqual({ output: "b", effects: [{ kind: "clear" }] });
    expect(res("echo a; clear")).toEqual({ output: "", effects: [{ kind: "clear" }] });
    expect(res("echo $(clear)x; clear | cat")).toEqual({ output: "x", effects: [] });
  });
});

describe("a missing final newline", () => {
  test("goes through pipes and <; wc, cat, head -c, tail, tee and tr keep it", () => {
    const { run, res, host } = sh();
    host.fs["/root/f"] = "hi";
    expect(run("echo -n hi | wc -c")).toBe("2");
    expect(run("wc -c < f")).toBe("2");
    expect(run("wc -c f")).toBe("2 f");
    expect(run("awk 'BEGIN{printf \"x\"}' | wc -c")).toBe("1");
    expect(res("echo -n hi | cat")).toEqual({ output: "hi", effects: [], noNewline: true });
    expect(res("cat f")).toEqual({ output: "hi", effects: [], noNewline: true });
    expect(res("cat < f")).toEqual({ output: "hi", effects: [], noNewline: true });
    expect(res("cat f /etc/hostname").output).toBe("hir1.city1");
    expect(res("echo -n abc | head -c 10")).toEqual({ output: "abc", effects: [], noNewline: true });
    expect(res("head -n 1 f")).toEqual({ output: "hi", effects: [], noNewline: true });
    expect(res("tail -n 1 < f")).toEqual({ output: "hi", effects: [], noNewline: true });
    expect(res("echo -n ab | tr a x")).toEqual({ output: "xb", effects: [], noNewline: true });
    expect(res("echo -n ab | tee t")).toEqual({ output: "ab", effects: [], noNewline: true });
    expect(host.fs["/root/t"]).toBe("ab");
    expect(run("echo -n hi | cat > g; wc -c g")).toBe("2 g");
    expect(run("echo -n a | sort | wc -c")).toBe("2");
  });
});

describe("options and pipes", () => {
  test("-- ends the options", () => {
    const { run } = sh();
    expect(run("ls -- /etc/bird")).toBe("bird.conf");
    expect(run("cat -- notes.txt | wc -l -- -")).toBe("2 -");
    expect(run("cat -- -n")).toBe("cat: -n: No such file or directory");
    expect(run("wc -l -- notes.txt")).toBe("2 notes.txt");
    expect(run("head -n 1 -- notes.txt")).toBe("upstream A: 198.51.100.0 AS64600");
    expect(run("head -- notes.txt | tail -n 1 -- | wc -l")).toBe("1");
    expect(run("sort -- notes.txt | uniq -- | cut -c1 -- | head -n 1")).toBe(run("sort notes.txt | cut -c1 | head -n 1"));
    expect(run("echo a | tr -- a b")).toBe("b");
    expect(run("tee -- t < notes.txt | wc -l")).toBe("2");
  });

  test("man into a pipe or a file prints the page as text", () => {
    const { res, run, host } = sh();
    const r = res("man ls | head -n 1");
    expect(r.effects).toEqual([]);
    expect(r.output).not.toBe("");
    expect(Number(run("man ls | grep -c ."))).toBeGreaterThan(5);
    expect(res("man ls > m").effects).toEqual([]);
    expect(host.fs["/root/m"]).toStartWith(`${r.output}\n`);
  });
});

describe("help", () => {
  test("every command has short help, the same in every locale", () => {
    for (const l of ["en", "ja", "zh-CN", "zh-TW"] as const) {
      expect(COMMAND_NAMES.filter((c) => shortHelp(c, l) === undefined)).toEqual([]);
      for (const c of COMMAND_NAMES) expect(shortHelp(c, l)).toBe(shortHelp(c, "en")!);
    }
  });

  test("help lists the syntax and the new commands", () => {
    const out = sh().run("help");
    expect(out).toContain("Syntax: a; b   a && b   a || b   a | b");
    expect(out).toContain("grep, head, tail, wc, sort, uniq, cut, tr, tee, awk, sed");
    expect(out).not.toContain("Pipes: <command> | grep|head|tail");
  });

  test("--help works for the new commands", () => {
    const { run } = sh();
    expect(run("awk --help")).toStartWith("Usage: awk");
    expect(run("wc --help")).toStartWith("Usage: wc");
  });
});

describe("history -c", () => {
  test("clears the session's history and tells the terminal", () => {
    const { res, s } = sh();
    res("echo one");
    expect(res("history -c")).toEqual({ output: "", effects: [{ kind: "historyClear" }] });
    expect(s.history).toEqual([]);
  });
});

describe("ssh", () => {
  test("logs in through an ssh effect that stops the line; errors as OpenSSH and the game say them", () => {
    const { res, run } = sh();
    const r = res("ssh root@r2; echo back");
    expect(r.output).toBe("");
    expect(r.effects).toHaveLength(1);
    expect(r.effects[0]).toMatchObject({ kind: "ssh", target: "root@r2" });
    expect(r.effects[0]).toHaveProperty("rest");
    expect(res("ssh r2").effects).toEqual([{ kind: "ssh", target: "r2" }]);
    expect(run("ssh")).toStartWith("usage: ssh [-46AaCfGgKkMNnqsTtVvXxYy] [-B bind_interface] [-b bind_address]\n");
    expect(run("ssh -p 22 r2; echo $?")).toBe("ssh: options are not supported by the game\n255");
    expect(run("ssh r2 uptime")).toBe("ssh: running a remote command is not supported by the game");
    expect(run("echo $(ssh r2)")).toStartWith("ssh: logging in from a pipe or $(…) is not supported by the game");
    expect(run("type ssh")).toBe("ssh is /usr/bin/ssh");
  });
});

describe("editor arguments", () => {
  test("nano -l and +LINE,COLUMN, vim +N and +, an unnamed buffer, and the editors' own option errors", () => {
    const { res, run } = sh();
    expect(res("nano -l +3,2 notes.txt").effects).toEqual([
      { kind: "openEditor", path: "/root/notes.txt", name: "notes.txt", readOnly: false, editor: "nano", cwd: "/root", line: 3, col: 2, lineNumbers: true },
    ]);
    expect(res("vim + notes.txt").effects).toEqual([{ kind: "openEditor", path: "/root/notes.txt", name: "notes.txt", readOnly: false, editor: "vim", cwd: "/root", line: Number.MAX_SAFE_INTEGER }]);
    expect(res("vi +2 notes.txt").effects[0]).toMatchObject({ line: 2 });
    expect(res("nano --linenumbers notes.txt").effects[0]).toMatchObject({ lineNumbers: true });
    expect(res("nano").effects).toEqual([{ kind: "openEditor", path: "", name: "", readOnly: false, editor: "nano", cwd: "/root" }]);
    expect(res("vi").effects).toEqual([{ kind: "openEditor", path: "", name: "", readOnly: false, editor: "vim", cwd: "/root" }]);
    expect(run("nano -lx f; echo $?")).toBe("nano: invalid option -- 'x'\nType 'nano -h' for a list of available options.\n1");
    expect(run("editor --bogus f")).toBe("editor: unrecognized option '--bogus'\nType 'editor -h' for a list of available options.");
    expect(run("vim -l f")).toBe('VIM - Vi IMproved 9.1 (2024 Jan 02)\nUnknown option argument: "-l"\nMore info with: "vim -h"');
    expect(run("vi a b")).toBe("vi: editing several files is not supported by the game");
  });
});
