import { describe, expect, test } from "bun:test";
import { updatePacketSize } from "./bgp.ts";
import { computeNet } from "./compute.ts";
import { emptyAttrs } from "./filter.ts";
import { ip, Lab, pfx } from "./scenarios/lab.ts";
import { routeFlows } from "./traffic.ts";


/** r1 (AS64512, MTU `mtu1`) announces `n` /24s to r2 (AS64600, MTU 1400) over eBGP. */
function pair(n: number, mtu1 = 1500) {
  const lab = new Lab();
  lab.device("r1", 64512);
  lab.device("r2", 64600);
  lab.peer("r1:eth1", "r2:eth1", "198.51.100.0/31");
  lab.cfg("r1").interfaces[0]!.mtu = mtu1;
  lab.cfg("r2").interfaces[0]!.mtu = 1400;
  for (let i = 0; i < n; i++) lab.announce("r1", `10.${i >> 8}.${i & 255}.0/24`);
  return computeNet(lab.topology, lab.configs);
}

describe("BGP over a link whose MTUs differ (spec §2 MTU)", () => {
  test("small tables pass: OPEN, keepalives and small UPDATEs fit", () => {
    const n = pair(4);
    expect(n.sessions.map((s) => s.state)).toEqual(["Established", "Established"]);
    expect(n.rib.get("r2")!.filter((r) => r.source === "bgp")).toHaveLength(4);
  });

  test("an UPDATE larger than the path MTU stalls: hold timer on the receiver, NOTIFICATION to the sender, no routes", () => {
    const n = pair(400);
    expect(n.sessions.map((s) => `${s.dev} ${s.state} ${JSON.stringify(s.info)}`)).toEqual(['r1 Active {"code":"holdTimer","side":"remote"}', 'r2 Active {"code":"holdTimer","side":"local"}']);
    expect(n.rib.get("r2")!.filter((r) => r.source === "bgp")).toEqual([]);
  });

  test("the same table over equal MTUs is fine", () => {
    expect(pair(400, 1400).sessions.map((s) => s.state)).toEqual(["Established", "Established"]);
  });

  test("UPDATE size: header, attributes as encoded, one byte plus the prefix bytes per route, IP and TCP", () => {
    const attrs = { ...emptyAttrs(), origin: "igp" as const, asPath: [64512], nextHop: 0xc6336400 };
    const adv = ["10.0.0.0/24", "10.0.1.0/24", "10.0.2.0/24", "10.0.3.0/24"].map((p) => ({ prefix: pfx(p), attrs }));
    // 23 header + ORIGIN 4 + AS_PATH 9 + NEXT_HOP 7 + 4 * 4 NLRI + 40.
    expect(updatePacketSize(adv, 4, false, 40)).toBe(99);
    // iBGP adds LOCAL_PREF (7); a different path is a second UPDATE, not a bigger one.
    expect(updatePacketSize(adv, 4, true, 40)).toBe(106);
    expect(updatePacketSize([...adv, { prefix: pfx("10.9.0.0/16"), attrs: { ...attrs, asPath: [64512, 1] } }], 4, false, 40)).toBe(99);
    expect(updatePacketSize([], 4, false, 40)).toBe(0);
  });
});

describe("throughput over a link whose MTUs differ (spec §2 MTU)", () => {
  test("towards the smaller MTU only small frames pass; the other way carries everything", () => {
    const lab = new Lab();
    lab.device("r1");
    lab.device("r2");
    lab.p2p("r1:eth1", "r2:eth1", "10.0.0.0/31");
    lab.cfg("r2").interfaces[0]!.mtu = 1400;
    const t = routeFlows(computeNet(lab.topology, lab.configs), [
      { src: "r1", dst: ip("10.0.0.1"), mbps: 100 },
      { src: "r2", dst: ip("10.0.0.0"), mbps: 100 },
    ]);
    const l = t.links[0]!;
    expect([l.aToB, l.bToA, l.offeredAToB, l.lostAToB!].map(Math.round)).toEqual([30, 100, 100, 70]);
    expect(l.lostBToA).toBeUndefined();
    expect(t.flows.map((f) => Math.round(f.delivered))).toEqual([30, 100]);
  });
});
