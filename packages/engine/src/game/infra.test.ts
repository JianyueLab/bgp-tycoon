import { describe, expect, test } from "bun:test";
import { containsIp, linkPair, prefixOf, type Router } from "@bgp-tycoon/core";
import { infra4, infra6 } from "../world/ases.ts";
import { cityDistanceKm } from "../world/geo.ts";
import { applyAction } from "./actions.ts";
import { METRO_SETUP, routerPowerMonthly, XCONNECT_MONTHLY, XCONNECT_SETUP } from "./balance.ts";
import { createEngine, netOf, type Engine } from "./engine.ts";
import { cityOf, downPlayerSessions, expectConsistentWorld, expectRejected, home, playerRouters, routerIn } from "./testkit.ts";

const SEED = "infra-0";
const fresh = () => createEngine(SEED, "hard");
const player = (e: Engine) => e.state.world.ases.find((a) => a.asn === e.state.world.playerAsn)!;
const iface = (r: Router, name: string) => r.interfaces.find((i) => i.name === name)!;

/** A city with at least two datacenters, its first two datacenters. */
function twoDcCity(e: Engine): [number, number] {
  const dcs = e.state.world.datacenters;
  const c = dcs.find((d) => dcs.filter((x) => x.city === d.city).length >= 2)!.city;
  const [a, b] = dcs.filter((d) => d.city === c);
  return [a!.id, b!.id];
}

describe("racks and routers", () => {
  test("rentRack adds a rack without a one-off cost or a network change", () => {
    const e = fresh();
    const { cash, netVersion } = e.state;
    applyAction(e, { type: "rentRack", datacenter: 0 });
    expect(e.state.racks.at(-1)).toEqual({ datacenter: 0, since: 0, monthlyCents: 225_000 });
    expect(e.state.cash).toBe(cash);
    expect(e.state.netVersion).toBe(netVersion);
  });

  test("buyRouter pays the price, adds a router with player loopbacks and bumps netVersion", () => {
    const e = fresh();
    const h = home(e);
    const { cash, netVersion } = e.state;
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    const r = playerRouters(e.state.world)[1]!;
    expect(r.hostname).toBe(h.hostname.replace(/^br1\./, "br2."));
    expect(r.model).toBe("small");
    expect(r.interfaces.map((i) => i.name)).toEqual(["lo"]);
    expect(containsIp(infra4(player(e)), r.loopback4)).toBe(true);
    expect(containsIp(infra6(player(e)), r.loopback6)).toBe(true);
    expect(r.loopback4).not.toEqual(h.loopback4);
    expect(e.state.cash).toBe(cash - 800_000);
    expect(e.state.ledger.at(-1)).toEqual({ day: 0, category: "router", text: `Router ${r.hostname} (small)`, cents: -800_000 });
    expect(e.state.routers.at(-1)).toEqual({ router: r.id, since: 0, purchaseCents: 800_000, monthlyCents: routerPowerMonthly("small") });
    expect(routerPowerMonthly("small")).toBe(2430);
    expect(e.state.netVersion).toBeGreaterThan(netVersion);
    expectConsistentWorld(e.state.world);
  });

  test("buyRouter rejections leave the state unchanged", () => {
    const e = fresh();
    const h = home(e);
    const other = e.state.world.datacenters.find((d) => d.id !== h.datacenter)!.id;
    expectRejected(e, () => applyAction(e, { type: "buyRouter", datacenter: other, model: "small" }), /Rent a rack/);
    expectRejected(e, () => applyAction(e, { type: "buyRouter", datacenter: 9999, model: "small" }), /No datacenter/);
    expectRejected(e, () => applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "huge" as "small" }), /Unknown router model/);
    for (let k = 0; k < 3; k++) applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    expectRejected(e, () => applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" }), /full/);
    applyAction(e, { type: "rentRack", datacenter: h.datacenter });
    e.state.cash = 100;
    expectRejected(e, () => applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" }), /Not enough cash/);
  });

  test("sellRouter refunds half, renumbers later routers and remaps circuits", () => {
    const e = fresh();
    const h = home(e);
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    const [, mid, last] = playerRouters(e.state.world);
    applyAction(e, { type: "orderCircuit", a: h.id, b: last!.id, mbps: 10_000 });
    expectRejected(e, () => applyAction(e, { type: "sellRouter", router: last!.id }), /interfaces/);
    expectRejected(e, () => applyAction(e, { type: "sellRouter", router: 0 === h.id ? 1 : 0 }), /not one of your routers/);
    const cash = e.state.cash;
    const lastHost = last!.hostname;
    applyAction(e, { type: "sellRouter", router: mid!.id });
    expect(e.state.cash).toBe(cash + 400_000);
    const moved = e.state.world.routers.find((r) => r.hostname === lastHost)!;
    expect(moved.id).toBe(last!.id - 1);
    expect(e.state.routers.map((o) => o.router)).toEqual([h.id, moved.id]);
    const link = e.state.world.links[e.state.circuits[0]!.link]!;
    expect(link.b.router).toBe(moved.id);
    expectConsistentWorld(e.state.world);
  });

  test("the last router cannot be sold", () => {
    const e = fresh();
    expectRejected(e, () => applyAction(e, { type: "sellRouter", router: home(e).id }), /last router/);
  });

  test("the free starting router sells for nothing; every later router is renumbered", () => {
    const e = fresh();
    const h = home(e);
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    const bought = playerRouters(e.state.world)[1]!.hostname;
    const cash = e.state.cash;
    applyAction(e, { type: "sellRouter", router: h.id });
    expect(e.state.cash).toBe(cash);
    expect(e.state.ledger.at(-1)).toMatchObject({ category: "router", cents: 0 });
    expect(playerRouters(e.state.world).map((r) => r.hostname)).toEqual([bought]);
    expect(e.state.routers.map((o) => o.router)).toEqual([playerRouters(e.state.world)[0]!.id]);
    expectConsistentWorld(e.state.world);
  });

  test("releaseRack only when the routers still fit", () => {
    const e = fresh();
    const h = home(e);
    expectRejected(e, () => applyAction(e, { type: "releaseRack", datacenter: h.datacenter }), /need that rack/);
    applyAction(e, { type: "rentRack", datacenter: h.datacenter });
    applyAction(e, { type: "releaseRack", datacenter: h.datacenter });
    expect(e.state.racks.length).toBe(1);
  });
});

