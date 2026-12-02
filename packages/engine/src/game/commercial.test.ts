import { describe, expect, test } from "bun:test";
import { formatIp, formatPrefix, type Router, type World } from "@bgp-tycoon/core";
import { regenerateRouterConfig } from "../world/configs/ai.ts";
import { generateWorld } from "../world/generate.ts";
import { applyAction } from "./actions.ts";
import { step } from "./day.ts";
import { createEngine, netOf, type Engine } from "./engine.ts";
import { addOffer, cityOf, connectedRouterIn, downPlayerSessions, expectConsistentWorld, expectRejected, home, kindOf } from "./testkit.ts";
import { deserialize, serialize } from "./serialize.ts";
import { trafficOf } from "./traffic.ts";

const SEED = "commercial-0";
const conf = (w: World, id: number) => w.routers[id]!.configs["bird.conf"]!;
const routersOf = (w: World, asn: number) => w.routers.filter((r) => r.asn === asn);
const playerBlocks = (w: World) => w.ases.find((a) => a.asn === w.playerAsn)!;

/** Transit providers of `kind` with a router in the city of `r`. */
function providersNear(w: World, r: Router, kind: "tier1" | "tier2"): number[] {
  return w.ases.filter((a) => a.kind === kind && routersOf(w, a.asn).some((x) => cityOf(w, x) === cityOf(w, r))).map((a) => a.asn);
}

/** An open-policy AS (not tier 1) on an IX with a route server, and its member router. */
function openIxMember(w: World): { ix: number; asn: number; router: Router } {
  for (const m of w.ixMembers) {
    const r = w.routers[m.router]!;
    const as = w.ases.find((a) => a.asn === r.asn)!;
    if (as.policy === "open" && w.ixes[m.ix]!.routeServer) return { ix: m.ix, asn: as.asn, router: r };
  }
  throw new Error("no open IX member");
}

/** An eyeball or hosting router (for customer offers). */
function edgeRouter(w: World, kind: "eyeball" | "hosting"): Router {
  return w.routers.find((r) => kindOf(w, r.asn) === kind)!;
}

test("regenerateRouterConfig equals full generation for every router of an unchanged world (5 seeds)", () => {
  for (let k = 0; k < 5; k++) {
    const w = generateWorld(`regen-${k}`);
    for (const r of w.routers) expect(regenerateRouterConfig(w, r.id)).toBe(conf(w, r.id));
  }
});

