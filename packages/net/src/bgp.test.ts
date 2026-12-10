import { describe, expect, test } from "bun:test";
import { bestPath, NO_ADVERTISE, NO_EXPORT, NO_EXPORT_SUBCONFED, type PathCandidate } from "./bgp.ts";
import type { Action, BgpSession, Match, Policy } from "./config.ts";
import type { FilterProgram } from "./filter.ts";
import { computeNet, type NetState } from "./compute.ts";
import { formatPrefix } from "./ip.ts";
import type { Origin, Route } from "./route.ts";
import { ip, Lab, pfx } from "./scenarios/lab.ts";

const P = "192.0.2.0/24";

function sess(net: NetState, dev: string, name: string) {
  const s = net.sessions.find((x) => x.dev === dev && x.name === name);
  if (!s) throw new Error(`no session ${dev}/${name}`);
  return s;
}

function bgpRoutes(net: NetState, dev: string, prefix = P): Route[] {
  return (net.rib.get(dev) ?? []).filter((r) => r.source === "bgp" && formatPrefix(r.prefix) === prefix);
}

/** Session the FIB uses for `prefix` on `dev`, or null. */
function via(net: NetState, dev: string, prefix = P): string | null {
  const r = net.fib.get(dev)?.get(pfx(prefix));
  return r?.source === "bgp" ? r.proto : null;
}

function rules(...r: { match?: Match[]; actions?: Action[]; terminal?: "accept" | "reject" | null }[]): Policy {
  return { kind: "rules", rules: r.map((x) => ({ match: x.match ?? [], actions: x.actions ?? [], terminal: x.terminal === undefined ? "accept" : x.terminal })), default: "reject" };
}

function setImport(s: BgpSession, policy: Policy): void {
  for (const f of s.families) f.import = policy;
}

function setExport(s: BgpSession, policy: Policy): void {
  for (const f of s.families) f.export = policy;
}

function program(body: FilterProgram["body"]): Policy {
  return { kind: "program", program: { frame: 0, body, functions: {} } };
}

/** r1 (AS64512) with upstream a (AS64600) on eth1: a is .0, r1 is .1. */
function upstream() {
  const lab = new Lab();
  lab.device("r1", 64512);
  lab.device("a", 64600);
  const [aSide, r1Side] = lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31");
  lab.announce("r1", "203.0.113.0/24");
  lab.announce("a", P);
  return { lab, aSide, r1Side };
}

/** r1 with upstreams a (rid 10.0.0.10, eth1) and b (rid 10.0.0.20, eth2), both announcing P. */
function dual() {
  const lab = new Lab();
  lab.device("r1", 64512, "10.0.0.1");
  lab.device("a", 64600, "10.0.0.10");
  lab.device("b", 64700, "10.0.0.20");
  const [aSide, r1a] = lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31");
  const [bSide, r1b] = lab.peer("b:eth1", "r1:eth2", "198.51.100.2/31");
  lab.announce("a", P);
  lab.announce("b", P);
  return { lab, aSide, bSide, r1a, r1b };
}

const net = (lab: Lab) => computeNet(lab.topology, lab.configs);

