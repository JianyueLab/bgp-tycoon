import { describe, expect, test } from "bun:test";
import { english, TextError } from "@bgp-tycoon/i18n";
import { formatIp, formatPrefix, parseIp, type NetState } from "@bgp-tycoon/net";
import { decodeState, encodeState } from "../codec.ts";
import { applyConfig, netOf } from "../business/testkit.ts";
import type { GameEngine } from "../engine.ts";
import { kit, m1Done, namesOf } from "../playkit.ts";
import type { WorldNames } from "../world/names.ts";
import { fabricId, lanHost, memberId, playerHost, routeServerConf, rsAddrs } from "./index.ts";

const SEED = 4;
const subjects = (g: GameEngine) => g.view().mail.map((m) => english(m.subject));
const bgpRoute = (net: NetState, dev: string, prefix: string) => (net.rib.get(dev) ?? []).find((r) => r.source === "bgp" && formatPrefix(r.prefix) === prefix);
const session = (net: NetState, dev: string, name: string) => net.sessions.find((x) => x.dev === dev && x.name === name);

function until(g: GameEngine, done: () => boolean, max = 15): void {
  for (let i = 0; i < max && !done(); i++) g.endDay();
  expect(done()).toBe(true);
}

/** The player's networkd file for the IX port on eth4. */
const lanNetwork = (n: WorldNames) => {
  const a = lanHost(n, playerHost(n));
  return `[Match]\nName=eth4\n\n[Network]\nAddress=${a.v4}/24\nAddress=${a.v6}/64\n`;
};
/** BGP sessions in both families to the route servers or a member at host addresses; peering beats transit (local-pref 300 over 200). */
const sessions = (n: WorldNames, name: string, peer: { v4: string; v6: string }, asn: number) => `
protocol bgp ${name} { local as ${n.asn}; neighbor ${peer.v4} as ${asn}; ipv4 { import filter { bgp_local_pref = 300; accept; }; export filter announce; }; }
protocol bgp ${name}_v6 { local as ${n.asn}; neighbor ${peer.v6} as ${asn}; ipv6 { import filter { bgp_local_pref = 300; accept; }; export filter announce; }; }
`;

/** M1 done, an LR optic and a cable delivered, the IX port applied for on the first router's eth4, patched and live. */
function livePort(): GameEngine {
  const g = m1Done(SEED);
  const n = namesOf(g);
  const r1 = n.routers[0]!;
  g.order(n.site, [
    { item: { kind: "optic", optic: "SFP+-10G-LR" }, qty: 1 },
    { item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 1 },
  ]);
  const v = g.ixApplyPort(r1, "eth4", "10G");
  const xc = v.port!.xc;
  g.dcAct({ kind: "crossConnect", xc, panelPort: { panel: n.panels[0]!, port: 7 } });
  until(g, () => g.dcView().tickets.every((t) => t.done) && g.dcView().orders.every((o) => o.delivered));
  const landed = g.dcView().dc.crossConnects.find((x) => x.id === xc)!.panelPort!;
  g.dcAct({ kind: "insertOptic", dev: r1, port: "eth4", optic: "SFP+-10G-LR" });
  g.dcAct({ kind: "cable", id: "c-ix", a: { kind: "port", dev: r1, port: "eth4" }, b: { kind: "panel", ...landed }, fibre: "SMF", lengthM: 3 });
  g.endDay();
  return g;
}

/** The player's bird.conf after M1 plus sessions to both route servers. */
const withRouteServers = (g: GameEngine) => {
  const n = namesOf(g);
  return kit(g).birdAB(200) + sessions(n, "rs1", rsAddrs(n, 1), n.ix.rsAsn) + sessions(n, "rs2", rsAddrs(n, 2), n.ix.rsAsn);
};

