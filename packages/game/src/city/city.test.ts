import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState, type GameEngine } from "../engine.ts";
import { apply, cable, kit, m1Done, panel, port, remoteHands, subjects, until } from "../playkit.ts";
import type { GameState } from "../state.ts";
import { loopback, playerAddrs } from "../world.ts";
import { xcIdOf } from "../business/customers.ts";
import type { Customer } from "../business/types.ts";
import { acqDistances, transferOwnership, unlockAcquisition } from "../acq/index.ts";
import { allUpstreams, carrierViews, lhTo, orderCircuit, quotesOf, setCircuitCut, unlockSecondCity, US_PER_KM, type Circuit, type CityState } from "./index.ts";

/** Unlocks the second city in a running game, as chapter 6 does. */
function unlock(g: GameEngine): CityState {
  const s = decodeState(g.save());
  const city = unlockSecondCity(s);
  g.load(encodeState(s));
  return city;
}

const state = (g: GameEngine): GameState => decodeState(g.save());

describe("unlock", () => {
  test("a new game has no second city; unlocking is seeded, idempotent and leaves the home world alone", () => {
    const s = newState(7);
    expect(s.city2).toBeNull();
    expect(s.dc.datacenters).toHaveLength(1);
    const before = encodeState(newState(7));
    const city = unlockSecondCity(s);
    expect(city.names.city).not.toBe(s.names.city);
    expect(city.names.site).toMatch(/^[a-z]{3}1$/);
    expect(city.names.siteCode).toBe(city.names.site.toUpperCase());
    expect(s.dc.datacenters.at(-1)).toEqual({ id: city.names.site, name: city.names.dc.name, remote: true });
    expect(s.dc.racks.filter((r) => r.dc === city.names.site).map((r) => r.id)).toEqual(city.names.racks);
    expect(city.upstream.label).toBe("C");
    expect(s.names.upstreams.map((u) => u.asn)).not.toContain(city.upstream.asn);
    expect(city.carriers).toHaveLength(3);
    expect(city.carriers.every((c) => c.leadDays >= 10 && c.leadDays <= 20)).toBe(true);
    const mails = s.mail.length;
    expect(unlockSecondCity(s)).toBe(city);
    expect(s.mail).toHaveLength(mails);
    // Same seed, same city; the home world is untouched by the city's own stream.
    expect(unlockSecondCity(newState(7)).names).toEqual(city.names);
    const again = newState(7);
    expect(encodeState(again)).toBe(before);
    // The save round-trips.
    expect(decodeState(encodeState(s)).city2).toEqual(city);
  });

  test("the welcome, the upstream's port and a customer enquiry in the second city arrive by mail", () => {
    const g = createGame();
    g.newGame(3);
    const city = unlock(g);
    const s = state(g);
    expect(subjects(g)).toContain(english(tx("mail.city.dc.subject", { dc: city.names.dc.name })));
    expect(subjects(g)).toContain(english(tx("mail.provisioning.subject", { asn: city.upstream.asn })));
    const c = s.business.customers.at(-1)!;
    expect(c.site).toBe(city.names.site);
    const enquiry = g.view().mail.at(-1)!;
    expect(english(enquiry.body)).toContain(city.names.dc.name);
    // The upstream's cross-connect waits on the remote panel's port 1; its supplier portal is listed.
    expect(s.dc.crossConnects.find((x) => x.id === city.upstream.xc)).toEqual({ id: city.upstream.xc, dc: city.names.site, to: "upstream:C", panelPort: { panel: city.names.panels[0]!, port: 1 } });
    expect(g.suppliersView().map((x) => x.label)).toEqual(["A", "B", "C"]);
    expect(s.finance.contracts.find((k) => k.id === city.transit)?.live).toBeNull();
    expect(g.mapView().cities.map((x) => x.id)).toEqual([s.names.site, city.names.site]);
  });

  test("every physical action in the remote datacenter is a remote hands ticket", () => {
    const g = createGame();
    g.newGame(3);
    const city = unlock(g);
    const r = g.dcAct({ kind: "resetFeed", rack: city.names.racks[0]!, feed: "A" });
    expect(r.kind).toBe("ticket");
  });
});

