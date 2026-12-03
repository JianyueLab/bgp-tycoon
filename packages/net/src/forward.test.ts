import { describe, expect, test } from "bun:test";
import { computeNet } from "./compute.ts";
import { buildFib, selectRoutes } from "./fib.ts";
import { forward, MAX_HOPS, sourceFor } from "./forward.ts";
import { formatIp, formatPrefix } from "./ip.ts";
import { PREFERENCE, type BgpRouteInfo, type Route, type RouteSource } from "./route.ts";
import { ip, Lab, pfx } from "./scenarios/lab.ts";
import { routeFlows } from "./traffic.ts";

function route(prefix: string, source: RouteSource, extra: Partial<Route> = {}): Route {
  return { prefix: pfx(prefix), source, proto: source, nexthop: { kind: "iface", iface: source, via: null }, metric: 0, pref: PREFERENCE[source], best: false, ospf: null, bgp: null, ...extra };
}

function bgpInfo(igpMetric: number | null): BgpRouteInfo {
  return { asPath: [], origin: "igp", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [], ebgp: true, peerAddr: 1, peerRouterId: 1, peerAs: 1, igpMetric };
}

describe("FIB", () => {
  test("preference merge: direct > static > OSPF > BGP; unresolved BGP never selected", () => {
    const sel = selectRoutes([
      route("10.0.0.0/24", "bgp", { bgp: bgpInfo(0) }),
      route("10.0.0.0/24", "ospf"),
      route("10.0.0.0/24", "static"),
      route("10.0.0.0/24", "direct"),
      route("10.1.0.0/24", "bgp", { bgp: bgpInfo(0) }),
      route("10.1.0.0/24", "ospf"),
      route("10.2.0.0/24", "bgp", { bgp: bgpInfo(null), nexthop: { kind: "unreachable" } }),
    ]);
    expect(sel.map((r) => [formatPrefix(r.prefix), r.source, r.best])).toEqual([
      ["10.0.0.0/24", "direct", true],
      ["10.0.0.0/24", "static", false],
      ["10.0.0.0/24", "ospf", false],
      ["10.0.0.0/24", "bgp", false],
      ["10.1.0.0/24", "ospf", true],
      ["10.1.0.0/24", "bgp", false],
      ["10.2.0.0/24", "bgp", false],
    ]);
    const fib = buildFib(sel);
    expect(fib.size).toBe(2);
    expect(fib.lookup(ip("10.2.0.1"))).toBeNull();
  });

  test("longest prefix beats preference", () => {
    const fib = buildFib(selectRoutes([route("10.0.0.0/8", "direct"), route("10.1.0.0/16", "bgp", { bgp: bgpInfo(0) })]));
    expect(fib.lookup(ip("10.1.2.3"))?.value.source).toBe("bgp");
    expect(fib.lookup(ip("10.2.0.1"))?.value.source).toBe("direct");
  });
});

/** M1-like world: r1 (AS64512) with upstream a (AS64600) and optionally b (AS64700), each backed by a remote Internet device. */
function m1(withB: boolean) {
  const lab = new Lab();
  lab.device("r1", 64512, "203.0.113.1");
  const aggregates = [...Array.from({ length: 16 }, (_, i) => `${i * 16}.0.0.0/4`), ...Array.from({ length: 16 }, (_, i) => `2${i.toString(16)}00::/8`)];
  const all = { kind: "all" } as const;
  const ups: [string, number, string, bigint][] = [["a", 64600, "198.51.100.0/31", ip("2001:db8:ffff::") as bigint]];
  if (withB) ups.push(["b", 64700, "198.51.100.2/31", ip("2001:db8:ffff::2") as bigint]);
  ups.forEach(([up, asn, v4, v6], i) => {
    lab.device(up, asn);
    lab.device(`rem${up}`, asn);
    // IPv4 session from peer(), plus a separate IPv6 session over the /127
    lab.peer(`${up}:eth1`, `r1:eth${i + 1}`, v4, `${formatIp(v6)}/127`);
    lab.session(up, "r1v6", formatIp(v6 + 1n), 64512);
    lab.session("r1", `${up}v6`, formatIp(v6), asn);
    lab.originate(up, v4, `${formatIp(v6)}/127`);
    const [toRem, toUp] = lab.peer(`${up}:eth2`, `rem${up}:eth1`, `10.${i}.0.0/31`, `2001:db8:e${i}::/127`);
    for (const s of [toRem, toUp]) s.families.push({ af: 6, import: all, export: all, nextHopSelf: false });
    Lab.nextHopSelf(true, toRem);
    lab.iface(`rem${up}:lo`, "192.0.2.1/32");
    lab.announce(`rem${up}`, ...aggregates);
  });
  lab.announce("r1", "203.0.113.0/24", "2001:db8:100::/48");
  return lab;
}

