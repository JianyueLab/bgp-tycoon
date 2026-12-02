import { describe, expect, test } from "bun:test";
import { formatIp, formatPrefix } from "./ip.ts";
import { computeL2 } from "./l2.ts";
import { computeOspf } from "./ospf.ts";
import type { Route } from "./route.ts";
import { ip, Lab } from "./scenarios/lab.ts";

/** r1 - r2 - r3 - r4 - r1, every interface in OSPF v2 and v3, loopbacks passive. */
function ring(costs: Record<string, number> = {}): Lab {
  const lab = new Lab();
  for (let n = 1; n <= 4; n++) {
    lab.device(`r${n}`);
    lab.iface(`r${n}:lo`, `10.255.0.${n}/32`, `2001:db8:ff::${n}/128`);
    lab.ospf(`r${n}:lo`, 2, 0, { passive: true });
    lab.ospf(`r${n}:lo`, 3, 0, { passive: true });
  }
  const links: [string, string][] = [
    ["r1:e12", "r2:e21"],
    ["r2:e23", "r3:e32"],
    ["r3:e34", "r4:e43"],
    ["r4:e41", "r1:e14"],
  ];
  links.forEach(([a, b], i) => {
    lab.p2p(a, b, `10.0.${i}.0/31`, `2001:db8:0:${i}::/127`);
    for (const end of [a, b]) {
      lab.ospf(end, 2, costs[end] ?? 10);
      lab.ospf(end, 3, costs[end] ?? 10);
    }
  });
  return lab;
}

function route(routes: Route[], prefix: string): Route | undefined {
  return routes.find((r) => formatPrefix(r.prefix) === prefix);
}

function ospf(lab: Lab) {
  return computeOspf(computeL2(lab.topology, lab.configs));
}

describe("OSPF", () => {
  test("ring with costs takes the cheaper side", () => {
    const res = ospf(ring({ "r1:e12": 50 }));
    const r1 = res.routes.get("r1")!;
    const r3lo = route(r1, "10.255.0.3/32")!;
    expect(r3lo.nexthop).toEqual({ kind: "iface", iface: "e14", via: ip("10.0.3.0") });
    expect(r3lo.metric).toBe(20);
    expect(r3lo).toMatchObject({ source: "ospf", pref: 150, ospf: { version: 2, area: 0, type: "intra", router: 0x0a000003 } });
    expect(route(r1, "10.255.0.2/32")).toMatchObject({ metric: 30, nexthop: { iface: "e14" } });
    // own prefixes are not OSPF routes
    expect(route(r1, "10.255.0.1/32")).toBeUndefined();
    expect(route(r1, "10.0.0.0/31")).toBeUndefined();
    // the far link prefix is
    expect(route(r1, "10.0.1.0/31")).toMatchObject({ metric: 30 });
  });

  test("neighbours", () => {
    const res = ospf(ring());
    const r1 = res.neighbors.filter((n) => n.dev === "r1" && n.version === 2);
    expect(r1.map((n) => [n.iface, n.neighbor, formatIp(n.addr!), n.state])).toEqual([
      ["e12", "r2", "10.0.0.1", "Full"],
      ["e14", "r4", "10.0.3.0", "Full"],
    ]);
    expect(r1[0]!.routerId).toBe(0x0a000002);
  });

  test("cost change flips the path", () => {
    expect(route(ospf(ring()).routes.get("r1")!, "10.255.0.3/32")!.nexthop).toMatchObject({ iface: "e12" });
    expect(route(ospf(ring({ "r1:e12": 11 })).routes.get("r1")!, "10.255.0.3/32")!.nexthop).toMatchObject({ iface: "e14" });
    // costs are per direction: r3's cost does not change r1's choice
    expect(route(ospf(ring({ "r3:e32": 100 })).routes.get("r1")!, "10.255.0.3/32")!.nexthop).toMatchObject({ iface: "e12" });
  });

  test("passive interface advertises its prefix without an adjacency", () => {
    const lab = ring();
    lab.cfg("r1").ospf[0]!.areas[0]!.ifaces.find((i) => i.name === "e12")!.passive = true;
    const res = ospf(lab);
    expect(res.neighbors.some((n) => n.version === 2 && ((n.dev === "r1" && n.iface === "e12") || (n.dev === "r2" && n.iface === "e21")))).toBe(false);
    // r2 reaches r1 the long way, but still has the r1-r2 link prefix directly; r3 learns it at the lower cost end
    expect(route(res.routes.get("r2")!, "10.255.0.1/32")).toMatchObject({ metric: 30, nexthop: { iface: "e23" } });
    expect(route(res.routes.get("r4")!, "10.0.0.0/31")).toMatchObject({ metric: 20, nexthop: { iface: "e41" } });
  });

  test("down link reconverges", () => {
    const lab = ring();
    lab.topology.links[0]!.up = false;
    const res = ospf(lab);
    expect(route(res.routes.get("r1")!, "10.255.0.2/32")).toMatchObject({ metric: 30, nexthop: { iface: "e14" } });
    expect(route(res.routes.get("r1")!, "10.0.0.0/31")).toBeUndefined();
    expect(res.neighbors.filter((n) => n.dev === "r1").map((n) => n.iface)).toEqual(["e14", "e14"]);
  });

  test("v3 carries IPv6, v2 does not", () => {
    const res = ospf(ring());
    const r1 = res.routes.get("r1")!;
    expect(route(r1, "2001:db8:ff::3/128")).toMatchObject({ proto: "ospf3", metric: 20, ospf: { version: 3 } });
    const v3 = route(r1, "2001:db8:ff::2/128")!;
    expect(v3.nexthop).toMatchObject({ iface: "e12" });
    expect(v3.nexthop).toEqual({ kind: "iface", iface: "e12", via: ip("2001:db8::1") });
    const lab = ring();
    for (const n of [1, 2, 3, 4]) lab.cfg(`r${n}`).ospf = lab.cfg(`r${n}`).ospf.filter((o) => o.version === 2);
    expect(ospf(lab).routes.get("r1")!.some((r) => typeof r.prefix.addr === "bigint")).toBe(false);
  });

  test("MTU mismatch sticks in ExStart; area mismatch forms nothing", () => {
    const lab = ring();
    lab.cfg("r2").interfaces.find((i) => i.name === "e21")!.mtu = 9000;
    const res = ospf(lab);
    expect(res.neighbors.find((n) => n.dev === "r1" && n.iface === "e12" && n.version === 2)?.state).toBe("ExStart");
    expect(route(res.routes.get("r1")!, "10.255.0.2/32")).toMatchObject({ nexthop: { iface: "e14" } });

    const lab2 = ring();
    lab2.cfg("r2").ospf[0]!.areas.push({ id: 1, ifaces: [{ name: "e21", cost: 10, passive: false }] });
    lab2.cfg("r2").ospf[0]!.areas[0]!.ifaces = lab2.cfg("r2").ospf[0]!.areas[0]!.ifaces.filter((i) => i.name !== "e21");
    const res2 = ospf(lab2);
    expect(res2.neighbors.some((n) => n.dev === "r1" && n.iface === "e12" && n.version === 2)).toBe(false);
    // r2's area-1 stub is inter-area for r1
    expect(route(res2.routes.get("r1")!, "10.0.0.0/31")).toBeUndefined();
    expect(route(res2.routes.get("r3")!, "10.0.0.0/31")).toMatchObject({ ospf: { area: 1, type: "inter" } });
  });
});
