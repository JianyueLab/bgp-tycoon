import { describe, expect, test } from "bun:test";
import { sh } from "../testing/sh.ts";

describe("echo", () => {
  test("-n leaves the line open, -e reads escapes, -E does not", () => {
    const { res, run } = sh();
    expect(res("echo -n hi")).toEqual({ output: "hi", effects: [], noNewline: true });
    expect(run("echo -n a; echo b")).toBe("ab");
    expect(res("echo -n")).toEqual({ output: "", effects: [] });
    expect(run("echo -e 'a\\tb\\nc\\\\d'")).toBe("a\tb\nc\\d");
    expect(res("echo -e 'x\\cy'")).toEqual({ output: "x", effects: [], noNewline: true });
    expect(run("echo -E 'a\\nb'")).toBe("a\\nb");
    expect(run("echo 'a\\nb'")).toBe("a\\nb");
    expect(run("echo -x hi")).toBe("-x hi");
    expect(run("echo -n hi > f.txt; cat f.txt")).toBe("hi");
  });
});

describe("hostname", () => {
  test("-s -f -i -I; anything else points to /etc/hostname", () => {
    const { run, host } = sh();
    expect(run("hostname")).toBe("r1.city1");
    expect(run("hostname -s")).toBe("r1");
    expect(run("hostname -f")).toBe("r1.city1");
    expect(run("hostname -i")).toBe("127.0.1.1");
    // The fixture comes already applied; before any networkctl reload there are no addresses.
    host.applied = null;
    expect(run("hostname -I")).toBe("");
    run("networkctl reload");
    expect(run("hostname -I")).toBe("198.51.100.1");
    expect(run("hostname -x")).toBe("hostname: setting the host name is not supported by the game; edit /etc/hostname");
    expect(run("hostname new")).toBe("hostname: setting the host name is not supported by the game; edit /etc/hostname");
  });
});

describe("ls", () => {
  test("-1, -F, -d, -t, --color; one name per line when not on the terminal", () => {
    const { run } = sh();
    expect(run("ls /etc")).toBe("bird  hostname  systemd");
    expect(run("ls -1 /etc")).toBe("bird\nhostname\nsystemd");
    expect(run("ls /etc | cat")).toBe("bird\nhostname\nsystemd");
    expect(run("ls -F /etc")).toBe("bird/  hostname  systemd/");
    expect(run("ls -t /etc")).toBe("bird  hostname  systemd");
    expect(run("ls --color=auto /etc")).toBe("bird  hostname  systemd");
    expect(run("ls -d /etc")).toBe("/etc");
    expect(run("ls -ld /etc")).toBe("drwxr-xr-x 2 root root  4096 Jan  1 00:00 /etc");
  });

  test("-h with -l, -R", () => {
    const { run, host } = sh();
    host.fs["/root/big"] = "x".repeat(5000);
    expect(run("ls -lh /root/big")).toBe("-rw-r--r-- 1 root root  4.9K Jan  1 00:00 /root/big");
    expect(run("ls -lh /etc/systemd")).toBe("total 4.0K\ndrwxr-xr-x 2 root root  4.0K Jan  1 00:00 network");
    expect(run("ls -R /etc/systemd")).toBe("/etc/systemd:\nnetwork\n\n/etc/systemd/network:\n05-lo.network  10-eth1.network");
  });

  test("errors", () => {
    const { run, s } = sh();
    expect(run("ls -z")).toBe("ls: invalid option -- 'z'\nTry 'ls --help' for more information.");
    expect(s.lastStatus).toBe(2);
    expect(run("ls /nope")).toBe("ls: cannot access '/nope': No such file or directory");
  });
});