describe("forwarding", () => {
  test("traceroute through the upstream to the remote Internet, with hop addresses", () => {
    const lab = m1(false);
    const net = computeNet(lab.topology, lab.configs);
    expect(net.oscillating).toBe(false);
    expect(net.sessions.filter((s) => s.state !== "Established").map((s) => `${s.dev}/${s.name}`)).toEqual([]);
    const fib = net.fib.get("r1")!;
    expect(fib.lookup(ip("192.0.2.1"))?.value).toMatchObject({ source: "bgp", proto: "a", prefix: pfx("192.0.0.0/4") });
    const t = forward(net, "r1", ip("192.0.2.1"));
    expect(t.outcome).toBe("delivered");
    expect(t.hops.map((h) => [h.dev, h.inIface, h.addr === null ? null : formatIp(h.addr), h.outIface])).toEqual([
      ["r1", null, null, "eth1"],
      ["a", "eth1", "198.51.100.0", "eth2"],
      ["rema", "eth1", "10.0.0.1", null],
    ]);
    expect(sourceFor(net, "r1", ip("192.0.2.1"))).toBe(ip("198.51.100.1"));
    // and back: replies to the link address and the player's prefix both go through a
    expect(forward(net, "rema", ip("198.51.100.1"))).toMatchObject({ outcome: "delivered", hops: [{ dev: "rema" }, { dev: "a" }, { dev: "r1" }] });
    expect(forward(net, "rema", ip("2001:db8:ffff::1")).outcome).toBe("delivered");
    expect(forward(net, "r1", ip("2f00::1")).hops.map((h) => h.dev)).toEqual(["r1", "a", "rema"]);
    expect(forward(net, "rema", ip("203.0.113.9")).hops.map((h) => h.dev)).toEqual(["rema", "a", "r1"]);
    expect(forward(net, "rema", ip("203.0.113.9")).outcome).toBe("blackhole");
  });

  test("local-pref towards the second upstream moves the FIB next hop", () => {
    const lab = m1(true);
    let net = computeNet(lab.topology, lab.configs);
    expect(net.fib.get("r1")!.lookup(ip("192.0.2.1"))?.value.proto).toBe("a");
    for (const s of lab.cfg("r1").bgp!.sessions) {
      if (s.name === "b") s.families[0]!.import = { kind: "rules", rules: [{ match: [], actions: [{ kind: "localPref", value: 200 }], terminal: "accept" }], default: "reject" };
    }
    net = computeNet(lab.topology, lab.configs);
    expect(net.fib.get("r1")!.lookup(ip("192.0.2.1"))?.value).toMatchObject({ proto: "b", nexthop: { iface: "eth2", via: ip("198.51.100.2") } });
    expect(forward(net, "r1", ip("192.0.2.1")).hops.map((h) => h.dev)).toEqual(["r1", "b", "remb"]);
    // a link failure falls back to a
    lab.topology.links[lab.topology.links.findIndex((l) => l.a.dev === "b" && l.b.dev === "r1")]!.up = false;
    net = computeNet(lab.topology, lab.configs);
    expect(forward(net, "r1", ip("192.0.2.1")).hops.map((h) => h.dev)).toEqual(["r1", "a", "rema"]);
  });

  test("outcomes: no route, blackhole, unreachable, host unreachable, TTL exceeded", () => {
    const lab = new Lab();
    lab.device("r1");
    lab.device("r2");
    lab.p2p("r1:eth1", "r2:eth1", "10.1.0.0/24");
    lab.announce("r1", "203.0.113.0/24");
    lab.static("r1", "198.18.0.0/15", null);
    lab.static("r1", "100.64.0.0/10", "10.1.0.99");
    lab.static("r1", "0.0.0.0/0", "10.1.0.2");
    lab.static("r2", "0.0.0.0/0", "10.1.0.1");
    const net = computeNet(lab.topology, lab.configs);
    expect(forward(net, "r2", ip("10.1.0.1"))).toMatchObject({ outcome: "delivered", hops: [{ dev: "r2" }, { dev: "r1", addr: ip("10.1.0.1") }] });
    expect(forward(net, "r1", ip("203.0.113.7")).outcome).toBe("blackhole");
    expect(forward(net, "r1", ip("198.18.0.1")).outcome).toBe("unreachable");
    expect(forward(net, "r1", ip("100.64.0.1")).outcome).toBe("hostUnreachable");
    expect(forward(net, "r1", ip("10.1.0.77")).outcome).toBe("hostUnreachable");
    const loop = forward(net, "r1", ip("8.8.8.8"));
    expect(loop.outcome).toBe("ttlExceeded");
    expect(loop.hops).toHaveLength(MAX_HOPS);
    expect(forward(net, "r1", ip("2001:db8::1")).outcome).toBe("noRoute");
  });
});

