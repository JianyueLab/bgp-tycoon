import { describe, expect, test } from "bun:test";
import { formatIp, formatPrefix } from "./ip.ts";
import { computeL2 } from "./l2.ts";
import { computeOspf } from "./ospf.ts";
import type { Route } from "./route.ts";
import { ip, Lab, pfx } from "./scenarios/lab.ts";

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

describe("host stub networks", () => {
  test("a /32 or loopback stub has metric 0 whatever the cost; a subnet stub has the interface cost (topology.c)", () => {
    const lab = ring();
    lab.cfg("r3").ospf[0]!.areas[0]!.ifaces.find((i) => i.name === "lo")!.cost = 10;
    lab.iface("r3:e34", "10.9.9.9/32");
    const res = ospf(lab);
    const links = res.lsdb.find((d) => d.dev === "r3" && d.version === 2)!.routers.find((r) => r.id === lab.cfg("r3").routerId)!.links;
    const stubs = links.flatMap((l) => (l.kind === "stubnet" ? [`${formatPrefix(l.prefix)} ${l.metric}`] : []));
    expect(stubs).toContain("10.255.0.3/32 0");
    expect(stubs).toContain("10.9.9.9/32 0");
    expect(stubs).toContain("10.0.2.0/31 10");
    expect(route(res.routes.get("r1")!, "10.255.0.3/32")!.metric).toBe(20);
  });
});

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
    // r2's area-1 stub is inter-area for r3, but r1 has the same prefix inside area 0: intra-area wins whatever the cost.
    expect(route(res2.routes.get("r1")!, "10.0.0.0/31")).toBeUndefined();
    expect(route(res2.routes.get("r3")!, "10.0.0.0/31")).toMatchObject({ metric: 30, nexthop: { iface: "e34" }, ospf: { area: 0, type: "intra" } });
  });
});

describe("OSPF areas (spec 1.4)", () => {
  /**
   * r1 (area 1) – r2 (ABR, areas 1 and 0) – r3 (area 0) – r4 (ABR, areas 0 and 2) – r5 (areas 2 and 3, no backbone) – r6
   * (area 3). Every link costs 10; each loopback is a passive stub in its router's first area.
   */
  function areas(): Lab {
    const lab = new Lab();
    for (let n = 1; n <= 6; n++) {
      lab.device(`r${n}`);
      lab.iface(`r${n}:lo`, `10.255.0.${n}/32`);
    }
    const link = (a: string, b: string, net: string, area: number) => {
      lab.p2p(a, b, net);
      lab.ospf(a, 2, 10, { area });
      lab.ospf(b, 2, 10, { area });
    };
    link("r1:e12", "r2:e21", "10.0.12.0/31", 1);
    link("r2:e23", "r3:e32", "10.0.23.0/31", 0);
    link("r3:e34", "r4:e43", "10.0.34.0/31", 0);
    link("r4:e45", "r5:e54", "10.0.45.0/31", 2);
    link("r5:e56", "r6:e65", "10.0.56.0/31", 3);
    for (const [r, area] of [
      ["r1", 1],
      ["r2", 0],
      ["r3", 0],
      ["r4", 0],
      ["r5", 2],
      ["r6", 3],
    ] as const)
      lab.ospf(`${r}:lo`, 2, 0, { area, passive: true });
    return lab;
  }

  test("an ABR summarises the backbone into its area: inter-area routes via the ABR", () => {
    const r1 = ospf(areas()).routes.get("r1")!;
    expect(route(r1, "10.255.0.3/32")).toMatchObject({ metric: 20, nexthop: { iface: "e12" }, ospf: { area: 1, type: "inter", router: 0x0a000002 } });
    expect(route(r1, "10.0.12.0/31")).toBeUndefined();
  });

  test("routes of another area cross the backbone through two ABRs", () => {
    const res = ospf(areas());
    expect(route(res.routes.get("r1")!, "10.255.0.5/32")).toMatchObject({ metric: 40, ospf: { type: "inter" } });
    expect(route(res.routes.get("r5")!, "10.255.0.1/32")).toMatchObject({ metric: 40, nexthop: { iface: "e54" }, ospf: { area: 2, type: "inter", router: 0x0a000004 } });
  });

  test("only ABRs with a backbone interface summarise: an area behind a non-backbone router gets no inter-area routes", () => {
    const r6 = ospf(areas()).routes.get("r6")!;
    expect(r6.map((r) => formatPrefix(r.prefix))).toEqual([]);
    expect(route(ospf(areas()).routes.get("r4")!, "10.255.0.6/32")).toBeUndefined();
  });

  test("intra-area routes are intra; the backbone's own prefixes reach r3 as intra", () => {
    const r3 = ospf(areas()).routes.get("r3")!;
    expect(route(r3, "10.255.0.2/32")).toMatchObject({ metric: 10, ospf: { area: 0, type: "intra" } });
    expect(route(r3, "10.255.0.1/32")).toMatchObject({ metric: 20, ospf: { area: 0, type: "inter", router: 0x0a000002 } });
  });
});