describe("circuits", () => {
  test("a cross-connect: setup fee, monthly price, next free interfaces, /31 and /127 from the player's range", () => {
    const e = fresh();
    const h = home(e);
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    const r = playerRouters(e.state.world)[1]!;
    const cash = e.state.cash;
    applyAction(e, { type: "orderCircuit", a: h.id, b: r.id, mbps: 10_000 });
    const w = e.state.world;
    const link = w.links.at(-1)!;
    expect(link).toMatchObject({ kind: "xconnect", a: { router: h.id, iface: "eth0" }, b: { router: r.id, iface: "eth0" }, capacityMbps: 10_000, latencyUs: 50, up: true });
    expect(e.state.circuits).toEqual([{ link: link.id, kind: "xconnect", purpose: "backbone", mbps: 10_000, km: 0, since: 0, setupCents: XCONNECT_SETUP, monthlyCents: XCONNECT_MONTHLY }]);
    expect(e.state.cash).toBe(cash - XCONNECT_SETUP);
    const a = iface(w.routers[h.id]!, "eth0");
    const b = iface(w.routers[r.id]!, "eth0");
    expect(a.v4!.len).toBe(31);
    expect(a.v6!.len).toBe(127);
    expect(linkPair(prefixOf(a.v4!.addr, 31))).toEqual([a.v4!.addr, b.v4!.addr]);
    expect(linkPair(prefixOf(a.v6!.addr, 127))).toEqual([a.v6!.addr, b.v6!.addr]);
    expect(containsIp(infra4(player(e)), a.v4!.addr)).toBe(true);
    expect(a.speedMbps).toBe(10_000);
    expect(a.ll6).not.toBeNull();
    expectConsistentWorld(w);
  });

  test("a metro circuit between datacenters of one city", () => {
    const e = fresh();
    const [d1, d2] = twoDcCity(e);
    const a = routerIn(e, d1);
    const b = routerIn(e, d2);
    const cash = e.state.cash;
    applyAction(e, { type: "orderCircuit", a: a.id, b: b.id, mbps: 25_000 });
    expect(e.state.circuits.at(-1)).toMatchObject({ kind: "metro", mbps: 25_000, setupCents: METRO_SETUP, monthlyCents: 3 * 225_000 });
    expect(e.state.world.links.at(-1)).toMatchObject({ kind: "metro", latencyUs: 500 });
    expect(e.state.cash).toBe(cash - METRO_SETUP);
    // 1G costs a tenth of a 10G unit.
    applyAction(e, { type: "orderCircuit", a: a.id, b: b.id, mbps: 1000 });
    expect(e.state.circuits.at(-1)).toMatchObject({ kind: "metro", mbps: 1000, monthlyCents: 22_500 });
  });

  test("a long-haul circuit is priced by map distance and started 10G units, without a setup fee", () => {
    const e = fresh();
    const w = e.state.world;
    const h = home(e);
    const far = w.datacenters.find((d) => d.city !== cityOf(w, h))!;
    const r = routerIn(e, far.id);
    const cash = e.state.cash;
    applyAction(e, { type: "orderCircuit", a: h.id, b: r.id, mbps: 25_000 });
    const km = cityDistanceKm(w.cities[cityOf(w, h)]!, w.cities[far.city]!);
    expect(e.state.circuits.at(-1)).toMatchObject({ kind: "longhaul", km, setupCents: 0, monthlyCents: Math.round(1800 * km) * 3 });
    expect(e.state.world.links.at(-1)).toMatchObject({ kind: "longhaul", latencyUs: Math.round(km * 10) });
    expect(e.state.cash).toBe(cash);
    // A link above 10G takes a 100G port, running at 25G.
    expect(iface(e.state.world.routers[h.id]!, "eth0").speedMbps).toBe(25_000);
  });

  test("ports run out: 8 × 10G on a small router, no 100G port", () => {
    const e = fresh();
    const h = home(e);
    applyAction(e, { type: "rentRack", datacenter: h.datacenter });
    for (let k = 0; k < 4; k++) applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "medium" });
    const small = (() => {
      applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
      return playerRouters(e.state.world).at(-1)!;
    })();
    const peers = playerRouters(e.state.world).filter((r) => r.id !== small.id);
    expectRejected(e, () => applyAction(e, { type: "orderCircuit", a: small.id, b: h.id, mbps: 40_000 }), /no free 100G port/);
    for (let k = 0; k < 8; k++) applyAction(e, { type: "orderCircuit", a: small.id, b: peers[k % peers.length]!.id, mbps: 10_000 });
    expect(e.state.world.routers[small.id]!.interfaces.map((i) => i.name)).toEqual(["lo", ...Array.from({ length: 8 }, (_, k) => `eth${k}`)]);
    expectRejected(e, () => applyAction(e, { type: "orderCircuit", a: small.id, b: h.id, mbps: 10_000 }), /no free 10G port/);
  });

  test("10G links use 100G ports once the 10G ones are taken (medium: 24 + 4)", () => {
    const e = fresh();
    const h = home(e);
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "large" });
    const big = playerRouters(e.state.world).at(-1)!;
    for (let k = 0; k < 28; k++) applyAction(e, { type: "orderCircuit", a: h.id, b: big.id, mbps: 10_000 });
    expectRejected(e, () => applyAction(e, { type: "orderCircuit", a: h.id, b: big.id, mbps: 10_000 }), /no free 10G port/);
  });

  test("400G needs a large router at both ends; a medium has no port for it", () => {
    const e = fresh();
    const h = home(e);
    e.state.cash = 100_000_000;
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "large" });
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "large" });
    const [b1, b2] = playerRouters(e.state.world).filter((r) => r.model === "large");
    expectRejected(e, () => applyAction(e, { type: "orderCircuit", a: h.id, b: b1!.id, mbps: 400_000 }), /has no port for 400G \(medium: 24 × 10G, 4 × 100G\)/);
    applyAction(e, { type: "orderCircuit", a: b1!.id, b: b2!.id, mbps: 400_000 });
    expect(e.state.world.links.at(-1)!.capacityMbps).toBe(400_000);
  });

  test("circuit rejections", () => {
    const e = fresh();
    const h = home(e);
    const ai = e.state.world.routers.find((r) => r.asn !== e.state.world.playerAsn)!;
    expectRejected(e, () => applyAction(e, { type: "orderCircuit", a: h.id, b: h.id, mbps: 10_000 }), /two different routers/);
    expectRejected(e, () => applyAction(e, { type: "orderCircuit", a: h.id, b: ai.id, mbps: 10_000 }), /not one of your routers/);
    expectRejected(e, () => applyAction(e, { type: "orderCircuit", a: h.id, b: 9999, mbps: 10_000 }), /not one of your routers/);
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    const r = playerRouters(e.state.world)[1]!;
    for (const mbps of [0, 150, 5000, 200_000, 1.5]) expectRejected(e, () => applyAction(e, { type: "orderCircuit", a: h.id, b: r.id, mbps }), /Capacity/);
    e.state.cash = 0;
    expectRejected(e, () => applyAction(e, { type: "orderCircuit", a: h.id, b: r.id, mbps: 10_000 }), /Not enough cash/);
    expectRejected(e, () => applyAction(e, { type: "cancelCircuit", link: 0 }), /not one of your circuits/);
  });

  test("cancelCircuit removes the link and interfaces, renumbers later links; names and addresses are reused", () => {
    const e = fresh();
    const h = home(e);
    applyAction(e, { type: "buyRouter", datacenter: h.datacenter, model: "small" });
    const r = playerRouters(e.state.world)[1]!;
    applyAction(e, { type: "orderCircuit", a: h.id, b: r.id, mbps: 10_000 });
    const first = e.state.world.links.at(-1)!;
    const firstAddr = iface(e.state.world.routers[h.id]!, "eth0").v4;
    applyAction(e, { type: "orderCircuit", a: h.id, b: r.id, mbps: 10_000 });
    const second = e.state.world.links.at(-1)!;
    const cut = { id: 99, kind: "fibreCut" as const, start: 0, end: 5, ix: null, customer: null, edits: [], ddosMbps: 0 };
    e.state.events.push({ ...cut, link: first.id }, { ...cut, link: second.id });
    applyAction(e, { type: "cancelCircuit", link: first.id });
    expect(e.state.events.map((x) => x.link)).toEqual([null, second.id - 1]);
    const w = e.state.world;
    expect(w.links.length).toBe(second.id);
    expect(e.state.circuits.map((c) => c.link)).toEqual([second.id - 1]);
    expect(w.routers[h.id]!.interfaces.map((i) => i.name)).toEqual(["lo", "eth1"]);
    expectConsistentWorld(w);
    applyAction(e, { type: "orderCircuit", a: h.id, b: r.id, mbps: 10_000 });
    expect(iface(e.state.world.routers[h.id]!, "eth0").v4).toEqual(firstAddr);
    expect(e.state.world.routers[h.id]!.interfaces.map((i) => i.name)).toEqual(["lo", "eth0", "eth1"]);
    expectConsistentWorld(e.state.world);
  });
});

