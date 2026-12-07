import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Interface } from "@bgp-tycoon/net";
import { describeBird } from "../../testing/describe.ts";
import { cidr } from "../../testing/fixture.ts";
import { golden, goldenFiles, readText, stableJson } from "../../testing/golden.ts";
import { compileBird, type BirdContext } from "./compile.ts";

const DIR = join(import.meta.dir, "../../golden/bird");

const interfaces: Interface[] = [
  { name: "lo", up: true, mtu: 65536, addrs: [cidr("203.0.113.1/32"), cidr("2001:db8:100::1/128")] },
  { name: "eth1", up: true, mtu: 1500, addrs: [cidr("198.51.100.1/31"), cidr("2001:db8:ffff::1/127")] },
  { name: "eth2", up: true, mtu: 1500, addrs: [cidr("198.51.100.3/31")] },
  { name: "eth3", up: true, mtu: 9000, addrs: [cidr("10.0.0.1/30"), cidr("fd00::1/64")] },
];
const CTX: BirdContext = { ifaces: ["eth1", "eth2", "eth3"], interfaces };

describe("BIRD valid configs → running config", () => {
  const files = goldenFiles(join(DIR, "valid"), ".conf");
  test("ten or more", () => expect(files.length).toBeGreaterThanOrEqual(10));
  for (const path of files) {
    test(path.slice(DIR.length + 1), () => {
      const res = compileBird(readText(path), CTX);
      if (!res.ok) throw new Error(`${res.error.line}:${res.error.col} ${res.error.message}`);
      const actual = stableJson(describeBird(res.config));
      expect(actual).toBe(golden(path.replace(/\.conf$/, ".json"), actual));
    });
  }
});

describe("BIRD invalid configs → diagnostics", () => {
  const files = goldenFiles(join(DIR, "errors"), ".conf");
  test("ten or more", () => expect(files.length).toBeGreaterThanOrEqual(10));
  for (const path of files) {
    test(path.slice(DIR.length + 1), () => {
      const res = compileBird(readText(path), CTX);
      if (res.ok) throw new Error("compiled without error");
      const e = res.error;
      const actual = `${e.line}:${e.col} [${e.kind}] ${e.message}\n`;
      expect(actual).toBe(golden(path.replace(/\.conf$/, ".txt"), actual));
    });
  }
});

const MAIN = "/etc/bird/bird.conf";

/** A golden file system: `-- PATH --` starts each file; the first is `bird.conf`. */
function parseFiles(text: string): Record<string, string> {
  const files: Record<string, string> = {};
  let path: string | null = null;
  for (const line of text.split("\n")) {
    const head = /^-- (\S+) --$/.exec(line);
    if (head) files[(path = head[1]!)] = "";
    else if (path !== null) files[path] += `${line}\n`;
  }
  return files;
}

describe("BIRD include → running config or diagnostic", () => {
  const DIR_INC = join(DIR, "include");
  for (const path of goldenFiles(DIR_INC, ".conf")) {
    test(path.slice(DIR.length + 1), () => {
      const files = parseFiles(readText(path));
      const res = compileBird(files[MAIN]!, CTX, { path: MAIN, files });
      let actual: string;
      if (res.ok) actual = `included: ${res.included.join(" ")}\n${stableJson(describeBird(res.config))}`;
      else {
        const e = res.error;
        actual = `${e.file ?? MAIN}:${e.line}:${e.col} [${e.kind}] ${e.message}\n`;
      }
      expect(actual).toBe(golden(path.replace(/\.conf$/, ".txt"), actual));
    });
  }
});

describe("BIRD compiler", () => {
  test("router id is required when no interface has an IPv4 address", () => {
    const res = compileBird("protocol device {}", { ifaces: [], interfaces: [] });
    expect(res).toEqual({ ok: false, error: { line: 1, col: 1, kind: "semantic", message: "Cannot determine router ID, please configure it manually" } });
  });

  test("symbols must be defined before use, as in BIRD", () => {
    const res = compileBird("router id 1.1.1.1; filter f { if net ~ LATER then accept; } define LATER = [ 10.0.0.0/8 ];", CTX);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.message).toBe("Undefined symbol 'LATER'");
  });

  test("prefix pattern with '-' expands to exact shorter prefixes", () => {
    const res = compileBird(
      "router id 1.1.1.1; protocol bgp p { local as 1; neighbor 198.51.100.0 as 2; ipv4 { import where net ~ [ 10.0.0.0/10{8,11} ]; }; }",
      CTX,
    );
    if (!res.ok) throw new Error(res.error.message);
    const imp = res.config.bgp!.sessions[0]!.families[0]!.import;
    if (imp.kind !== "program") throw new Error(`import is ${imp.kind}`);
    const first = imp.program.body[0]!;
    const cond = first.k === "if" ? first.cond : null;
    expect(cond?.k === "in" && cond.set.k === "prefixes" && cond.set.ranges.map((r) => [r.prefix.len, r.ge, r.le])).toEqual([
      [8, 8, 8],
      [9, 9, 9],
      [10, 10, 11],
    ]);
  });

  test("an unbalanced '[' in an interface pattern is a plain character", () => {
    const res = compileBird('router id 1.1.1.1; protocol direct { ipv4; interface "eth[", "eth1"; }', CTX);
    if (!res.ok) throw new Error(res.error.message);
    expect(res.config.originate.map((p) => p.len)).toEqual([31]);
  });
});