describe("OSPF on a broadcast segment (spec 1.4)", () => {
  /** r1…r4 on one switch (10.0.0.n/24), loopbacks passive; `prio` sets interface priorities. */
  function segment(prio: Record<string, number> = {}): Lab {
    const lab = new Lab();
    lab.device("sw", 0);
    lab.topology.devices[0]!.bridge = true;
    for (let n = 1; n <= 4; n++) {
      lab.device(`r${n}`);
      lab.link(`sw:p${n}`, `r${n}:eth1`);
      lab.iface(`r${n}:eth1`, `10.0.0.${n}/24`);
      lab.iface(`r${n}:lo`, `10.255.0.${n}/32`);
      lab.ospf(`r${n}:eth1`, 2, 10);
      lab.ospf(`r${n}:lo`, 2, 0, { passive: true });
      const p = prio[`r${n}`];
      if (p !== undefined) lab.cfg(`r${n}`).ospf[0]!.areas[0]!.ifaces[0]!.priority = p;
    }
    delete lab.configs.sw;
    return lab;
  }
  const seen = (lab: Lab, dev: string) =>
    ospf(lab)
      .neighbors.filter((n) => n.dev === dev)
      .map((n) => `${n.neighbor} ${n.priority} ${n.state}/${n.role}`);

  test("equal priorities: the highest router ids are DR and BDR; DROthers stay 2-Way with each other", () => {
    expect(seen(segment(), "r1")).toEqual(["r2 1 2-Way/Other", "r3 1 Full/BDR", "r4 1 Full/DR"]);
    expect(seen(segment(), "r4")).toEqual(["r1 1 Full/Other", "r2 1 Full/Other", "r3 1 Full/BDR"]);
  });

  test("priority decides first; priority 0 is never elected", () => {
    expect(seen(segment({ r1: 100, r4: 0 }), "r2")).toEqual(["r1 100 Full/DR", "r3 1 Full/BDR", "r4 0 2-Way/Other"]);
  });

  test("routes cross the segment straight to the router behind it", () => {
    expect(route(ospf(segment()).routes.get("r1")!, "10.255.0.2/32")).toMatchObject({ metric: 10, nexthop: { iface: "eth1", via: ip("10.0.0.2") } });
  });

  test("point-to-point links stay PtP neighbours with priority 1", () => {
    expect(ospf(ring()).neighbors.filter((n) => n.dev === "r1" && n.version === 2).map((n) => `${n.priority} ${n.role}`)).toEqual(["1 PtP", "1 PtP"]);
  });

  test("interface states and the link-state database of a segment", () => {
    const res = ospf(segment());
    const at = (dev: string, iface: string) => res.ifaces.find((i) => i.dev === dev && i.iface === iface && i.version === 2);
    expect(["r4", "r3", "r1"].map((d) => at(d, "eth1")?.state)).toEqual(["DR", "Backup", "DROther"]);
    // BIRD 2.15: a loopback has no multicast, so nbma; a stub sends no hellos and has no wait timer, so it stays Waiting.
    expect(at("r1", "lo")).toMatchObject({ type: "nbma", stub: true, state: "Waiting", dr: null, bdr: null });
    expect(at("r1", "eth1")).toMatchObject({ type: "broadcast", stub: false, dr: { id: 0x0a000005, addr: ip("10.0.0.4"), dev: "r4", iface: "eth1" }, bdr: { id: 0x0a000004, addr: ip("10.0.0.3"), dev: "r3", iface: "eth1" } });
    const db = res.lsdb.find((d) => d.dev === "r1" && d.version === 2)!;
    // The DR lists itself first, then the routers adjacent to it (topology.c prepare_net2_lsa_body).
    expect(db.networks).toEqual([{ prefix: pfx("10.0.0.0/24"), dr: 0x0a000005, drIface: 2, distance: 10, routers: [0x0a000005, 0x0a000002, 0x0a000003, 0x0a000004], addresses: [] }]);
    expect(db.routers.find((r) => r.id === 0x0a000002)).toEqual({
      id: 0x0a000002,
      distance: 0,
      links: [
        { kind: "network", prefix: pfx("10.0.0.0/24"), dr: 0x0a000005, drIface: 2, metric: 10 },
        { kind: "stubnet", prefix: pfx("10.255.0.1/32"), metric: 0 },
      ],
    });
  });

  test("no router may be DR: every interface is DROther and there is no network", () => {
    const res = ospf(segment({ r1: 0, r2: 0, r3: 0, r4: 0 }));
    expect(res.ifaces.filter((i) => i.iface === "eth1").map((i) => i.state)).toEqual(["DROther", "DROther", "DROther", "DROther"]);
    expect(res.lsdb.find((d) => d.dev === "r1" && d.version === 2)!.networks).toEqual([]);
  });

  test("a router not adjacent to the DR advertises its segment as a stub network", () => {
    const lab = segment();
    lab.cfg("r1").interfaces.find((i) => i.name === "eth1")!.mtu = 9000;
    const res = ospf(lab);
    expect(res.lsdb.find((d) => d.dev === "r2" && d.version === 2)!.networks.map((n) => n.routers)).toEqual([[0x0a000005, 0x0a000003, 0x0a000004]]);
    expect(res.lsdb.find((d) => d.dev === "r1" && d.version === 2)).toMatchObject({
      networks: [],
      routers: [{ id: 0x0a000002, links: [{ kind: "stubnet", prefix: pfx("10.0.0.0/24"), metric: 10 }, { kind: "stubnet", prefix: pfx("10.255.0.1/32"), metric: 0 }] }],
    });
  });

  test("a router alone on a switch is DR of no network: its subnet is a stub", () => {
    const lab = new Lab();
    lab.device("sw", 0);
    lab.topology.devices[0]!.bridge = true;
    lab.device("r1");
    lab.link("sw:p1", "r1:eth1");
    lab.iface("r1:eth1", "10.0.0.1/24");
    lab.ospf("r1:eth1", 2, 10);
    delete lab.configs.sw;
    const res = ospf(lab);
    expect(res.ifaces.find((i) => i.dev === "r1")?.state).toBe("DR");
    expect(res.lsdb.find((d) => d.dev === "r1")).toMatchObject({ networks: [], routers: [{ links: [{ kind: "stubnet", prefix: pfx("10.0.0.0/24"), metric: 10 }] }] });
  });

  test("v2 networks sort by the DR's address", () => {
    const lab = new Lab();
    for (const sw of ["sw1", "sw2"]) {
      lab.device(sw, 0);
      lab.topology.devices.at(-1)!.bridge = true;
      delete lab.configs[sw];
    }
    for (const n of [1, 2]) {
      lab.device(`r${n}`);
      lab.link(`sw1:p${n}`, `r${n}:eth1`);
      lab.link(`sw2:p${n}`, `r${n}:eth2`);
      lab.iface(`r${n}:eth1`, `10.1.0.${n}/24`);
      lab.iface(`r${n}:eth2`, `10.0.0.${n}/24`);
      lab.ospf(`r${n}:eth1`, 2);
      lab.ospf(`r${n}:eth2`, 2);
    }
    expect(ospf(lab).lsdb.find((d) => d.dev === "r1")!.networks.map((n) => formatPrefix(n.prefix!))).toEqual(["10.0.0.0/24", "10.1.0.0/24"]);
  });

  test("OSPFv3 names a network by its DR and the DR's interface, and lists the link's prefixes", () => {
    const lab = segment();
    for (let n = 1; n <= 4; n++) {
      lab.iface(`r${n}:eth1`, `fd00::${n}/64`);
      lab.ospf(`r${n}:eth1`, 3, 10);
    }
    const db = ospf(lab).lsdb.find((d) => d.dev === "r1" && d.version === 3)!;
    expect(db.networks).toEqual([{ prefix: null, dr: 0x0a000005, drIface: 2, distance: 10, routers: [0x0a000005, 0x0a000002, 0x0a000003, 0x0a000004], addresses: [pfx("fd00::/64")] }]);
    expect(db.routers.find((r) => r.id === 0x0a000002)!.links).toEqual([{ kind: "network", prefix: null, dr: 0x0a000005, drIface: 2, metric: 10 }]);
  });
});
