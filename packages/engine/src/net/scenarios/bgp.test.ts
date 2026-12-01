import { describe, expect, test } from "bun:test";
import { formatIp, formatPrefix, type World } from "@bgp-tycoon/core";
import { computeNetwork } from "../compute.ts";
import { compileAll, miniWorld } from "../testkit.ts";
import type { NetState, TableEntry } from "../types.ts";

const P = "192.0.2.0/24";

// ---- config builders ----
const rid = (id: string) => `router id ${id};\n`;
const origin = (...prefixes: string[]) => `protocol static origin { ${prefixes[0]!.includes(":") ? "ipv6" : "ipv4"}; ${prefixes.map((p) => `route ${p} blackhole;`).join(" ")} }\n`;
/** `protocol bgp`; `ch` is the ipv4 channel body. */
const bgp = (name: string, local: number, nbr: string, as: number, ch = "import all; export all;", extra = "") =>
  `protocol bgp ${name} { local as ${local}; neighbor ${nbr} as ${as}; ${extra} ipv4 { ${ch} }; }\n`;
/** iBGP between loopbacks. */
const ibgp = (name: string, as: number, me: string, peer: string, ch = "import all; export all; next hop self;", extra = "") =>
  bgp(name, as, peer, as, ch, `source address ${me}; multihop; ${extra}`);
const ospf = (...ifaces: [string, number][]) =>
  `protocol ospf v2 o4 { ipv4 { import all; }; area 0 { interface "lo" { stub yes; }; ${ifaces.map(([i, c]) => `interface "${i}" { type ptp; cost ${c}; };`).join(" ")} }; }\n`;

function run(w: World, confs: Record<string, string>): NetState {
  return computeNetwork(w, compileAll(w, confs));
}
function table(net: NetState, router: number, prefix = P): TableEntry[] {
  return net.routers[router]!.tables[prefix.includes(":") ? 6 : 4].get(prefix) ?? [];
}
function best(net: NetState, router: number, prefix = P): TableEntry | null {
  return table(net, router, prefix).find((e) => e.best) ?? null;
}
const sess = (net: NetState, router: number, proto: string) => net.sessions.find((s) => s.router === router && s.proto === proto)!;

/** r1 (AS65001) and r4 (AS65004) both connected to r3 (AS65003). */
const tri = () =>
  miniWorld({
    routers: [
      { name: "r1", asn: 65001, lo4: "10.0.0.1" },
      { name: "r3", asn: 65003, lo4: "10.0.0.3" },
      { name: "r4", asn: 65004, lo4: "10.0.0.4" },
    ],
    links: [
      { a: "r1:eth0", b: "r3:eth0", v4: "10.1.0.0/31" },
      { a: "r4:eth0", b: "r3:eth1", v4: "10.1.0.2/31" },
    ],
  });
/** Both r1 and r4 originate P to r3; `r1x`/`r4x` are their export channel bodies, `r3in4` r3's import from r4. */
function triConfs(o: { r1x?: string; r4x?: string; r3in4?: string; r1id?: string } = {}) {
  return {
    r1: rid(o.r1id ?? "10.0.0.1") + origin(P) + bgp("up", 65001, "10.1.0.1", 65003, `import none; export ${o.r1x ?? "all"};`),
    r4: rid("10.0.0.4") + origin(P) + bgp("up", 65004, "10.1.0.3", 65003, `import none; export ${o.r4x ?? "all"};`),
    r3: rid("10.0.0.3") + bgp("a", 65003, "10.1.0.0", 65001, "import all; export none;") + bgp("b", 65003, "10.1.0.2", 65004, `import ${o.r3in4 ?? "all"}; export none;`),
  };
}
const fromAt = (net: NetState, router: number) => best(net, router)?.from;