describe("carrier portal", () => {
  test("quotes scale with distance; the direct route is dearest and fastest", () => {
    const s = newState(11);
    const city = unlockSecondCity(s);
    const q = city.carriers.map((c) => quotesOf(city, c)[0]!);
    expect(q[0]!.km).toBeLessThan(q[1]!.km);
    expect(q[1]!.km).toBeLessThan(q[2]!.km);
    expect(q[0]!.monthly).toBeGreaterThan(q[2]!.monthly);
    for (const x of q) expect(x.rttMs).toBeCloseTo((x.km * US_PER_KM * 2) / 1000, 1);
    const far = { ...city, names: { ...city.names, distanceKm: city.names.distanceKm * 2 } };
    expect(quotesOf(far, city.carriers[0]!)[0]!.monthly).toBeGreaterThan(q[0]!.monthly);
    const views = carrierViews(s);
    expect(views.map((v) => v.site)).toEqual(city.carriers.map((c) => `portal.${c.domain}`));
    expect(views[0]!.routes.map((r) => r.route)).toEqual(["city"]);
    expect(views[0]!.routes[0]!.quotes.map((x) => x.speed)).toEqual(["10G", "100G"]);
    expect(carrierViews(newState(11))).toEqual([]);
  });

  test("once the acquired site is the player's, carriers sell home and second city to it, priced by real distances", () => {
    const s = newState(7);
    const city = unlockSecondCity(s);
    unlockAcquisition(s);
    expect(carrierViews(s)[0]!.routes.map((r) => r.route)).toEqual(["city"]);
    expect(() => orderCircuit(s, city.carriers[0]!.short, "10G", "home-acq")).toThrow("We do not reach that datacenter of yours yet");
    transferOwnership(s);
    const a = s.acq!;
    const km = acqDistances(s.seed, s.names);
    // A triangle: no side longer than the other two together.
    expect(km.home + km.city).toBeGreaterThanOrEqual(city.names.distanceKm);
    expect(Math.abs(km.home - km.city)).toBeLessThanOrEqual(city.names.distanceKm);
    const routes = carrierViews(s)[0]!.routes;
    expect(routes.map((r) => [r.route, r.aEnd, r.bEnd, r.distanceKm])).toEqual([
      ["city", s.names.dc.name, city.names.dc.name, city.names.distanceKm],
      ["home-acq", s.names.dc.name, a.names.dc.name, km.home],
      ["city-acq", city.names.dc.name, a.names.dc.name, km.city],
    ]);
    const c = orderCircuit(s, city.carriers[0]!.short, "10G", "city-acq");
    expect(c.route).toBe("city-acq");
    expect(c.km).toBe(routes[2]!.quotes[0]!.km);
    const xa = s.dc.crossConnects.find((x) => x.id === c.xcA)!;
    const xb = s.dc.crossConnects.find((x) => x.id === c.xcB)!;
    expect([xa.dc, xa.to]).toEqual([city.names.site, lhTo(c.id, "a")]);
    expect([xb.dc, xb.to, xb.panelPort]).toEqual([a.names.site, lhTo(c.id, "b"), { panel: a.names.panel, port: 48 }]);
    expect(xb.id.startsWith(`XC-${a.names.siteCode}-`)).toBe(true);
    expect(carrierViews(s)[0]!.circuits.map((x) => x.route)).toEqual(["city-acq"]);
  });

  test("an order charges setup, signs the contract and reserves a cross-connect in each datacenter, with LOA mails", () => {
    const g = createGame();
    g.newGame(5);
    expect(() => g.carrierOrder("RLF", "10G")).toThrow("no second datacenter");
    const city = unlock(g);
    const carrier = city.carriers[1]!;
    expect(() => g.carrierOrder("NOPE", "10G")).toThrow("NOPE is not a carrier");
    expect(() => g.carrierOrder(carrier.short, "40G" as "10G")).toThrow("40G is not a circuit speed");
    const cash = g.view().cash;
    const view = g.carrierOrder(carrier.short, "10G").find((v) => v.short === carrier.short)!;
    const q = view.routes[0]!.quotes[0]!;
    expect(g.view().cash).toBe(cash - q.setup);
    const s = state(g);
    const c = s.city2!.circuits[0]!;
    expect(view.circuits.map((x) => x.id)).toEqual([c.id]);
    expect(c.latencyUs).toBe(q.km * US_PER_KM);
    const a = s.dc.crossConnects.find((x) => x.id === c.xcA)!;
    const b = s.dc.crossConnects.find((x) => x.id === c.xcB)!;
    expect([a.dc, a.to]).toEqual([s.names.site, lhTo(c.id, "a")]);
    expect([b.dc, b.to]).toEqual([city.names.site, lhTo(c.id, "b")]);
    expect(a.panelPort).toEqual({ panel: s.names.panels[0]!, port: 24 });
    expect(b.panelPort).toEqual({ panel: city.names.panels[0]!, port: 24 });
    const contract = s.finance.contracts.find((k) => k.id === c.contract)!;
    expect([contract.counterparty, contract.live, Math.round(contract.commitMbps * contract.commitRate)]).toEqual([carrier.name, null, q.monthly]);
    expect(subjects(g).slice(-3)).toEqual([
      english(tx("mail.circuit.order.subject", { circuit: c.id, speed: "10G", a: s.names.dc.name, b: city.names.dc.name })),
      english(tx("mail.circuit.loa.subject", { circuit: c.id, end: "A", dc: s.names.dc.name })),
      english(tx("mail.circuit.loa.subject", { circuit: c.id, end: "B", dc: city.names.dc.name })),
    ]);
    // A second order takes the next free ports.
    const s2 = state(g);
    orderCircuit(s2, carrier.short, "100G");
    expect(s2.dc.crossConnects.find((x) => x.id === s2.city2!.circuits[1]!.xcA)?.panelPort).toEqual({ panel: s.names.panels[0]!, port: 23 });
  });

  test("long-haul cross-connect numbers never meet a customer's, nor one already in use", () => {
    const s = newState(5);
    const city = unlockSecondCity(s);
    const carrier = city.carriers[0]!;
    const customerXcs = new Set(Array.from({ length: 200 }, (_, n) => xcIdOf(s.names, { id: `c${n + 1}` } as Customer)));
    // A stray cross-connect already holds the first long-haul number at home: the order takes the next one.
    const fresh = newState(5);
    unlockSecondCity(fresh);
    const first = orderCircuit(fresh, carrier.short, "10G").xcA;
    s.dc.crossConnects.push({ id: first, dc: s.names.site, to: "customer:c99", panelPort: null });
    const c = orderCircuit(s, carrier.short, "10G");
    expect(c.xcA).not.toBe(first);
    for (const x of [c.xcA, c.xcB]) expect(customerXcs.has(x)).toBe(false);
    expect(s.dc.crossConnects.filter((x) => x.id === c.xcA)).toHaveLength(1);
  });
});

