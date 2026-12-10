import { describe, expect, test } from "bun:test";
import { sh } from "../testing/sh.ts";
import { newSession } from "./host.ts";

const PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

describe("session", () => {
  test("a new session's variables", () => {
    const s = newSession("en", "r1");
    expect(s.env).toEqual({ HOME: "/root", USER: "root", LOGNAME: "root", HOSTNAME: "r1", PWD: "/root", PATH, SHELL: "/bin/bash", TERM: "xterm-256color" });
    expect(s.exported).toEqual(["HOME", "USER", "LOGNAME", "PWD", "PATH", "SHELL", "TERM"]);
    expect(s.lastStatus).toBe(0);
    expect(s.interactive).toBe(false);
    expect(newSession().env.HOSTNAME).toBe("localhost");
  });

  test("lastStatus is the status of the last command", () => {
    const { s, run } = sh();
    run("ls /nope");
    expect(s.lastStatus).toBe(2);
    run("pwd");
    expect(s.lastStatus).toBe(0);
    run("nosuch");
    expect(s.lastStatus).toBe(127);
  });

  test("cd keeps PWD and OLDPWD; cd - goes back and prints the directory", () => {
    const { s, run } = sh();
    expect(run("cd -")).toBe("bash: cd: OLDPWD not set");
    expect(s.lastStatus).toBe(1);
    expect(run("cd /etc/bird")).toBe("");
    expect([s.env.PWD, s.env.OLDPWD]).toEqual(["/etc/bird", "/root"]);
    expect(s.exported).toContain("OLDPWD");
    expect(run("cd -")).toBe("/root");
    expect([s.cwd, s.env.PWD, s.env.OLDPWD]).toEqual(["/root", "/root", "/etc/bird"]);
    expect(run("cd /etc/hostname")).toBe("bash: cd: /etc/hostname: Not a directory");
    expect(run("cd a b")).toBe("bash: cd: too many arguments");
  });

  test("export, unset and set", () => {
    const { s, run } = sh();
    expect(run("export FOO=bar")).toBe("");
    expect(s.env.FOO).toBe("bar");
    expect(s.exported.at(-1)).toBe("FOO");
    expect(run("export")).toBe(
      ['declare -x FOO="bar"', 'declare -x HOME="/root"', 'declare -x LOGNAME="root"', `declare -x PATH="${PATH}"`, 'declare -x PWD="/root"', 'declare -x SHELL="/bin/bash"', 'declare -x TERM="xterm-256color"', 'declare -x USER="root"'].join("\n"),
    );
    expect(run("export 1x")).toBe("bash: export: `1x': not a valid identifier");
    expect(s.lastStatus).toBe(1);
    expect(run("export -z")).toBe("bash: export: -z: invalid option\nexport: usage: export [-fn] [name[=value] ...] or export -p");
    expect(s.lastStatus).toBe(2);
    run("unset FOO");
    expect(Object.hasOwn(s.env, "FOO")).toBe(false);
    expect(s.exported).not.toContain("FOO");
    expect(run("unset 1x")).toBe("bash: unset: `1x': not a valid identifier");
    expect(run("set")).toBe(["HOME=/root", "HOSTNAME=r1", "LOGNAME=root", `PATH=${PATH}`, "PWD=/root", "SHELL=/bin/bash", "TERM=xterm-256color", "USER=root"].join("\n"));
    expect(run("set -e")).toBe("bash: set: shell options are not supported by the game");
  });

  test("variable names never reach Object.prototype", () => {
    const { s, run } = sh();
    run("export __proto__=x");
    expect(Object.hasOwn(s.env, "__proto__")).toBe(true);
    expect(run("set")).toContain("__proto__=x");
    expect(Object.getPrototypeOf(s.env)).toBe(Object.prototype);
  });
});
