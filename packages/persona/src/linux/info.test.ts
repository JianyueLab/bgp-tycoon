import { describe, expect, test } from "bun:test";
import { shortHelp } from "@bgp-tycoon/manual";
import { sh } from "../testing/sh.ts";

const PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

describe("identity and system", () => {
  test("whoami, id, uname", () => {
    const { run } = sh();
    expect(run("whoami")).toBe("root");
    expect(run("id")).toBe("uid=0(root) gid=0(root) groups=0(root)");
    expect(run("id -u")).toBe("0");
    expect(run("id -un")).toBe("root");
    expect(run("id bob")).toBe("id: 'bob': no such user");
    expect(run("uname")).toBe("Linux");
    expect(run("uname -a")).toBe("Linux r1.city1 6.1.0-28-amd64 #1 SMP PREEMPT_DYNAMIC Debian 6.1.119-1 (2024-11-22) x86_64 GNU/Linux");
    expect(run("uname -srm")).toBe("Linux 6.1.0-28-amd64 x86_64");
    expect(run("uname -n")).toBe("r1.city1");
    expect(run("uname -x")).toBe("uname: invalid option -- 'x'\nTry 'uname --help' for more information.");
  });
});

describe("environment", () => {
  test("env prints exported variables; prefixes count for one command", () => {
    const { run } = sh();
    expect(run("env")).toBe(["HOME=/root", "USER=root", "LOGNAME=root", "PWD=/root", `PATH=${PATH}`, "SHELL=/bin/bash", "TERM=xterm-256color"].join("\n"));
    expect(run("FOO=1 env | grep FOO")).toBe("FOO=1");
    expect(run("env | grep -c FOO")).toBe("0");
    expect(run("BAR=2; env | grep -c BAR")).toBe("0");
    expect(run("export BAR; env | grep BAR")).toBe("BAR=2");
  });

  test("printenv", () => {
    const { run } = sh();
    expect(run("printenv HOME TERM")).toBe("/root\nxterm-256color");
    expect(run("printenv NOPE; echo $?")).toBe("1");
    expect(run("printenv | head -n 1")).toBe("HOME=/root");
  });
});

describe("true, false, which, type, sudo", () => {
  test("true and false", () => {
    const { run } = sh();
    expect(run("true && echo y; false || echo n")).toBe("y\nn");
    expect(run("false; echo $?")).toBe("1");
  });

  test("which and type", () => {
    const { run } = sh();
    expect(run("which ls ip cd nosuch; echo $?")).toBe("/usr/bin/ls\n/usr/sbin/ip\n1");
    expect(run("which birdc")).toBe("/usr/sbin/birdc");
    expect(run("type cd ls nosuch echo")).toBe("cd is a shell builtin\nls is /usr/bin/ls\nbash: type: nosuch: not found\necho is a shell builtin");
    expect(run("which constructor; type __proto__")).toBe("bash: type: __proto__: not found");
    expect(run("which -a ls; which -s ls; echo $?; which -s nosuch; echo $?")).toBe("/usr/bin/ls\n0\n1");
    expect(run("which -x ls; echo $?")).toBe("Illegal option -x\nUsage: /usr/bin/which [-as] args\n2");
    expect(run("type -t ls cd nosuch; echo $?")).toBe("file\nbuiltin\n1");
    expect(run("type -p ls cd; type -P echo")).toBe("/usr/bin/ls\n/usr/bin/echo");
    expect(run("type -a echo cd")).toBe("echo is a shell builtin\necho is /usr/bin/echo\ncd is a shell builtin");
    expect(run("type -x ls; echo $?")).toBe("bash: type: -x: invalid option\ntype: usage: type [-afptP] name [name ...]\n2");
    expect(run("type -- ls; which -- ls")).toBe("ls is /usr/bin/ls\n/usr/bin/ls");
  });

  test("sudo runs the command; alone it prints usage", () => {
    const { run } = sh();
    expect(run("sudo cat notes.txt | head -n 1")).toBe("upstream A: 198.51.100.0 AS64600");
    expect(run("sudo")).toBe(
      [
        "usage: sudo -h | -K | -k | -V",
        "usage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]",
        "usage: sudo -l [-ABkNnS] [-g group] [-h host] [-p prompt] [-U user] [-u user] [command [arg ...]]",
        "usage: sudo [-ABbEHkNnPS] [-r role] [-t type] [-C num] [-D directory] [-g group] [-h host] [-p prompt] [-R directory] [-T timeout] [-u user] [VAR=value] [-i | -s] [command [arg ...]]",
        "usage: sudo -e [-ABkNnS] [-r role] [-t type] [-C num] [-D directory] [-g group] [-h host] [-p prompt] [-R directory] [-T timeout] [-u user] file ...",
      ].join("\n"),
    );
    expect(run("sudo nosuch")).toBe("sudo: nosuch: command not found");
    expect(run("sudo cd /etc")).toBe("sudo: cd: command not found");
    expect(run("sudo -i")).toBe("sudo: options are not supported by the game");
    expect(run("sudo apt install x; echo $?")).toBe("sudo: apt: not supported by the game\n1");
    expect(run("sudo chmod 600 notes.txt")).toBe("sudo: chmod: not supported by the game");
    expect(run("sudo ls --help")).toBe(shortHelp("ls", "en")!);
    expect(run("sudo --help")).toBe(shortHelp("sudo", "en")!);
  });

  test("an unknown command in a pipeline is 127; nano is an editor, not a refusal", () => {
    const { run, res, s } = sh();
    expect(run("cat notes.txt | nosuch; echo $?")).toBe("bash: nosuch: command not found\n127");
    expect(res("nano notes.txt").effects).toHaveLength(1);
    expect(run("chmod 600 notes.txt")).toBe("bash: chmod: not supported by the game");
    expect(s.lastStatus).toBe(127);
  });
});

describe("date and uptime follow the game clock", () => {
  test("day 1 is Monday 5 January 2026, 09:00 UTC", () => {
    const { run } = sh();
    expect(run("date")).toBe("Mon Jan  5 09:00:00 UTC 2026");
    expect(run("date +%F")).toBe("2026-01-05");
    expect(run("date '+%Y-%m-%d %H:%M:%S %T %a %b %%'")).toBe("2026-01-05 09:00:00 09:00:00 Mon Jan %");
    expect(run("uptime")).toBe(" 09:00:00 up 0 min,  1 user,  load average: 0.00, 0.01, 0.00");
  });

  test("later days and devices racked later", () => {
    const { run } = sh({ clock: { day: 40, installedDay: 10 } });
    expect(run("date")).toBe("Fri Feb 13 09:00:00 UTC 2026");
    expect(run("uptime")).toBe(" 09:00:00 up 30 days, 0 min,  1 user,  load average: 0.00, 0.01, 0.00");
    expect(sh({ clock: { day: 11, installedDay: 10 } }).run("uptime")).toBe(" 09:00:00 up 1 day, 0 min,  1 user,  load average: 0.00, 0.01, 0.00");
  });

  test("errors", () => {
    const { run } = sh();
    expect(run("date tomorrow")).toBe("date: invalid date 'tomorrow'");
    expect(run("date -s 2027-01-01")).toBe("date: setting the date is not supported by the game");
    expect(run("uptime -x")).toBe("uptime: invalid option -- 'x'\nTry 'uptime --help' for more information.");
  });
});
