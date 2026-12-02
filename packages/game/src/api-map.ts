/** The engine method behind the Map app (M4 Task 4): sites, devices, links with load, BGP sessions and AS relations. */
import { formatIp, routeFlows, type LinkEnd, type NetState, type RunningConfig, type SessionInfo, type SessionStateName } from "@bgp-tycoon/net";
import { IX } from "./api-registry-finance.ts";
import { customerFlows } from "./business/index.ts";
import { demand } from "./monitor/monitor.ts";
import { HOME_DC } from "./physical.ts";
import type { GameState } from "./state.ts";
import { UPSTREAMS } from "./world.ts";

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
}

export type MapDeviceRole = "player" | "upstream" | "customer" | "routeserver";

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
}

const CITY = { w: 48, h: 30 };
/** Fixed places in the city (plan decision 6): the home datacenter in the centre, upstream PoPs north, the IX east. */
const PLACES: Record<string, { x: number; y: number }> = {
  [HOME_DC]: { x: 22, y: 14 },
  ix: { x: 40, y: 13 },
  "upstream-a": { x: 10, y: 4 },
  "upstream-b": { x: 34, y: 4 },
};
/** Customer sites fill these lots, mostly south of the datacenter (clear of the map legend in the south-west), then wrap. */
const CUSTOMER_LOTS: readonly { x: number; y: number }[] = [
  { x: 6, y: 21 }, { x: 16, y: 25 }, { x: 28, y: 25 }, { x: 38, y: 24 }, { x: 4, y: 16 }, { x: 44, y: 21 },
  { x: 11, y: 20 }, { x: 33, y: 20 }, { x: 22, y: 27 }, { x: 4, y: 10 }, { x: 44, y: 6 }, { x: 16, y: 10 },
];
/** Further datacenters (multiple cities, later) line up west of the home one. */
const extraDc = (i: number) => ({ x: 4 + i * 6, y: 2 });

const upstreamSite = (label: string) => `upstream-${label.toLowerCase()}`;

export function mapView(s: GameState, net: NetState): MapView {
  const sites: MapSite[] = [];
  const devices: MapDevice[] = [];
  const configs = new Map<string, RunningConfig | null>();

  s.dc.datacenters.forEach((dc, i) => sites.push({ id: dc.id, kind: "datacenter", name: dc.name, ...(PLACES[dc.id] ?? extraDc(i)), connected: false }));
  sites.push({ id: "ix", kind: "ix", name: IX.name, ...PLACES.ix!, connected: false });
  for (const u of UPSTREAMS) sites.push({ id: upstreamSite(u.label), kind: "upstream", name: `Upstream ${u.label}`, ...PLACES[upstreamSite(u.label)]!, connected: false });
  const customers = s.business.customers.filter((c) => c.device !== null && c.state !== "churned" && s.world.ai.some((d) => d.id === c.device));
  const customerSite = new Map(customers.map((c) => [c.device!, `customer:${c.id}`]));
  customers.forEach((c, i) => {
    const lot = CUSTOMER_LOTS[i % CUSTOMER_LOTS.length]!;
    sites.push({ id: `customer:${c.id}`, kind: "customer", name: c.name, x: lot.x, y: (lot.y + 2 * Math.floor(i / CUSTOMER_LOTS.length)) % CITY.h, connected: false });
  });

  for (const d of s.world.devices) {
    const placed = s.dc.devices.find((x) => x.id === d.id);
    const site = s.dc.racks.find((r) => r.id === placed?.rack)?.dc ?? HOME_DC;
    devices.push({ id: d.id, label: d.hostname, site, role: "player", asn: s.registry.asn, model: placed?.model ?? null });
    configs.set(d.id, d.applied);
  }
  for (const d of s.world.ai) {
    const asn = d.config.bgp?.localAs ?? 0;
    let site: string | null = null;
    if (d.role === "upstream") site = upstreamSite(UPSTREAMS.find((u) => u.id === d.id)?.label ?? d.id);
    else if (d.role === "customer") site = customerSite.get(d.id) ?? null;
    else if (d.role === "routeserver") site = "ix";
    if (site === null) continue;
    devices.push({ id: d.id, label: d.config.hostname, site, role: d.role as MapDeviceRole, asn, model: null });
    configs.set(d.id, d.config);
  }

  const onMap = new Set(devices.map((d) => d.id));
  const traffic = routeFlows(net, [...demand(), ...customerFlows(s)]);
  const links: MapLink[] = [];
  net.l2.topology.links.forEach((l, i) => {
    if (!onMap.has(l.a.dev) || !onMap.has(l.b.dev)) return;
    const t = traffic.links[i]!;
    const ab = Math.round(t.aToB);
    const ba = Math.round(t.bToA);
    links.push({ a: { ...l.a }, b: { ...l.b }, up: l.up, capacity: l.mbps, ab, ba, utilisation: l.mbps > 0 ? Math.max(ab, ba) / l.mbps : 0 });
  });
  const siteOf = new Map(devices.map((d) => [d.id, d.site]));
  for (const l of links) {
    if (!l.up) continue;
    for (const site of sites) if (site.id === siteOf.get(l.a.dev) || site.id === siteOf.get(l.b.dev)) site.connected = true;
  }

  /** Interface address → device, to place a session whose neighbour does not answer. */
  const owner = new Map<string, string>();
  for (const [id, cfg] of configs) for (const iface of cfg?.interfaces ?? []) for (const a of iface.addrs) owner.set(formatIp(a.addr), id);
  const players = new Set(s.world.devices.map((d) => d.id));
  const sessions: MapSession[] = net.sessions
    .filter((x) => players.has(x.dev))
    .map((x) => {
      const peer = formatIp(x.peer);
      const sum = (k: "imported" | "filtered" | "exported") => x.families.reduce((t, f) => t + f[k], 0);
      return { dev: x.dev, name: x.name, peerDev: x.peerDev ?? owner.get(peer) ?? null, peer, peerAs: x.peerAs, ebgp: x.ebgp, state: x.state, info: x.info.code, received: sum("imported"), filtered: sum("filtered"), sent: sum("exported") };
    });

  const ases: MapAs[] = [];
  const addAs = (asn: number, name: string, relation: MapRelation) => {
    const towards = sessions.filter((x) => (relation === "self" ? !x.ebgp : x.peerAs === asn));
    ases.push({ asn, name, relation, devices: devices.filter((d) => d.asn === asn).map((d) => d.id), sessions: towards.length, established: towards.filter((x) => x.state === "Established").length });
  };
  addAs(s.registry.asn, s.company, "self");
  for (const u of UPSTREAMS) addAs(u.asn, `Upstream ${u.label}`, "upstream");
  for (const c of customers) addAs(c.asn, c.name, "customer");
  for (const asn of new Set(devices.filter((d) => d.role === "routeserver").map((d) => d.asn))) addAs(asn, `${IX.name} route servers`, "peer");

  return { day: s.day, asn: s.registry.asn, size: { ...CITY }, sites, devices, links, sessions, ases };
}
