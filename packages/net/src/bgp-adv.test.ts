import { describe, expect, test } from "bun:test";
import { NO_EXPORT, NO_EXPORT_SUBCONFED } from "./bgp.ts";
import { computeNet, type NetState } from "./compute.ts";
import type { Policy } from "./config.ts";
import { forward } from "./forward.ts";
import { formatIp, formatPrefix } from "./ip.ts";
import { linkLocal, macOf } from "./l2.ts";
import type { Route } from "./route.ts";
import { ip, Lab, pfx } from "./scenarios/lab.ts";

const P = "192.0.2.0/24";
const bgpRoutes = (n: NetState, dev: string): Route[] => n.rib.get(dev)!.filter((r) => r.source === "bgp" && formatPrefix(r.prefix) === P);
const all: Policy = { kind: "all" };

/**
 * Confederation 64512: r1 and r2 in member AS 65001 (iBGP), r3 in 65002 (member session r2–r3), x (AS64700) an
 * outsider peering with r3. r1 announces P; `tag` adds a community and MED 50 on r1's export.
 */
function confed(tag?: [number, number]): Lab {
  const lab = new Lab();
  lab.device("r1", 65001);
  lab.device("r2", 65001);
  lab.device("r3", 65002);
  lab.device("x", 64700);
  lab.p2p("r1:e12", "r2:e21", "10.0.0.0/31");
  lab.p2p("r2:e23", "r3:e32", "10.0.1.0/31");
  lab.p2p("r3:e3x", "x:ex3", "198.51.100.0/31");
  const r1Export: Policy = { kind: "rules", rules: [{ match: [], actions: [{ kind: "med", value: 50 }, ...(tag ? [{ kind: "communityAdd" as const, value: tag }] : [])], terminal: "accept" }], default: "reject" };
  lab.session("r1", "r2", "10.0.0.1", 65001, { families: [{ af: 4, import: all, export: r1Export, nextHopSelf: false }] });
  const lp200: Policy = { kind: "rules", rules: [{ match: [], actions: [{ kind: "localPref", value: 200 }], terminal: "accept" }], default: "reject" };
  lab.session("r2", "r1", "10.0.0.0", 65001, { families: [{ af: 4, import: lp200, export: all, nextHopSelf: true }] });
  // Next hop self: the confederation runs no IGP across member ASes here.
  lab.session("r2", "r3", "10.0.1.1", 65002, { confedMember: true, nextHopSelf: true });
  lab.session("r3", "r2", "10.0.1.0", 65001, { confedMember: true });
  lab.session("r3", "x", "198.51.100.1", 64700);
  lab.session("x", "r3", "198.51.100.0", 64512);
  for (const d of ["r1", "r2", "r3"]) lab.cfg(d).bgp!.confederation = 64512;
  lab.announce("r1", P);
  return lab;
}

describe("BGP confederations (spec §3)", () => {
  test("inside: AS_CONFED_SEQUENCE, local-pref and MED kept; outside only the confederation AS", () => {
    const n = computeNet(confed().topology, confed().configs);
    expect(n.sessions.every((s) => s.state === "Established")).toBe(true);
    const r3 = bgpRoutes(n, "r3")[0]!.bgp!;
    expect([r3.confed, r3.asPath, r3.localPref, r3.med, r3.ebgp]).toEqual([[65001], [], 200, 50, false]);
    const x = bgpRoutes(n, "x")[0]!.bgp!;
    expect([x.confed, x.asPath, x.med]).toEqual([undefined, [64512], null]);
  });

  test("NO_EXPORT stays in the confederation; NO_EXPORT_SUBCONFED in the member AS", () => {
    const ne = confed(NO_EXPORT);
    const n1 = computeNet(ne.topology, ne.configs);
    expect([bgpRoutes(n1, "r3").length, bgpRoutes(n1, "x").length]).toEqual([1, 0]);
    const sub = confed(NO_EXPORT_SUBCONFED);
    const n2 = computeNet(sub.topology, sub.configs);
    expect([bgpRoutes(n2, "r2").length, bgpRoutes(n2, "r3").length]).toEqual([1, 0]);
  });

  test("a route back into its member AS is a loop; an outsider expecting the member AS gets Bad peer AS", () => {
    const lab = confed();
    lab.p2p("r1:e13", "r3:e31", "10.0.2.0/31");
    lab.session("r1", "r3", "10.0.2.1", 65002, { confedMember: true });
    lab.session("r3", "r1", "10.0.2.0", 65001, { confedMember: true });
    expect(bgpRoutes(computeNet(lab.topology, lab.configs), "r1")).toEqual([]);
    lab.cfg("x").bgp!.sessions[0]!.peerAs = 65002;
    const bad = computeNet(lab.topology, lab.configs).sessions.find((s) => s.dev === "x")!;
    expect(bad.info).toEqual({ code: "badPeerAs", side: "local", as: 64512 });
  });
});

