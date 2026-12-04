/** The engine method behind the Map app (M4 Task 4): sites, devices, links with load, BGP sessions and AS relations. */
import { formatIp, routeFlows, type LinkEnd, type NetState, type RunningConfig, type SessionInfo, type SessionStateName } from "@bgp-tycoon/net";
import { customerFlows } from "./business/index.ts";
import { acqDistances, acqFlows } from "./acq/index.ts";
import { allUpstreams, circuitPorts, cityFlows } from "./city/index.ts";
import { ixFlows } from "./ix/index.ts";
import { demand } from "./monitor/monitor.ts";
import type { GameState } from "./state.ts";

export type MapSiteKind = "datacenter" | "ix" | "upstream" | "customer";

/** A place in the city; `x`, `y` are city tiles (the city is `MapView.size` tiles). */
export interface MapSite {
  id: string;
  kind: MapSiteKind;
  name: string;
  x: number;
  y: number;
  /** Whether any device of the site is on the network (the IX stays on the map without a port). */
  connected: boolean;
  /** M6: the city the site is in, by the id of that city's datacenter (`MapCity.id`). */
  city: string;
}

export type MapDeviceRole = "player" | "upstream" | "customer" | "routeserver" | "member" | "fabric";

export interface MapDevice {
  id: string;
  /** Host name. */
  label: string;
  site: string;
  role: MapDeviceRole;
  asn: number;
  /** DCIM model of a player device; null for the others' routers. */
  model: string | null;
}

/** A link between two devices on the map, with today's load (Monitor's demand plus customer traffic). */
export interface MapLink {
  a: LinkEnd;
  b: LinkEnd;
  up: boolean;
  /** Mbps. */
  capacity: number;
  /** Mbps carried from `a` to `b` and back. */
  ab: number;
  ba: number;
  /** The busier direction's share of capacity, 0–1. */
  utilisation: number;
  /** M6: the long-haul circuit this link runs over, between two cities; null for a link inside a city. */
  longHaul: { circuit: string; carrier: string; km: number; rttMs: number } | null;
}

/** A BGP session configured on a player device. */
export interface MapSession {
  dev: string;
  name: string;
  /** The neighbour's router: the one answering, or else the one owning the neighbour address; null when none does. */
  peerDev: string | null;
  peer: string;
  peerAs: number;
  ebgp: boolean;
  state: SessionStateName;
  info: SessionInfo["code"];
  /** Prefixes accepted by import, rejected by import, and sent (all families). */
  received: number;
  filtered: number;
  sent: number;
}

export type MapRelation = "self" | "upstream" | "customer" | "peer";

/** An autonomous system on the map and what it is to the player. */
export interface MapAs {
  asn: number;
  name: string;
  relation: MapRelation;
  devices: string[];
  /** Player sessions towards this AS, and how many are Established. */
  sessions: number;
  established: number;
}

/** M6: a city on the map: the home city first, then the second city once unlocked, then (M7) the acquired company's once bought. */
export interface MapCity {
  /** Its datacenter's site id. */
  id: string;
  name: string;
  /** Straight-line distance from the home city, km (0 for the home city). */
  km: number;
}

export interface MapView {
  day: number;
  asn: number;
  /** City size in tiles. */
  size: { w: number; h: number };
  sites: MapSite[];
  devices: MapDevice[];
  links: MapLink[];
  sessions: MapSession[];
  ases: MapAs[];
  cities: MapCity[];
}

const CITY = { w: 48, h: 30 };
/** Fixed places in the city (plan decision 6): the home datacenter in the centre, upstream PoPs north, the IX east. */
const HOME_PLACE = { x: 22, y: 14 };
const IX_PLACE = { x: 40, y: 13 };
const UPSTREAM_PLACES: readonly { x: number; y: number }[] = [
  { x: 10, y: 4 },
  { x: 34, y: 4 },
];
/** Customer sites fill these lots, mostly south of the datacenter (clear of the map legend in the south-west), then wrap. */
const CUSTOMER_LOTS: readonly { x: number; y: number }[] = [
  { x: 6, y: 21 }, { x: 16, y: 25 }, { x: 28, y: 25 }, { x: 38, y: 24 }, { x: 4, y: 16 }, { x: 44, y: 21 },
  { x: 11, y: 20 }, { x: 33, y: 20 }, { x: 22, y: 27 }, { x: 4, y: 10 }, { x: 44, y: 6 }, { x: 16, y: 10 },
];
/** Datacenters that are neither city's own line up along the top of the home city. */
const extraDc = (i: number) => ({ x: 4 + i * 6, y: 2 });