describe("transit", () => {
  const e = createEngine(SEED, "easy");
  const h = home(e);
  const provider = providersNear(e.state.world, h, "tier1")[0]!;
  applyAction(e, { type: "orderTransit", provider, router: h.id, portMbps: 10_000, commitMbps: 3000 });
  const w = e.state.world;

  test("adds a link at the port speed, a p2c relation, a transit circuit and a contract with commit and burst rates", () => {
    const link = w.links.at(-1)!;
    const pr = w.routers[link.a.router]!;
    expect(pr.asn).toBe(provider);
    expect(link.b).toEqual({ router: h.id, iface: "eth0" });
    expect(cityOf(w, pr)).toBe(cityOf(w, h));
    expect(w.relations.at(-1)).toEqual({ a: provider, b: w.playerAsn, rel: "p2c" });
    expect(e.state.contracts).toEqual([{
      provider, router: h.id, link: link.id, portMbps: 10_000, commitMbps: 3000, commitRate: 60, burstRate: 75, since: 0, samples: [], commits: [{ from: 0, commitMbps: 3000 }],
    }]);
    expect(link.capacityMbps).toBe(10_000);
    expect(e.state.circuits).toMatchObject([{ link: link.id, purpose: "transit", kind: link.kind }]);
    expectConsistentWorld(w);
  });

  test("the provider's regenerated config has a session to the player's link address and the player's blocks as a customer set", () => {
    const link = w.links.at(-1)!;
    const mine = w.routers[h.id]!.interfaces.find((i) => i.name === "eth0")!;
    const text = conf(w, link.a.router);
    expect(text).toContain(`neighbor ${formatIp(mine.v4!.addr)} as ${w.playerAsn};`);
    expect(text).toContain(`neighbor ${formatIp(mine.v6!.addr)} as ${w.playerAsn};`);
    const p = playerBlocks(w);
    expect(text).toContain(`define CUSTOMER_${w.playerAsn}_4 = [ ${formatPrefix(p.blocks4[0]!)}{22,24} ];`);
    expect(text).toContain(`define CUSTOMER_${w.playerAsn}_6 = [ ${formatPrefix(p.blocks6[0]!)}{32,48} ];`);
  });

  test("with the Easy config the sessions are Established and routes flow both ways", () => {
    const net = netOf(e);
    expect(downPlayerSessions(e, net)).toEqual([]);
    expect(net.sessions.filter((x) => x.router === h.id).map((x) => x.proto)).toEqual([`up_${provider}_eth0_4`, `up_${provider}_eth0_6`]);
    const prov = w.ases.find((a) => a.asn === provider)!;
    const fib = net.routers[h.id]!.fib;
    expect(fib[4].exact(prov.blocks4[0]!)?.source).toBe("bgp");
    expect(fib[6].exact(prov.blocks6[0]!)?.source).toBe("bgp");
    const others = w.ases.filter((a) => a.asn !== w.playerAsn).flatMap((a) => a.blocks4);
    expect(others.filter((p) => !fib[4].exact(p))).toEqual([]);
    const p = playerBlocks(w);
    const missing = w.routers.filter((r) => r.asn !== w.playerAsn && !net.routers[r.id]!.fib[4].exact(p.blocks4[0]!)).map((r) => r.hostname);
    expect(missing).toEqual([]);
  });

  test("a structural change updates every active event edit of a counterpart and keeps the edited config", () => {
    const e2 = createEngine(SEED, "hard");
    const pr = e2.state.world.routers.find((r) => r.asn === provider && cityOf(e2.state.world, r) === cityOf(e2.state.world, h))!;
    const original = conf(e2.state.world, pr.id);
    const edited = `${original}# edited by an event\n`;
    pr.configs = { "bird.conf": edited };
    const ev = (id: number) => ({ id, kind: "routeLeak" as const, start: 0, end: 5, link: null, ix: null, customer: null, edits: [{ router: pr.id, original, edited }], ddosMbps: 0 });
    e2.state.events.push(ev(1), ev(2));
    applyAction(e2, { type: "orderTransit", provider, router: h.id, portMbps: 10_000, commitMbps: 3000 });
    const w2 = e2.state.world;
    const regenerated = regenerateRouterConfig(w2, w2.links.at(-1)!.a.router);
    expect(regenerated).not.toBe(original);
    expect(e2.state.events.map((x) => x.edits[0]!.original)).toEqual([regenerated, regenerated]);
    expect(conf(w2, w2.links.at(-1)!.a.router)).toBe(edited);
  });

  test("cancelTransit removes the relation, link, circuit and session", () => {
    const e2 = createEngine(SEED, "easy");
    applyAction(e2, { type: "orderTransit", provider, router: h.id, portMbps: 10_000, commitMbps: 3000 });
    const pr = e2.state.world.links.at(-1)!.a.router;
    applyAction(e2, { type: "cancelTransit", provider });
    const w2 = e2.state.world;
    expect(w2.relations.some((r) => r.a === provider && r.b === w2.playerAsn)).toBe(false);
    expect(w2.links.length).toBe(generateWorld(SEED).links.length);
    expect(e2.state.contracts).toEqual([]);
    expect(e2.state.circuits).toEqual([]);
    expect(conf(w2, pr)).toBe(regenerateRouterConfig(generateWorld(SEED), pr));
    expect(netOf(e2).sessions.filter((x) => x.router === h.id)).toEqual([]);
    expectConsistentWorld(w2);
  });

  test("transit rejections leave the state unchanged", () => {
    const eyeball = w.ases.find((a) => a.kind === "eyeball")!.asn;
    expectRejected(e, () => applyAction(e, { type: "orderTransit", provider: eyeball, router: h.id, portMbps: 10_000, commitMbps: 3000 }), /does not sell transit/);
    expectRejected(e, () => applyAction(e, { type: "orderTransit", provider, router: h.id, portMbps: 10_000, commitMbps: 3000 }), /already have a relation/);
    const absent = w.ases.find((a) => (a.kind === "tier2" || a.kind === "tier1") && !routersOf(w, a.asn).some((r) => cityOf(w, r) === cityOf(w, h)))!.asn;
    expectRejected(e, () => applyAction(e, { type: "orderTransit", provider: absent, router: h.id, portMbps: 10_000, commitMbps: 3000 }), /has no router in/);
    expectRejected(e, () => applyAction(e, { type: "orderTransit", provider: 1, router: h.id, portMbps: 10_000, commitMbps: 3000 }), /No AS1/);
    expectRejected(e, () => applyAction(e, { type: "cancelTransit", provider: absent }), /no transit/);
    const e3 = createEngine(SEED, "easy");
    const order = (portMbps: number, commitMbps: number) => () => applyAction(e3, { type: "orderTransit", provider, router: h.id, portMbps, commitMbps });
    expectRejected(e3, order(1000, 2000), /2000 Mbps commit does not fit a 1G port/);
    expectRejected(e3, order(5000, 1000), /Capacity must be one of 1G, 10G, 25G, 40G, 100G, 400G/);
    expectRejected(e3, order(10_000, 150), /positive multiple of 100/);
    expectRejected(e3, order(10_000, 0), /positive multiple of 100/);
    expectRejected(e3, order(400_000, 1000), /has no port for 400G/);
  });
});