describe("traffic", () => {
  function chain(secondMbps = 1000) {
    // a --(100 Mbps)-- r1 --(secondMbps)-- c ; flows from a towards c's loopback and back
    const lab = new Lab();
    lab.device("a");
    lab.device("r1");
    lab.device("c");
    lab.link("a:eth1", "r1:eth1", { mbps: 100 });
    lab.link("r1:eth2", "c:eth1", { mbps: secondMbps });
    lab.iface("a:eth1", "10.0.0.0/31");
    lab.iface("r1:eth1", "10.0.0.1/31");
    lab.iface("r1:eth2", "10.0.1.0/31");
    lab.iface("c:eth1", "10.0.1.1/31");
    lab.iface("c:lo", "192.0.2.1/32");
    lab.static("a", "0.0.0.0/0", "10.0.0.1");
    lab.static("r1", "192.0.2.1/32", "10.0.1.1");
    lab.static("r1", "10.0.0.0/31", "10.0.0.0");
    lab.static("c", "0.0.0.0/0", "10.0.1.0");
    return computeNet(lab.topology, lab.configs);
  }

  test("per-direction loads", () => {
    const res = routeFlows(chain(), [
      { src: "a", dst: ip("192.0.2.1"), mbps: 60 },
      { src: "c", dst: ip("10.0.0.0"), mbps: 20 },
    ]);
    expect(res.links.map((l) => [l.aToB, l.bToA])).toEqual([
      [60, 20],
      [60, 20],
    ]);
    expect(res.flows).toEqual([
      { outcome: "delivered", at: "c", delivered: 60 },
      { outcome: "delivered", at: "a", delivered: 20 },
    ]);
  });

  test("an overloaded link carries a proportional share and the reduction continues downstream", () => {
    const res = routeFlows(chain(), [
      { src: "a", dst: ip("192.0.2.1"), mbps: 150 },
      { src: "a", dst: ip("192.0.2.1"), mbps: 50 },
      { src: "r1", dst: ip("192.0.2.1"), mbps: 10 },
    ]);
    expect(res.links[0]).toMatchObject({ aToB: 100, offeredAToB: 200, capacity: 100 });
    // the second link is offered what the first one let through
    expect(res.links[1]).toMatchObject({ aToB: 110, offeredAToB: 110 });
    expect(res.flows.map((f) => f.delivered)).toEqual([75, 25, 10]);
  });

  test("an upstream bottleneck relieves a downstream link", () => {
    // second link 110 Mbps: offered 210 raw, but only 100 + 10 after the first link
    const res = routeFlows(chain(110), [
      { src: "a", dst: ip("192.0.2.1"), mbps: 200 },
      { src: "r1", dst: ip("192.0.2.1"), mbps: 10 },
    ]);
    expect(res.links[1]).toMatchObject({ aToB: 110, offeredAToB: 110, capacity: 110 });
    expect(res.flows.map((f) => f.delivered)).toEqual([100, 10]);
  });

  test("a downstream bottleneck shares what arrives", () => {
    const res = routeFlows(chain(60), [
      { src: "a", dst: ip("192.0.2.1"), mbps: 200 },
      { src: "r1", dst: ip("192.0.2.1"), mbps: 20 },
    ]);
    expect(res.links[1]).toMatchObject({ aToB: 60, offeredAToB: 120 });
    expect(res.flows.map((f) => f.delivered)).toEqual([50, 10]);
  });

  test("dropped flows load links up to the drop point", () => {
    const res = routeFlows(chain(), [{ src: "a", dst: ip("198.51.100.1"), mbps: 30 }]);
    expect(res.flows[0]).toEqual({ outcome: "noRoute", at: "r1", delivered: 0 });
    expect(res.links.map((l) => l.aToB)).toEqual([30, 0]);
  });
});
