import { describe, expect, test } from "bun:test";
import { formatIp, parseIp } from "@bgp-tycoon/core";
import { Topology } from "./l2.ts";
import { miniWorld, rid } from "./testkit.ts";

const world = () =>
  miniWorld({
    routers: [
      { name: "r1", asn: 65001, lo4: "10.0.0.1" },
      { name: "r2", asn: 65002, lo4: "10.0.0.2" },
      { name: "r3", asn: 65003, lo4: "10.0.0.3" },
    ],
    links: [
      { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31", v6: "fd00:1::/127" },
      { a: "r2:eth1", b: "r3:eth0", v4: "10.1.0.2/31", up: false },
    ],
    ixes: [{
      name: "IX", lan4: "198.18.0.0/24", lan6: "fd99::/64",
      members: [
        { port: "r1:eth9", v4: "198.18.0.10", v6: "fd99::10" },
        { port: "r2:eth9", v4: "198.18.0.20", v6: "fd99::20" },
        { port: "r3:eth9", v4: "198.18.0.30", v6: "fd99::30" },
      ],
    }],
  });

describe("test kit", () => {
  test("addresses on both link ends, interface names, link-locals", () => {
    const w = world();
    const r1 = w.routers[rid(w, "r1")]!;
    const r2 = w.routers[rid(w, "r2")]!;
    expect(r1.interfaces.map((i) => i.name)).toEqual(["lo", "eth0", "eth9"]);
    expect(r2.interfaces.map((i) => i.name)).toEqual(["lo", "eth0", "eth1", "eth9"]);
    const e1 = r1.interfaces[1]!;
    const e2 = r2.interfaces[1]!;
    expect([formatIp(e1.v4!.addr), e1.v4!.len, formatIp(e2.v4!.addr)]).toEqual(["10.1.0.0", 31, "10.1.0.1"]);
    expect([formatIp(e1.v6!.addr), formatIp(e2.v6!.addr)]).toEqual(["fd00:1::", "fd00:1::1"]);
    expect(formatIp(e1.ll6!).startsWith("fe80::")).toBe(true);
    expect(r1.interfaces[0]!.v4).toEqual({ addr: parseIp("10.0.0.1"), len: 32 });
    expect(w.links[0]!.a).toEqual({ router: 0, iface: "eth0" });
    expect(w.ixMembers).toHaveLength(3);
  });
});

describe("L2", () => {
  test("adjacency over up links only; IX members mutually adjacent", () => {
    const t = new Topology(world());
    expect(t.neighbors(0, "eth0")).toEqual([{ router: 1, iface: "eth0", link: 0, ix: null }]);
    expect(t.neighbors(1, "eth1")).toEqual([]);
    expect(t.up(1, "eth1")).toBe(false);
    expect(t.up(0, "lo")).toBe(true);
    expect(t.neighbors(0, "eth9").map((n) => n.router)).toEqual([1, 2]);
    expect(t.neighbors(2, "eth9")).toEqual([
      { router: 0, iface: "eth9", link: null, ix: 0 },
      { router: 1, iface: "eth9", link: null, ix: 0 },
    ]);
  });

  test("a down IX takes its ports down", () => {
    const t = new Topology(world(), [0]);
    expect(t.up(0, "eth9")).toBe(false);
    expect(t.neighbors(0, "eth9")).toEqual([]);
  });

  test("address owners and neighbour lookup by address or link-local", () => {
    const w = world();
    const t = new Topology(w);
    expect(t.owner(parseIp("10.1.0.1"))).toEqual({ router: 1, iface: "eth0" });
    expect(t.owner(parseIp("10.0.0.3"))).toEqual({ router: 2, iface: "lo" });
    expect(t.owner(parseIp("10.9.9.9"))).toBeNull();
    expect(t.neighborOwning(0, "eth0", parseIp("10.1.0.1"))?.router).toBe(1);
    expect(t.neighborOwning(0, "eth0", w.routers[1]!.interfaces[1]!.ll6!)?.router).toBe(1);
    expect(t.neighborOwning(0, "eth9", parseIp("198.18.0.30"))?.router).toBe(2);
  });
});