describe("transit resize", () => {
  /** Transit on a 1G port with a 1000 Mbps full-table customer: about 500 Mbps each way crosses the transit link. */
  function withCustomer(): Engine {
    const e = createEngine("traffic-0", "easy");
    const w = e.state.world;
    const provider = providersNear(w, home(e), "tier1")[0]!;
    applyAction(e, { type: "orderTransit", provider, router: home(e).id, portMbps: 1000, commitMbps: 500 });
    const cr = edgeRouter(e.state.world, "eyeball");
    const r = connectedRouterIn(e, cr.datacenter);
    const o = addOffer(e, cr.asn, cityOf(e.state.world, cr), 1000, "full");
    applyAction(e, { type: "acceptOffer", offer: o.id, router: r.id });
    return e;
  }
  const utilOf = (e: Engine) => {
    const t = e.state.contracts[0]!;
    const l = trafficOf(e).result.linkLoads[t.link]!;
    return Math.max(l.ab, l.ba) / e.state.world.links[t.link]!.capacityMbps;
  };

  test("a bigger port lowers the utilisation of the same flows; the interface keeps its name; no setup fee", () => {
    const e = withCustomer();
    const t = e.state.contracts[0]!;
    const link = e.state.world.links[t.link]!;
    const before = utilOf(e);
    expect(before).toBeGreaterThan(0.3);
    const ledger = e.state.ledger.length;
    const version = e.state.netVersion;
    applyAction(e, { type: "resizeTransit", provider: t.provider, portMbps: 10_000 });
    const after = utilOf(e);
    expect(after).toBeCloseTo(before / 10, 6);
    const w = e.state.world;
    const now = w.links[t.link]!;
    expect(now.capacityMbps).toBe(10_000);
    expect([now.a.iface, now.b.iface]).toEqual([link.a.iface, link.b.iface]);
    expect(w.routers[now.b.router]!.interfaces.find((i) => i.name === now.b.iface)!.speedMbps).toBe(10_000);
    expect(e.state.contracts[0]).toMatchObject({ portMbps: 10_000, commitMbps: 500 });
    expect(e.state.circuits.find((c) => c.link === t.link)!.mbps).toBe(10_000);
    expect(e.state.ledger.length).toBe(ledger);
    expect(e.state.netVersion).toBeGreaterThan(version);
    expect(downPlayerSessions(e, netOf(e))).toEqual([]);
    expectConsistentWorld(w);
  });

  test("a new commit applies from today and changes nothing in the network; the contract survives a save round trip", () => {
    const e = withCustomer();
    while (e.state.day < 7) step(e);
    const provider = e.state.contracts[0]!.provider;
    const version = e.state.netVersion;
    applyAction(e, { type: "resizeTransit", provider, commitMbps: 800 });
    applyAction(e, { type: "resizeTransit", provider, commitMbps: 900 });
    expect(e.state.contracts[0]).toMatchObject({ portMbps: 1000, commitMbps: 900, commits: [{ from: 0, commitMbps: 500 }, { from: 7, commitMbps: 900 }] });
    expect(e.state.netVersion).toBe(version);
    applyAction(e, { type: "resizeTransit", provider, portMbps: 10_000 });
    step(e);
    expect(e.state.contracts[0]!.samples).toHaveLength(8);
    expect(deserialize(serialize(e.state))).toStrictEqual(e.state);
  });

  test("rejections leave the state unchanged: no port, commit above the port, nothing to change", () => {
    const e = createEngine(SEED, "easy");
    applyAction(e, { type: "buyRouter", datacenter: home(e).datacenter, model: "small" });
    const small = e.state.world.routers.find((r) => r.asn === e.state.world.playerAsn && r.model === "small")!;
    const provider = providersNear(e.state.world, small, "tier1")[0]!;
    applyAction(e, { type: "orderTransit", provider, router: small.id, portMbps: 10_000, commitMbps: 1000 });
    const resize = (a: { portMbps?: number; commitMbps?: number }) => () => applyAction(e, { type: "resizeTransit", provider, ...a });
    expectRejected(e, resize({ portMbps: 100_000 }), /no free 100G port/);
    expectRejected(e, resize({ portMbps: 25_000 }), /no free 100G port/);
    expectRejected(e, resize({ portMbps: 1000, commitMbps: 2000 }), /2000 Mbps commit does not fit a 1G port/);
    expectRejected(e, resize({ commitMbps: 20_000 }), /does not fit a 10G port/);
    expectRejected(e, resize({ commitMbps: 1000 }), /already 1000 Mbps on a 10G port/);
    expectRejected(e, resize({}), /already/);
    expectRejected(e, () => applyAction(e, { type: "resizeTransit", provider: 1, commitMbps: 100 }), /no transit from AS1/);
    applyAction(e, { type: "resizeTransit", provider, portMbps: 1000, commitMbps: 1000 });
    expect(e.state.contracts[0]).toMatchObject({ portMbps: 1000, commitMbps: 1000 });
  });
});