describe("sessions", () => {
  test("eBGP comes up and exchanges routes", () => {
    const { lab } = upstream();
    const n = net(lab);
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Established", info: { code: "established" }, ebgp: true, peerDev: "a", peerAs: 64600, localAddr: ip("198.51.100.1") });
    const fam = sess(n, "r1", "a").families;
    expect(fam.map((f) => ({ ...f, exported: f.exported.map(formatPrefix) }))).toEqual([{ af: 4, imported: 1, filtered: 0, exported: ["203.0.113.0/24"], preferred: 1, limitHit: [] }]);
    const [r] = bgpRoutes(n, "r1");
    expect(r).toMatchObject({ proto: "a", best: true, nexthop: { kind: "iface", iface: "eth1", via: ip("198.51.100.0") }, bgp: { asPath: [64600], localPref: 100, ebgp: true, nextHop: ip("198.51.100.0"), igpMetric: 0 } });
    expect(bgpRoutes(n, "a", "203.0.113.0/24")[0]?.bgp?.asPath).toEqual([64512]);
  });

  test("no route: single-hop neighbour not on a connected network", () => {
    const { lab, r1Side } = upstream();
    r1Side.peer = ip("192.0.2.99");
    expect(sess(net(lab), "r1", "a")).toMatchObject({ state: "Idle", info: { code: "noRoute" } });
    r1Side.multihop = true;
    expect(sess(net(lab), "r1", "a")).toMatchObject({ state: "Idle", info: { code: "noRoute" } });
  });

  test("no route while the link is down", () => {
    const { lab } = upstream();
    lab.topology.links[0]!.up = false;
    expect(sess(net(lab), "r1", "a")).toMatchObject({ state: "Idle", info: { code: "noRoute" }, families: [] });
    expect(bgpRoutes(net(lab), "r1")).toEqual([]);
  });

  test("refused when the neighbour has no session for us", () => {
    const { lab } = upstream();
    lab.cfg("a").bgp!.sessions = [];
    expect(sess(net(lab), "r1", "a")).toMatchObject({ state: "Active", info: { code: "refused" } });
    lab.cfg("a").bgp = null;
    expect(sess(net(lab), "r1", "a")).toMatchObject({ state: "Active", info: { code: "refused" } });
  });

  test("Bad peer AS from either side", () => {
    const { lab, r1Side } = upstream();
    r1Side.peerAs = 64601;
    const n = net(lab);
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Active", info: { code: "badPeerAs", side: "local", as: 64600 } });
    expect(sess(n, "a", "r1")).toMatchObject({ state: "Active", info: { code: "badPeerAs", side: "remote", as: 64600 } });
  });

  test("source address must be ours", () => {
    const { lab, r1Side } = upstream();
    r1Side.source = ip("198.51.100.7");
    expect(sess(net(lab), "r1", "a")).toMatchObject({ state: "Idle", info: { code: "noSource" } });
  });

  test("iBGP over loopbacks: timeout without a return route, one-sided source is enough", () => {
    const lab = new Lab();
    lab.device("r1", 64512);
    lab.device("r2", 64512);
    lab.p2p("r1:eth1", "r2:eth1", "10.0.0.0/31");
    lab.iface("r1:lo", "10.255.0.1/32");
    lab.iface("r2:lo", "10.255.0.2/32");
    lab.static("r1", "10.255.0.2/32", "10.0.0.1");
    lab.session("r1", "r2", "10.255.0.2", 64512, { source: "10.255.0.1" });
    lab.session("r2", "r1", "10.255.0.1", 64512);
    expect(sess(net(lab), "r1", "r2")).toMatchObject({ state: "Connect", info: { code: "timeout" } });
    lab.static("r2", "10.255.0.1/32", "10.0.0.0");
    const n = net(lab);
    // r2 would source from 10.0.0.1 (refused by r1), but r1's own connection works
    expect(sess(n, "r1", "r2")).toMatchObject({ state: "Established", ebgp: false, localAddr: ip("10.255.0.1") });
    expect(sess(n, "r2", "r1")).toMatchObject({ state: "Established", localAddr: ip("10.255.0.2") });
  });

  test("families are the intersection of both sides", () => {
    const { lab, r1Side } = upstream();
    r1Side.families.push({ af: 6, import: { kind: "all" }, export: { kind: "all" }, nextHopSelf: false });
    expect(sess(net(lab), "r1", "a").families.map((f) => f.af)).toEqual([4]);
  });

  test("IPv6 routes over an IPv4 session use the interface IPv6 address as next hop", () => {
    const lab = new Lab();
    lab.device("r1", 64512);
    lab.device("a", 64600);
    const [aSide, r1Side] = lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31", "2001:db8:ffff::/127");
    for (const s of [aSide, r1Side]) s.families.push({ af: 6, import: { kind: "all" }, export: { kind: "all" }, nextHopSelf: false });
    lab.announce("a", "2001:db8:200::/48");
    const n = net(lab);
    expect(sess(n, "r1", "a").families.map((f) => f.af)).toEqual([4, 6]);
    expect(bgpRoutes(n, "r1", "2001:db8:200::/48")[0]).toMatchObject({ best: true, nexthop: { iface: "eth1", via: ip("2001:db8:ffff::") } });
  });
});

describe("policies", () => {
  test("RFC 8212-style none sends and accepts nothing", () => {
    const { lab, aSide, r1Side } = upstream();
    setExport(aSide, { kind: "none" });
    let n = net(lab);
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Established", families: [{ imported: 0, filtered: 0 }] });
    expect(sess(n, "a", "r1").families[0]!.exported).toEqual([]);
    setExport(aSide, { kind: "all" });
    setImport(r1Side, { kind: "none" });
    n = net(lab);
    expect(sess(n, "r1", "a").families[0]).toMatchObject({ imported: 0, filtered: 1 });
    expect(bgpRoutes(n, "r1")).toEqual([]);
  });

  test("export with source match announces only statics; communities propagate", () => {
    const { lab, r1Side } = upstream();
    lab.iface("r1:lo", "10.255.0.1/32");
    lab.originate("r1", "10.255.0.1/32");
    setExport(r1Side, rules({ match: [{ kind: "source", source: "static" }], actions: [{ kind: "communityAdd", value: [64512, 100] }, { kind: "largeCommunityAdd", value: [207257, 1, 2] }] }));
    const n = net(lab);
    const got = (n.rib.get("a") ?? []).filter((r) => r.source === "bgp");
    expect(got.map((r) => formatPrefix(r.prefix))).toEqual(["203.0.113.0/24"]);
    expect(got[0]!.bgp!.communities).toEqual([[64512, 100]]);
    expect(got[0]!.bgp!.largeCommunities).toEqual([[207257, 1, 2]]);
  });

  test("originate needs a matching non-BGP route", () => {
    const { lab } = upstream();
    lab.originate("r1", "198.18.0.0/15");
    expect((net(lab).rib.get("a") ?? []).some((r) => formatPrefix(r.prefix) === "198.18.0.0/15")).toBe(false);
  });
});