describe("rs client", () => {
  const conf = (neighbor: string) => `router id 198.51.100.1;
protocol bgp m1 { local as 64900; neighbor ${neighbor}; rs client; ipv4 { import all; export all; }; }
`;
  test("marks an eBGP session as a route server client", () => {
    const res = compileBird(conf("198.51.100.0 as 64510"), CTX);
    if (!res.ok) throw new Error(res.error.message);
    expect(res.config.bgp?.sessions[0]?.rsClient).toBe(true);
  });
  test("is refused on an iBGP session", () => {
    const res = compileBird(conf("198.51.100.0 internal"), CTX);
    expect(res.ok ? "" : res.error.message).toBe("Only external neighbor can be RS client");
  });
});

describe("BIRD local as per protocol (M7: AS migrations)", () => {
  test("protocols with another local AS become separate speakers of it; the router's AS is the one most use", () => {
    const conf = `router id 203.0.113.1;
protocol device {}
protocol bgp old_customer { local as 64499; neighbor 198.51.100.0 as 64510; ipv4 { import all; export all; }; }
protocol bgp upstream { local as 64512; neighbor 198.51.100.2 as 64600; ipv4 { import all; export all; }; }
protocol bgp peer { local as 64512; neighbor 10.0.0.2 as 64700; ipv4 { import all; export all; }; }
`;
    const res = compileBird(conf, CTX);
    if (!res.ok) throw new Error(res.error.message);
    expect(res.config.bgp!.localAs).toBe(64512);
    const [old, up] = res.config.bgp!.sessions;
    expect(old!.localAs).toEqual({ asn: 64499, private: true, alias: false, noPrependGlobal: true, separate: true });
    expect(up!.localAs).toBeUndefined();
  });
});

describe("kernel and device protocols", () => {
  const err = (src: string) => {
    const r = compileBird(src, CTX);
    return r.ok ? "compiled" : `${r.error.line}:${r.error.col} ${r.error.message}`;
  };

  test("each kernel channel's export filter; none by default; the device protocol", () => {
    const res = compileBird("router id 1.1.1.1; protocol device {} protocol kernel { ipv4 { import all; export where net ~ [ 10.0.0.0/8+ ]; }; } protocol kernel { ipv6; }", CTX);
    if (!res.ok) throw new Error(res.error.message);
    expect(res.config.device).toBe(true);
    expect(res.config.kernel[4]?.export.kind).toBe("program");
    expect(res.config.kernel[6]?.export).toEqual({ kind: "none" });
    const bare = compileBird("router id 1.1.1.1;", CTX);
    expect(bare.ok && [bare.config.device, bare.config.kernel]).toEqual([false, { 4: null, 6: null }]);
  });

  test("a kernel protocol takes exactly one channel, and one protocol per family", () => {
    expect(err("router id 1.1.1.1; protocol kernel { }")).toBe("1:29 Channel not specified");
    expect(err("router id 1.1.1.1; protocol kernel { ipv4; ipv6; }")).toBe("1:44 Multiple channels not supported");
    expect(err("router id 1.1.1.1; protocol kernel { ipv4; } protocol kernel { ipv4; }")).toBe("1:64 several kernel protocols for ipv4: not supported by the game");
  });
});

describe("BGP options", () => {
  test("passive, allow local as [n] and disable after error reach the session", () => {
    const res = compileBird(
      `router id 1.1.1.1;
protocol bgp a { local as 1; neighbor 198.51.100.0 as 2; passive; allow local as; disable after error; ipv4 { import all; }; }
protocol bgp b { local as 1; neighbor 198.51.100.2 as 3; passive off; allow local as 2; disable after error off; ipv4 { import all; }; }
`,
      CTX,
    );
    if (!res.ok) throw new Error(res.error.message);
    const [a, b] = res.config.bgp!.sessions;
    expect([a!.passive, a!.allowLocalAs, a!.disableAfterError]).toEqual([true, "all", true]);
    expect([b!.passive, b!.allowLocalAs, b!.disableAfterError]).toEqual([undefined, 2, undefined]);
  });
});
