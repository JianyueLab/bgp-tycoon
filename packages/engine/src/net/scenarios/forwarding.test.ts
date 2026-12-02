import { describe, expect, test } from "bun:test";
import { formatIp, parseIp, parsePrefix, type World } from "@bgp-tycoon/core";
import { computeNetwork } from "../compute.ts";
import { forward } from "../forward.ts";
import { Topology } from "../l2.ts";
import { compileAll, miniWorld } from "../testkit.ts";
import { routeFlows } from "../traffic.ts";
import type { NetState } from "../types.ts";

const ospf = (...ifaces: string[]) =>
  `protocol ospf v2 o4 { ipv4 { import all; export where source = RTS_STATIC; }; area 0 { interface "lo" { stub yes; }; ${ifaces.map((i) => `interface "${i}" { type ptp; };`).join(" ")} }; }\n`;
const bgp = (name: string, local: number, nbr: string, as: number, ch: string) => `protocol bgp ${name} { local as ${local}; neighbor ${nbr} as ${as}; ipv4 { ${ch} }; }\n`;

/** r1 (AS65001) – r2 – r3 (AS65002, OSPF); r2:eth2 – r4 holds 10.9.0.0/31. */
function world(eth2Up = true): World {
  return miniWorld({
    routers: [
      { name: "r1", asn: 65001, lo4: "10.0.0.1" },
      { name: "r2", asn: 65002, lo4: "10.0.0.2" },
      { name: "r3", asn: 65002, lo4: "10.0.0.3" },
      { name: "r4", asn: 65004, lo4: "10.0.0.4" },
    ],
    links: [
      { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31", latencyUs: 500, capacityMbps: 1000 },
      { a: "r2:eth1", b: "r3:eth0", v4: "10.1.0.2/31", latencyUs: 1000, capacityMbps: 10_000 },
      { a: "r2:eth2", b: "r4:eth0", v4: "10.9.0.0/31", up: eth2Up },
    ],
  });
}

const X = "10.9.0.0/31";
/** Every source of X at r2: direct (eth2), static, OSPF external from r3, BGP from r1. */
function confs(o: { direct?: boolean; static?: boolean; ospf?: boolean } = {}) {
  return {
    r1: `protocol static { ipv4; route ${X} blackhole; route 10.8.1.0/24 blackhole; }\n` + bgp("up", 65001, "10.1.0.1", 65002, "import all; export all;"),
    r2: (o.direct === false ? "" : `protocol direct { ipv4; interface "eth2"; }\n`)
      + (o.static === false ? "" : `protocol static { ipv4; route ${X} via 10.1.0.0; }\n`)
      + ospf("eth1").replace(" export where source = RTS_STATIC;", "")
      + bgp("cust", 65002, "10.1.0.0", 65001, "import all; export none;"),
    r3: (o.ospf === false ? "" : `protocol static { ipv4; route ${X} blackhole; route 10.8.0.0/16 blackhole; }\n`) + ospf("eth0"),
  };
}

function bestAt(net: NetState, router: number, prefix: string) {
  const list = net.routers[router]!.tables[4].get(prefix) ?? [];
  return { sources: list.map((e) => `${e.route.source}:${e.preference}`), best: list.find((e) => e.best)?.route.source };
}

describe("FIB", () => {
  test("preference merge: direct over static over OSPF over BGP", () => {
    let net = computeNetwork(world(), compileAll(world(), confs()));
    expect(bestAt(net, 1, X)).toEqual({ sources: ["direct:240", "static:200", "ospf:150", "bgp:100"], best: "direct" });
    expect(net.routers[1]!.fib[4].exact(parsePrefix(X))?.source).toBe("direct");
    const w = world(false);
    net = computeNetwork(w, compileAll(w, confs()));
    expect(bestAt(net, 1, X).best).toBe("static");
    net = computeNetwork(w, compileAll(w, confs({ static: false })));
    expect(bestAt(net, 1, X).best).toBe("ospf");
    net = computeNetwork(w, compileAll(w, confs({ static: false, ospf: false })));
    expect(bestAt(net, 1, X)).toEqual({ sources: ["bgp:100"], best: "bgp" });
    expect(net.routers[1]!.fib[4].exact(parsePrefix(X))?.source).toBe("bgp");
  });

  test("connected networks forward even without protocol direct", () => {
    const net = computeNetwork(world(), compileAll(world(), confs({ direct: false })));
    expect(bestAt(net, 1, X).best).toBe("static");
    expect(net.routers[1]!.fib[4].exact(parsePrefix(X))).toMatchObject({ source: "device", iface: "eth2" });
  });

  test("LPM prefers a more specific BGP route over a less specific OSPF route", () => {
    const net = computeNetwork(world(), compileAll(world(), confs()));
    expect(net.routers[1]!.fib[4].lookup(parseIp("10.8.1.5"))?.value.source).toBe("bgp");
    expect(net.routers[1]!.fib[4].lookup(parseIp("10.8.2.5"))?.value.source).toBe("ospf");
  });
});

/** Line r1 – r2 – r3 with static routes; `loop` points r2 back at r1 for 192.0.2.0/24. */
function line(loop = false) {
  const w = world();
  const net = computeNetwork(w, compileAll(w, {
    r1: "protocol static { ipv4; route 10.0.0.3/32 via 10.1.0.1; route 192.0.2.0/24 via 10.1.0.1; route 198.51.100.0/24 blackhole; }",
    r2: `protocol static { ipv4; route 10.0.0.3/32 via 10.1.0.3; route 10.0.0.1/32 via 10.1.0.0; ${loop ? "route 192.0.2.0/24 via 10.1.0.0;" : ""} }`,
    r3: "protocol static { ipv4; route 10.0.0.1/32 via 10.1.0.2; }",
  }));
  return { w, net };
}

describe("forwarding", () => {
  test("delivered, with hop addresses", () => {
    const { net } = line();
    const r = forward(net, 0, parseIp("10.0.0.3"));
    expect(r.outcome).toBe("delivered");
    expect(r.hops.map((h) => [h.router, h.iface, h.link, h.ix, h.addr && formatIp(h.addr)])).toEqual([[1, "eth0", 0, null, "10.1.0.1"], [2, "eth0", 1, null, "10.1.0.3"]]);
    expect(forward(net, 0, parseIp("10.0.0.1"))).toEqual({ outcome: "delivered", hops: [] });
  });

  test("no-route, blackhole, loop", () => {
    expect(forward(line().net, 0, parseIp("203.0.113.1")).outcome).toBe("no-route");
    // r2 has no route back to 192.0.2.0/24 without the misroute.
    expect(forward(line().net, 0, parseIp("192.0.2.1")).outcome).toBe("no-route");
    expect(forward(line().net, 0, parseIp("198.51.100.1"))).toEqual({ outcome: "blackhole", hops: [] });
    const loop = forward(line(true).net, 0, parseIp("192.0.2.1"));
    expect(loop.outcome).toBe("loop");
    expect(loop.hops).toHaveLength(64);
  });

  test("down: the FIB points at an interface whose link went down", () => {
    const { w, net } = line();
    const cut = { ...w, links: w.links.map((l) => (l.id === 1 ? { ...l, up: false } : l)) };
    const r = forward({ ...net, topo: new Topology(cut) }, 0, parseIp("10.0.0.3"));
    expect(r.outcome).toBe("down");
    expect(r.hops.map((h) => h.router)).toEqual([1]);
  });
});

describe("traffic", () => {
  test("each traversed link carries the flow's Mbps in its direction; latency is the sum of link latencies", () => {
    const { net } = line();
    const t = routeFlows(net, [{ src: 0, dst: parseIp("10.0.0.3"), mbps: 100 }]);
    expect(t.linkLoads).toEqual([{ ab: 100, ba: 0 }, { ab: 100, ba: 0 }, { ab: 0, ba: 0 }]);
    expect(t.flows[0]).toMatchObject({ outcome: "delivered", offeredMbps: 100, deliveredMbps: 100 });
    expect(t.flows[0]!.latencyMs).toBeCloseTo(1.5, 9);
  });

  test("full duplex: one direction saturated and the other idle loses nothing the other way", () => {
    const { net } = line();
    const t = routeFlows(net, [
      { src: 0, dst: parseIp("10.0.0.3"), mbps: 1000 },
      { src: 2, dst: parseIp("10.0.0.1"), mbps: 600 },
    ]);
    expect(t.linkLoads[0]).toEqual({ ab: 1000, ba: 600 });
    expect(t.flows.map((f) => f.deliveredMbps)).toEqual([1000, 600]);
    expect(t.droppedMbps).toBe(0);
  });

  test("capacity limits delivery per direction; delivered + dropped = offered", () => {
    const { net } = line();
    const t = routeFlows(net, [
      { src: 0, dst: parseIp("10.0.0.3"), mbps: 800 },
      { src: 0, dst: parseIp("10.0.0.3"), mbps: 800 },
      { src: 2, dst: parseIp("10.0.0.1"), mbps: 800 },
      { src: 0, dst: parseIp("203.0.113.1"), mbps: 50 },
    ]);
    expect(t.linkLoads[0]).toEqual({ ab: 1600, ba: 800 });
    expect(t.flows.map((f) => f.deliveredMbps)).toEqual([500, 500, 800, 0]);
    expect(t.flows[3]!.outcome).toBe("no-route");
    expect([t.offeredMbps, t.deliveredMbps, t.droppedMbps]).toEqual([2450, 1800, 650]);
  });

  test("dropped flows load the links they crossed; a loop loads each link direction once", () => {
    const zero = { ab: 0, ba: 0 };
    const partial = routeFlows(line().net, [{ src: 0, dst: parseIp("192.0.2.1"), mbps: 100 }]);
    expect([partial.flows[0]!.outcome, partial.linkLoads]).toEqual(["no-route", [{ ab: 100, ba: 0 }, zero, zero]]);
    const loop = routeFlows(line(true).net, [{ src: 0, dst: parseIp("192.0.2.1"), mbps: 100 }]);
    expect([loop.flows[0]!.outcome, loop.linkLoads, loop.droppedMbps]).toEqual(["loop", [{ ab: 100, ba: 100 }, zero, zero], 100]);
  });

  test("congestion above 70% adds 2 ms per 10 points, in the flow's direction only", () => {
    const { net } = line();
    const t = routeFlows(net, [{ src: 0, dst: parseIp("10.0.0.3"), mbps: 800 }, { src: 2, dst: parseIp("10.0.0.1"), mbps: 100 }]);
    // Link 0 is at 80% of 1000 Mbps a→b: +2 ms on top of 0.5 + 1 ms. The way back is at 10%: no queueing.
    expect(t.flows[0]!.latencyMs).toBeCloseTo(3.5, 9);
    expect(t.flows[0]!.deliveredMbps).toBe(800);
    expect(t.flows[1]!.latencyMs).toBeCloseTo(1.5, 9);
  });

  test("IX ports are loaded out on the sender and in on the receiver", () => {
    const w = miniWorld({
      routers: [{ name: "a", asn: 65001, lo4: "10.0.0.1" }, { name: "b", asn: 65002, lo4: "10.0.0.2" }],
      ixes: [{ name: "IX", lan4: "198.18.0.0/24", lan6: "fd99::/64", members: [{ port: "a:eth0", v4: "198.18.0.10", v6: "fd99::10" }, { port: "b:eth0", v4: "198.18.0.20", v6: "fd99::20" }] }],
    });
    const net = computeNetwork(w, compileAll(w, {
      a: "protocol static { ipv4; route 10.0.0.2/32 via 198.18.0.20; }",
      b: "protocol static { ipv4; route 10.0.0.1/32 via 198.18.0.10; }",
    }));
    const t = routeFlows(net, [{ src: 0, dst: parseIp("10.0.0.2"), mbps: 9000 }, { src: 1, dst: parseIp("10.0.0.1"), mbps: 5000 }]);
    expect(t.portLoads).toEqual([
      { ix: 0, router: 0, iface: "eth0", inMbps: 5000, outMbps: 9000, capacityMbps: 10_000 },
      { ix: 0, router: 1, iface: "eth0", inMbps: 9000, outMbps: 5000, capacityMbps: 10_000 },
    ]);
    expect(t.flows[0]!.latencyMs).toBeCloseTo(0.05 + 4, 9);
    expect(t.flows[1]!.latencyMs).toBeCloseTo(0.05, 9);
    expect(t.droppedMbps).toBe(0);
  });
});