describe("best path", () => {
  test("router id breaks the final tie", () => {
    const d = dual();
    expect(via(net(d.lab), "r1")).toBe("a");
    d.lab.cfg("a").routerId = ip("10.0.0.30") as number;
    expect(via(net(d.lab), "r1")).toBe("b");
  });

  test("highest local-pref wins", () => {
    const d = dual();
    setImport(d.r1b, rules({ actions: [{ kind: "localPref", value: 200 }] }));
    const n = net(d.lab);
    expect(via(n, "r1")).toBe("b");
    expect(bgpRoutes(n, "r1").map((r) => [r.proto, r.best, r.bgp!.localPref])).toEqual([
      ["b", true, 200],
      ["a", false, 100],
    ]);
  });

  test("shortest AS path wins", () => {
    const d = dual();
    setExport(d.aSide, rules({ actions: [{ kind: "prepend", asn: 64600, count: 2 }] }));
    const n = net(d.lab);
    expect(via(n, "r1")).toBe("b");
    expect(bgpRoutes(n, "r1").find((r) => r.proto === "a")!.bgp!.asPath).toEqual([64600, 64600, 64600]);
  });

  test("originated routes carry ORIGIN incomplete, whatever their source", () => {
    const d = dual();
    // b originates P from an OSPF route learned from b2; a from a static
    d.lab.device("b2", 64700);
    d.lab.p2p("b:eth9", "b2:eth1", "10.70.0.0/31");
    d.lab.iface("b2:lo", "192.0.2.1/24");
    d.lab.ospf("b:eth9", 2);
    d.lab.ospf("b2:eth1", 2);
    d.lab.ospf("b2:lo", 2, 1, { passive: true });
    d.lab.cfg("b").statics = [];
    const n = net(d.lab);
    expect(bgpRoutes(n, "r1").map((r) => [r.proto, r.bgp!.origin])).toEqual([
      ["a", "incomplete"],
      ["b", "incomplete"],
    ]);
  });

  test("lowest origin wins (bestPath)", () => {
    const cand = (origin: Origin, peerRouterId: number): PathCandidate => ({
      attrs: { asPath: [64600], origin, localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [] },
      ebgp: true,
      igpMetric: 0,
      peerRouterId,
      peerAddr: peerRouterId,
    });
    const igp = cand("igp", 9);
    const egp = cand("egp", 5);
    const incomplete = cand("incomplete", 1);
    expect(bestPath([incomplete, egp, igp], 64512)).toBe(igp);
    expect(bestPath([incomplete, egp], 64512)).toBe(egp);
    expect(bestPath([incomplete, { ...igp, igpMetric: null }], 64512)).toBe(incomplete);
    expect(bestPath([], 64512)).toBeNull();
  });

  test("lower MED wins between routes from the same neighbour AS", () => {
    const lab = new Lab();
    lab.device("r1", 64512);
    lab.device("a", 64600);
    const [a1] = lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31");
    const [a2] = lab.peer("a:eth2", "r1:eth2", "198.51.100.2/31");
    lab.announce("a", P);
    setExport(a1, rules({ actions: [{ kind: "med", value: 50 }] }));
    setExport(a2, rules({ actions: [{ kind: "med", value: 10 }] }));
    const n = net(lab);
    expect(via(n, "r1")).toBe("a_2");
    expect(bgpRoutes(n, "r1").map((r) => r.bgp!.med)).toEqual([10, 50]);
  });

  test("MED is not compared across neighbour ASes", () => {
    const d = dual();
    setExport(d.aSide, rules({ actions: [{ kind: "med", value: 50 }] }));
    setExport(d.bSide, rules({ actions: [{ kind: "med", value: 10 }] }));
    expect(via(net(d.lab), "r1")).toBe("a");
  });

  test("eBGP beats iBGP", () => {
    const lab = new Lab();
    lab.device("r1", 64512, "10.0.0.5");
    lab.device("r2", 64512, "10.0.0.2");
    lab.device("a", 64600, "10.0.0.30");
    lab.device("b", 64700, "10.0.0.40");
    lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31");
    lab.peer("b:eth1", "r2:eth1", "198.51.100.2/31");
    const [r1r2, r2r1] = lab.peer("r1:eth2", "r2:eth2", "10.0.0.0/31");
    Lab.nextHopSelf(true, r1r2, r2r1);
    lab.announce("a", P);
    lab.announce("b", P);
    const n = net(lab);
    expect(sess(n, "r1", "r2").ebgp).toBe(false);
    expect(via(n, "r1")).toBe("a");
    expect(via(n, "r2")).toBe("b");
    expect(bgpRoutes(n, "r1").map((r) => [r.proto, r.bgp!.ebgp])).toEqual([
      ["a", true],
      ["r2", false],
    ]);
  });

  /** r3 has iBGP over loopbacks to r1 (rid .1) and r2 (rid .99); r1 hears P from a, r2 from b. */
  function igpTriangle(r3r1Cost: number, r3r2Cost: number) {
    const lab = new Lab();
    lab.device("r1", 64512, "10.255.0.1");
    lab.device("r2", 64512, "10.255.0.99");
    lab.device("r3", 64512, "10.255.0.3");
    lab.device("a", 64600);
    lab.device("b", 64600);
    lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31");
    lab.peer("b:eth1", "r2:eth1", "198.51.100.2/31");
    lab.announce("a", P);
    lab.announce("b", P);
    lab.p2p("r3:eth1", "r1:eth3", "10.0.0.0/31");
    lab.p2p("r3:eth2", "r2:eth3", "10.0.0.2/31");
    lab.ospf("r3:eth1", 2, r3r1Cost);
    lab.ospf("r3:eth2", 2, r3r2Cost);
    lab.ospf("r1:eth3", 2);
    lab.ospf("r2:eth3", 2);
    for (const [d, n] of [["r1", 1], ["r2", 99], ["r3", 3]] as const) {
      lab.iface(`${d}:lo`, `10.255.0.${n}/32`);
      lab.ospf(`${d}:lo`, 2, 0, { passive: true });
    }
    for (const d of ["r1", "r2"]) {
      const n = d === "r1" ? 1 : 99;
      lab.session(d, "r3", "10.255.0.3", 64512, { source: `10.255.0.${n}`, nextHopSelf: true });
      lab.session("r3", d, `10.255.0.${n}`, 64512, { source: "10.255.0.3" });
    }
    return lab;
  }

  test("lowest IGP metric to the next hop wins", () => {
    let n = net(igpTriangle(10, 5));
    expect(sess(n, "r3", "r1").state).toBe("Established");
    expect(via(n, "r3")).toBe("r2");
    expect(bgpRoutes(n, "r3").map((r) => [r.proto, r.bgp!.igpMetric])).toEqual([
      ["r2", 5],
      ["r1", 10],
    ]);
    n = net(igpTriangle(5, 10));
    expect(via(n, "r3")).toBe("r1");
  });
});