export function mapView(s: GameState, net: NetState): MapView {
  const sites: MapSite[] = [];
  const devices: MapDevice[] = [];
  const configs = new Map<string, RunningConfig | null>();

  const home = s.names.site;
  const city2 = s.city2?.names.site ?? null;
  // The acquired company's city is on the map from the closing: its site, upstream and customers are the player's.
  const acq = s.acq && s.acq.owned !== null ? s.acq : null;
  const acqSite = acq?.names.site ?? null;
  const cities: MapCity[] = [
    { id: home, name: s.names.city, km: 0 },
    ...(s.city2 ? [{ id: s.city2.names.site, name: s.city2.names.city, km: s.city2.names.distanceKm }] : []),
    ...(acq ? [{ id: acq.names.site, name: acq.names.city, km: acqDistances(s.seed, s.names).home }] : []),
  ];
  // Each datacenter of a city sits in that city's centre; others line up along the top.
  const cityDc = (id: string) => id === home || id === city2 || id === acqSite;
  s.dc.datacenters.forEach((dc, i) => sites.push({ id: dc.id, kind: "datacenter", name: dc.name, ...(cityDc(dc.id) ? HOME_PLACE : extraDc(i)), connected: false, city: cityDc(dc.id) ? dc.id : home }));
  sites.push({ id: "ix", kind: "ix", name: `${s.names.ix.name} (${s.names.ix.short})`, ...IX_PLACE, connected: false, city: home });
  allUpstreams(s).forEach((u, i) => sites.push({ id: `upstream:${u.id}`, kind: "upstream", name: u.name, ...UPSTREAM_PLACES[u.label === "C" ? 0 : i % UPSTREAM_PLACES.length]!, connected: false, city: u.label === "C" ? city2! : home }));
  if (acq) sites.push({ id: `upstream:${acq.upstream.spec.id}`, kind: "upstream", name: acq.upstream.spec.name, ...UPSTREAM_PLACES[0]!, connected: false, city: acq.names.site });
  const customers = s.business.customers.filter((c) => c.device !== null && c.state !== "churned" && s.world.ai.some((d) => d.id === c.device));
  const customerSite = new Map(customers.map((c) => [c.device!, `customer:${c.id}`]));
  const lotsUsed = new Map<string, number>();
  const lotIn = (city: string): { x: number; y: number } => {
    const i = lotsUsed.get(city) ?? 0;
    lotsUsed.set(city, i + 1);
    const lot = CUSTOMER_LOTS[i % CUSTOMER_LOTS.length]!;
    return { x: lot.x, y: (lot.y + 2 * Math.floor(i / CUSTOMER_LOTS.length)) % CITY.h };
  };
  for (const c of customers) {
    const city = c.site ?? home;
    sites.push({ id: `customer:${c.id}`, kind: "customer", name: c.name, ...lotIn(city), connected: false, city });
  }
  for (const c of acq?.customers ?? []) {
    customerSite.set(c.device!, `customer:${c.id}`);
    sites.push({ id: `customer:${c.id}`, kind: "customer", name: c.name, ...lotIn(acq!.names.site), connected: false, city: acq!.names.site });
  }

  for (const d of s.world.devices) {
    const placed = s.dc.devices.find((x) => x.id === d.id);
    const site = s.dc.racks.find((r) => r.id === placed?.rack)?.dc ?? s.names.site;
    devices.push({ id: d.id, label: d.hostname, site, role: "player", asn: s.registry.asn, model: placed?.model ?? null });
    configs.set(d.id, d.applied);
  }
  for (const d of s.world.ai) {
    // The fabric is a switch without BGP: it belongs to the exchange's AS.
    const asn = d.role === "fabric" ? s.names.ix.rsAsn : (d.config.bgp?.localAs ?? 0);
    let site: string | null = null;
    if (d.role === "upstream") site = `upstream:${d.id}`;
    else if (d.role === "customer") site = customerSite.get(d.id) ?? null;
    else if (d.role === "acquired" && acq) site = d.id === acq.upstream.spec.id ? `upstream:${d.id}` : (customerSite.get(d.id) ?? null);
    else if (d.role === "routeserver" || d.role === "member" || d.role === "fabric") site = "ix";
    if (site === null) continue;
    const role: MapDeviceRole = d.role === "acquired" ? (site.startsWith("upstream:") ? "upstream" : "customer") : (d.role as MapDeviceRole);
    devices.push({ id: d.id, label: d.config.hostname, site, role, asn, model: null });
    configs.set(d.id, d.config);
  }

  const onMap = new Set(devices.map((d) => d.id));
  const traffic = routeFlows(net, [...demand(s.names), ...ixFlows(s, net, customerFlows(s)), ...cityFlows(s, net), ...(acq ? acqFlows(s, net) : [])]);
  const key = (e: { dev: string; iface: string } | null) => (e ? `${e.dev}:${e.iface}` : "");
  const circuits = (s.city2?.circuits ?? []).map((c) => {
    const p = circuitPorts(s, c);
    return { info: { circuit: c.id, carrier: c.carrier, km: c.km, rttMs: Math.round((c.latencyUs * 2) / 100) / 10 }, ends: new Set([key(p.a), key(p.b)]) };
  });
  const links: MapLink[] = [];
  net.l2.topology.links.forEach((l, i) => {
    if (!onMap.has(l.a.dev) || !onMap.has(l.b.dev)) return;
    const t = traffic.links[i]!;
    const ab = Math.round(t.aToB);
    const ba = Math.round(t.bToA);
    const longHaul = circuits.find((c) => c.ends.has(key(l.a)) && c.ends.has(key(l.b)))?.info ?? null;
    links.push({ a: { ...l.a }, b: { ...l.b }, up: l.up, capacity: l.mbps, ab, ba, utilisation: l.mbps > 0 ? Math.max(ab, ba) / l.mbps : 0, longHaul });
  });
  // A site is connected once one of its devices has an up link to a player router (the IX's own links do not count).
  const siteOf = new Map(devices.map((d) => [d.id, d.site]));
  const players = new Set(s.world.devices.map((d) => d.id));
  for (const l of links) {
    if (!l.up || !(players.has(l.a.dev) || players.has(l.b.dev))) continue;
    for (const site of sites) if (site.id === siteOf.get(l.a.dev) || site.id === siteOf.get(l.b.dev)) site.connected = true;
  }

  /** Interface address → device, to place a session whose neighbour does not answer. */
  const owner = new Map<string, string>();
  for (const [id, cfg] of configs) for (const iface of cfg?.interfaces ?? []) for (const a of iface.addrs) owner.set(formatIp(a.addr), id);
  const sessions: MapSession[] = net.sessions
    .filter((x) => players.has(x.dev))
    .map((x) => {
      const peer = formatIp(x.peer);
      const sum = (count: (f: (typeof x.families)[number]) => number) => x.families.reduce((t, f) => t + count(f), 0);
      return { dev: x.dev, name: x.name, peerDev: x.peerDev ?? owner.get(peer) ?? null, peer, peerAs: x.peerAs, ebgp: x.ebgp, state: x.state, info: x.info.code, received: sum((f) => f.imported), filtered: sum((f) => f.filtered), sent: sum((f) => f.exported.length) };
    });

  const ases: MapAs[] = [];
  const addAs = (asn: number, name: string, relation: MapRelation) => {
    const towards = sessions.filter((x) => (relation === "self" ? !x.ebgp : x.peerAs === asn));
    ases.push({ asn, name, relation, devices: devices.filter((d) => d.asn === asn).map((d) => d.id), sessions: towards.length, established: towards.filter((x) => x.state === "Established").length });
  };
  addAs(s.registry.asn, s.company, "self");
  for (const u of allUpstreams(s)) addAs(u.asn, u.name, "upstream");
  if (acq) addAs(acq.upstream.spec.asn, acq.upstream.spec.name, "upstream");
  for (const c of customers) addAs(c.asn, c.name, "customer");
  for (const c of acq?.customers ?? []) addAs(c.asn, c.name, "customer");
  for (const asn of new Set(devices.filter((d) => d.role === "routeserver").map((d) => d.asn))) addAs(asn, `${s.names.ix.short} route servers`, "peer");
  for (const m of s.names.ix.members) addAs(m.asn, m.name, "peer");

  return { day: s.day, asn: s.registry.asn, size: { ...CITY }, sites, devices, links, sessions, ases, cities };
}
