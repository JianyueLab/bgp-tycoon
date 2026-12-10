import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { formatIp, formatPrefix, parseIp, parsePrefix, runPolicy, type IpAddr, type RoaDb } from "@bgp-tycoon/net";
import { EMPTY_NET } from "../linux/netview.ts";
import type { Effect } from "../linux/host.ts";
import { describeRunning } from "../testing/describe.ts";
import { golden, goldenFiles, readText, stableJson } from "../testing/golden.ts";
import { VX_NET_CONFIG, vxLabNetwork } from "../testing/network.ts";
import { appliedVx, MAX_HISTORY, newVxSession, newVxState, runVx, vxComplete, vxMorning, vxPrompt, type VxDevice } from "./cli.ts";
import { compileSet, VX_ROA_TABLES } from "./compile.ts";
import { compare, parseConfig, renderKids, serialize } from "./tree.ts";

const DIR = join(import.meta.dir, "../golden/vendorx");
const CTX = { hostname: "r3.city1" };
const effectText = (e: Effect): string => `@ ${JSON.stringify(e, (k, v: unknown) => (k === "dst" ? formatIp(v as IpAddr) : v))}`;
const commandsOf = (path: string) =>
  readText(path)
    .split("\n")
    .filter((l) => l.startsWith("$ "))
    .map((l) => l.slice(2));
const newDevice = (): VxDevice => ({ hostname: "r3.city1", model: "vx-edge", state: newVxState(), applied: null, fs: {} });

describe("vendor-x valid configs → running config", () => {
  const files = goldenFiles(join(DIR, "valid"), ".set");
  test("ten or more", () => expect(files.length).toBeGreaterThanOrEqual(10));
  for (const path of files) {
    test(path.slice(DIR.length + 1), () => {
      const res = compileSet(readText(path), CTX);
      if (!res.ok) throw new Error(res.errors.join("\n"));
      const actual = stableJson(describeRunning(res.config));
      expect(actual).toBe(golden(path.replace(/\.set$/, ".json"), actual));
      // The stored form reads back to the same configuration.
      expect(serialize(parseConfig(res.stored))).toBe(res.stored);
    });
  }
});

describe("vendor-x invalid configs → diagnostics", () => {
  const files = goldenFiles(join(DIR, "errors"), ".set");
  test("ten or more", () => expect(files.length).toBeGreaterThanOrEqual(10));
  for (const path of files) {
    test(path.slice(DIR.length + 1), () => {
      const res = compileSet(readText(path), CTX);
      if (res.ok) throw new Error("compiled without error");
      const actual = `${res.errors.join("\n")}\n`;
      expect(actual).toBe(golden(path.replace(/\.set$/, ".out"), actual));
    });
  }
});

/** Transcripts: each `$ ` line runs; the golden holds the prompt, the command, its output and effects. */
function transcript(path: string, dev: VxDevice, view: () => typeof EMPTY_NET): string {
  const session = newVxSession();
  let net = view();
  const out: string[] = [];
  for (const c of commandsOf(path)) {
    const prompt = vxPrompt(dev, session);
    const res = runVx(dev, session, c, net, 10);
    out.push(`$ ${c}`, `# ${prompt}${c}`, ...(res.output === "" ? [] : [res.output]), ...res.effects.map(effectText));
    if (res.effects.some((e) => e.kind === "applied")) net = view();
  }
  return `${out.join("\n")}\n`;
}

describe("vendor-x CLI transcripts", () => {
  for (const path of goldenFiles(join(DIR, "cli"), ".txt")) {
    test(path.slice(DIR.length + 1), () => {
      const actual = transcript(path, newDevice(), () => EMPTY_NET);
      expect(actual).toBe(golden(path, actual));
    });
  }
});

describe("vendor-x show transcripts on a computed network", () => {
  for (const path of goldenFiles(join(DIR, "net"), ".txt")) {
    test(path.slice(DIR.length + 1), () => {
      const world = vxLabNetwork();
      const actual = transcript(path, world.dev, world.view);
      expect(actual).toBe(golden(path, actual));
    });
  }
});