describe("iBGP propagation", () => {
  /** a - r1 - r2 - r3 in a line; AS64512 runs OSPF with loopbacks; iBGP r1-r2 and r2-r3 only. */
  function line() {
    const lab = new Lab();
    lab.device("a", 64600);
    for (const n of [1, 2, 3]) {
      lab.device(`r${n}`, 64512, `10.255.0.${n}`);
      lab.iface(`r${n}:lo`, `10.255.0.${n}/32`);
      lab.ospf(`r${n}:lo`, 2, 0, { passive: true });
    }
    lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31");
    lab.announce("a", P);
    lab.p2p("r1:eth2", "r2:eth1", "10.0.0.0/31");
    lab.p2p("r2:eth2", "r3:eth1", "10.0.0.2/31");
    for (const s of ["r1:eth2", "r2:eth1", "r2:eth2", "r3:eth1"]) lab.ospf(s, 2);
    const ib = (x: number, y: number, opts: { nextHopSelf?: boolean; rrClient?: boolean } = {}) =>
      lab.session(`r${x}`, `r${y}`, `10.255.0.${y}`, 64512, { source: `10.255.0.${x}`, ...opts });
    return { lab, ib };
  }

  test("unresolvable next hop without next-hop-self", () => {
    const { lab, ib } = line();
    ib(1, 2);
    ib(2, 1);
    let n = net(lab);
    const [r] = bgpRoutes(n, "r2");
    expect(r).toMatchObject({ best: false, nexthop: { kind: "unreachable" }, bgp: { igpMetric: null, nextHop: ip("198.51.100.0") } });
    expect(via(n, "r2")).toBeNull();
    Lab.nextHopSelf(true, lab.cfg("r1").bgp!.sessions[1]!);
    n = net(lab);
    expect(bgpRoutes(n, "r2")[0]).toMatchObject({ best: true, nexthop: { kind: "iface", iface: "eth1", via: ip("10.0.0.0") }, bgp: { nextHop: ip("10.255.0.1"), igpMetric: 10 } });
  });

  test("next-hop-self is per family", () => {
    // a (AS64600) – r1 – r2 (AS64512, iBGP over the r1–r2 link); a announces P and P6 over one dual-stack session
    const lab = new Lab();
    lab.device("a", 64600);
    lab.device("r1", 64512);
    lab.device("r2", 64512);
    const both = (s: BgpSession, nhs4: boolean, nhs6: boolean) => {
      s.families = [
        { af: 4, import: { kind: "all" }, export: { kind: "all" }, nextHopSelf: nhs4 },
        { af: 6, import: { kind: "all" }, export: { kind: "all" }, nextHopSelf: nhs6 },
      ];
    };
    const [aR1, r1A] = lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31", "2001:db8:ffff::/127");
    both(aR1, false, false);
    both(r1A, false, false);
    const [r1R2, r2R1] = lab.peer("r1:eth2", "r2:eth1", "10.0.0.0/31", "fd00::/127");
    both(r1R2, true, false);
    both(r2R1, false, false);
    lab.announce("a", P, "2001:db8:1::/48");
    const n = net(lab);
    expect(bgpRoutes(n, "r2")[0]).toMatchObject({ best: true, bgp: { nextHop: ip("10.0.0.0") } });
    expect(bgpRoutes(n, "r2", "2001:db8:1::/48")[0]).toMatchObject({ best: false, nexthop: { kind: "unreachable" }, bgp: { nextHop: ip("2001:db8:ffff::") } });
    both(r1R2, true, true);
    expect(bgpRoutes(net(lab), "r2", "2001:db8:1::/48")[0]).toMatchObject({ best: true, bgp: { nextHop: ip("fd00::") } });
  });

  test("split horizon: iBGP routes are not passed to iBGP peers", () => {
    const { lab, ib } = line();
    ib(1, 2, { nextHopSelf: true });
    ib(2, 1);
    ib(2, 3);
    ib(3, 2);
    const n = net(lab);
    expect(sess(n, "r3", "r2").state).toBe("Established");
    expect(bgpRoutes(n, "r2")).toHaveLength(1);
    expect(bgpRoutes(n, "r3")).toEqual([]);
  });

  test("route reflector passes client routes on with originator and cluster list", () => {
    const { lab, ib } = line();
    ib(1, 2, { nextHopSelf: true });
    ib(2, 1, { rrClient: true });
    ib(2, 3, { rrClient: true });
    ib(3, 2);
    const n = net(lab);
    const [r] = bgpRoutes(n, "r3");
    expect(r).toMatchObject({ best: true, proto: "r2", bgp: { nextHop: ip("10.255.0.1"), originatorId: ip("10.255.0.1"), clusterList: [ip("10.255.0.2")], asPath: [64600], igpMetric: 20 } });
    expect(via(n, "r3")).toBe("r2");
    // r1 does not take its own route back
    expect(bgpRoutes(n, "r1").map((x) => x.proto)).toEqual(["a"]);
  });
});

