/** A Map app fixture: two player routers, an upstream, a customer and an IX route server. */
import type { MapSession, MapView } from "../rpc.ts";

export const session = (dev: string, name: string, peerDev: string | null, state: MapSession["state"], received = 0, sent = 0): MapSession => ({
  dev,
  name,
  peerDev,
  peer: "198.51.100.0",
  peerAs: peerDev === "upa" ? 64600 : 64512,
  ebgp: peerDev === "upa",
  state,
  info: state === "Established" ? "established" : "refused",
  received,
  filtered: 0,
  sent,
});

export const VIEW: MapView = {
  day: 9,
  asn: 64512,
  size: { w: 48, h: 30 },
  sites: [
    { id: "city1", kind: "datacenter", name: "City1 Datacenter", x: 22, y: 14, connected: true },
    { id: "ix", kind: "ix", name: "City1-IX", x: 40, y: 13, connected: false },
    { id: "upstream-a", kind: "upstream", name: "Upstream A", x: 10, y: 4, connected: true },
    { id: "customer:c1", kind: "customer", name: "Acme Hosting", x: 6, y: 24, connected: false },
  ],
  devices: [
    { id: "r1", label: "r1.city1", site: "city1", role: "player", asn: 64512, model: "r-small" },
    { id: "r2", label: "r2.city1", site: "city1", role: "player", asn: 64512, model: "r-small" },
    { id: "upa", label: "border1.upstream-a", site: "upstream-a", role: "upstream", asn: 64600, model: null },
    { id: "cust-c1", label: "cust-c1", site: "customer:c1", role: "customer", asn: 65001, model: null },
    { id: "rs1", label: "rs1.city1-ix.net", site: "ix", role: "routeserver", asn: 65500, model: null },
  ],
  links: [
    { a: { dev: "r1", iface: "eth1" }, b: { dev: "upa", iface: "eth1" }, up: true, capacity: 1000, ab: 160, ba: 380, utilisation: 0.38 },
    { a: { dev: "r1", iface: "eth3" }, b: { dev: "r2", iface: "eth3" }, up: false, capacity: 10000, ab: 0, ba: 0, utilisation: 0 },
  ],
  sessions: [
    session("r1", "upstream_a", "upa", "Established", 18, 1),
    session("r1", "upstream_a6", "upa", "Active"),
    session("r1", "ibgp", "r2", "Established", 3, 18),
    session("r2", "ibgp", "r1", "Established", 18, 3),
    session("r1", "lost", null, "Idle"),
  ],
  ases: [
    { asn: 64512, name: "Harbourline Networks", relation: "self", devices: ["r1", "r2"], sessions: 2, established: 2 },
    { asn: 64600, name: "Upstream A", relation: "upstream", devices: ["upa"], sessions: 2, established: 1 },
  ],
};