describe("IX world", () => {
  const s = decodeState((() => {
    const g = m1Done(SEED);
    return g.save();
  })());
  const n = s.names;

  test("8–12 members on the fabric with their own prefixes; one restrictive, two selective", () => {
    expect(n.ix.members.length).toBeGreaterThanOrEqual(8);
    expect(n.ix.members.length).toBeLessThanOrEqual(12);
    expect(n.ix.members.map((m) => m.policy).slice(0, 3)).toEqual(["restrictive", "selective", "selective"]);
    const fabric = s.world.topology.devices.find((d) => d.id === fabricId(n))!;
    expect(fabric.bridge).toBe(true);
    for (const m of n.ix.members) {
      expect(s.world.topology.links.some((l) => l.a.dev === fabric.id && l.b.dev === memberId(n, m) && l.up)).toBe(true);
      expect(s.world.ai.find((d) => d.id === memberId(n, m))!.config.originate.map(formatPrefix)).toEqual([m.prefix4, m.prefix6]);
    }
  });

  test("the route servers run BIRD with rs client sessions and IRR prefix filters, and carry members' routes", () => {
    const conf = routeServerConf(n, 1, null);
    const m = n.ix.members.find((x) => x.routeServer)!;
    expect(conf).toContain(`neighbor ${lanHost(n, m.host).v4} as ${m.asn};\n  rs client;`);
    expect(conf).toContain(`import where net ~ [ ${m.prefix4} ] && bgp_path ~ [= ${m.asn} =];`);
    const net = netOf(m1Done(SEED));
    const rs = s.world.ai.find((d) => d.role === "routeserver")!.id;
    for (const x of n.ix.members.filter((y) => y.routeServer)) expect(session(net, rs, `as${x.asn}_v4`)?.state).toBe("Established");
    // A member learns another member's route with the route server out of the path and the origin's next hop.
    const [a, b] = n.ix.members.filter((y) => y.routeServer) as [typeof m, typeof m];
    expect(bgpRoute(net, memberId(n, b), a.prefix4)?.bgp).toMatchObject({ asPath: [a.asn], nextHop: parseIp(lanHost(n, a.host).v4) });
  });
});