describe("circuit resize", () => {
  /** Home (medium) and a second medium router with a long-haul circuit between them. */
  function setup() {
    const e = fresh();
    const w = e.state.world;
    const h = home(e);
    const far = w.datacenters.find((d) => d.city !== cityOf(w, h))!;
    const r = routerIn(e, far.id, "medium");
    applyAction(e, { type: "orderCircuit", a: h.id, b: r.id, mbps: 10_000 });
    return { e, link: e.state.world.links.at(-1)!, h, r };
  }

  test("up to 100G: new capacity and interface speeds, same interface names, new monthly price, no setup fee", () => {
    const { e, link } = setup();
    const cash = e.state.cash;
    const version = e.state.netVersion;
    const km = e.state.circuits[0]!.km;
    applyAction(e, { type: "resizeCircuit", circuit: link.id, mbps: 100_000 });
    const w = e.state.world;
    const now = w.links[link.id]!;
    expect(now.capacityMbps).toBe(100_000);
    expect([now.a.iface, now.b.iface]).toEqual([link.a.iface, link.b.iface]);
    expect(iface(w.routers[now.a.router]!, now.a.iface).speedMbps).toBe(100_000);
    expect(iface(w.routers[now.b.router]!, now.b.iface).speedMbps).toBe(100_000);
    expect(e.state.circuits[0]).toMatchObject({ mbps: 100_000, monthlyCents: Math.round(1800 * km) * 10 });
    expect(e.state.cash).toBe(cash);
    expect(e.state.netVersion).toBeGreaterThan(version);
    applyAction(e, { type: "resizeCircuit", circuit: link.id, mbps: 1000 });
    expect(e.state.circuits[0]).toMatchObject({ mbps: 1000, monthlyCents: Math.round(Math.round(1800 * km) / 10) });
    expect(downPlayerSessions(e, netOf(e))).toEqual([]);
    expectConsistentWorld(e.state.world);
  });

  test("port shortage, bad speeds and non-backbone circuits are rejected with the state unchanged", () => {
    const { e, link, h, r } = setup();
    // Fill the four 100G ports of the home router.
    const w = e.state.world;
    const other = w.datacenters.find((d) => d.city !== cityOf(w, h) && d.id !== r.datacenter)!;
    const x = routerIn(e, other.id, "large");
    for (let k = 0; k < 4; k++) applyAction(e, { type: "orderCircuit", a: h.id, b: x.id, mbps: 40_000 });
    expectRejected(e, () => applyAction(e, { type: "resizeCircuit", circuit: link.id, mbps: 25_000 }), /no free 100G port/);
    expectRejected(e, () => applyAction(e, { type: "resizeCircuit", circuit: link.id, mbps: 400_000 }), /no port for 400G/);
    expectRejected(e, () => applyAction(e, { type: "resizeCircuit", circuit: link.id, mbps: 5000 }), /Capacity/);
    expectRejected(e, () => applyAction(e, { type: "resizeCircuit", circuit: link.id, mbps: 10_000 }), /already 10000 Mbps/);
    expectRejected(e, () => applyAction(e, { type: "resizeCircuit", circuit: 0, mbps: 10_000 }), /not one of your circuits/);
    // Shrinking one 40G circuit to 10G frees a 100G port for the long-haul one.
    const fat = e.state.circuits.find((c) => c.mbps === 40_000)!;
    applyAction(e, { type: "resizeCircuit", circuit: fat.link, mbps: 10_000 });
    applyAction(e, { type: "resizeCircuit", circuit: link.id, mbps: 25_000 });
    expect(e.state.world.links[link.id]!.capacityMbps).toBe(25_000);
  });

  test("transit circuits resize through the contract", () => {
    const e = fresh();
    const w = e.state.world;
    const h = home(e);
    const provider = w.ases.find((a) => (a.kind === "tier1" || a.kind === "tier2") && w.routers.some((x) => x.asn === a.asn && cityOf(w, x) === cityOf(w, h)))!;
    applyAction(e, { type: "orderTransit", provider: provider.asn, router: h.id, portMbps: 10_000, commitMbps: 1000 });
    expectRejected(e, () => applyAction(e, { type: "resizeCircuit", circuit: e.state.contracts[0]!.link, mbps: 25_000 }), /resize the transit contract/);
  });
});