describe("vendor-x candidate and commits", () => {
  const run = (dev: VxDevice, lines: string[], day = 1, session = newVxSession()) => lines.map((l) => runVx(dev, session, l, EMPTY_NET, day).output);

  test("prompts follow the mode and the committed host name", () => {
    const dev = newDevice();
    const s = newVxSession();
    expect(vxPrompt(dev, s)).toBe("noc@r3> ");
    run(dev, ["configure"], 1, s);
    expect(vxPrompt(dev, s)).toBe("noc@r3# ");
    run(dev, ["set system host-name edge9", "commit"], 1, s);
    expect(vxPrompt(dev, s)).toBe("noc@edge9# ");
  });

  test("the candidate is shared by every session and survives leaving configuration mode", () => {
    const dev = newDevice();
    run(dev, ["configure", "set routing-options autonomous-system 64512", "exit"]);
    expect(dev.state.candidate).toBe("set routing-options autonomous-system 64512\n");
    expect(dev.state.committed).toBe("");
    const other = run(dev, ["configure", "show"]);
    expect(other[0]).toContain("The configuration has been changed but not committed");
    expect(other[1]).toContain("autonomous-system 64512;");
    // Undoing a change by hand clears the candidate.
    run(dev, ["configure", "delete routing-options"]);
    expect(dev.state.candidate).toBeNull();
  });

  test("commit confirmed rolls back the next morning after its last day unless confirmed", () => {
    const dev = newDevice();
    run(dev, ["configure", "set routing-options autonomous-system 64512", "commit"], 3);
    run(dev, ["configure", "set routing-options router-id 192.0.2.1", "commit confirmed 2"], 3);
    expect(dev.state.confirmDeadline).toBe(4);
    expect(dev.applied?.routerId).toBe(0xc0000201);
    expect(vxMorning(dev, 4)).toBe(false);
    expect(vxMorning(dev, 5)).toBe(true);
    expect(dev.state.committed).toBe("set routing-options autonomous-system 64512\n");
    expect(dev.applied?.routerId).toBe(0);
    expect(dev.state.history[0]).toContain("router-id 192.0.2.1");
    expect(dev.state.confirmDeadline).toBeNull();

    // A plain commit within the window confirms it.
    run(dev, ["configure", "set routing-options router-id 192.0.2.1", "commit confirmed"], 7);
    run(dev, ["configure", "commit"], 7);
    expect(vxMorning(dev, 8)).toBe(false);
    expect(dev.applied?.routerId).toBe(0xc0000201);
  });

  test("file edit opens the Editor; load set applies a file all or nothing; save writes set commands", () => {
    const dev = newDevice();
    const session = newVxSession();
    const res = runVx(dev, session, "file edit r3.set", EMPTY_NET, 1);
    expect(res.effects).toEqual([{ kind: "openEditor", path: "/var/tmp/r3.set", name: "r3.set", readOnly: false, editor: "vim", cwd: "/var/tmp" }]);
    expect(run(dev, ["file edit /etc/passwd", "file show nope.set", "file copy a b"], 1, session)).toEqual(["error: files live in /var/tmp/", "error: could not resolve file: nope.set", "'file copy' is not supported by the game"]);
    dev.fs["/var/tmp/r3.set"] = "# r3 base\nset routing-options autonomous-system 64512\nset routing-options router-id 203.0.113.3\n\ndelete routing-options router-id\n";
    expect(run(dev, ["file list", "file show r3.set"], 1, session)).toEqual(["/var/tmp/:\nr3.set", dev.fs["/var/tmp/r3.set"]!.trimEnd()]);
    expect(run(dev, ["configure", "load set r3.set"], 1, session)[1]).toBe("load complete\n\n[edit]");
    expect(dev.state.candidate).toBe("set routing-options autonomous-system 64512\n");
    dev.fs["/var/tmp/bad.set"] = "set routing-options router-id 192.0.2.9\nset protocols bgp group x tpye internal\n";
    expect(run(dev, ["load set bad.set"], 1, session)[0]).toBe("bad.set:2:\n[edit protocols bgp group x]\n  'tpye'\n    syntax error, expecting <statement>\nerror: load failed\n\n[edit]");
    expect(dev.state.candidate).toBe("set routing-options autonomous-system 64512\n");
    dev.fs["/var/tmp/show.set"] = "show configuration\n";
    expect(run(dev, ["load set show.set", "load set terminal", "load merge x"], 1, session).map((o) => o.split("\n")[0])).toEqual([
      "show.set:1: expected a set or delete command",
      "'load set terminal' is not supported by the game; use file edit FILE, then load set FILE",
      "'load merge' is not supported by the game; use load set FILE",
    ]);
    expect(run(dev, ["save backup.set"], 1, session)[0]).toBe("Wrote 1 lines of configuration to 'backup.set'\n\n[edit]");
    expect(dev.fs["/var/tmp/backup.set"]).toBe("set routing-options autonomous-system 64512\n");
  });

  test("history keeps the last 20 commits; rollback loads one into the candidate", () => {
    const dev = newDevice();
    for (let i = 1; i <= 25; i++) run(dev, ["configure", `set routing-options autonomous-system ${64500 + i}`, "commit"]);
    expect(dev.state.history).toHaveLength(MAX_HISTORY);
    expect(dev.state.history[0]).toContain("64524");
    run(dev, ["configure", "rollback 3"]);
    expect(dev.state.candidate).toContain("64522");
    expect(run(dev, ["configure", "rollback 21"])[1]).toContain("syntax error");
  });

  test("a failed commit changes nothing", () => {
    const dev = newDevice();
    const out = run(dev, ["configure", "set protocols bgp group a type external", "set protocols bgp group a neighbor 192.0.2.1", "commit"]);
    expect(out[3]).toContain("error: configuration check-out failed");
    expect(dev.state.committed).toBe("");
    expect(dev.applied).toBeNull();
  });

  test("tab completion offers commands, statements and values", () => {
    const dev = newDevice();
    const s = newVxSession();
    expect(vxComplete(dev, s, "sh")).toEqual(["show"]);
    expect(vxComplete(dev, s, "show ")).toContain("bgp");
    run(dev, ["configure"], 1, s);
    expect(vxComplete(dev, s, "set prot")).toEqual(["protocols"]);
    expect(vxComplete(dev, s, "set protocols ")).toEqual(["ospf", "ospf3", "bgp"]);
    expect(vxComplete(dev, s, "set protocols bgp group x type e")).toEqual(["external"]);
    expect(vxComplete(dev, s, "set interfaces ")).toEqual([]);
  });

  test("appliedVx compiles the committed configuration", () => {
    const dev = newDevice();
    run(dev, ["configure", "set interfaces lo0 unit 0 family inet address 203.0.113.3/32", "commit"]);
    expect(appliedVx(dev)).toEqual(dev.applied!);
  });

  test("compare shows nothing for equal trees and nests changes under their level", () => {
    const a = parseConfig("set protocols bgp group a type external\nset protocols bgp group a peer-as 1\n");
    const b = parseConfig("set protocols bgp group a type external\nset protocols bgp group a peer-as 2\n");
    expect(compare(a, a)).toEqual([]);
    expect(compare(a, b)).toEqual(["[edit protocols bgp group a]", "-   peer-as 1;", "+   peer-as 2;"]);
    expect(renderKids(b)).toEqual(["protocols {", "    bgp {", "        group a {", "            type external;", "            peer-as 2;", "        }", "    }", "}"]);
  });
});

