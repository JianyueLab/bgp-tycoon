import { describe, expect, test } from "bun:test";
import { formatIp, parseIp, type RouteAttrs, type World } from "@bgp-tycoon/core";
import { computeNetwork } from "../compute.ts";
import { compileAll, miniWorld, rid } from "../testkit.ts";
import type { NetState } from "../types.ts";

/** Ring r1–r2–r3–r4–r1; `down` lists link ids that are down. */
function ring(down: number[] = []): World {
  return miniWorld({
    routers: [1, 2, 3, 4].map((n) => ({ name: `r${n}`, asn: 65000, lo4: `10.0.0.${n}`, lo6: `fd00::${n}` })),
    links: [
      { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31", v6: "fd00:1::/127" },
      { a: "r2:eth1", b: "r3:eth0", v4: "10.1.0.2/31", v6: "fd00:1::2/127" },
      { a: "r3:eth1", b: "r4:eth0", v4: "10.1.0.4/31", v6: "fd00:1::4/127" },
      { a: "r4:eth1", b: "r1:eth1", v4: "10.1.0.6/31", v6: "fd00:1::6/127" },
    ].map((l, id) => ({ ...l, up: !down.includes(id) })),
  });
}

type IfOpts = Record<string, string>;
/** OSPF v2 + v3 config; `ifaces` maps interface name to its clause body. */
function conf(n: number, ifaces: IfOpts, v3?: IfOpts, extra = ""): string {
  const area = (x: IfOpts) => Object.entries(x).map(([i, o]) => `    interface "${i}" { ${o} };`).join("\n");
  return `
router id 10.0.0.${n};
protocol device { }
${extra}
protocol ospf v2 o4 {
  ipv4 { import all; };
  area 0 {
    interface "lo" { stub yes; };
${area(ifaces)}
  };
}
protocol ospf v3 o6 {
  ipv6 { import all; };
  area 0 {
    interface "lo" { stub yes; };
${area(v3 ?? ifaces)}
  };
}`;
}

const ptp = (cost: number) => `type ptp; cost ${cost};`;
/** Ring costs: r1–r2, r2–r3, r3–r4, r4–r1 (both ends). */
function ringConfs(c = [10, 10, 10, 50]): Record<string, string> {
  return {
    r1: conf(1, { eth0: ptp(c[0]!), eth1: ptp(c[3]!) }),
    r2: conf(2, { eth0: ptp(c[0]!), eth1: ptp(c[1]!) }),
    r3: conf(3, { eth0: ptp(c[1]!), eth1: ptp(c[2]!) }),
    r4: conf(4, { eth0: ptp(c[2]!), eth1: ptp(c[3]!) }),
  };
}

function best(net: NetState, router: number, prefix: string) {
  const list = net.routers[router]!.tables[prefix.includes(":") ? 6 : 4].get(prefix);
  return list?.find((e) => e.best)?.route ?? null;
}
const via = (r: RouteAttrs | null) => r && `${r.nextHop ? formatIp(r.nextHop) : "-"} ${r.iface} ${r.igpMetric}`;
/** OSPFv2 neighbour interfaces of a router. */
const v2ifaces = (net: NetState, router: number) => net.routers[router]!.ospf.filter((n) => n.proto === "o4").map((n) => n.iface);

describe("OSPF", () => {
  test("ring picks the cheaper path; changing one cost flips it", () => {
    const w = ring();
    let net = computeNetwork(w, compileAll(w, ringConfs()));
    // r1 → r4 loopback: via r2, r3 (10+10+10, + lo stub cost 10) beats the direct 50.
    expect(via(best(net, 0, "10.0.0.4/32"))).toBe("10.1.0.1 eth0 40");
    expect(best(net, 0, "10.0.0.4/32")?.source).toBe("ospf");
    expect(net.routers[0]!.ospf.map((n) => [n.proto, n.iface, n.neighborRouter, n.state])).toEqual([["o4", "eth0", 1, "Full"], ["o4", "eth1", 3, "Full"], ["o6", "eth0", 1, "Full"], ["o6", "eth1", 3, "Full"]]);
    net = computeNetwork(w, compileAll(w, ringConfs([10, 10, 10, 20])));
    expect(via(best(net, 0, "10.0.0.4/32"))).toBe("10.1.0.6 eth1 30");
  });

  test.each([
    ["type ptp; cost 10; hello 5;", "hello interval mismatch"],
    ["type ptp; cost 10; dead 99;", "dead interval mismatch"],
    ["type broadcast; cost 10;", "network type mismatch"],
  ])("mismatch %s → neighbour Down with reason", (opt, reason) => {
    const w = ring();
    const confs = ringConfs();
    confs.r1 = conf(1, { eth0: opt, eth1: ptp(50) });
    const net = computeNetwork(w, compileAll(w, confs));
    expect(net.routers[0]!.ospf[0]).toEqual({ router: 0, proto: "o4", version: 2, area: 0, cost: 10, iface: "eth0", neighborRouter: 1, neighborId: 0x0a000002, state: "Down", reason });
    expect(net.routers[1]!.ospf.find((n) => n.iface === "eth0" && n.proto === "o4")?.state).toBe("Down");
    // Without the r1–r2 adjacency, r1 reaches r2's loopback the long way round.
    expect(via(best(net, 0, "10.0.0.2/32"))).toBe("10.1.0.6 eth1 80");
  });

  test("OSPFv2: different interface prefixes → network mismatch; v3 is unaffected", () => {
    const w = ring();
    // Renumber r2's end of the r1–r2 link out of the shared /31.
    const eth0 = w.routers[1]!.interfaces.find((i) => i.name === "eth0")!;
    eth0.v4 = { addr: parseIp("10.1.0.9"), len: 31 };
    const net = computeNetwork(w, compileAll(w, ringConfs()));
    expect(net.routers[0]!.ospf.find((n) => n.proto === "o4" && n.iface === "eth0")).toMatchObject({ state: "Down", reason: "network mismatch" });
    expect(net.routers[0]!.ospf.find((n) => n.proto === "o6" && n.iface === "eth0")?.state).toBe("Full");
  });

  test("area mismatch → neighbour Down", () => {
    const w = ring();
    const confs = ringConfs();
    confs.r1 = conf(1, { eth1: ptp(50) }).replace("protocol ospf v2 o4 {\n  ipv4 { import all; };", `protocol ospf v2 o4 {\n  ipv4 { import all; };\n  area 1 { interface "eth0" { type ptp; cost 10; }; };`);
    const net = computeNetwork(w, compileAll(w, confs));
    expect(net.routers[0]!.ospf.find((n) => n.iface === "eth0")).toMatchObject({ state: "Down", reason: "area mismatch" });
    expect(net.routers[0]!.logs.some((l) => l.includes("2 areas"))).toBe(true);
  });

  test("stub interface advertises its prefix without adjacency", () => {
    const w = ring();
    const confs = ringConfs();
    confs.r1 = conf(1, { eth0: "stub yes;", eth1: ptp(50) });
    const net = computeNetwork(w, compileAll(w, confs));
    expect(v2ifaces(net, 0)).toEqual(["eth1"]);
    expect(v2ifaces(net, 1)).toEqual(["eth1"]);
    // r3 learns the r1–r2 subnet both from r1's stub and r2's side; r2 is closer.
    expect(via(best(net, 2, "10.1.0.0/31"))).toBe("10.1.0.2 eth0 20");
  });

  test("a down link removes the adjacency and the route reconverges", () => {
    const w = ring([0]);
    const net = computeNetwork(w, compileAll(w, ringConfs()));
    expect(v2ifaces(net, 0)).toEqual(["eth1"]);
    expect(via(best(net, 0, "10.0.0.2/32"))).toBe("10.1.0.6 eth1 80");
  });

  test("v3 carries v6 prefixes with link-local next hops", () => {
    const w = ring();
    const net = computeNetwork(w, compileAll(w, ringConfs()));
    const r = best(net, 0, "fd00::2/128")!;
    expect(r.nextHop).toEqual(w.routers[rid(w, "r2")]!.interfaces.find((i) => i.name === "eth0")!.ll6!);
    expect([r.iface, r.igpMetric, r.proto]).toEqual(["eth0", 20, "o6"]);
    expect(best(net, 0, "fd00:1::2/127")?.igpMetric).toBe(20);
  });

  test("v2 and v3 are independent", () => {
    const w = ring();
    const confs = ringConfs();
    confs.r1 = conf(1, { eth0: ptp(10), eth1: ptp(50) }, { eth0: "type ptp; cost 10; hello 3;", eth1: "type ptp; cost 50; hello 3;" });
    const net = computeNetwork(w, compileAll(w, confs));
    expect(via(best(net, 0, "10.0.0.3/32"))).toBe("10.1.0.1 eth0 30");
    expect(best(net, 0, "fd00::3/128")).toBeNull();
    expect(net.routers[0]!.ospf.map((n) => `${n.proto} ${n.iface} ${n.state}`)).toEqual(["o4 eth0 Full", "o4 eth1 Full", "o6 eth0 Down", "o6 eth1 Down"]);
  });

  test("the import filter can reject a prefix", () => {
    const w = ring();
    const confs = ringConfs();
    confs.r1 = confs.r1!.replace("ipv4 { import all; };", "ipv4 { import where net != 10.0.0.3/32; };");
    const net = computeNetwork(w, compileAll(w, confs));
    expect(best(net, 0, "10.0.0.3/32")).toBeNull();
    expect(best(net, 0, "10.0.0.2/32")).not.toBeNull();
  });

  test("export of a static route gives other routers an external route, worse than intra-area", () => {
    const w = ring();
    const confs = ringConfs();
    confs.r3 = conf(3, { eth0: ptp(10), eth1: ptp(10) }, undefined, "protocol static { ipv4; route 192.0.2.0/24 blackhole; route 10.0.0.2/32 blackhole; }")
      .replace("ipv4 { import all; };", "ipv4 { import all; export where source = RTS_STATIC; };");
    const net = computeNetwork(w, compileAll(w, confs));
    expect(via(best(net, 0, "192.0.2.0/24"))).toBe("10.1.0.1 eth0 20");
    expect(best(net, 0, "192.0.2.0/24")?.blackhole).toBe(false);
    // r2's own loopback stays intra-area at r1 despite r3's external.
    expect(via(best(net, 0, "10.0.0.2/32"))).toBe("10.1.0.1 eth0 20");
  });
});
