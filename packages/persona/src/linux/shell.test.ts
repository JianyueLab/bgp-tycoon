import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { formatIp, type IpAddr } from "@bgp-tycoon/net";
import { fixtureHost, stubNet } from "../testing/fixture.ts";
import { golden, goldenFiles, readText, UPDATE } from "../testing/golden.ts";
import { newSession, type Effect } from "./host.ts";
import { prompt, runShell } from "./shell.ts";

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
      { kind: "openEditor", path: "/run/bird/bird.conf", name: "/run/bird/bird.conf", readOnly: true, editor: "vim" },
    ]);
    expect(runShell(host, s, "vi /etc/systemd/network/20-eth2.network", stubNet()).effects).toEqual([
      { kind: "openEditor", path: "/etc/systemd/network/20-eth2.network", name: "/etc/systemd/network/20-eth2.network", readOnly: false, editor: "vim" },
    ]);
  });

  test("nano and editor open nano on the file as typed", () => {
    const host = fixtureHost();
    const s = newSession();
    runShell(host, s, "cd /etc/bird", stubNet());
    for (const cmd of ["nano", "editor"]) {
      expect(runShell(host, s, `${cmd} bird.conf`, stubNet()).effects).toEqual([{ kind: "openEditor", path: "/etc/bird/bird.conf", name: "bird.conf", readOnly: false, editor: "nano" }]);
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
});