test("transit from a tier 2 reaches every AI router through the tier 2's providers", () => {
  const e = createEngine("commercial-t2", "easy");
  const w0 = e.state.world;
  const t2 = w0.ases.find((a) => a.kind === "tier2")!;
  const r = connectedRouterIn(e, routersOf(w0, t2.asn)[0]!.datacenter);
  applyAction(e, { type: "orderTransit", provider: t2.asn, router: r.id, portMbps: 10_000, commitMbps: 1500 });
  expect(e.state.contracts[0]).toMatchObject({ portMbps: 10_000, commitMbps: 1500, commitRate: 100, burstRate: 125 });
  const net = netOf(e);
  const w = e.state.world;
  expect(downPlayerSessions(e, net)).toEqual([]);
  const p = playerBlocks(w);
  const missing = w.routers.filter((x) => x.asn !== w.playerAsn && !net.routers[x.id]!.fib[6].exact(p.blocks6[0]!)).map((x) => x.hostname);
  expect(missing).toEqual([]);
});

describe("peering", () => {
  test("an open IX member accepts; sessions come up with the peer and the route server", () => {
    const e = createEngine(SEED, "easy");
    const { ix, asn, router } = openIxMember(e.state.world);
    const r = connectedRouterIn(e, e.state.world.ixes[ix]!.datacenter);
    applyAction(e, { type: "joinIx", ix, router: r.id, speedMbps: 10_000 });
    applyAction(e, { type: "requestPeering", asn, via: { ix } });
    const w = e.state.world;
    expect(w.relations.at(-1)).toEqual({ a: w.playerAsn, b: asn, rel: "p2p" });
    expect(e.state.peerings).toEqual([{ asn, ix, link: null, since: 0 }]);
    expect(conf(w, router.id)).toContain(`as ${w.playerAsn};`);
    const net = netOf(e);
    expect(downPlayerSessions(e, net)).toEqual([]);
    const protos = net.sessions.filter((x) => x.router === r.id).map((x) => x.proto);
    const port = e.state.ixPorts[0]!.iface;
    expect(protos).toContain(`peer_${asn}_${port}_4`);
    expect(protos.some((p) => p.startsWith("rs_"))).toBe(true);
    const peerBlock = w.ases.find((a) => a.asn === asn)!.blocks4[0]!;
    expect(net.routers[r.id]!.fib[4].exact(peerBlock)?.bgp?.path[0]).toBe(asn);
    expectRejected(e, () => applyAction(e, { type: "leaveIx", ix, router: r.id }), /Cancel your peerings/);
    applyAction(e, { type: "cancelPeering", asn });
    expect(e.state.world.relations.some((x) => x.b === asn && x.a === w.playerAsn)).toBe(false);
    expect(conf(e.state.world, router.id)).not.toContain(`as ${w.playerAsn};`);
  });

  test("a restrictive AS refuses until the player has 10 customers; a PNI adds a peering circuit", () => {
    const e = createEngine(SEED, "hard");
    const h = home(e);
    const t1 = providersNear(e.state.world, h, "tier1")[0]!;
    expectRejected(e, () => applyAction(e, { type: "requestPeering", asn: t1, via: { pni: h.id } }), /restrictive policy wants at least 10 customers/);
    for (let k = 0; k < 10; k++) {
      e.state.customers.push({ id: 1000 + k, asn: 0, city: 0, router: h.id, link: 0, mbps: 0, sessionType: "full", centsPerMbps: 0, since: 0, monthlyCents: 0, badDays: 0 });
    }
    applyAction(e, { type: "requestPeering", asn: t1, via: { pni: h.id } });
    const w = e.state.world;
    const link = w.links.at(-1)!;
    expect(link.a.router).toBe(h.id);
    expect(link.capacityMbps).toBe(10_000);
    expect(w.relations.at(-1)).toEqual({ a: w.playerAsn, b: t1, rel: "p2p" });
    expect(e.state.peerings).toEqual([{ asn: t1, ix: null, link: link.id, since: 0 }]);
    expect(e.state.circuits).toMatchObject([{ link: link.id, purpose: "peering" }]);
    expectRejected(e, () => applyAction(e, { type: "cancelCircuit", link: link.id }), /cancel the peering/);
  });

  test("peering rejections", () => {
    const e = createEngine(SEED, "hard");
    const { ix, asn } = openIxMember(e.state.world);
    expectRejected(e, () => applyAction(e, { type: "requestPeering", asn, via: { ix } }), /Join .* first/);
    expectRejected(e, () => applyAction(e, { type: "requestPeering", asn: e.state.world.playerAsn, via: { ix } }), /yourself/);
    expectRejected(e, () => applyAction(e, { type: "cancelPeering", asn }), /do not peer/);
  });
});

