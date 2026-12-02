import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { formatIp, type IpAddr } from "@bgp-tycoon/net";
import { EMPTY_NET } from "../linux/netview.ts";
import type { Effect } from "../linux/host.ts";
import { describeRunning } from "../testing/describe.ts";
import { golden, goldenFiles, readText, stableJson } from "../testing/golden.ts";
import { vxLabNetwork } from "../testing/network.ts";
import { appliedVx, MAX_HISTORY, newVxSession, newVxState, runVx, vxComplete, vxMorning, vxPrompt, type VxDevice } from "./cli.ts";
import { compileSet } from "./compile.ts";
import { compare, parseConfig, renderKids, serialize } from "./tree.ts";

const DIR = join(import.meta.dir, "../golden/vendorx");
const CTX = { hostname: "r3.city1" };
const effectText = (e: Effect): string => `@ ${JSON.stringify(e, (k, v: unknown) => (k === "dst" ? formatIp(v as IpAddr) : v))}`;
const commandsOf = (path: string) =>
  readText(path)
    .split("\n")
    .filter((l) => l.startsWith("$ "))
    .map((l) => l.slice(2));
const newDevice = (): VxDevice => ({ hostname: "r3.city1", model: "vx-edge", state: newVxState(), applied: null });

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