describe("vendor-x route origin validation", () => {
  const VALIDATION = "set routing-options validation group rpki session 192.0.2.1\nset routing-options validation group rpki session 192.0.2.9\n";
  const roa = (asn: number, caches: string[]) => ({ prefix: parsePrefix("64.0.0.0/2")!, maxLen: 8, asn, caches });
  const db = (asn: number, caches: string[]): RoaDb => new Map([[VX_ROA_TABLES[4], { af: 4 as const, roas: [roa(asn, caches)] }], [VX_ROA_TABLES[6], { af: 6 as const, roas: [] }]]);

  test("an empty AS path originates in the router's own AS (RFC 6811), in show route and in policies", () => {
    const world = vxLabNetwork();
    const res = compileSet(`${VX_NET_CONFIG}${VALIDATION}set policy-options policy-statement rov term invalid from validation-state invalid\nset policy-options policy-statement rov term invalid then reject\nset policy-options policy-statement rov then accept\n`, { hostname: "r1.city1" });
    if (!res.ok) throw new Error(res.errors.join("\n"));
    world.dev.applied = res.config;
    const base = world.view();
    const own = base.routes().find((r) => r.source === "bgp" && formatPrefix(r.prefix) === "64.0.0.0/2")!;
    const ibgp = { ...own, bgp: { ...own.bgp!, asPath: [] } };
    const net = { ...base, routes: () => [ibgp], roaTables: () => db(64512, ["192.0.2.1"]) };
    expect(runVx(world.dev, newVxSession(), "show route 64.0.0.0/2 exact", net, 1).output).toContain("validation-state: valid");
    // The rov import chain: an empty path is checked as our own AS; against a ROA of another AS it is invalid and rejected.
    const chain = compileSet(`${VX_NET_CONFIG.replace("upstream-a import accept-all", "upstream-a import rov")}${VALIDATION}set policy-options policy-statement rov term invalid from validation-state invalid\nset policy-options policy-statement rov term invalid then reject\nset policy-options policy-statement rov then accept\n`, { hostname: "r1.city1" });
    if (!chain.ok) throw new Error(chain.errors.join("\n"));
    const imp = chain.config.bgp!.sessions[0]!.families[0]!.import;
    expect(runPolicy(imp, { prefix: ibgp.prefix, source: "bgp", attrs: { ...ibgp.bgp } }, db(64512, ["192.0.2.1"]))).toBe(true);
    expect(runPolicy(imp, { prefix: ibgp.prefix, source: "bgp", attrs: { ...ibgp.bgp } }, db(64999, ["192.0.2.1"]))).toBe(false);
  });

  test("the database lists kept records of a lost session and each record under every session that supplied it", () => {
    const world = vxLabNetwork();
    const res = compileSet(`${VX_NET_CONFIG}${VALIDATION}`, { hostname: "r1.city1" });
    if (!res.ok) throw new Error(res.errors.join("\n"));
    world.dev.applied = res.config;
    const session = (name: string, info: "established" | "timeout", stale: number | null) => ({ dev: "r1", name, remote: parseIp(name)!, port: 3323, info, server: null, sessionId: 1, serial: 1, records: { 4: 1, 6: 0 }, stale });
    const net = { ...world.view(), rpki: () => [session("192.0.2.1", "timeout", 600), session("192.0.2.9", "established", null)], roaTables: () => db(64999, ["192.0.2.1", "192.0.2.9"]) };
    const out = (line: string) => runVx(world.dev, newVxSession(), line, net, 1).output.split("\n");
    expect(out("show validation session").slice(1)).toEqual([`${"192.0.2.1".padEnd(41)}Connect     0   00:00:00 1/0`, `${"192.0.2.9".padEnd(41)}Up          0   00:00:00 1/0`]);
    const dbLines = out("show validation database");
    expect(dbLines.filter((l) => l.startsWith("64.0.0.0/2-8"))).toEqual([`${"64.0.0.0/2-8".padEnd(22)}${"64999".padStart(10)} ${"192.0.2.1".padEnd(40)}valid`, `${"64.0.0.0/2-8".padEnd(22)}${"64999".padStart(10)} ${"192.0.2.9".padEnd(40)}valid`]);
    expect(dbLines).toContain("  IPv4 records: 2");
  });
});

describe("vendor-x read-only login class (M7 due diligence)", () => {
  test("show, ping and traceroute work; configure, clear and file edit are refused", () => {
    const world = vxLabNetwork();
    const dev: VxDevice = { ...world.dev, user: "dd-audit", readOnly: true };
    const session = newVxSession();
    const run = (line: string) => runVx(dev, session, line, world.view(), 1);
    expect(vxPrompt(dev, session)).toBe("dd-audit@r1> ");
    expect(run("configure").output).toBe("error: permission denied");
    expect(session.mode).toBe("operational");
    expect(run("clear bgp neighbor").output).toBe("error: permission denied");
    expect(run("clear bgp neighbor").effects).toEqual([]);
    expect(run("file edit x.conf").output).toBe("error: permission denied");
    expect(run("show configuration protocols bgp group upstream-b").output).toBe("type external;\npeer-as 64700;\nneighbor 198.51.100.2;");
    expect(run("show bgp summary").output).toContain("Groups: 2 Peers: 3 Down peers: 1");
    expect(run("ping 198.51.100.0 count 1").output).toContain("1 packets received");
  });
});