describe("OSPF routes offered to BGP", () => {
  test("only with originateOspf, and the export policy still decides", () => {
    // r2 advertises its loopback to r1 over OSPF; r1 exports OSPF routes to upstream a
    const { lab, r1Side } = upstream();
    lab.device("r2", 64512);
    lab.p2p("r1:eth2", "r2:eth1", "10.0.0.0/31");
    lab.ospf("r1:eth2", 2);
    lab.ospf("r2:eth1", 2);
    lab.iface("r2:lo", "10.255.0.2/32");
    lab.ospf("r2:lo", 2, 0, { passive: true });
    setExport(r1Side, rules({ match: [{ kind: "source", source: "ospf" }] }));
    const atA = (n: NetState) => (n.rib.get("a") ?? []).filter((r) => r.source === "bgp").map((r) => formatPrefix(r.prefix));
    expect(atA(net(lab))).toEqual([]);
    lab.cfg("r1").originateOspf = true;
    const n = net(lab);
    // the connected r1–r2 net is a direct route on r1, so it is not offered
    expect(atA(n)).toEqual(["10.255.0.2/32"]);
    expect(bgpRoutes(n, "a", "10.255.0.2/32")[0]!.bgp).toMatchObject({ origin: "incomplete", asPath: [64512] });
    setExport(r1Side, rules({ match: [{ kind: "source", source: "static" }] }));
    expect(atA(net(lab))).toEqual(["203.0.113.0/24"]);
  });
});

