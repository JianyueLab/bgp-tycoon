import { describe, expect, test } from "bun:test";
import { formatPrefix } from "./ip.ts";
import { computeL2, connectedRoutes, ifaceOf, staticRoutes } from "./l2.ts";
import { ip, Lab } from "./scenarios/lab.ts";
import { linkIndex } from "./topology.ts";

function pair(): Lab {
  const lab = new Lab();
  lab.device("r1");
  lab.device("r2");
  lab.p2p("r1:eth1", "r2:eth1", "198.51.100.0/31", "2001:db8:ffff::/127");
  return lab;
}

describe("interfaces and links", () => {
  test("oper up only when the link is up and both ends are admin up", () => {
    const lab = pair();
    const l2 = computeL2(lab.topology, lab.configs);
    expect(ifaceOf(l2, "r1", "eth1")).toMatchObject({ admin: true, oper: true, link: 0, peer: { dev: "r2", iface: "eth1" } });

    lab.cfg("r2").interfaces[0]!.up = false;
    const peerDown = computeL2(lab.topology, lab.configs);
    expect(ifaceOf(peerDown, "r1", "eth1")).toMatchObject({ admin: true, oper: false });
    expect(ifaceOf(peerDown, "r2", "eth1")).toMatchObject({ admin: false, oper: false });

    lab.cfg("r2").interfaces[0]!.up = true;
    lab.topology.links[0]!.up = false;
    const linkDown = computeL2(lab.topology, lab.configs);
    expect(ifaceOf(linkDown, "r1", "eth1")?.oper).toBe(false);
    expect(ifaceOf(linkDown, "r2", "eth1")?.oper).toBe(false);
  });

  test("unconfigured device and uncabled interface", () => {
    const lab = pair();
    lab.topology.devices[0]!.ifaces.push("eth2");
    lab.iface("r1:eth2", "10.9.0.1/24");
    const l2 = computeL2(lab.topology, { r1: lab.cfg("r1"), r2: null });
    expect(ifaceOf(l2, "r2", "eth1")).toMatchObject({ admin: false, oper: false, addrs: [], mtu: 1500 });
    expect(ifaceOf(l2, "r1", "eth1")?.oper).toBe(false);
    expect(ifaceOf(l2, "r1", "eth2")).toMatchObject({ admin: true, oper: false, link: null, peer: null });
  });

  test("loopback is oper when admin up; unknown interfaces are ignored", () => {
    const lab = pair();
    lab.iface("r1:lo", "10.255.0.1/32");
    lab.iface("r1:eth9", "10.99.0.1/24");
    const l2 = computeL2(lab.topology, lab.configs);
    expect(ifaceOf(l2, "r1", "lo")).toMatchObject({ oper: true, loopback: true });
    expect(ifaceOf(l2, "r1", "eth9")).toBeUndefined();
    expect(l2.owners.get(ip("10.255.0.1"))).toEqual({ dev: "r1", iface: "lo" });
    expect(l2.owners.get(ip("198.51.100.1"))).toEqual({ dev: "r2", iface: "eth1" });
    expect(l2.owners.has(ip("10.99.0.1"))).toBe(false);
  });

  test("topology validation", () => {
    const lab = pair();
    lab.topology.links.push({ a: { dev: "r1", iface: "eth1" }, b: { dev: "r2", iface: "eth1" }, mbps: 1, latencyUs: 1, up: true });
    expect(() => linkIndex(lab.topology)).toThrow("already cabled");
    lab.topology.links[1]!.a.iface = "eth7";
    expect(() => linkIndex(lab.topology)).toThrow("unknown interface");
  });
});

describe("connected routes", () => {
  test("prefixes of oper-up interfaces, both families", () => {
    const lab = pair();
    lab.iface("r1:lo", "10.255.0.1/32");
    const l2 = computeL2(lab.topology, lab.configs);
    const routes = connectedRoutes(l2, "r1");
    expect(routes.map((r) => formatPrefix(r.prefix))).toEqual(["198.51.100.0/31", "2001:db8:ffff::/127", "10.255.0.1/32"]);
    expect(routes[0]).toMatchObject({ source: "direct", nexthop: { kind: "iface", iface: "eth1", via: null }, metric: 0, pref: 240 });
  });
  test("none while the link is down", () => {
    const lab = pair();
    lab.topology.links[0]!.up = false;
    expect(connectedRoutes(computeL2(lab.topology, lab.configs), "r1")).toEqual([]);
  });
});

describe("static routes", () => {
  test("installed only via a connected gateway; blackhole and unreachable always", () => {
    const lab = pair();
    lab.static("r1", "0.0.0.0/0", "198.51.100.1");
    lab.static("r1", "192.0.2.0/24", "10.0.0.1");
    lab.static("r1", "203.0.113.0/24", null, true);
    lab.static("r1", "::/0", "2001:db8:ffff::1");
    lab.static("r1", "2001:db8:100::/48", null);
    const routes = staticRoutes(computeL2(lab.topology, lab.configs), "r1");
    expect(routes.map((r) => [formatPrefix(r.prefix), r.nexthop])).toEqual([
      ["0.0.0.0/0", { kind: "iface", iface: "eth1", via: ip("198.51.100.1") }],
      ["203.0.113.0/24", { kind: "blackhole" }],
      ["::/0", { kind: "iface", iface: "eth1", via: ip("2001:db8:ffff::1") }],
      ["2001:db8:100::/48", { kind: "unreachable" }],
    ]);
    expect(routes[0]).toMatchObject({ source: "static", pref: 200 });
  });
  test("gateway route withdrawn when its interface goes down", () => {
    const lab = pair();
    lab.static("r1", "0.0.0.0/0", "198.51.100.1");
    lab.topology.links[0]!.up = false;
    expect(staticRoutes(computeL2(lab.topology, lab.configs), "r1")).toEqual([]);
  });
});
