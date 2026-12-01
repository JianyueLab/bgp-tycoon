import { describe, expect, test } from "bun:test";
import { formatIp, formatPrefix, type CompiledConfig, type World } from "@bgp-tycoon/core";
import { connectedOf, localRoutes, matchPattern } from "./connected.ts";
import { MAX_STEPS, type RouterCtx } from "./filter.ts";
import { Topology } from "./l2.ts";
import { compileAll, miniWorld } from "./testkit.ts";

const world = (up = true) =>
  miniWorld({
    routers: [
      { name: "r1", asn: 65001, lo4: "10.0.0.1", lo6: "fd00::1" },
      { name: "r2", asn: 65001, lo4: "10.0.0.2" },
    ],
    links: [
      { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31", v6: "fd00:1::/127" },
      { a: "r1:eth1", b: "r2:eth1", v4: "10.1.0.2/31", up },
    ],
  });

const rc = (w: World, configs: (CompiledConfig | null)[], id: number): RouterCtx => ({ id, routerId: w.routers[id]!.loopback4.v as number, config: configs[id] ?? null, logs: [], roas: [], maxSteps: MAX_STEPS });
const show = (rs: { net: Parameters<typeof formatPrefix>[0]; iface: string | null }[]) => rs.map((r) => `${formatPrefix(r.net)} ${r.iface}`);

describe("connected", () => {
  test("only up interfaces, v4 and v6 global prefixes", () => {
    const t = new Topology(world(false));
    expect(connectedOf(t, 0).map((c) => `${formatPrefix(c.prefix)} ${c.iface} ${formatIp(c.addr)}`)).toEqual([
      "10.0.0.1/32 lo 10.0.0.1",
      "fd00::1/128 lo fd00::1",
      "10.1.0.0/31 eth0 10.1.0.0",
      "fd00:1::/127 eth0 fd00:1::",
    ]);
  });

  test("interface patterns", () => {
    expect(matchPattern("eth*", "eth12")).toBe(true);
    expect(matchPattern("eth?", "eth12")).toBe(false);
    expect(matchPattern("lo", "lo")).toBe(true);
    expect(matchPattern("lo", "lo0")).toBe(false);
  });
});

describe("direct", () => {
  test("patterns lo and eth* produce routes through the import filter", () => {
    const w = world();
    const cfgs = compileAll(w, {
      r1: `
        protocol direct { ipv4 { import where net.len != 32; }; ipv6; interface "lo", "eth*"; }
      `,
    });
    const t = new Topology(w);
    const routes = localRoutes(rc(w, cfgs, 0), connectedOf(t, 0));
    expect(show(routes)).toEqual(["10.1.0.0/31 eth0", "10.1.0.2/31 eth1", "fd00::1/128 lo", "fd00:1::/127 eth0"]);
    expect(routes.every((r) => r.source === "direct" && r.proto === "direct1" && r.nextHop === null)).toBe(true);
  });
});

describe("static", () => {
  test("via a connected address installs; via a non-connected address logs; blackhole installs", () => {
    const w = world();
    const cfgs = compileAll(w, {
      r1: `
        protocol static s4 {
          ipv4;
          route 192.0.2.0/24 via 10.1.0.1;
          route 198.51.100.0/24 via 10.99.0.1;
          route 203.0.113.0/24 blackhole;
        }
      `,
    });
    const r = rc(w, cfgs, 0);
    const routes = localRoutes(r, connectedOf(new Topology(w), 0));
    expect(routes.map((x) => [formatPrefix(x.net), x.nextHop && formatIp(x.nextHop), x.iface, x.blackhole])).toEqual([
      ["192.0.2.0/24", "10.1.0.1", "eth0", false],
      ["203.0.113.0/24", null, null, true],
    ]);
    expect(r.logs).toEqual(["s4: 198.51.100.0/24 via 10.99.0.1: next hop is not on a connected network, route not installed"]);
  });

  test("via on a down link is not installed", () => {
    const w = world(false);
    const cfgs = compileAll(w, { r1: `protocol static { ipv4; route 192.0.2.0/24 via 10.1.0.3; }` });
    const r = rc(w, cfgs, 0);
    expect(localRoutes(r, connectedOf(new Topology(w), 0))).toEqual([]);
    expect(r.logs).toHaveLength(1);
  });
});
