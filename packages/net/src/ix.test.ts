import { describe, expect, test } from "bun:test";
import { computeNet, type NetState } from "./compute.ts";
import { forward } from "./forward.ts";
import { routeFlows } from "./traffic.ts";
import { formatPrefix } from "./ip.ts";
import { ip, Lab } from "./scenarios/lab.ts";

/** Three routers and a route server on one switch: 192.0.2.0/24, hosts .1 (rs), .10 (a), .11 (b), .12 (c). */
function lan() {
  const lab = new Lab();
  lab.device("sw", 0);
  lab.topology.devices[0]!.bridge = true;
  const hosts = { rs: [1, 64900], a: [10, 64510], b: [11, 64511], c: [12, 64512] } as const;
  for (const [id, [h, asn]] of Object.entries(hosts)) {
    lab.device(id, asn);
    lab.link(`sw:p${h}`, `${id}:eth1`);
    lab.iface(`${id}:eth1`, `192.0.2.${h}/24`);
  }
  delete lab.configs.sw;
  lab.announce("a", "198.18.10.0/24");
  lab.announce("b", "198.18.11.0/24");
  return lab;
}

const route = (n: NetState, dev: string, prefix: string) => (n.rib.get(dev) ?? []).find((r) => r.source === "bgp" && formatPrefix(r.prefix) === prefix);

describe("bridge (L2 switch)", () => {
  test("hosts on its ports reach each other; the trace skips the switch", () => {
    const lab = lan();
    const n = computeNet(lab.topology, lab.configs);
    const t = forward(n, "a", ip("192.0.2.12"));
    expect([t.outcome, t.hops.map((h) => h.dev)]).toEqual(["delivered", ["a", "c"]]);
    expect(forward(n, "a", ip("192.0.2.99")).outcome).toBe("hostUnreachable");
  });

  test("a bilateral session across the switch comes up", () => {
    const lab = lan();
    lab.session("a", "c", "192.0.2.12", 64512);
    lab.session("c", "a", "192.0.2.10", 64510);
    const n = computeNet(lab.topology, lab.configs);
    expect(n.sessions.find((s) => s.dev === "a" && s.name === "c")?.state).toBe("Established");
    expect(route(n, "c", "198.18.10.0/24")?.bgp?.asPath).toEqual([64510]);
  });

  test("traffic across the switch loads both the sender's and the receiver's port", () => {
    const lab = lan();
    const n = computeNet(lab.topology, lab.configs);
    const t = routeFlows(n, [{ src: "a", dst: ip("192.0.2.12"), mbps: 40 }]);
    const load = (dev: string) => t.links[lab.topology.links.findIndex((l) => l.b.dev === dev)]!;
    expect([load("a").bToA, load("a").aToB]).toEqual([40, 0]);
    expect([load("c").aToB, load("c").bToA]).toEqual([40, 0]);
    expect(load("b").aToB + load("b").bToA).toBe(0);
  });

  test("a port whose cable is down is not reachable", () => {
    const lab = lan();
    lab.topology.links.find((l) => l.b.dev === "c")!.up = false;
    expect(forward(computeNet(lab.topology, lab.configs), "a", ip("192.0.2.12")).outcome).toBe("hostUnreachable");
  });
});

describe("rsClient (route server)", () => {
  function rs(rsClient: boolean) {
    const lab = lan();
    for (const [id, h, asn] of [["a", 10, 64510], ["b", 11, 64511]] as const) {
      const s = lab.session("rs", id, `192.0.2.${h}`, asn);
      if (rsClient) s.rsClient = true;
      lab.session(id, "rs", "192.0.2.1", 64900);
    }
    return computeNet(lab.topology, lab.configs);
  }

  test("routes pass without the route server's AS and keep the member's next hop", () => {
    const r = route(rs(true), "b", "198.18.10.0/24");
    expect(r?.bgp).toMatchObject({ asPath: [64510], nextHop: ip("192.0.2.10") });
    expect(r?.nexthop).toEqual({ kind: "iface", iface: "eth1", via: ip("192.0.2.10") });
  });

  test("without it the route server is an ordinary eBGP hop", () => {
    expect(route(rs(false), "b", "198.18.10.0/24")?.bgp).toMatchObject({ asPath: [64900, 64510], nextHop: ip("192.0.2.1") });
  });
});