/** rr (AS65000) learns P from a (AS64600) and b (AS64700); c is its iBGP client (next hop self towards c). */
function addPaths(rr?: "rx" | "tx" | "both", c?: "rx" | "tx" | "both"): Lab {
  const lab = new Lab();
  lab.device("rr", 65000);
  lab.device("c", 65000);
  lab.device("a", 64600);
  lab.device("b", 64700);
  lab.peer("a:eth1", "rr:eth1", "198.51.100.0/31");
  lab.peer("b:eth1", "rr:eth2", "198.51.100.2/31");
  lab.p2p("rr:eth3", "c:eth1", "10.0.0.0/31");
  lab.session("rr", "c", "10.0.0.1", 65000, { rrClient: true, families: [{ af: 4, import: all, export: all, nextHopSelf: true, ...(rr && { addPaths: rr }) }] });
  lab.session("c", "rr", "10.0.0.0", 65000, { families: [{ af: 4, import: all, export: all, nextHopSelf: false, ...(c && { addPaths: c }) }] });
  lab.announce("a", P);
  lab.announce("b", P);
  return lab;
}

describe("BGP add-paths (spec §3)", () => {
  test("not negotiated: the client gets the best path only", () => {
    for (const [rr, c] of [[undefined, undefined], ["tx", undefined], [undefined, "rx"], ["rx", "rx"]] as const) {
      const lab = addPaths(rr, c);
      expect(bgpRoutes(computeNet(lab.topology, lab.configs), "c").map((r) => r.bgp!.pathId)).toEqual([undefined]);
    }
  });

  test("tx on the sender, rx on the receiver: every path, numbered per prefix; the best is still chosen", () => {
    const lab = addPaths("tx", "both");
    const n = computeNet(lab.topology, lab.configs);
    const got = bgpRoutes(n, "c");
    expect(got.map((r) => `${r.bgp!.pathId} ${r.bgp!.asPath.join(" ")} ${r.best}`).sort()).toEqual(["1 64600 true", "2 64700 false"]);
    expect(n.sessions.find((s) => s.dev === "c")!.families[0]!.addPaths).toEqual({ local: "both", peer: "tx" });
  });
});

describe("dynamic BGP neighbours (spec §3)", () => {
  test("a range listener spawns dynbgp1, dynbgp2 for neighbours connecting from inside the range with its AS", () => {
    const lab = new Lab();
    lab.device("r1", 65000);
    for (const [d, asn] of [["r2", 65010], ["r3", 65010], ["r4", 65010], ["r5", 65020]] as const) lab.device(d, asn);
    lab.p2p("r1:e2", "r2:e1", "10.0.0.0/31");
    lab.p2p("r1:e3", "r3:e1", "10.0.0.2/31");
    lab.p2p("r1:e4", "r4:e1", "192.168.0.0/31");
    lab.p2p("r1:e5", "r5:e1", "10.0.0.4/31");
    lab.cfg("r1").bgp = { localAs: 65000, sessions: [{ name: "edge", peer: ip("10.0.0.0"), peerAs: 65010, source: null, multihop: false, rrClient: false, range: pfx("10.0.0.0/16"), families: [{ af: 4, import: all, export: all, nextHopSelf: false }] }] };
    lab.session("r2", "r1", "10.0.0.0", 65000);
    lab.session("r3", "r1", "10.0.0.2", 65000);
    lab.session("r4", "r1", "192.168.0.0", 65000);
    lab.session("r5", "r1", "10.0.0.4", 65000);
    lab.announce("r3", P);
    const n = computeNet(lab.topology, lab.configs);
    expect(n.sessions.filter((s) => s.dev === "r1").map((s) => `${s.name} ${s.state} ${s.dynamic ?? "-"} ${formatIp(s.peer)}`)).toEqual(["edge Idle - 10.0.0.0", "dynbgp1 Established edge 10.0.0.1", "dynbgp2 Established edge 10.0.0.3"]);
    expect(n.sessions.find((s) => s.dev === "r4")!.state).toBe("Active");
    expect(n.sessions.find((s) => s.dev === "r5")!.state).toBe("Active");
    expect(bgpRoutes(n, "r1").map((r) => r.proto)).toEqual(["dynbgp2"]);
  });
});

describe("link-local neighbours and default bgp_local_pref (spec §3)", () => {
  test("a session to fe80::… on an interface; its routes resolve and forward over that interface", () => {
    const lab = new Lab();
    lab.device("r1", 65000);
    lab.device("r2", 65010);
    lab.link("r1:eth1", "r2:eth1");
    lab.iface("r1:eth1");
    lab.iface("r2:eth1");
    lab.iface("r2:lo", "2001:db8:9::1/128");
    const ll = (dev: number) => linkLocal(macOf(dev, 1));
    const six = (peer: bigint, peerAs: number) => ({ name: "ll", peer, peerAs, source: null, multihop: false, rrClient: false, iface: "eth1", families: [{ af: 6 as const, import: all, export: all, nextHopSelf: false }] });
    lab.cfg("r1").bgp = { localAs: 65000, sessions: [{ ...six(ll(2), 65010), defaultLocalPref: 150 }] };
    lab.cfg("r2").bgp = { localAs: 65010, sessions: [six(ll(1), 65000)] };
    lab.announce("r2", "2001:db8:9::/48");
    const n = computeNet(lab.topology, lab.configs);
    expect(n.sessions.map((s) => s.state)).toEqual(["Established", "Established"]);
    const r = n.rib.get("r1")!.find((x) => x.source === "bgp")!;
    expect([r.nexthop, r.bgp!.localPref]).toEqual([{ kind: "iface", iface: "eth1", via: ll(2) }, 150]);
    expect(forward(n, "r1", ip("2001:db8:9::1")).outcome).toBe("delivered");
  });
});
