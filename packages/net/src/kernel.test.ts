import { describe, expect, test } from "bun:test";
import type { Policy, RunningConfig } from "./config.ts";
import { computeNet } from "./compute.ts";
import { formatPrefix } from "./ip.ts";
import { ip, Lab, pfx } from "./scenarios/lab.ts";

const P = pfx("192.0.2.0/24");
const Q = pfx("198.18.0.0/15");

/** r1 (AS64512) learns P and Q from a (AS64600) over eBGP; `cfg` changes r1's BIRD settings. */
function upstream(cfg: Partial<Pick<RunningConfig, "kernel" | "device">> = {}) {
  const lab = new Lab();
  lab.device("r1", 64512);
  lab.device("a", 64600);
  lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31");
  lab.announce("a", "192.0.2.0/24", "198.18.0.0/15");
  Object.assign(lab.cfg("r1"), cfg);
  return lab;
}

const onlyP: Policy = { kind: "rules", rules: [{ match: [{ kind: "prefix", set: [{ prefix: P, ge: 24, le: 24 }], negate: false }], actions: [], terminal: "accept" }], default: "reject" };

describe("kernel table and FIB (spec 1.2)", () => {
  test("without BIRD's kernel setting every best route is in the kernel table and the FIB", () => {
    const lab = upstream();
    const n = computeNet(lab.topology, lab.configs);
    expect(n.fib.get("r1")!.get(P)?.source).toBe("bgp");
    expect(n.kernel.get("r1")!.map((k) => `${formatPrefix(k.route.prefix)} ${k.proto} ${k.metric}`)).toEqual(["192.0.2.0/24 bird 32", "198.18.0.0/15 bird 32", "198.51.100.0/31 kernel 0"]);
  });

  test("no kernel protocol: BIRD keeps its routes, the FIB keeps only connected ones", () => {
    const lab = upstream({ kernel: { 4: null, 6: null } });
    const n = computeNet(lab.topology, lab.configs);
    expect(n.rib.get("r1")!.filter((r) => r.source === "bgp" && r.best).map((r) => formatPrefix(r.prefix))).toEqual(["192.0.2.0/24", "198.18.0.0/15"]);
    expect(n.fib.get("r1")!.get(P)).toBeUndefined();
    expect(n.kernel.get("r1")!.map((k) => k.proto)).toEqual(["kernel"]);
  });

  test("the kernel export filter chooses what enters", () => {
    const lab = upstream({ kernel: { 4: { export: onlyP }, 6: null } });
    const n = computeNet(lab.topology, lab.configs);
    expect(n.fib.get("r1")!.get(P)?.source).toBe("bgp");
    expect(n.fib.get("r1")!.get(Q)).toBeUndefined();
  });

  test("BGP sessions connect through the kernel table: iBGP between OSPF loopbacks needs a kernel protocol", () => {
    const lab = new Lab();
    lab.device("r1", 64512, "10.255.0.1");
    lab.device("r2", 64512, "10.255.0.2");
    lab.p2p("r1:eth1", "r2:eth1", "10.0.0.0/31");
    for (const [d, k] of [
      ["r1", 1],
      ["r2", 2],
    ] as const) {
      lab.iface(`${d}:lo`, `10.255.0.${k}/32`);
      lab.ospf(`${d}:lo`, 2, 0, { passive: true });
      lab.ospf(`${d}:eth1`, 2);
    }
    lab.session("r1", "r2", "10.255.0.2", 64512, { source: "10.255.0.1" });
    lab.session("r2", "r1", "10.255.0.1", 64512, { source: "10.255.0.2" });
    expect(computeNet(lab.topology, lab.configs).sessions.find((s) => s.dev === "r1")?.state).toBe("Established");
    lab.cfg("r1").kernel = { 4: null, 6: null };
    lab.cfg("r2").kernel = { 4: null, 6: null };
    expect(computeNet(lab.topology, lab.configs).sessions.find((s) => s.dev === "r1")).toMatchObject({ state: "Idle", info: { code: "noRoute" } });
  });

  test("no device protocol: sessions wait for their neighbour; OSPF and gateway static routes are off", () => {
    const lab = upstream({ device: false });
    lab.static("r1", "203.0.113.0/24", "198.51.100.0");
    lab.ospf("r1:eth1", 2);
    lab.ospf("a:eth1", 2);
    const n = computeNet(lab.topology, lab.configs);
    expect(n.sessions.find((s) => s.dev === "r1")).toMatchObject({ state: "Idle", info: { code: "waiting" } });
    expect(n.sessions.find((s) => s.dev === "a")).toMatchObject({ state: "Active", info: { code: "refused" } });
    expect(n.rib.get("r1")!.some((r) => r.source === "static")).toBe(false);
    expect(n.ospfNeighbors.filter((x) => x.dev === "r1")).toEqual([]);
  });
});

describe("the kernel's own routes (networkd, ip route)", () => {
  test("a static route by metric: below BIRD's 32 it wins the FIB, above it BIRD does", () => {
    const lab = upstream({ kernel: { 4: { export: { kind: "all" } }, 6: null } });
    lab.p2p("r1:eth2", "a:eth9", "192.0.2.200/30");
    lab.cfg("r1").kernelRoutes = [{ net: P, via: ip("192.0.2.201"), dev: null, metric: 0 }];
    let n = computeNet(lab.topology, lab.configs);
    expect(n.kernel.get("r1")!.filter((k) => formatPrefix(k.route.prefix) === "192.0.2.0/24").map((k) => `${k.proto} ${k.metric}`)).toEqual(["static 0", "bird 32"]);
    expect(n.fib.get("r1")!.get(P)?.nexthop).toEqual({ kind: "iface", iface: "eth2", via: ip("192.0.2.201") });
    lab.cfg("r1").kernelRoutes = [{ net: P, via: ip("192.0.2.201"), dev: null, metric: 50 }];
    n = computeNet(lab.topology, lab.configs);
    expect(n.fib.get("r1")!.get(P)?.source).toBe("bgp");
  });

  test("a gateway off every connected network installs nothing", () => {
    const lab = upstream();
    lab.cfg("r1").kernelRoutes = [{ net: Q, via: ip("203.0.113.9"), dev: null, metric: 0 }];
    expect(computeNet(lab.topology, lab.configs).kernel.get("r1")!.some((k) => k.proto === "static")).toBe(false);
  });
});
