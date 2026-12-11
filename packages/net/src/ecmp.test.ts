import { describe, expect, test } from "bun:test";
import { computeNet, type NetState } from "./compute.ts";
import { forward } from "./forward.ts";
import { routeFlows } from "./traffic.ts";
import { formatIp, formatPrefix } from "./ip.ts";
import { hopsOf, type Route } from "./route.ts";
import { ip, Lab, pfx } from "./scenarios/lab.ts";

const hops = (r: Route | undefined): string[] => (r ? hopsOf(r).map((h) => `${h.via === null ? "-" : formatIp(h.via)} ${h.iface} ${h.weight}`) : []);
const fibRoute = (n: NetState, dev: string, addr: string): Route | undefined => n.fib.get(dev)!.lookup(ip(addr))?.value;

/** r1 reaches r4 over r2 (e12, e24) and over r3 (e13, e34), every link cost 10; loopbacks passive. */
function square(ecmp = 16): Lab {
  const lab = new Lab();
  for (let n = 1; n <= 4; n++) {
    lab.device(`r${n}`);
    lab.iface(`r${n}:lo`, `10.255.0.${n}/32`);
    lab.ospf(`r${n}:lo`, 2, 0, { passive: true });
  }
  const links: [string, string][] = [
    ["r1:e12", "r2:e21"],
    ["r1:e13", "r3:e31"],
    ["r2:e24", "r4:e42"],
    ["r3:e34", "r4:e43"],
  ];
  links.forEach(([a, b], i) => {
    lab.p2p(a, b, `10.0.${i}.0/31`);
    lab.ospf(a, 2);
    lab.ospf(b, 2);
  });
  for (let n = 1; n <= 4; n++) lab.cfg(`r${n}`).ospf[0]!.ecmp = ecmp;
  return lab;
}

describe("ECMP sources (spec §1)", () => {
  test("OSPF keeps every equal-cost path, in BIRD order; ecmp 1 keeps one", () => {
    const n = computeNet(square().topology, square().configs);
    expect(hops(fibRoute(n, "r1", "10.255.0.4"))).toEqual(["10.0.0.1 e12 1", "10.0.1.1 e13 1"]);
    expect(fibRoute(n, "r1", "10.255.0.2")!.multipath).toBeUndefined();
    const one = square(1);
    expect(hops(fibRoute(computeNet(one.topology, one.configs), "r1", "10.255.0.4"))).toEqual(["10.0.0.1 e12 1"]);
  });

  test("an interface's ECMP weight goes with its next hops; a cheaper path wins alone", () => {
    const lab = square();
    lab.cfg("r1").ospf[0]!.areas[0]!.ifaces.find((i) => i.name === "e13")!.weight = 3;
    expect(hops(fibRoute(computeNet(lab.topology, lab.configs), "r1", "10.255.0.4"))).toEqual(["10.0.0.1 e12 1", "10.0.1.1 e13 3"]);
    lab.cfg("r1").ospf[0]!.areas[0]!.ifaces.find((i) => i.name === "e12")!.cost = 5;
    expect(hops(fibRoute(computeNet(lab.topology, lab.configs), "r1", "10.255.0.4"))).toEqual(["10.0.0.1 e12 1"]);
  });

  test("a static route takes every gateway that resolves", () => {
    const lab = square(1);
    lab.cfg("r1").statics.push({ net: pfx("192.0.2.0/24"), via: ip("10.0.1.1"), blackhole: false, multipath: [{ via: ip("10.0.1.1"), weight: 1 }, { via: ip("10.0.0.1"), weight: 2 }, { via: ip("10.9.9.9"), weight: 1 }] });
    const r = computeNet(lab.topology, lab.configs).rib.get("r1")!.find((x) => formatPrefix(x.prefix) === "192.0.2.0/24")!;
    expect(hops(r)).toEqual(["10.0.0.1 e12 2", "10.0.1.1 e13 1"]);
    expect(r.nexthop).toEqual({ kind: "iface", iface: "e12", via: ip("10.0.0.1") });
  });

  test("ip route nexthops: one kernel route with every next hop", () => {
    const lab = square(1);
    lab.cfg("r1").kernelRoutes = [{ net: pfx("198.18.0.0/15"), via: ip("10.0.0.1"), dev: null, metric: 0, runtime: true, nexthops: [{ via: ip("10.0.0.1"), dev: null, weight: 1 }, { via: ip("10.0.1.1"), dev: "e13", weight: 1 }] }];
    expect(hops(fibRoute(computeNet(lab.topology, lab.configs), "r1", "198.18.0.1"))).toEqual(["10.0.0.1 e12 1", "10.0.1.1 e13 1"]);
  });
});

