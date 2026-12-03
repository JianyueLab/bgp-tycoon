import { describe, expect, test } from "bun:test";
import type { MapView } from "./api-map.ts";
import { generateCustomerDevice, newCustomer } from "./business/customers.ts";
import { acqDistances, transferOwnership, unlockAcquisition } from "./acq/index.ts";
import { unlockSecondCity } from "./city/index.ts";
import { decodeState, encodeState } from "./codec.ts";
import { createGame, newState } from "./engine.ts";
import type { UpstreamSpec } from "./world/names.ts";
import { apply, coreUp, kit, m1Done, namesOf, r2Racked } from "./playkit.ts";
import { playerAddrs } from "./world.ts";

const fresh = () => {
  const g = createGame();
  g.newGame(1);
  return g;
};
const linkOf = (v: MapView, a: string, b: string) => v.links.find((l) => (l.a.dev === a && l.b.dev === b) || (l.a.dev === b && l.b.dev === a));

describe("mapView", () => {
  test("a new game: the home datacenter, the IX, both upstream sites, the first router and the upstream routers", () => {
    const g = fresh();
    const n = namesOf(g);
    const [a, b] = n.upstreams as [UpstreamSpec, UpstreamSpec];
    const r1 = n.routers[0]!;
    const v = g.mapView();
    expect(v.asn).toBe(n.asn);
    expect(v.sites.map((s) => [s.id, s.kind])).toEqual([
      [n.site, "datacenter"],
      ["ix", "ix"],
      [`upstream:${a.id}`, "upstream"],
      [`upstream:${b.id}`, "upstream"],
    ]);
    expect(v.sites.find((s) => s.id === "ix")!.connected).toBe(false);
    const ix = n.ix.short.toLowerCase();
    expect(v.devices).toEqual([
      { id: r1, label: `${r1}.${n.domain}`, site: n.site, role: "player", asn: n.asn, model: "r-small" },
      { id: a.id, label: a.hostname, site: `upstream:${a.id}`, role: "upstream", asn: a.asn, model: null },
      { id: b.id, label: b.hostname, site: `upstream:${b.id}`, role: "upstream", asn: b.asn, model: null },
      { id: `${ix}-fabric`, label: `fabric.${n.ix.domain}`, site: "ix", role: "fabric", asn: n.ix.rsAsn, model: null },
      ...[1, 2].map((k) => ({ id: `${ix}-rs${k}`, label: `rs${k}.${n.ix.domain}`, site: "ix", role: "routeserver" as const, asn: n.ix.rsAsn, model: null })),
      ...n.ix.members.map((m) => ({ id: `${ix}-as${m.asn}`, label: expect.any(String), site: "ix", role: "member" as const, asn: m.asn, model: null })),
    ]);
    // The remote Internet devices and their core links are not on the map; the IX fabric and its ports are, without a player port yet.
    expect(v.links.map((l) => `${l.a.dev}:${l.a.iface}|${l.b.dev}:${l.b.iface}`)).toEqual([
      `${r1}:${a.playerIface}|${a.id}:eth1`,
      ...[1, 2].map((k) => `${ix}-fabric:p${k}|${ix}-rs${k}:eth1`),
      ...n.ix.members.map((m) => `${ix}-fabric:p${m.host}|${ix}-as${m.asn}:eth1`),
    ]);
    expect(v.sessions).toEqual([]);
    expect(v.ases.map((a) => [a.asn, a.relation, a.devices])).toEqual([
      [n.asn, "self", [r1]],
      [a.asn, "upstream", [a.id]],
      [b.asn, "upstream", [b.id]],
      [n.ix.rsAsn, "peer" as const, [`${ix}-fabric`, ...[1, 2].map((k) => `${ix}-rs${k}`)]],
      ...n.ix.members.map((m) => [m.asn, "peer" as const, [`${ix}-as${m.asn}`]]),
    ]);
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
  });

  test("sites have distinct positions inside the city", () => {
    const v = fresh().mapView();
    const keys = v.sites.map((s) => `${s.x},${s.y}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const s of v.sites) {
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThan(v.size.w);
      expect(s.y).toBeGreaterThanOrEqual(0);
      expect(s.y).toBeLessThan(v.size.h);
    }
  });

  test("after M1: sessions established with prefix counts, links carry traffic", () => {
    const g = m1Done(1);
    const { a, b, r1 } = kit(g);
    const v = g.mapView();
    const s = v.sessions.find((x) => x.dev === r1 && x.name === a.id)!;
    expect(s).toMatchObject({ peerDev: a.id, peerAs: a.asn, peer: playerAddrs(a).peer4, ebgp: true, state: "Established", sent: 1 });
    expect(s.received).toBeGreaterThan(16);
    expect(v.sessions.map((x) => x.name).sort()).toEqual([a.id, `${a.id}6`, b.id, `${b.id}6`].sort());
    expect(v.sessions.every((x) => x.state === "Established")).toBe(true);
    const l = linkOf(v, r1, a.id)!;
    expect(l.up).toBe(true);
    expect(l.capacity).toBe(1000);
    expect(l.ab + l.ba).toBeGreaterThan(0);
    expect(l.utilisation).toBeCloseTo(Math.max(l.ab, l.ba) / l.capacity, 6);
    expect(linkOf(v, r1, b.id)).toBeDefined();
    expect(v.ases.find((x) => x.asn === a.asn)).toMatchObject({ name: a.name, established: 2, sessions: 2 });
  });

  test("a session that is not up still points at the router it is configured towards", () => {
    const g = fresh();
    const k = kit(g);
    apply(g, k.r1, { "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": k.birdA({ peerAs: k.a.asn + 1, v6: false }) });
    const [s] = g.mapView().sessions;
    expect(s).toMatchObject({ dev: k.r1, name: k.a.id, peerDev: k.a.id, peerAs: k.a.asn + 1, received: 0, sent: 0 });
    expect(s!.state).not.toBe("Established");
  });

  test("a second router in the datacenter and iBGP between the routers", () => {
    const g = r2Racked(1);
    coreUp(g);
    const n = namesOf(g);
    const [r1, r2] = n.routers as [string, string];
    const v = g.mapView();
    expect(v.devices.find((d) => d.id === r2)).toMatchObject({ site: n.site, role: "player", model: "r-small" });
    expect(linkOf(v, r1, r2)).toMatchObject({ up: true });
    const ibgp = v.sessions.filter((x) => !x.ebgp);
    expect(ibgp.map((x) => [x.dev, x.peerDev, x.state])).toEqual([
      [r1, r2, "Established"],
      [r2, r1, "Established"],
    ]);
    expect(v.ases.find((a) => a.relation === "self")!.devices).toEqual([r1, r2]);
  });

  test("a customer on the network gets a site, its router and a customer AS; churned customers leave the map", () => {
    const s = newState(3);
    const c = newCustomer(s, "hosting", 200, 0);
    generateCustomerDevice(s, c);
    const g = createGame();
    g.load(encodeState(s));
    const v = g.mapView();
    expect(v.sites.find((x) => x.id === `customer:${c.id}`)).toMatchObject({ kind: "customer", name: c.name });
    expect(v.devices.find((d) => d.id === `cust-${c.id}`)).toMatchObject({ site: `customer:${c.id}`, role: "customer", asn: c.asn });
    expect(v.ases.find((a) => a.asn === c.asn)).toMatchObject({ relation: "customer", name: c.name, devices: [`cust-${c.id}`] });
    c.state = "churned";
    g.load(encodeState(s));
    expect(g.mapView().sites.some((x) => x.kind === "customer")).toBe(false);
  });

  test("the acquired company: nothing of it before the closing; then its city, routers at its site, upstream and customers", () => {
    const g = fresh();
    const s = decodeState(g.save());
    unlockSecondCity(s);
    unlockAcquisition(s);
    g.load(encodeState(s));
    const a = s.acq!;
    const before = g.mapView();
    expect(before.cities.map((c) => c.id)).toEqual([s.names.site, s.city2!.names.site]);
    expect(before.devices.some((d) => a.routers.some((r) => r.id === d.id) || d.id.startsWith("acq-"))).toBe(false);
    transferOwnership(s);
    g.load(encodeState(s));
    const v = g.mapView();
    expect(v.cities.at(-1)).toEqual({ id: a.names.site, name: a.names.city, km: acqDistances(s.seed, s.names).home });
    const site = (id: string) => v.sites.find((x) => x.id === id)!;
    expect([site(a.names.site).kind, site(a.names.site).city]).toEqual(["datacenter", a.names.site]);
    for (const r of a.routers) expect(v.devices.find((d) => d.id === r.id)).toMatchObject({ site: a.names.site, role: "player", model: "vx-edge" });
    const up = v.devices.find((d) => d.id === a.upstream.spec.id)!;
    expect([up.role, site(up.site).city]).toEqual(["upstream", a.names.site]);
    for (const c of a.customers) {
      const d = v.devices.find((x) => x.id === c.device)!;
      expect([d.role, d.site, site(d.site).city, d.asn]).toEqual(["customer", `customer:${c.id}`, a.names.site, c.asn]);
    }
    expect(v.ases.find((x) => x.asn === a.upstream.spec.asn)!.relation).toBe("upstream");
    // The routers' own link and the customer links are drawn inside the acquired city.
    expect(linkOf(v, a.routers[0]!.id, a.routers[1]!.id)!.up).toBe(true);
  });
});