const net = (iface: string, v4: string, v6: string) => `[Match]\nName=${iface}\n\n[Network]\nAddress=${v4}\nAddress=${v6}\n`;

describe("long-haul backbone", () => {
  test("a remote router reached over a long-haul circuit: OSPF, iBGP, latency from distance, the map", () => {
    const g = m1Done(2);
    const k = kit(g);
    const city = unlock(g);
    const n = state(g).names;
    const r2 = `br1.${city.names.site}`;
    const lo1 = loopback(n, 1);
    const lo2 = loopback(n, 4);
    const lr = { kind: "optic" as const, optic: "SFP+-10G-LR" as const };
    const smf = { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 };
    g.order(city.names.site, [{ item: { kind: "device", model: "r-small" }, qty: 1 }, { item: lr, qty: 2 }, { item: smf, qty: 2 }]);
    g.order(n.site, [{ item: lr, qty: 1 }, { item: smf, qty: 1 }]);
    until(g, "Order o2 delivered");
    const carrier = city.carriers[0]!;
    g.carrierOrder(carrier.short, "10G");
    const c: Circuit = state(g).city2!.circuits[0]!;
    const xcB = state(g).dc.crossConnects.find((x) => x.id === c.xcB)!.panelPort!;
    const xcA = state(g).dc.crossConnects.find((x) => x.id === c.xcA)!.panelPort!;

    // Home: patched at once. Remote: rack the router first, then power, optics and patches, all by ticket.
    g.dcAct({ kind: "insertOptic", dev: k.r1, port: "eth3", optic: "SFP+-10G-LR" });
    g.dcAct(cable("lhA", port(k.r1, "eth3"), panel(xcA.panel, xcA.port)));
    expect(g.dcAct({ kind: "install", dev: r2, model: "r-small", rack: city.names.racks[0]!, u: 20 }).kind).toBe("ticket");
    for (let i = 0; i < 4 && !state(g).dc.devices.some((d) => d.id === r2 && d.rack !== null); i++) g.endDay();
    remoteHands(g, r2, [
      { kind: "power", dev: r2, psu: 0, feed: "A" },
      { kind: "power", dev: r2, psu: 1, feed: "B" },
      { kind: "insertOptic", dev: r2, port: "eth1", optic: "SFP+-10G-LR" },
      { kind: "insertOptic", dev: r2, port: "eth3", optic: "SFP+-10G-LR" },
      cable("lhB", port(r2, "eth3"), panel(xcB.panel, xcB.port)),
      cable("upC", port(r2, "eth1"), panel(city.names.panels[0]!, 1)),
    ]);
    // Dark until the carrier hands the circuit over.
    expect(g.dcView().links.find((l) => l.key.startsWith(`${k.r1}:eth3|`))?.reason).toBe("low light");
    expect(g.mapView().links.some((l) => l.longHaul)).toBe(false);
    const live = english(tx("mail.circuit.live.subject", { circuit: c.id }));
    for (let i = 0; i < 40 && !subjects(g).includes(live); i++) g.endDay();
    expect(state(g).city2!.circuits[0]!.delivered).toBe(c.dueDay);
    expect(g.dcView().links.find((l) => l.key.startsWith(`${k.r1}:eth3|`))?.up).toBe(true);
    expect(state(g).finance.contracts.find((x) => x.id === c.contract)?.live).toBe(c.dueDay);

    const u = city.upstream;
    const pu = playerAddrs(u);
    const ospf = (lo: string) => `
protocol direct { ipv4; ipv6; interface "lo"; }
protocol ospf v2 backbone { area 0 { interface "eth3" { cost 100; }; interface "lo" { stub; }; }; }
protocol bgp ibgp { local as ${n.asn}; neighbor ${lo} as ${n.asn}; source address ${lo === lo2.v4 ? lo1.v4 : lo2.v4}; ipv4 { import all; export all; next hop self; }; }
`;
    apply(g, k.r1, { "/etc/systemd/network/30-eth3.network": net("eth3", "10.0.13.0/31", "fd00:13::/127"), "/etc/bird/bird.conf": k.birdAB(200) + ospf(lo2.v4) });
    apply(g, r2, {
      "/etc/systemd/network/05-lo.network": net("lo", `${lo2.v4}/32`, `${lo2.v6}/128`),
      "/etc/systemd/network/10-eth1.network": net("eth1", `${pu.v4}/31`, `${pu.v6}/127`),
      "/etc/systemd/network/30-eth3.network": net("eth3", "10.0.13.1/31", "fd00:13::1/127"),
      "/etc/bird/bird.conf": `router id ${lo2.v4};
protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol static { ipv4; route ${n.prefix4} blackhole; }
filter announce { if source = RTS_STATIC then accept; reject; }
protocol bgp ${u.id} { local as ${n.asn}; neighbor ${pu.peer4} as ${u.asn}; ipv4 { import all; export filter announce; }; }
${ospf(lo1.v4)}`,
    });
    const s = state(g);
    const birdc = (dev: string, cmd: string) => g.shell(dev, "t", cmd).output;
    expect(birdc(k.r1, "birdc show ospf neighbors")).toContain("Full");
    expect(birdc(r2, "birdc show protocols")).toMatch(/ibgp\s+BGP\s+---\s+up\s+\S+\s+Established/);
    expect(birdc(r2, "birdc show protocols")).toMatch(new RegExp(`${u.id}\\s+BGP\\s+---\\s+up\\s+\\S+\\s+Established`));
    // Ping and traceroute show the circuit's round trip.
    const rtt = (c.latencyUs * 2) / 1000;
    const ping = birdc(k.r1, `ping -c 1 ${lo2.v4}`);
    const ms = Number(/time=([\d.]+) ms/.exec(ping)![1]);
    expect(ms).toBeGreaterThanOrEqual(rtt);
    expect(ms).toBeLessThan(rtt + 1);
    expect(birdc(k.r1, `traceroute ${lo2.v4}`)).toContain(lo2.v4);
    // The second city's upstream reaches the player through the backbone; its billing starts the next morning.
    expect(s.world.topology.links.some((l) => l.up && l.a.dev === r2 && l.b.dev === u.id)).toBe(true);
    g.endDay();
    expect(state(g).finance.contracts.find((x) => x.id === city.transit)?.live).not.toBeNull();

    // The map: two cities, the remote router in the second, one long-haul link carrying the city's inbound traffic.
    const map = g.mapView();
    expect(map.devices.find((d) => d.id === r2)?.site).toBe(city.names.site);
    expect(map.sites.find((x) => x.id === city.names.site)?.city).toBe(city.names.site);
    expect(map.sites.find((x) => x.id === `upstream:${u.id}`)?.city).toBe(city.names.site);
    const lh = map.links.filter((l) => l.longHaul);
    expect(lh).toHaveLength(1);
    expect(lh[0]!.longHaul).toEqual({ circuit: c.id, carrier: carrier.short, km: c.km, rttMs: Math.round((c.latencyUs * 2) / 100) / 10 });
    expect(lh[0]!.up).toBe(true);
    expect(lh[0]!.ab + lh[0]!.ba).toBeGreaterThan(0);
    expect(allUpstreams(state(g)).map((x) => x.id)).toContain(u.id);

    // A cut takes the circuit down at both ends.
    const cut = state(g);
    setCircuitCut(cut, c.id, true);
    g.load(encodeState(cut));
    g.endDay();
    expect(g.mapView().links.find((l) => l.longHaul)?.up).toBe(false);
    expect(g.dcView().links.find((l) => l.key.startsWith(`${r2}:eth3|`))?.reason).toBe("low light");
  });
});