describe("loops and convergence", () => {
  test("a route carrying our own AS is dropped", () => {
    const lab = new Lab();
    lab.device("x1", 65001);
    lab.device("x2", 65002);
    lab.device("x3", 65003);
    lab.peer("x1:e2", "x2:e1", "10.0.12.0/31");
    lab.peer("x2:e3", "x3:e2", "10.0.23.0/31");
    lab.peer("x3:e1", "x1:e3", "10.0.13.0/31");
    lab.announce("x1", P);
    // x2 prefers the path through x3, so it offers x1 a path that already contains 65001
    setImport(lab.cfg("x2").bgp!.sessions.find((s) => s.name === "x3")!, rules({ actions: [{ kind: "localPref", value: 200 }] }));
    const n = net(lab);
    expect(bgpRoutes(n, "x2")[0]!.bgp!.asPath).toEqual([65003, 65001]);
    expect(sess(n, "x2", "x1").families[0]!.exported.map(formatPrefix)).toEqual([P]);
    expect(bgpRoutes(n, "x1")).toEqual([]);
    expect(sess(n, "x1", "x2").families[0]).toMatchObject({ imported: 0, filtered: 0 });
    expect(n.oscillating).toBe(false);
  });

  test("a dispute wheel hits the round cap and reports oscillation", () => {
    const lab = new Lab();
    lab.device("d", 65000);
    for (const i of [1, 2, 3]) lab.device(`x${i}`, 65000 + i);
    for (const i of [1, 2, 3]) lab.peer(`d:e${i}`, `x${i}:e0`, `10.0.${i}.0/31`);
    lab.peer("x1:e2", "x2:e1", "10.1.12.0/31");
    lab.peer("x2:e3", "x3:e2", "10.1.23.0/31");
    lab.peer("x3:e1", "x1:e3", "10.1.13.0/31");
    lab.announce("d", P);
    const stable = net(lab);
    expect(stable.oscillating).toBe(false);
    // Each x_i prefers the two-hop path through its clockwise neighbour over the direct one.
    for (const i of [1, 2, 3]) {
      const next = (i % 3) + 1;
      const prev = ((i + 1) % 3) + 1;
      const sessions = lab.cfg(`x${i}`).bgp!.sessions;
      setImport(sessions.find((s) => s.name === `x${next}`)!, rules({ match: [{ kind: "asPath", pattern: [{ kind: "asn", asn: 65000 + next }, { kind: "asn", asn: 65000 }], negate: false }], actions: [{ kind: "localPref", value: 200 }] }));
      setImport(sessions.find((s) => s.name === `x${prev}`)!, { kind: "none" });
    }
    const n = net(lab);
    expect(n.oscillating).toBe(true);
  });
});

describe("route limits", () => {
  /** a announces three prefixes to r1. */
  function three() {
    const u = upstream();
    u.lab.announce("a", "198.18.0.0/24", "198.18.1.0/24");
    return u;
  }
  const prefixesOf = (n: NetState, dev: string) => (n.rib.get(dev) ?? []).filter((r) => r.source === "bgp").map((r) => formatPrefix(r.prefix)).sort();

  test("warn changes nothing but marks the limit hit", () => {
    const { lab, r1Side } = three();
    r1Side.families[0]!.limits = { import: { max: 2, action: "warn" } };
    const n = net(lab);
    expect(sess(n, "r1", "a").families[0]).toMatchObject({ imported: 3, limitHit: ["import"] });
  });

  test("import block keeps the first routes and counts the rest as filtered", () => {
    const { lab, r1Side } = three();
    r1Side.families[0]!.limits = { import: { max: 2, action: "block" } };
    const n = net(lab);
    expect(sess(n, "r1", "a").families[0]).toMatchObject({ imported: 2, filtered: 1, limitHit: ["import"] });
    expect(n.filtered.get("r1")).toHaveLength(1);
  });

  test("receive block forgets the excess routes; with keep filtered, rejected routes count too", () => {
    const { lab, r1Side } = three();
    r1Side.families[0]!.limits = { receive: { max: 2, action: "block" } };
    expect(sess(net(lab), "r1", "a").families[0]).toMatchObject({ imported: 2, filtered: 0, limitHit: ["receive"] });
    setImport(r1Side, rules({ match: [{ kind: "prefix", set: [{ prefix: pfx(P), ge: 24, le: 24 }], negate: false }], terminal: "reject" }, {}));
    expect(sess(net(lab), "r1", "a").families[0]).toMatchObject({ imported: 2, filtered: 1, limitHit: [] });
    r1Side.families[0]!.keepFiltered = true;
    expect(sess(net(lab), "r1", "a").families[0]).toMatchObject({ imported: 1, filtered: 1, limitHit: ["receive"] });
  });

  test("export block sends only the first routes", () => {
    const { lab, aSide } = three();
    aSide.families[0]!.limits = { export: { max: 1, action: "block" } };
    const n = net(lab);
    expect(sess(n, "a", "r1").families[0]).toMatchObject({ limitHit: ["export"] });
    expect(sess(n, "a", "r1").families[0]!.exported).toHaveLength(1);
    expect(prefixesOf(n, "r1")).toHaveLength(1);
  });

  test("restart and disable take the session down on both sides", () => {
    const { lab, r1Side, aSide } = three();
    r1Side.families[0]!.limits = { import: { max: 2, action: "disable" } };
    let n = net(lab);
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Idle", info: { code: "limit", side: "local", dir: "import", action: "disable" }, families: [] });
    expect(sess(n, "a", "r1")).toMatchObject({ state: "Active", info: { code: "limit", side: "remote", dir: "import", action: "disable" } });
    expect(prefixesOf(n, "r1")).toEqual([]);
    r1Side.families[0]!.limits = { import: { max: 3, action: "restart" } };
    expect(sess(net(lab), "r1", "a").state).toBe("Established");
    delete r1Side.families[0]!.limits;
    aSide.families[0]!.limits = { export: { max: 2, action: "restart" } };
    n = net(lab);
    expect(sess(n, "a", "r1").info).toEqual({ code: "limit", side: "local", dir: "export", action: "restart", trips: 1, fresh: 1 });
    expect(sess(n, "r1", "a").info).toEqual({ code: "limit", side: "remote", dir: "export", action: "restart", trips: 1, fresh: 1 });
    expect(sess(n, "a", "r1").flaps).toBe(1);
  });

  test("a held session stays down with no route over the limit; released, it reconnects or trips again", () => {
    const { lab, r1Side } = three();
    r1Side.families[0]!.limits = { import: { max: 5, action: "disable" } };
    const held = { dev: "r1", name: "a", flaps: 1, down: { dir: "import" as const, action: "disable" as const, trips: 1 }, hold: true };
    let n = computeNet(lab.topology, lab.configs, { bgpLimits: [held] });
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Idle", info: { code: "limit", side: "local", dir: "import", action: "disable", trips: 1, fresh: 0 }, flaps: 1 });
    expect(sess(n, "a", "r1")).toMatchObject({ state: "Active", info: { code: "limit", side: "remote" } });
    expect(prefixesOf(n, "r1")).toEqual([]);
    // Enabled again: under the limit it comes up, keeping its flap count.
    n = computeNet(lab.topology, lab.configs, { bgpLimits: [{ ...held, down: null, hold: false }] });
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Established", flaps: 1 });
    // A restart limit retried after a night of cycles counts each of them.
    r1Side.families[0]!.limits = { import: { max: 2, action: "restart" } };
    n = computeNet(lab.topology, lab.configs, { bgpLimits: [{ dev: "r1", name: "a", flaps: 3, down: { dir: "import", action: "restart", trips: 3 }, hold: false, cycles: 480 }] });
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Idle", info: { action: "restart", trips: 483, fresh: 480 }, flaps: 483 });
  });
});

