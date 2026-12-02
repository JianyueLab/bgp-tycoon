import { describe, expect, test } from "bun:test";
import type { MapView } from "./api-map.ts";
import { generateCustomerDevice, newCustomer } from "./business/customers.ts";
import { encodeState } from "./codec.ts";
import { createGame, newState } from "./engine.ts";
import { apply, coreUp, m1Done, r2Racked } from "./playkit.ts";
import { birdA, ETH1_NETWORK, LO_NETWORK } from "./testing.ts";

const fresh = () => {
  const g = createGame();
  g.newGame(1);
  return g;
};
const linkOf = (v: MapView, a: string, b: string) => v.links.find((l) => (l.a.dev === a && l.b.dev === b) || (l.a.dev === b && l.b.dev === a));

describe("mapView", () => {
  test("a new game: the home datacenter, the IX, both upstream sites, r1 and the upstream routers", () => {
    const v = fresh().mapView();
    expect(v.asn).toBe(64512);
    expect(v.sites.map((s) => [s.id, s.kind])).toEqual([
      ["city1", "datacenter"],
      ["ix", "ix"],
      ["upstream-a", "upstream"],
      ["upstream-b", "upstream"],
    ]);
    expect(v.sites.find((s) => s.id === "ix")!.connected).toBe(false);
    expect(v.devices).toEqual([
      { id: "r1", label: "r1.city1", site: "city1", role: "player", asn: 64512, model: "r-small" },
      { id: "upa", label: "border1.upstream-a", site: "upstream-a", role: "upstream", asn: 64600, model: null },
      { id: "upb", label: "border1.upstream-b", site: "upstream-b", role: "upstream", asn: 64700, model: null },
    ]);
    // The remote Internet devices and their core links are not on the map.
    expect(v.links.map((l) => `${l.a.dev}:${l.a.iface}|${l.b.dev}:${l.b.iface}`)).toEqual(["r1:eth1|upa:eth1"]);
    expect(v.sessions).toEqual([]);
    expect(v.ases.map((a) => [a.asn, a.relation, a.devices])).toEqual([
      [64512, "self", ["r1"]],
      [64600, "upstream", ["upa"]],
      [64700, "upstream", ["upb"]],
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
    const v = m1Done(1).mapView();
    const s = v.sessions.find((x) => x.dev === "r1" && x.name === "upstream_a")!;
    expect(s).toMatchObject({ peerDev: "upa", peerAs: 64600, peer: "198.51.100.0", ebgp: true, state: "Established", sent: 1 });
    expect(s.received).toBeGreaterThan(16);
    expect(v.sessions.map((x) => x.name).sort()).toEqual(["upstream_a", "upstream_a6", "upstream_b", "upstream_b6"]);
    expect(v.sessions.every((x) => x.state === "Established")).toBe(true);
    const a = linkOf(v, "r1", "upa")!;
    expect(a.up).toBe(true);
    expect(a.capacity).toBe(1000);
    expect(a.ab + a.ba).toBeGreaterThan(0);
    expect(a.utilisation).toBeCloseTo(Math.max(a.ab, a.ba) / a.capacity, 6);
    expect(linkOf(v, "r1", "upb")).toBeDefined();
    expect(v.ases.find((x) => x.asn === 64600)).toMatchObject({ name: "Upstream A", established: 2, sessions: 2 });
  });

  test("a session that is not up still points at the router it is configured towards", () => {
    const g = fresh();
    apply(g, "r1", { "/etc/systemd/network/05-lo.network": LO_NETWORK, "/etc/systemd/network/10-eth1.network": ETH1_NETWORK, "/etc/bird/bird.conf": birdA({ peerAs: 64999, v6: false }) });
    const [s] = g.mapView().sessions;
    expect(s).toMatchObject({ dev: "r1", name: "upstream_a", peerDev: "upa", peerAs: 64999, received: 0, sent: 0 });
    expect(s!.state).not.toBe("Established");
  });

  test("a second router in the datacenter and iBGP between the routers", () => {
    const g = r2Racked(1);
    coreUp(g);
    const v = g.mapView();
    expect(v.devices.find((d) => d.id === "r2")).toMatchObject({ site: "city1", role: "player", model: "r-small" });
    expect(linkOf(v, "r1", "r2")).toMatchObject({ up: true });
    const ibgp = v.sessions.filter((x) => !x.ebgp);
    expect(ibgp.map((x) => [x.dev, x.peerDev, x.state])).toEqual([
      ["r1", "r2", "Established"],
      ["r2", "r1", "Established"],
    ]);
    expect(v.ases.find((a) => a.relation === "self")!.devices).toEqual(["r1", "r2"]);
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
});