describe("BIRD merge paths (spec §1)", () => {
  /** r1 (AS64512) learns P from a and b (AS64600 both) over two links. */
  function twoUpstreams(mergePaths?: number): Lab {
    const lab = new Lab();
    lab.device("r1", 64512);
    lab.device("a", 64600);
    lab.device("b", 64600);
    lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31");
    lab.peer("b:eth1", "r1:eth2", "198.51.100.2/31");
    lab.announce("a", "192.0.2.0/24");
    lab.announce("b", "192.0.2.0/24");
    lab.cfg("r1").kernel = { 4: { export: { kind: "all" }, ...(mergePaths !== undefined && { mergePaths }) }, 6: null };
    return lab;
  }

  test("without merge paths the kernel gets the best path only", () => {
    const lab = twoUpstreams();
    expect(hops(fibRoute(computeNet(lab.topology, lab.configs), "r1", "192.0.2.1"))).toEqual(["198.51.100.0 eth1 1"]);
  });

  test("merge paths: equal BGP routes become one kernel route; BIRD's table keeps two routes", () => {
    const lab = twoUpstreams(16);
    const n = computeNet(lab.topology, lab.configs);
    expect(hops(fibRoute(n, "r1", "192.0.2.1"))).toEqual(["198.51.100.0 eth1 1", "198.51.100.2 eth2 1"]);
    expect(n.rib.get("r1")!.filter((r) => r.source === "bgp").every((r) => r.multipath === undefined)).toBe(true);
  });

  test("a route with a longer AS path is not merged", () => {
    const lab = twoUpstreams(16);
    lab.cfg("b").bgp!.sessions[0]!.families[0]!.export = { kind: "rules", rules: [{ match: [], actions: [{ kind: "prepend", asn: 64600, count: 1 }], terminal: "accept" }], default: "reject" };
    expect(hops(fibRoute(computeNet(lab.topology, lab.configs), "r1", "192.0.2.1"))).toEqual(["198.51.100.0 eth1 1"]);
  });
});

describe("ECMP forwarding and traffic (spec §1)", () => {
  const lo4 = ip("10.255.0.4");
  test("a flow splits evenly over equal next hops, by weight when weighted", () => {
    const lab = square();
    const t = routeFlows(computeNet(lab.topology, lab.configs), [{ src: "r1", dst: lo4, mbps: 100 }]);
    expect([t.links[0]!.aToB, t.links[1]!.aToB]).toEqual([50, 50]);
    expect(t.flows[0]!.delivered).toBeCloseTo(100);
    lab.cfg("r1").ospf[0]!.areas[0]!.ifaces.find((i) => i.name === "e13")!.weight = 3;
    const w = routeFlows(computeNet(lab.topology, lab.configs), [{ src: "r1", dst: lo4, mbps: 100 }]);
    expect([w.links[0]!.aToB, w.links[1]!.aToB]).toEqual([25, 75]);
  });

  test("a dead next hop's share moves to the others at once", () => {
    const lab = square();
    // r2's address on the r1 link goes away: the route keeps both hops, but r2 no longer answers for 10.0.0.1.
    const n = computeNet(lab.topology, lab.configs);
    lab.cfg("r2").interfaces.find((i) => i.name === "e21")!.addrs = [];
    const dead = { ...n, l2: computeNet(lab.topology, lab.configs).l2 };
    const t = routeFlows(dead, [{ src: "r1", dst: lo4, mbps: 100 }]);
    expect([t.links[0]!.aToB, t.links[1]!.aToB]).toEqual([0, 100]);
    expect(forward(dead, "r1", lo4).hops.map((h) => h.dev)).toEqual(["r1", "r3", "r4"]);
  });

  test("one flow keeps one path; different flows use both", () => {
    const lab = square();
    const n = computeNet(lab.topology, lab.configs);
    expect(forward(n, "r1", lo4).hops[1]!.dev).toBe(forward(n, "r1", lo4).hops[1]!.dev);
    // From two different sources the same destination may hash differently; across many sources both paths appear.
    const lab2 = square();
    for (let k = 0; k < 12; k++) {
      lab2.device(`h${k}`);
      lab2.p2p(`h${k}:e`, `r1:h${k}`, `10.1.${k}.0/31`);
      lab2.cfg(`h${k}`).statics.push({ net: pfx("0.0.0.0/0"), via: ip(`10.1.${k}.1`), blackhole: false });
    }
    const n2 = computeNet(lab2.topology, lab2.configs);
    const paths = new Set(Array.from({ length: 12 }, (_, k) => forward(n2, `h${k}`, lo4).hops[2]!.dev));
    expect([...paths].sort()).toEqual(["r2", "r3"]);
  });
});