/** r1 (AS65001) linked to r2 and r3 (AS65002), which are linked to each other. */
const triangle = () =>
  miniWorld({
    routers: [
      { name: "r1", asn: 65001, lo4: "10.0.0.1" },
      { name: "r2", asn: 65002, lo4: "10.0.0.2" },
      { name: "r3", asn: 65002, lo4: "10.0.0.3" },
    ],
    links: [
      { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31" },
      { a: "r1:eth1", b: "r3:eth0", v4: "10.1.0.2/31" },
      { a: "r2:eth1", b: "r3:eth1", v4: "10.1.0.4/31" },
    ],
  });

/** Chain r0 (AS65001) – r1 – r2 – r3 (AS65002), OSPF on the AS65002 links. */
const chain = () =>
  miniWorld({
    routers: [
      { name: "r0", asn: 65001, lo4: "10.0.0.10" },
      { name: "r1", asn: 65002, lo4: "10.0.0.1" },
      { name: "r2", asn: 65002, lo4: "10.0.0.2" },
      { name: "r3", asn: 65002, lo4: "10.0.0.3" },
    ],
    links: [
      { a: "r0:eth0", b: "r1:eth0", v4: "10.1.0.0/31" },
      { a: "r1:eth1", b: "r2:eth0", v4: "10.1.0.2/31" },
      { a: "r2:eth1", b: "r3:eth0", v4: "10.1.0.4/31" },
    ],
  });

describe("best path, one step each", () => {
  test("an unresolvable next hop loses even with a higher local-pref", () => {
    const w = triangle();
    const net = run(w, {
      r1: origin(P) + bgp("a", 65001, "10.1.0.1", 65002) + bgp("b", 65001, "10.1.0.3", 65002),
      r2: ospf(["eth1", 10]) + bgp("e", 65002, "10.1.0.0", 65001, "import filter { bgp_local_pref = 200; accept; }; export none;")
        + ibgp("i", 65002, "10.0.0.2", "10.0.0.3", "import all; export all;"),
      r3: ospf(["eth1", 10]) + bgp("e", 65002, "10.1.0.2", 65001, "import all; export none;") + ibgp("i", 65002, "10.0.0.3", "10.0.0.2", "import all; export all;"),
    });
    const t = table(net, 2);
    const viaIbgp = t.find((e) => e.from === "10.0.0.2")!;
    expect(viaIbgp.route.bgp?.localPref).toBe(200);
    expect(formatIp(viaIbgp.route.bgp!.nextHop)).toBe("10.1.0.0");
    expect([viaIbgp.route.iface, viaIbgp.best]).toEqual([null, false]);
    expect(fromAt(net, 2)).toBe("10.1.0.2");
    expect(net.routers[2]!.fib[4].lookup({ af: 4, v: 0xc0000201 })?.value.proto).toBe("e");
  });

  test("highest local-pref", () => {
    const w = tri();
    expect(fromAt(run(w, triConfs()), 1)).toBe("10.1.0.0");
    expect(fromAt(run(w, triConfs({ r3in4: "filter { bgp_local_pref = 150; accept; }" })), 1)).toBe("10.1.0.2");
  });

  test("shortest AS path", () => {
    const net = run(tri(), triConfs({ r1x: "filter { bgp_path.prepend(65001); bgp_path.prepend(65001); accept; }" }));
    expect(table(net, 1).find((e) => e.from === "10.1.0.0")?.route.bgp?.path).toEqual([65001, 65001, 65001]);
    expect(fromAt(net, 1)).toBe("10.1.0.2");
  });

  test("lowest origin; a non-BGP route is exported with origin IGP", () => {
    const net = run(tri(), triConfs({ r1x: "filter { bgp_origin = ORIGIN_INCOMPLETE; accept; }" }));
    expect(table(net, 1).map((e) => [e.from, e.route.bgp?.origin])).toEqual([["10.1.0.2", 0], ["10.1.0.0", 2]]);
    expect(fromAt(net, 1)).toBe("10.1.0.2");
  });

  test("MED is compared only between routes from the same neighbour AS", () => {
    const same = miniWorld({
      routers: [
        { name: "r1", asn: 65001, lo4: "10.0.0.1" },
        { name: "r2", asn: 65001, lo4: "10.0.0.2" },
        { name: "r3", asn: 65003, lo4: "10.0.0.3" },
      ],
      links: [
        { a: "r1:eth0", b: "r3:eth0", v4: "10.1.0.0/31" },
        { a: "r2:eth0", b: "r3:eth1", v4: "10.1.0.2/31" },
      ],
    });
    const net = run(same, {
      r1: origin(P) + bgp("up", 65001, "10.1.0.1", 65003, "import none; export filter { bgp_med = 50; accept; };"),
      r2: origin(P) + bgp("up", 65001, "10.1.0.3", 65003, "import none; export filter { bgp_med = 10; accept; };"),
      r3: bgp("a", 65003, "10.1.0.0", 65001, "import all; export none;") + bgp("b", 65003, "10.1.0.2", 65001, "import all; export none;"),
    });
    expect(fromAt(net, 2)).toBe("10.1.0.2");
    expect(best(net, 2)?.route.bgp?.med).toBe(10);
    // Different neighbour AS: MED is ignored and the lower router id wins.
    const diff = run(tri(), triConfs({ r1x: "filter { bgp_med = 50; accept; }", r4x: "filter { bgp_med = 10; accept; }" }));
    expect(fromAt(diff, 1)).toBe("10.1.0.0");
  });

  test("eBGP over iBGP", () => {
    const w = triangle();
    const net = run(w, {
      r1: rid("10.0.0.99") + origin(P) + bgp("a", 65001, "10.1.0.1", 65002) + bgp("b", 65001, "10.1.0.3", 65002),
      r2: ospf(["eth1", 10]) + bgp("e", 65002, "10.1.0.0", 65001, "import all; export none;") + ibgp("i", 65002, "10.0.0.2", "10.0.0.3"),
      r3: ospf(["eth1", 10]) + bgp("e", 65002, "10.1.0.2", 65001, "import all; export none;") + ibgp("i", 65002, "10.0.0.3", "10.0.0.2"),
    });
    expect(table(net, 1).map((e) => e.from)).toEqual(["10.1.0.0", "10.0.0.3"]);
    expect(best(net, 1)?.route.bgp?.ibgp).toBe(false);
  });

  test("lowest IGP metric: hot potato, the closer exit wins at each router", () => {
    const w = miniWorld({
      routers: [
        { name: "r1", asn: 65001, lo4: "10.0.0.1" },
        { name: "a", asn: 65002, lo4: "10.0.0.11" },
        { name: "b", asn: 65002, lo4: "10.0.0.12" },
        { name: "c", asn: 65002, lo4: "10.0.0.13" },
        { name: "d", asn: 65002, lo4: "10.0.0.14" },
        { name: "r5", asn: 65001, lo4: "10.0.0.5" },
      ],
      links: [
        { a: "r1:eth0", b: "a:eth0", v4: "10.1.0.0/31" },
        { a: "a:eth1", b: "b:eth0", v4: "10.1.0.2/31" },
        { a: "b:eth1", b: "c:eth0", v4: "10.1.0.4/31" },
        { a: "c:eth1", b: "d:eth0", v4: "10.1.0.6/31" },
        { a: "d:eth1", b: "r5:eth0", v4: "10.1.0.8/31" },
      ],
    });
    const mesh = (me: string, all: string[]) => all.filter((x) => x !== me).map((x, k) => ibgp(`i${k}`, 65002, me, x)).join("");
    const lo = ["10.0.0.11", "10.0.0.12", "10.0.0.13", "10.0.0.14"];
    const net = run(w, {
      r1: origin(P) + bgp("down", 65001, "10.1.0.1", 65002, "import none; export all;"),
      r5: origin(P) + bgp("down", 65001, "10.1.0.8", 65002, "import none; export all;"),
      a: ospf(["eth1", 5]) + mesh(lo[0]!, lo) + bgp("up", 65002, "10.1.0.0", 65001, "import all; export none;"),
      b: ospf(["eth0", 5], ["eth1", 20]) + mesh(lo[1]!, lo),
      c: ospf(["eth0", 20], ["eth1", 5]) + mesh(lo[2]!, lo),
      d: ospf(["eth0", 5]) + mesh(lo[3]!, lo) + bgp("up", 65002, "10.1.0.9", 65001, "import all; export none;"),
    });
    expect([fromAt(net, 2), best(net, 2)?.route.igpMetric]).toEqual(["10.0.0.11", 15]);
    expect([fromAt(net, 3), best(net, 3)?.route.igpMetric]).toEqual(["10.0.0.14", 15]);
    expect(fromAt(net, 1)).toBe("10.1.0.0");
  });

  test("lowest router id", () => {
    expect(fromAt(run(tri(), triConfs()), 1)).toBe("10.1.0.0");
    expect(fromAt(run(tri(), triConfs({ r1id: "10.0.0.99" })), 1)).toBe("10.1.0.2");
  });

  test("lowest neighbour address", () => {
    const w = miniWorld({
      routers: [{ name: "r1", asn: 65001, lo4: "10.0.0.1" }, { name: "r3", asn: 65003, lo4: "10.0.0.3" }],
      links: [
        { a: "r1:eth0", b: "r3:eth0", v4: "10.1.0.0/31" },
        { a: "r1:eth1", b: "r3:eth1", v4: "10.1.0.2/31" },
      ],
    });
    const net = run(w, {
      r1: origin(P) + bgp("x", 65001, "10.1.0.1", 65003, "import none; export all;") + bgp("y", 65001, "10.1.0.3", 65003, "import none; export all;"),
      r3: bgp("hi", 65003, "10.1.0.2", 65001, "import all; export none;") + bgp("lo", 65003, "10.1.0.0", 65001, "import all; export none;"),
    });
    expect(table(net, 1).map((e) => e.from)).toEqual(["10.1.0.0", "10.1.0.2"]);
  });
});

describe("iBGP", () => {
  const confs = (rr: boolean) => ({
    r0: origin(P) + bgp("cust", 65001, "10.1.0.1", 65002, "import none; export all;"),
    r1: rid("10.0.0.1") + ospf(["eth1", 10]) + bgp("up", 65002, "10.1.0.0", 65001, "import all; export none;") + ibgp("r2", 65002, "10.0.0.1", "10.0.0.2"),
    r2: rid("10.0.0.2") + ospf(["eth0", 10], ["eth1", 10]) + ibgp("r1", 65002, "10.0.0.2", "10.0.0.1", undefined, rr ? "rr client;" : "")
      + ibgp("r3", 65002, "10.0.0.2", "10.0.0.3", undefined, rr ? "rr client;" : ""),
    r3: rid("10.0.0.3") + ospf(["eth0", 10]) + ibgp("r2", 65002, "10.0.0.3", "10.0.0.2"),
  });

  test("iBGP-learned routes are not sent to iBGP peers without a route reflector", () => {
    const net = run(chain(), confs(false));
    expect(best(net, 2)?.from).toBe("10.0.0.1");
    expect(table(net, 3)).toEqual([]);
  });

  test("a route reflector passes them on with originator id and cluster list", () => {
    const net = run(chain(), confs(true));
    const b = best(net, 3)!;
    expect(b.from).toBe("10.0.0.2");
    expect(b.route.bgp?.originatorId).toBe(0x0a000001);
    expect(b.route.bgp?.clusterList).toEqual([0x0a000002]);
    expect(formatIp(b.route.nextHop!)).toBe("10.1.0.4");
  });

  test("without next hop self on the border the route is unreachable inside; with it, it resolves", () => {
    const base = confs(false);
    const noNhs = { ...base, r1: base.r1.replace("next hop self;", "") };
    let net = run(chain(), noNhs);
    const e = table(net, 2)[0]!;
    expect([formatIp(e.route.bgp!.nextHop), e.route.iface, e.best]).toEqual(["10.1.0.0", null, false]);
    expect(net.routers[2]!.fib[4].lookup({ af: 4, v: 0xc0000201 })).toBeUndefined();
    net = run(chain(), base);
    expect(best(net, 2)?.route.iface).toBe("eth0");
    expect(net.routers[2]!.fib[4].lookup({ af: 4, v: 0xc0000201 })?.value.source).toBe("bgp");
  });
});

describe("export filter mistakes", () => {
  const w = () =>
    miniWorld({
      routers: [
        { name: "r1", asn: 65001, lo4: "10.0.0.1" },
        { name: "r2", asn: 65002, lo4: "10.0.0.2" },
        { name: "r3", asn: 65003, lo4: "10.0.0.3" },
      ],
      links: [
        { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31" },
        { a: "r3:eth0", b: "r2:eth1", v4: "10.1.0.2/31" },
      ],
    });
  const Q = "198.51.100.0/24";

  test("a border without an export filter sends nothing (RFC 8212 default)", () => {
    const net = run(w(), {
      r2: origin(Q) + bgp("up", 65002, "10.1.0.2", 65003, "import all;"),
      r3: bgp("cust", 65003, "10.1.0.3", 65002, "import all; export none;"),
    });
    expect(sess(net, 1, "up").state).toBe("Established");
    expect(sess(net, 1, "up").routesExported[4]).toBe(0);
    expect(table(net, 2, Q)).toEqual([]);
  });

  test("export all to a provider leaks the peer's routes", () => {
    const net = run(w(), {
      r1: origin(P) + bgp("peer", 65001, "10.1.0.1", 65002, "import all; export all;"),
      r2: bgp("peer", 65002, "10.1.0.0", 65001, "import all; export none;") + bgp("up", 65002, "10.1.0.2", 65003, "import all; export all;"),
      r3: bgp("cust", 65003, "10.1.0.3", 65002, "import all; export none;"),
    });
    expect(best(net, 2)?.route.bgp?.path).toEqual([65002, 65001]);
  });
});

describe("loop prevention", () => {
  test("eBGP: a path with the local AS is rejected", () => {
    const w = miniWorld({
      routers: [
        { name: "r1", asn: 65001, lo4: "10.0.0.1" },
        { name: "r2", asn: 65002, lo4: "10.0.0.2" },
        { name: "r3", asn: 65001, lo4: "10.0.0.3" },
      ],
      links: [
        { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31" },
        { a: "r2:eth1", b: "r3:eth0", v4: "10.1.0.2/31" },
      ],
    });
    const net = run(w, {
      r1: origin(P) + bgp("x", 65001, "10.1.0.1", 65002),
      r2: bgp("x", 65002, "10.1.0.0", 65001) + bgp("y", 65002, "10.1.0.3", 65001),
      r3: bgp("x", 65001, "10.1.0.2", 65002),
    });
    expect(sess(net, 1, "y").routesExported[4]).toBe(1);
    expect(table(net, 2)).toEqual([]);
  });

  test("RR: a route whose originator id is the local router id is rejected", () => {
    const w = miniWorld({
      routers: [1, 2, 3].map((n) => ({ name: `r${n}`, asn: 65002, lo4: `10.0.0.${n}` })),
      links: [
        { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31" },
        { a: "r1:eth1", b: "r3:eth0", v4: "10.1.0.2/31" },
        { a: "r2:eth1", b: "r3:eth1", v4: "10.1.0.4/31" },
      ],
    });
    const net = run(w, rrOriginator());
    expect(best(net, 2)?.from).toBe("10.0.0.2");
    expect(best(net, 2)?.route.bgp?.originatorId).toBe(0x0a000001);
    expect(table(net, 0).map((e) => e.route.source)).toEqual(["static"]);
  });

  test("RR: a route carrying the client session's cluster id is not reflected", () => {
    const w = miniWorld({
      routers: [1, 2, 3, 4].map((n) => ({ name: `r${n}`, asn: 65002, lo4: `10.0.0.${n}` })),
      links: [
        { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31" },
        { a: "r2:eth1", b: "r3:eth0", v4: "10.1.0.2/31" },
        { a: "r3:eth1", b: "r4:eth0", v4: "10.1.0.4/31" },
      ],
    });
    const confs = (cid3: string) => ({
      r1: origin(P) + ospf(["eth0", 10]) + ibgp("rr", 65002, "10.0.0.1", "10.0.0.2"),
      r2: ospf(["eth0", 10], ["eth1", 10]) + ibgp("c", 65002, "10.0.0.2", "10.0.0.1", undefined, "rr client; rr cluster id 10.255.0.1;") + ibgp("rr", 65002, "10.0.0.2", "10.0.0.3"),
      r3: ospf(["eth0", 10], ["eth1", 10]) + ibgp("rr", 65002, "10.0.0.3", "10.0.0.2") + ibgp("c", 65002, "10.0.0.3", "10.0.0.4", undefined, `rr client; rr cluster id ${cid3};`),
      r4: ospf(["eth0", 10]) + ibgp("rr", 65002, "10.0.0.4", "10.0.0.3"),
    });
    const same = run(w, confs("10.255.0.1"));
    expect(best(same, 2)?.route.bgp?.clusterList).toEqual([0x0aff0001]);
    expect(table(same, 3)).toEqual([]);
    const other = run(w, confs("10.255.0.2"));
    expect(best(other, 3)?.route.bgp?.clusterList).toEqual([0x0aff0002, 0x0aff0001]);
  });
});

/** r1 client of RRs r2 and r3; r3 prefers what r2 reflects and reflects it back towards r1. */
function rrOriginator(): Record<string, string> {
  const rr = "rr client;";
  return {
    r1: rid("10.0.0.1") + origin(P) + ospf(["eth0", 10], ["eth1", 10]) + ibgp("a", 65002, "10.0.0.1", "10.0.0.2") + ibgp("b", 65002, "10.0.0.1", "10.0.0.3"),
    r2: rid("10.0.0.2") + ospf(["eth0", 10], ["eth1", 10]) + ibgp("c", 65002, "10.0.0.2", "10.0.0.1", undefined, rr) + ibgp("rr", 65002, "10.0.0.2", "10.0.0.3"),
    r3: rid("10.0.0.3") + ospf(["eth0", 10], ["eth1", 10]) + ibgp("c", 65002, "10.0.0.3", "10.0.0.1", undefined, rr)
      + ibgp("rr", 65002, "10.0.0.3", "10.0.0.2", "import filter { bgp_local_pref = 200; accept; }; export all; next hop self;"),
  };
}

describe("policy", () => {
  /** r2 (AS65002) with peer r1 (AS65001), customer r3 (AS65003), provider r4 (AS65004); generated AI filter style. */
  test("communities set on import and matched on export (Gao-Rexford)", () => {
    const w = miniWorld({
      routers: [1, 2, 3, 4].map((n) => ({ name: `r${n}`, asn: 65000 + n, lo4: `10.0.0.${n}` })),
      links: [
        { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31" },
        { a: "r2:eth1", b: "r3:eth0", v4: "10.1.0.2/31" },
        { a: "r4:eth0", b: "r2:eth2", v4: "10.1.0.4/31" },
      ],
    });
    const prefix = (n: number) => `10.${n}.0.0/16`;
    const imp = (tag: number, lp: number) => `filter { bgp_community.delete([(65002, *)]); bgp_community.add((65002, ${tag})); bgp_local_pref = ${lp}; accept; }`;
    const toCustomer = "filter { if net ~ OWN4 then accept; bgp_community.delete([(65002, *)]); accept; }";
    const toPeer = "filter { if net ~ OWN4 then accept; if (65002, 1) ~ bgp_community then { bgp_community.delete([(65002, *)]); accept; } reject; }";
    const edge = (n: number, nbr: string) => origin(prefix(n)) + bgp("up", 65000 + n, nbr, 65002, "import all; export all;");
    const net = run(w, {
      r1: edge(1, "10.1.0.1"),
      r3: edge(3, "10.1.0.2"),
      r4: edge(4, "10.1.0.5"),
      r2: `define OWN4 = [ ${prefix(2)} ];\n` + origin(prefix(2))
        + bgp("peer", 65002, "10.1.0.0", 65001, `import ${imp(2, 100)}; export ${toPeer};`)
        + bgp("cust", 65002, "10.1.0.3", 65003, `import ${imp(1, 200)}; export ${toCustomer};`)
        + bgp("prov", 65002, "10.1.0.4", 65004, `import ${imp(3, 50)}; export ${toPeer};`),
    });
    const has = (router: number) => [1, 2, 3, 4].filter((n) => table(net, router, prefix(n)).length > 0);
    expect(has(0)).toEqual([1, 2, 3]);
    expect(has(2)).toEqual([1, 2, 3, 4]);
    expect(has(3)).toEqual([2, 3, 4]);
    expect(best(net, 1, prefix(3))?.route.bgp?.communities).toEqual([[65002, 1]]);
    expect(best(net, 0, prefix(3))?.route.bgp?.communities).toEqual([]);
  });

  test("a non-BGP route gets default BGP attributes the export filter can set", () => {
    const w = tri();
    const net = run(w, {
      r1: origin(P) + bgp("up", 65001, "10.1.0.1", 65003, "import none; export filter { bgp_community.add((65001, 7)); bgp_med = 5; accept; };"),
      r3: bgp("a", 65003, "10.1.0.0", 65001, "import all; export none;"),
    });
    const b = best(net, 1)!.route.bgp!;
    expect([b.path, b.communities, b.med, b.origin, formatIp(b.nextHop), b.localPref]).toEqual([[65001], [[65001, 7]], 5, 0, "10.1.0.0", 100]);
  });

  test("import limit exceeded → Idle, Route limit exceeded; the session's routes are gone", () => {
    const w = tri();
    const net = run(w, {
      r1: origin(P, "198.51.100.0/24", "203.0.113.0/24") + bgp("up", 65001, "10.1.0.1", 65003, "import none; export all;"),
      r3: bgp("a", 65003, "10.1.0.0", 65001, "import all; export none; import limit 2;"),
    });
    expect(sess(net, 1, "a")).toMatchObject({ state: "Idle", info: "Automatic shutdown: Route limit exceeded", routesImported: { 4: 0, 6: 0 } });
    expect(sess(net, 0, "up")).toMatchObject({ state: "Active", info: "Received: Maximum number of prefixes reached" });
    expect(table(net, 1)).toEqual([]);
    expect(net.routers[1]!.logs).toContain("a: Route limit exceeded, shutting down");
    const ok = run(w, {
      r1: origin(P, "198.51.100.0/24") + bgp("up", 65001, "10.1.0.1", 65003, "import none; export all;"),
      r3: bgp("a", 65003, "10.1.0.0", 65001, "import all; export none; import limit 2;"),
    });
    expect(sess(ok, 1, "a")).toMatchObject({ state: "Established", routesImported: { 4: 2, 6: 0 } });
  });

  test("import limit: reruns until no session exceeds its limit; only the last run's logs remain", () => {
    // r4 prefers what r3 sends it, so it only sends r1's routes to r3 once r3's session to r1 is shut down.
    const w = miniWorld({
      routers: [
        { name: "r1", asn: 65001, lo4: "10.0.0.1" },
        { name: "r3", asn: 65003, lo4: "10.0.0.3" },
        { name: "r4", asn: 65004, lo4: "10.0.0.4" },
      ],
      links: [
        { a: "r1:eth0", b: "r3:eth0", v4: "10.1.0.0/31" },
        { a: "r4:eth0", b: "r3:eth1", v4: "10.1.0.2/31" },
        { a: "r1:eth1", b: "r4:eth1", v4: "10.1.0.4/31" },
      ],
    });
    const net = run(w, {
      r1: origin(P, "198.51.100.0/24", "203.0.113.0/24") + bgp("a", 65001, "10.1.0.1", 65003, "import none; export all;") + bgp("b", 65001, "10.1.0.5", 65004, "import none; export all;"),
      r3: bgp("a", 65003, "10.1.0.0", 65001, "import all; export all; import limit 2;")
        + bgp("b", 65003, "10.1.0.2", 65004, `import filter { print "b-in ", net; accept; }; export all; import limit 1;`),
      r4: bgp("c", 65004, "10.1.0.3", 65003, "import filter { bgp_local_pref = 200; accept; }; export all;") + bgp("r1", 65004, "10.1.0.4", 65001, "import all; export none;"),
    });
    expect([sess(net, 1, "a").state, sess(net, 1, "b").state]).toEqual(["Idle", "Idle"]);
    expect(net.routers[1]!.logs).toEqual(["a: Route limit exceeded, shutting down", "b: Route limit exceeded, shutting down"]);
  });

  test("filter print output comes from the final evaluation only; router logs are capped", () => {
    // r3 first exports r1's route to r4, then prefers r4's and withdraws it: that first export's print is gone.
    const w = miniWorld({
      routers: [
        { name: "r1", asn: 65001, lo4: "10.0.0.1" },
        { name: "r3", asn: 65003, lo4: "10.0.0.3" },
        { name: "r4", asn: 65004, lo4: "10.0.0.4" },
      ],
      links: [
        { a: "r1:eth0", b: "r3:eth0", v4: "10.1.0.0/31" },
        { a: "r4:eth0", b: "r3:eth1", v4: "10.1.0.2/31" },
        { a: "r1:eth1", b: "r4:eth1", v4: "10.1.0.4/31" },
      ],
    });
    const net = run(w, {
      r1: origin(P) + bgp("a", 65001, "10.1.0.1", 65003, "import none; export all;") + bgp("b", 65001, "10.1.0.5", 65004, "import none; export all;"),
      r3: bgp("a", 65003, "10.1.0.0", 65001, `import filter { print "in-a"; accept; }; export none;`)
        + bgp("b", 65003, "10.1.0.2", 65004, `import filter { bgp_local_pref = 200; accept; }; export filter { print "out-b"; accept; };`),
      r4: bgp("c", 65004, "10.1.0.3", 65003, `import filter { print "in-c"; accept; }; export all;`) + bgp("r1", 65004, "10.1.0.4", 65001, "import all; export none;"),
    });
    expect(best(net, 1)?.from).toBe("10.1.0.2");
    expect(net.routers[1]!.logs).toEqual(["in-a"]);
    expect(net.routers[2]!.logs).toEqual([]);

    const many = Array.from({ length: 210 }, (_, k) => `route 10.${k >> 8}.${k & 255}.0/24 blackhole;`).join(" ");
    const capped = run(tri(), { r1: `protocol static { ipv4 { import filter { print "s"; accept; }; }; ${many} }` });
    expect(capped.routers[0]!.logs).toHaveLength(201);
    expect(capped.routers[0]!.logs.at(-1)).toBe("… 10 more");
  });

  test("a 3-AS dispute wheel oscillates: reported, deterministic", () => {
    const w = miniWorld({
      routers: [
        { name: "r0", asn: 65100, lo4: "10.0.0.100" },
        ...[1, 2, 3].map((n) => ({ name: `r${n}`, asn: 65000 + n, lo4: `10.0.0.${n}` })),
      ],
      links: [
        { a: "r0:eth1", b: "r1:eth0", v4: "10.1.0.0/31" },
        { a: "r0:eth2", b: "r2:eth0", v4: "10.1.0.2/31" },
        { a: "r0:eth3", b: "r3:eth0", v4: "10.1.0.4/31" },
        { a: "r1:eth1", b: "r2:eth2", v4: "10.2.0.0/31" },
        { a: "r2:eth1", b: "r3:eth2", v4: "10.2.0.2/31" },
        { a: "r3:eth1", b: "r1:eth2", v4: "10.2.0.4/31" },
      ],
    });
    // Each AS prefers the path through its next neighbour, then its own direct path; it exports only the direct one.
    const ring = (n: number, next: string, nextAs: number, prev: string, prevAs: number, up: string) =>
      bgp("o", 65000 + n, up, 65100, "import all; export none;")
      + bgp("next", 65000 + n, next, nextAs, `import filter { if bgp_path ~ [= ${nextAs} 65100 =] then { bgp_local_pref = 200; accept; } reject; }; export none;`)
      + bgp("prev", 65000 + n, prev, prevAs, "import none; export filter { if bgp_path ~ [= 65100 =] then accept; reject; };");
    const confs = {
      r0: origin(P) + ["10.1.0.1", "10.1.0.3", "10.1.0.5"].map((a, k) => bgp(`c${k + 1}`, 65100, a, 65001 + k, "import none; export all;")).join(""),
      r1: ring(1, "10.2.0.1", 65002, "10.2.0.4", 65003, "10.1.0.0"),
      r2: ring(2, "10.2.0.3", 65003, "10.2.0.0", 65001, "10.1.0.2"),
      r3: ring(3, "10.2.0.5", 65001, "10.2.0.2", 65002, "10.1.0.4"),
    };
    const a = run(w, confs);
    const b = run(w, confs);
    expect(a.oscillating.map(formatPrefix)).toEqual([P]);
    const view = (n: NetState) => [1, 2, 3].map((r) => table(n, r).map((e) => [e.from, e.best]));
    expect(view(a)).toEqual(view(b));
    expect(a.routers.some((r) => r.logs.some((l) => l.includes("oscillating")))).toBe(true);
  });
});

describe("families and route servers", () => {
  test("dual stack: one session with ipv4 and ipv6 channels exchanges both families", () => {
    const w = miniWorld({
      routers: [{ name: "r1", asn: 65001, lo4: "10.0.0.1" }, { name: "r2", asn: 65002, lo4: "10.0.0.2" }],
      links: [{ a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31", v6: "fd00:1::/127" }],
    });
    const both = (x: string) => `ipv4 { ${x} }; ipv6 { ${x} };`;
    const net = run(w, {
      r1: origin(P) + origin("2001:db8::/32").replace("origin", "origin6") + `protocol bgp up { local as 65001; neighbor 10.1.0.1 as 65002; ${both("import none; export all;")} }`,
      r2: `protocol bgp down { local as 65002; neighbor 10.1.0.0 as 65001; ${both("import all; export none;")} }`,
    });
    expect(best(net, 1)?.route.bgp?.path).toEqual([65001]);
    const v6 = best(net, 1, "2001:db8::/32")!.route;
    expect([formatIp(v6.bgp!.nextHop), v6.iface]).toEqual(["fd00:1::", "eth0"]);
    expect(sess(net, 1, "down").routesImported).toEqual({ 4: 1, 6: 1 });
  });

  test("an IX route server is transparent: path and next hop of the announcing member", () => {
    const w = miniWorld({
      routers: [{ name: "a", asn: 65001, lo4: "10.0.0.1" }, { name: "b", asn: 65002, lo4: "10.0.0.2" }],
      ixes: [{
        name: "IX", lan4: "198.18.0.0/24", lan6: "fd99::/64", rs: { asn: 64998, addr4: "198.18.0.1", addr6: "fd99::1" },
        members: [{ port: "a:eth0", v4: "198.18.0.10", v6: "fd99::10" }, { port: "b:eth0", v4: "198.18.0.20", v6: "fd99::20" }],
      }],
    });
    const net = run(w, {
      a: origin(P) + bgp("rs", 65001, "198.18.0.1", 64998, "import all; export all;"),
      b: bgp("rs", 65002, "198.18.0.1", 64998, "import all; export none;"),
    });
    const e = best(net, 1)!;
    expect([e.from, e.route.bgp?.path, formatIp(e.route.bgp!.nextHop), e.route.iface]).toEqual(["198.18.0.1", [65001], "198.18.0.10", "eth0"]);
    expect(table(net, 0).map((x) => x.route.source)).toEqual(["static"]);
  });
});