describe("well-known communities (RFC 1997)", () => {
  /**
   * p (AS64512) announces P to u (AS64600), which has iBGP peer v (AS64600) and eBGP peer x (AS64700). u tags P with
   * `tag` on import, as an upstream tags an accepted blackhole route. `toX`: u's export policy towards x.
   */
  function chain(tag: [number, number], toX?: Policy): NetState {
    const lab = new Lab();
    lab.device("p", 64512);
    lab.device("u", 64600);
    lab.device("v", 64600);
    lab.device("x", 64700);
    const [, uToP] = lab.peer("p:eth1", "u:eth1", "198.51.100.0/31");
    lab.peer("u:eth2", "v:eth1", "10.0.0.0/31");
    const [uToX] = lab.peer("u:eth3", "x:eth1", "198.51.100.2/31");
    lab.announce("p", P);
    setImport(uToP, rules({ actions: [{ kind: "communityAdd", value: tag }] }));
    if (toX) setExport(uToX, toX);
    return net(lab);
  }

  test("NO_EXPORT and NO_EXPORT_SUBCONFED stay inside the AS", () => {
    for (const tag of [NO_EXPORT, NO_EXPORT_SUBCONFED]) {
      const n = chain(tag);
      expect(bgpRoutes(n, "u")).toHaveLength(1);
      expect(bgpRoutes(n, "v")).toHaveLength(1);
      expect(bgpRoutes(n, "x")).toEqual([]);
    }
  });

  test("NO_ADVERTISE goes to no neighbour at all", () => {
    const n = chain(NO_ADVERTISE);
    expect(bgpRoutes(n, "u")).toHaveLength(1);
    expect(bgpRoutes(n, "v")).toEqual([]);
    expect(bgpRoutes(n, "x")).toEqual([]);
  });

  test("an untagged route goes everywhere", () => {
    const n = chain([64512, 1]);
    expect([bgpRoutes(n, "v").length, bgpRoutes(n, "x").length]).toEqual([1, 1]);
  });

  // BIRD checks well-known communities on the route before the export filter runs.
  test("a well-known community an export filter adds does not stop that route", () => {
    const add = { k: "modify", target: { attr: "bgp_community" }, op: "add", arg: { k: "const", v: { t: "pair", v: NO_EXPORT } }, set: null, line: 1 } as const;
    expect(bgpRoutes(chain([64512, 1], program([add, { k: "accept" }])), "x")).toHaveLength(1);
  });

  test("an export filter that deletes NO_EXPORT does not release the route", () => {
    const del = { k: "modify", target: { attr: "bgp_community" }, op: "delete", arg: { k: "const", v: { t: "pair", v: NO_EXPORT } }, set: null, line: 1 } as const;
    expect(bgpRoutes(chain(NO_EXPORT, program([del, { k: "accept" }])), "x")).toEqual([]);
  });
});