describe("IX ports", () => {
  test("joinIx in the IX datacenter: port fee, a LAN address that is not the route server's or a member's", () => {
    const e = fresh();
    const w0 = e.state.world;
    const ix = w0.ixes.find((x) => x.routeServer)!;
    const r = routerIn(e, ix.datacenter);
    const cash = e.state.cash;
    applyAction(e, { type: "joinIx", ix: ix.id, router: r.id, speedMbps: 10_000 });
    const w = e.state.world;
    const m = w.ixMembers.at(-1)!;
    expect(m).toEqual({ ix: ix.id, router: r.id, iface: "eth0" });
    expect(e.state.ixPorts).toEqual([{ ix: ix.id, router: r.id, iface: "eth0", speedMbps: 10_000, metro: false, since: 0, setupCents: 0, monthlyCents: 80_000 }]);
    expect(e.state.cash).toBe(cash);
    const i = iface(w.routers[r.id]!, "eth0");
    expect(i.ix).toBe(ix.id);
    expect(i.v4!.len).toBe(ix.lan4.len);
    expect(containsIp(ix.lan4, i.v4!.addr)).toBe(true);
    expect(containsIp(ix.lan6, i.v6!.addr)).toBe(true);
    expect(i.v4!.addr).not.toEqual(ix.routeServer!.addr4);
    const taken = w.ixMembers.filter((x) => x !== m).map((x) => iface(w.routers[x.router]!, x.iface).v4!.addr.v);
    expect(taken).not.toContain(i.v4!.addr.v);
    expectConsistentWorld(w);
  });

  test("joinIx from another datacenter of the IX city bills a metro hop; leaveIx removes the port", () => {
    const e = fresh();
    const w = e.state.world;
    const ix = w.ixes.find((x) => w.datacenters.some((d) => d.city === x.city && d.id !== x.datacenter))!;
    const dc = w.datacenters.find((d) => d.city === ix.city && d.id !== ix.datacenter)!;
    const r = routerIn(e, dc.id);
    const cash = e.state.cash;
    applyAction(e, { type: "joinIx", ix: ix.id, router: r.id, speedMbps: 100_000 });
    expect(e.state.ixPorts.at(-1)).toMatchObject({ metro: true, setupCents: METRO_SETUP, monthlyCents: 350_000 + 10 * 225_000 });
    expect(e.state.cash).toBe(cash - METRO_SETUP);
    expectRejected(e, () => applyAction(e, { type: "joinIx", ix: ix.id, router: r.id, speedMbps: 10_000 }), /already has a port/);
    applyAction(e, { type: "leaveIx", ix: ix.id, router: r.id });
    expect(e.state.ixPorts).toEqual([]);
    expect(e.state.world.ixMembers.some((m) => m.router === r.id)).toBe(false);
    expect(e.state.world.routers[r.id]!.interfaces.map((i) => i.name)).toEqual(["lo"]);
  });

  test("joinIx rejections", () => {
    const e = fresh();
    const w = e.state.world;
    const h = home(e);
    const away = w.ixes.find((x) => x.city !== cityOf(w, h))!;
    expectRejected(e, () => applyAction(e, { type: "joinIx", ix: away.id, router: h.id, speedMbps: 10_000 }), /is not in/);
    expectRejected(e, () => applyAction(e, { type: "joinIx", ix: 99, router: h.id, speedMbps: 10_000 }), /No IX/);
    expectRejected(e, () => applyAction(e, { type: "joinIx", ix: away.id, router: h.id, speedMbps: 40_000 }), /10000 or 100000/);
    expectRejected(e, () => applyAction(e, { type: "leaveIx", ix: away.id, router: h.id }), /no port/);
  });
});