describe("customers", () => {
  function wired(sessionType: "default" | "full"): { e: Engine; cr: Router; r: Router } {
    const e = createEngine(SEED, "easy");
    const cr = edgeRouter(e.state.world, sessionType === "full" ? "eyeball" : "hosting");
    const r = connectedRouterIn(e, cr.datacenter);
    const o = addOffer(e, cr.asn, cityOf(e.state.world, cr), 2000, sessionType);
    applyAction(e, { type: "acceptOffer", offer: o.id, router: r.id });
    return { e, cr, r };
  }

  test("accepting an offer wires the customer and its session comes up under Easy configs", () => {
    const { e, cr, r } = wired("full");
    const w = e.state.world;
    const link = w.links.at(-1)!;
    expect(link.a.router).toBe(r.id);
    expect(link.b.router).toBe(cr.id);
    expect(w.relations.at(-1)).toEqual({ a: w.playerAsn, b: cr.asn, rel: "p2c" });
    expect(e.state.offers).toEqual([]);
    expect(e.state.customers).toMatchObject([{ asn: cr.asn, router: r.id, link: link.id, mbps: 2000, sessionType: "full", centsPerMbps: 200, monthlyCents: 400_000, badDays: 0 }]);
    expect(conf(w, cr.id)).toContain(`up_${w.playerAsn}_`);
    const net = netOf(e);
    expect(downPlayerSessions(e, net)).toEqual([]);
    const block = w.ases.find((a) => a.asn === cr.asn)!.blocks4[0]!;
    expect(net.routers[r.id]!.fib[4].exact(block)?.bgp?.path).toEqual([cr.asn]);
    expectConsistentWorld(w);
  });

  test("a default-route customer receives only 0.0.0.0/0 and ::/0 from the player", () => {
    const { e, cr } = wired("default");
    const net = netOf(e);
    expect(downPlayerSessions(e, net)).toEqual([]);
    const fromPlayer = net.sessions.filter((x) => x.router === cr.id && x.proto.startsWith(`up_${e.state.world.playerAsn}_`));
    expect(fromPlayer.map((x) => x.routesImported[x.families[0]!])).toEqual([1, 1]);
    expect(net.routers[cr.id]!.tables[4].get("0.0.0.0/0")?.[0]?.route.bgp?.path).toEqual([e.state.world.playerAsn]);
  });

  test("offer rejections; declineOffer removes the offer", () => {
    const e = createEngine(SEED, "hard");
    const w = e.state.world;
    const cr = edgeRouter(w, "eyeball");
    const h = home(e);
    const elsewhere = w.cities.find((c) => c.id !== cityOf(w, h))!.id;
    const o = addOffer(e, cr.asn, elsewhere);
    expectRejected(e, () => applyAction(e, { type: "acceptOffer", offer: o.id, router: h.id }), /is not in/);
    expectRejected(e, () => applyAction(e, { type: "acceptOffer", offer: 9999, router: h.id }), /not open/);
    e.state.day = o.expires + 1;
    expectRejected(e, () => applyAction(e, { type: "acceptOffer", offer: o.id, router: h.id }), /not open/);
    applyAction(e, { type: "declineOffer", offer: o.id });
    expect(e.state.offers).toEqual([]);
    expectRejected(e, () => applyAction(e, { type: "declineOffer", offer: o.id }), /No offer/);
  });
});