describe("next hop set by an export filter", () => {
  /** r1 (AS64512, .2) and a (.1) on 198.51.100.0/29; r1's export to a sets `bgp_next_hop = .3`. */
  function thirdParty(ebgp: boolean, nextHopSelf = false): NetState {
    const lab = new Lab();
    lab.device("r1", 64512);
    lab.device("a", ebgp ? 64600 : 64512);
    const [, r1Side] = lab.peer("a:eth1", "r1:eth1", "198.51.100.0/29");
    lab.announce("r1", "203.0.113.0/24");
    setExport(r1Side, program([{ k: "set", a: "bgp_next_hop", e: { k: "const", v: { t: "ip", v: ip("198.51.100.3") } }, line: 1 }, { k: "accept" }]));
    Lab.nextHopSelf(nextHopSelf, r1Side);
    return net(lab);
  }
  const nextHop = (n: NetState) => bgpRoutes(n, "a", "203.0.113.0/24")[0]?.bgp?.nextHop;

  test("is kept over eBGP and iBGP", () => {
    expect(nextHop(thirdParty(true))).toBe(ip("198.51.100.3"));
    expect(nextHop(thirdParty(false))).toBe(ip("198.51.100.3"));
  });

  test("next hop self overrides it", () => {
    expect(nextHop(thirdParty(true, true))).toBe(ip("198.51.100.2"));
    expect(nextHop(thirdParty(false, true))).toBe(ip("198.51.100.2"));
  });
});

describe("disabled sessions (birdc disable)", () => {
  test("a disabled session neither connects nor accepts; its neighbour sees an administrative shutdown", () => {
    const { lab, r1Side } = upstream();
    r1Side.disabled = true;
    const n = net(lab);
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Idle", info: { code: "disabled", side: "local" } });
    expect(sess(n, "a", "r1")).toMatchObject({ state: "Active", info: { code: "disabled", side: "remote" } });
    expect(bgpRoutes(n, "r1")).toEqual([]);
  });
});

describe("passive sessions", () => {
  test("one passive end waits for the other to connect", () => {
    const { lab, r1Side } = upstream();
    r1Side.passive = true;
    expect(sess(net(lab), "r1", "a").state).toBe("Established");
  });

  test("two passive ends never connect", () => {
    const { lab, r1Side, aSide } = upstream();
    r1Side.passive = true;
    aSide.passive = true;
    const n = net(lab);
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Idle", info: { code: "passive" } });
    expect(sess(n, "a", "r1")).toMatchObject({ state: "Idle", info: { code: "passive" } });
  });

  test("a passive end that rejects the neighbour's AS shows the error it sends", () => {
    const { lab, r1Side } = upstream();
    r1Side.passive = true;
    r1Side.peerAs = 64601;
    const n = net(lab);
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Idle", passive: true, info: { code: "badPeerAs", side: "local", as: 64600 } });
    expect(sess(n, "a", "r1")).toMatchObject({ state: "Active", info: { code: "badPeerAs", side: "remote", as: 64600 } });
  });

  test("a passive end whose AS the neighbour rejects shows the NOTIFICATION it received", () => {
    const { lab, r1Side, aSide } = upstream();
    r1Side.passive = true;
    aSide.peerAs = 64513;
    const n = net(lab);
    expect(sess(n, "r1", "a")).toMatchObject({ state: "Idle", passive: true, info: { code: "badPeerAs", side: "remote", as: 64512 } });
    expect(sess(n, "a", "r1")).toMatchObject({ state: "Active", info: { code: "badPeerAs", side: "local", as: 64512 } });
  });
});

describe("allow local as", () => {
  /** a sends P to r1 (AS64512) with 64512 already `times` times in the path. */
  function looped(times: number, allow?: number | "all") {
    const { lab, aSide, r1Side } = upstream();
    setExport(aSide, rules({ match: [{ kind: "prefix", set: [{ prefix: pfx(P), ge: 24, le: 24 }], negate: false }], actions: [{ kind: "prepend", asn: 64512, count: times }] }));
    if (allow !== undefined) r1Side.allowLocalAs = allow;
    return bgpRoutes(net(lab), "r1").length;
  }

  test("by default a path holding the local AS is a loop", () => expect(looped(1)).toBe(0));
  test("with n, up to n occurrences are accepted", () => {
    expect(looped(1, 1)).toBe(1);
    expect(looped(2, 1)).toBe(0);
    expect(looped(2, 2)).toBe(1);
  });
  test("without a number the check is off (BIRD 2.15)", () => expect(looped(3, "all")).toBe(1));
});