describe("IX portal on the real network", () => {
  test("port application: setup fee, LAN addresses, cross-connect to order, route servers configured; live once patched", () => {
    const g = m1Done(SEED);
    const n = namesOf(g);
    const r1 = n.routers[0]!;
    const cash = g.view().cash;
    expect(() => g.ixRequestPeering(n.ix.members[3]!.asn)).toThrow(TextError);
    const v = g.ixApplyPort(r1, "eth4", "10G");
    const a = lanHost(n, playerHost(n));
    expect(v.port).toEqual({ speed: "10G", dev: r1, iface: "eth4", v4: `${a.v4}/24`, v6: `${a.v6}/64`, xc: v.port!.xc, applied: g.view().day, live: null });
    expect(v.member).toBe(true);
    expect(g.view().cash).toBe(cash - 500);
    expect(g.dcView().dc.crossConnects.find((x) => x.id === v.port!.xc)).toMatchObject({ to: "ix:port", panelPort: null });
    expect(english(g.view().mail.at(-1)!.body)).toContain(`${a.v4}/24`);
    expect(() => g.ixApplyPort(r1, "eth5", "10G")).toThrow(TextError);
    const s = decodeState(g.save());
    const rs = s.world.ai.find((d) => d.role === "routeserver")!;
    expect(rs.config.bgp!.sessions.filter((x) => x.peerAs === n.asn).map((x) => [formatIp(x.peer), x.rsClient])).toEqual([
      [a.v4, true],
      [a.v6, true],
    ]);
    expect(decodeState(encodeState(s)).ix).toEqual(s.ix);
  });

  test("a route-server session carries the members' routes to the player, and peering takes a share of traffic", () => {
    const g = livePort();
    const n = namesOf(g);
    const r1 = n.routers[0]!;
    expect(subjects(g)).toContain(`${n.ix.short} port is live`);
    expect(g.ixView().port!.live).not.toBeNull();
    expect(g.ixView().peeringShare).toBe(0);
    applyConfig(g, r1, { "/etc/systemd/network/40-eth4.network": lanNetwork(n), "/etc/bird/bird.conf": withRouteServers(g) });
    const net = netOf(g);
    expect(session(net, r1, "rs1")?.state).toBe("Established");
    expect(session(net, r1, "rs2_v6")?.state).toBe("Established");
    for (const m of n.ix.members.filter((x) => x.routeServer)) {
      const r = bgpRoute(net, r1, m.prefix4)!;
      expect(r.bgp).toMatchObject({ asPath: [m.asn], nextHop: parseIp(lanHost(n, m.host).v4) });
      expect(r.best).toBe(true);
    }
    // The route servers take the player's IRR-registered prefix and pass it on to the members.
    const member = n.ix.members.find((x) => x.routeServer)!;
    expect(bgpRoute(net, memberId(n, member), n.prefix4)?.bgp?.asPath).toEqual([n.asn]);
    // Members off the route servers are not learned over the IX: only through transit.
    expect(bgpRoute(net, r1, n.ix.members[0]!.prefix4)?.bgp?.asPath).toEqual([n.upstreams[1]!.asn, n.ix.members[0]!.asn]);
    // The route-server members' traffic now comes over the IX port instead of transit.
    g.endDay();
    const sample = g.monitorView().samples.at(-1)!;
    const ixLink = Object.entries(sample.links).find(([k]) => k.includes(`|${fabricId(n)}:`))![1];
    expect(ixLink.ba).toBe(n.ix.members.filter((x) => x.routeServer).reduce((t, x) => t + x.mbps, 0));
    expect(g.ixView().peeringShare).toBeGreaterThan(0.1);
  });

  test("a bilateral session comes up after the member accepts", () => {
    const g = livePort();
    const n = namesOf(g);
    const r1 = n.routers[0]!;
    const m = n.ix.members[3]!;
    expect([m.policy, m.routeServer]).toEqual(["open", false]);
    g.ixRequestPeering(m.asn);
    expect(() => g.ixRequestPeering(m.asn)).toThrow(TextError);
    expect(g.ixView().requests.find((r) => r.direction === "out")).toMatchObject({ asn: m.asn, status: "pending" });
    until(g, () => subjects(g).includes(`Peering with ${m.name}: accepted`));
    expect(g.ixView().requests.find((r) => r.direction === "out")).toMatchObject({ asn: m.asn, status: "accepted", reason: null });
    applyConfig(g, r1, { "/etc/systemd/network/40-eth4.network": lanNetwork(n), "/etc/bird/bird.conf": kit(g).birdAB(200) + sessions(n, "peer1", lanHost(n, m.host), m.asn) });
    const net = netOf(g);
    expect(session(net, r1, "peer1")?.state).toBe("Established");
    expect(session(net, r1, "peer1_v6")?.state).toBe("Established");
    expect(bgpRoute(net, r1, m.prefix4)?.bgp?.asPath).toEqual([m.asn]);
    expect(bgpRoute(net, r1, m.prefix6)?.best).toBe(true);
    // The member filters the player by IRR data: the player's registered prefix gets through.
    expect(bgpRoute(net, memberId(n, m), n.prefix4)?.bgp?.asPath).toEqual([n.asn]);
  });

  test("a selective member declines a small network; a restrictive one declines too", () => {
    const g = livePort();
    const n = namesOf(g);
    const [restrictive, selective] = n.ix.members as [WorldNames["ix"]["members"][number], WorldNames["ix"]["members"][number]];
    expect(selective.policy).toBe("selective");
    g.ixRequestPeering(selective.asn);
    g.ixRequestPeering(restrictive.asn);
    until(g, () => subjects(g).includes(`Peering with ${selective.name}: declined`));
    const out = g.ixView().requests.filter((r) => r.direction === "out");
    expect(out.map((r) => [r.asn, r.status, r.reason && english(r.reason)])).toEqual([
      [selective.asn, "declined", "your traffic is below their threshold"],
      [restrictive.asn, "declined", "restrictive policy"],
    ]);
    expect(english(g.view().mail.find((m) => english(m.subject) === `Peering with ${selective.name}: declined`)!.body)).toContain(`${selective.minMbps} Mbps`);
    // Neither configured a session towards the player.
    const s = decodeState(g.save());
    expect(s.world.ai.find((d) => d.id === memberId(n, selective))!.config.bgp!.sessions.some((x) => x.peerAs === n.asn)).toBe(false);
    // A declined member can be asked again.
    expect(() => g.ixRequestPeering(selective.asn)).not.toThrow();
  });
});
