/** A Map app fixture built from a seeded world's names: two player routers, an upstream, a customer and an IX route server. */
import { DEFAULT_COMPANY } from "@bgp-tycoon/game/names";
import type { MapSession, MapView } from "../rpc.ts";
import { host, N, R1, R2, UP } from "./util.ts";

export { host, N, R1, R2, R3, UP, UP_B } from "./util.ts";
/** Device ids of a customer and the IX route server. */
export const CUST = "cust-c1";
export const RS = "rs1";
export const CUST_AS = N.customers[0]!.asn;
export const CUSTOMER = N.recurring.hosting;
export const RS_LABEL = `rs1.${N.ix.domain}`;
/** The upstream's session name on the first router. */
export const UP_SESSION = UP.short.toLowerCase();

export const session = (dev: string, name: string, peerDev: string | null, state: MapSession["state"], received = 0, sent = 0): MapSession => ({
  dev,
  name,
  peerDev,
  peer: UP.link4.replace(/\/\d+$/, ""),
  peerAs: peerDev === UP.id ? UP.asn : N.asn,
  ebgp: peerDev === UP.id,
  state,
  info: state === "Established" ? "established" : "refused",
  received,
  filtered: 0,
  sent,
});

export const VIEW: MapView = {
  day: 9,
  asn: N.asn,
  size: { w: 48, h: 30 },
  sites: [
    { id: N.site, kind: "datacenter", name: N.dc.name, x: 22, y: 14, connected: true, city: N.site },
    { id: "ix", kind: "ix", name: `${N.ix.name} (${N.ix.short})`, x: 40, y: 13, connected: false, city: N.site },
    { id: `upstream:${UP.id}`, kind: "upstream", name: UP.name, x: 10, y: 4, connected: true, city: N.site },
    { id: "customer:c1", kind: "customer", name: CUSTOMER, x: 6, y: 24, connected: false, city: N.site },
  ],
  devices: [
    { id: R1, label: host(R1), site: N.site, role: "player", asn: N.asn, model: "r-small" },
    { id: R2, label: host(R2), site: N.site, role: "player", asn: N.asn, model: "r-small" },
    { id: UP.id, label: UP.hostname, site: `upstream:${UP.id}`, role: "upstream", asn: UP.asn, model: null },
    { id: CUST, label: CUST, site: "customer:c1", role: "customer", asn: CUST_AS, model: null },
    { id: RS, label: RS_LABEL, site: "ix", role: "routeserver", asn: N.ix.rsAsn, model: null },
  ],
  links: [
    { a: { dev: R1, iface: "eth1" }, b: { dev: UP.id, iface: "eth1" }, up: true, capacity: 1000, ab: 160, ba: 380, utilisation: 0.38, longHaul: null },
    { a: { dev: R1, iface: "eth3" }, b: { dev: R2, iface: "eth3" }, up: false, capacity: 10000, ab: 0, ba: 0, utilisation: 0, longHaul: null },
  ],
  sessions: [
    session(R1, UP_SESSION, UP.id, "Established", 18, 1),
    session(R1, `${UP_SESSION}6`, UP.id, "Active"),
    session(R1, "ibgp", R2, "Established", 3, 18),
    session(R2, "ibgp", R1, "Established", 18, 3),
    session(R1, "lost", null, "Idle"),
  ],
  ases: [
    { asn: N.asn, name: DEFAULT_COMPANY, relation: "self", devices: [R1, R2], sessions: 2, established: 2 },
    { asn: UP.asn, name: UP.name, relation: "upstream", devices: [UP.id], sessions: 2, established: 1 },
  ],
  cities: [{ id: N.site, name: N.city, km: 0 }],
};

/** The second city of the two-city fixture: its datacenter's site, its router and a long-haul circuit to the first router. */
export const CITY2 = { id: N.site === "klm1" ? "vsb1" : "klm1", name: N.city === "Kellmouth" ? "Vossberg" : "Kellmouth", dc: "Remote DC1", km: 455 };
export const R_REMOTE = `br1.${CITY2.id}`;
export const CIRCUIT = "GPT/LH/194024";

/** `VIEW` with the second city unlocked: a remote router in its datacenter, linked to the first router over a long-haul circuit. */
export const VIEW2: MapView = {
  ...VIEW,
  sites: [...VIEW.sites, { id: CITY2.id, kind: "datacenter", name: CITY2.dc, x: 22, y: 14, connected: true, city: CITY2.id }],
  devices: [...VIEW.devices, { id: R_REMOTE, label: host(R_REMOTE), site: CITY2.id, role: "player", asn: N.asn, model: "r-small" }],
  links: [
    ...VIEW.links,
    { a: { dev: R1, iface: "eth4" }, b: { dev: R_REMOTE, iface: "eth3" }, up: true, capacity: 10000, ab: 150, ba: 40, utilisation: 0.015, longHaul: { circuit: CIRCUIT, carrier: "GPT", km: 551, rttMs: 5.5 } },
  ],
  cities: [...VIEW.cities, { id: CITY2.id, name: CITY2.name, km: CITY2.km }],
};
