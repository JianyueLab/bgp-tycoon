/**
 * The IX portal (M5 plan decision 5): port application with a cross-connect and LAN addresses, route-server
 * sessions, bilateral peering requests the members answer by policy and traffic, and the peering traffic share.
 */
import { TextError, tx, type Text } from "@bgp-tycoon/i18n";
import { forward, parseIp, parsePrefix, type Flow, type NetState } from "@bgp-tycoon/net";
import { addWorkingDays } from "../calendar.ts";
import { byCast, byCoordinator, domainFor } from "../cast.ts";
import { DEVICE_MODELS, type PortType } from "../dc/catalogue.ts";
import { signContract, startBilling } from "../finance/contracts.ts";
import { send } from "../mail.ts";
import { regenerateFilters } from "../registry/filters.ts";
import type { Sample } from "../monitor/monitor.ts";
import type { GameState } from "../state.ts";
import { xcId, type IxMemberName, type WorldNames } from "../world/names.ts";
import { addPlayerToMember, addPlayerToRouteServers, fabricId, lanHost, memberId, memberMbps, PLAYER_FABRIC_PORT, playerHost, playerLan, rsAddrs, RS_HOSTS } from "./model.ts";
import type { IxDecline, IxPort, IxRequest, IxSpeed } from "./types.ts";

/** IX port prices (dollars) and the router port type each speed needs. */
export const IX_PORTS: readonly { speed: IxSpeed; port: PortType; mbps: number; monthly: number; setup: number }[] = [
  { speed: "10G", port: "SFP+", mbps: 10_000, monthly: 400, setup: 500 },
  { speed: "100G", port: "QSFP28", mbps: 100_000, monthly: 1800, setup: 1000 },
];
/** The cross-connect `to` of the player's IX port (`physical.ts` lands it on the fabric). */
export const IX_XC_TO = "ix:port";
/** Cross-connect order number of the IX port (upstreams use 0–1, customers 10 and up). */
const IX_XC_K = 5;
/** Working days a member takes to answer a peering request. */
const ANSWER_DAYS = 2;

/** The IX member portal's address. */
export const ixSite = (n: WorldNames): string => `my.${n.ix.domain}`;
const ixName = (n: WorldNames) => `${n.ix.name} (${n.ix.short})`;

/** One IX member as the portal lists it. */
export interface IxMember {
  name: string;
  asn: number;
  policy: "open" | "selective" | "restrictive";
  /** Whether it peers with the route servers. */
  routeServer: boolean;
  v4: string;
  v6: string;
  /** Its announced prefixes. */
  prefixes: string[];
}

/** The player's port as the portal shows it. */
export interface IxPortView {
  speed: IxSpeed;
  dev: string;
  iface: string;
  /** The player's LAN addresses with prefix length. */
  v4: string;
  v6: string;
  xc: string;
  applied: number;
  live: number | null;
}

/** A peering request: sent by the player (`out`) or a member's invitation by mail (`in`). */
export interface IxRequestView {
  day: number;
  name: string;
  asn: number;
  direction: "in" | "out";
  status: "invited" | "pending" | "accepted" | "declined";
  /** Why the member declined. */
  reason: Text | null;
}

/** The IX portal: the exchange, its route servers, members, port prices, the player's port and peering requests. */
export interface IxView {
  name: string;
  site: string;
  peeringLan4: string;
  peeringLan6: string;
  routeServers: { name: string; asn: number; v4: string; v6: string }[];
  members: IxMember[];
  /** Port prices and the router port type (`SFP+`, `QSFP28`) each speed needs. */
  ports: { speed: IxSpeed; port: PortType; monthly: number; setup: number }[];
  /** Whether the player has a port (applied for or live). */
  member: boolean;
  port: IxPortView | null;
  requests: IxRequestView[];
  /** Share of the player's external traffic (transit plus peering) carried over the IX in the latest sample, 0–1. */
  peeringShare: number;
}

const memberByAsn = (n: WorldNames, asn: number) => n.ix.members.find((m) => m.asn === asn);
const player = (s: GameState, port: IxPort) => ({ asn: s.names.asn, host: port.host });

/** Members that invited the player by mail (the generator's `mail.peering.subject`). */
function invitations(s: GameState): { day: number; member: IxMemberName }[] {
  return s.mail.flatMap((m) => {
    const name = m.thread.startsWith("ix-") && m.subject.key === "mail.peering.subject" ? m.subject.params?.name : undefined;
    const member = s.names.ix.members.find((x) => x.name === name);
    return member ? [{ day: m.day, member }] : [];
  });
}

const DECLINE_TEXT: Record<IxDecline, Text> = { small: tx("ix.decline.small"), restrictive: tx("ix.decline.restrictive") };

export function ixView(s: GameState): IxView {
  const n = s.names;
  const port = s.ix.port;
  const out = s.ix.requests.map((r): IxRequestView => ({ day: r.day, name: memberByAsn(n, r.asn)!.name, asn: r.asn, direction: "out", status: r.status, reason: r.reason ? DECLINE_TEXT[r.reason] : null }));
  const inbound = invitations(s).map(({ day, member }): IxRequestView => ({ day, name: member.name, asn: member.asn, direction: "in", status: "invited", reason: null }));
  return structuredClone({
    name: ixName(n),
    site: ixSite(n),
    peeringLan4: n.ix.lan4,
    peeringLan6: n.ix.lan6,
    routeServers: RS_HOSTS.map((k) => ({ name: `rs${k}.${n.ix.domain}`, asn: n.ix.rsAsn, ...rsAddrs(n, k) })),
    members: [...n.ix.members].sort((a, b) => a.asn - b.asn).map((m) => ({ name: m.name, asn: m.asn, policy: m.policy, routeServer: m.routeServer, ...lanHost(n, m.host), prefixes: [m.prefix4, m.prefix6] })),
    ports: IX_PORTS.map(({ speed, port, monthly, setup }) => ({ speed, port, monthly, setup })),
    member: port !== null,
    port: port && { speed: port.speed, dev: port.dev, iface: port.iface, ...playerLan(n, port.host), xc: port.xc, applied: port.applied, live: port.live },
    requests: [...inbound, ...out].sort((a, b) => a.day - b.day),
    peeringShare: peeringShare(s),
  });
}

/**
 * Applies for a port for router `dev`'s `iface`: pays the setup fee, signs the port contract (billed once live),
 * assigns LAN addresses, configures the route servers and has the datacenter add the cross-connect to order in DCIM.
 */
export function applyPort(s: GameState, dev: string, iface: string, speed: IxSpeed): IxPort {
  const n = s.names;
  if (s.ix.port) throw new TextError(tx("error.ix.hasPort", { ix: ixName(n) }));
  const price = IX_PORTS.find((p) => p.speed === speed);
  if (!price) throw new TextError(tx("error.ix.speed", { speed }));
  const placed = s.dc.devices.find((d) => d.id === dev);
  if (!s.world.devices.some((d) => d.id === dev) || !placed) throw new TextError(tx("error.noDevice", { dev }));
  const spec = DEVICE_MODELS[placed.model].ports.find((p) => p.name === iface);
  if (!spec) throw new TextError(tx("error.ix.iface", { dev, iface }));
  if (spec.type !== price.port) throw new TextError(tx("error.ix.portType", { dev, iface, speed, type: price.port }));
  const contract = signContract(s, { party: "supplier", counterparty: ixName(n), device: fabricId(n), quote: { portMbps: price.mbps, commitMbps: price.mbps, commitRate: price.monthly / price.mbps, burstRate: 0, termMonths: 12, deliveryDays: 10 } });
  s.cash -= price.setup;
  s.ledger.push({ day: s.day, label: tx("ledger.ixSetup", { ix: n.ix.short, speed }), amount: -price.setup });
  const port: IxPort = { speed, dev, iface, host: playerHost(n), xc: xcId(n, IX_XC_K), contract: contract.id, applied: s.day, live: null };
  s.ix.port = port;
  if (!s.dc.crossConnects.some((x) => x.id === port.xc)) s.dc.crossConnects.push({ id: port.xc, dc: n.site, to: IX_XC_TO, panelPort: null });
  addPlayerToRouteServers(s.world, n, player(s, port));
  regenerateFilters(s.world, s.registry);
  const lan = playerLan(n, port.host);
  const [rs1, rs2] = RS_HOSTS.map((k) => rsAddrs(n, k)) as [{ v4: string; v6: string }, { v4: string; v6: string }];
  send(s, {
    thread: "ix-port",
    subject: tx("mail.ixPort.subject", { ix: n.ix.short, speed }),
    ...byCast(s, "ixOps", tx("mail.ixPort.body", { ix: ixName(n), speed, dev, iface, v4: lan.v4, v6: lan.v6, xc: port.xc, rsAsn: n.ix.rsAsn, rs1v4: rs1.v4, rs1v6: rs1.v6, rs2v4: rs2.v4, rs2v6: rs2.v6, asn: n.asn })),
  });
  return port;
}

/** Sends member `asn` a bilateral peering request; it answers by mail in two working days. Needs a live port. */
export function requestPeering(s: GameState, asn: number): IxRequest {
  const n = s.names;
  const m = memberByAsn(n, asn);
  if (!m) throw new TextError(tx("error.ix.noMember", { asn, ix: n.ix.short }));
  if (!s.ix.port?.live) throw new TextError(tx("error.ix.noPort", { ix: n.ix.short }));
  if (s.ix.requests.some((r) => r.asn === asn && r.status !== "declined")) throw new TextError(tx("error.ix.requested", { name: m.name }));
  const r: IxRequest = { asn, day: s.day, answerDay: addWorkingDays(s.day, ANSWER_DAYS), status: "pending", reason: null };
  s.ix.requests.push(r);
  return r;
}

/** Links between a player router and the fabric (the player's IX port). */
function portLinks(s: GameState) {
  const fabric = fabricId(s.names);
  return s.world.topology.links.filter((l) => l.b.dev === fabric && l.b.iface === PLAYER_FABRIC_PORT);
}

/** The player's external traffic in a sample (default the latest), Mbps in the busier direction: over transit and over the IX. */
export function externalTraffic(s: GameState, sample: Sample | undefined = s.monitor.samples.at(-1)): { transit: number; peering: number } {
  const out = { transit: 0, peering: 0 };
  if (!sample) return out;
  const upstreams = new Set(s.names.upstreams.map((u) => u.id));
  const fabric = fabricId(s.names);
  for (const [key, l] of Object.entries(sample.links)) {
    const far = key.split("|").map((e) => e.slice(0, e.lastIndexOf(":")));
    const peak = Math.max(l.ab, l.ba);
    if (far.some((d) => upstreams.has(d))) out.transit += peak;
    else if (far.includes(fabric)) out.peering += peak;
  }
  return out;
}

/** Share of external traffic carried over the IX in a sample (default the latest), 0–1. */
export function peeringShare(s: GameState, sample: Sample | undefined = s.monitor.samples.at(-1)): number {
  const t = externalTraffic(s, sample);
  return t.transit + t.peering > 0 ? t.peering / (t.transit + t.peering) : 0;
}

/** Whether member `m` peers: it invited the player, or its policy and the player's traffic allow it. */
function decide(s: GameState, m: IxMemberName): IxDecline | null {
  if (m.policy === "open" || invitations(s).some((i) => i.member.asn === m.asn)) return null;
  const t = externalTraffic(s);
  if (t.transit + t.peering >= m.minMbps) return null;
  return m.policy === "restrictive" ? "restrictive" : "small";
}

/**
 * Morning: the port goes live once its cross-connect reaches a player router (billing starts, the IX mails), and
 * members answer the requests that are due, configuring their side when they accept. Their peering coordinator writes.
 */
export function portMorning(s: GameState): void {
  const n = s.names;
  const port = s.ix.port;
  if (!port) return;
  if (port.live === null && portLinks(s).some((l) => l.up)) {
    port.live = s.day;
    startBilling(s, port.contract);
    send(s, { thread: "ix-port", subject: tx("mail.ixLive.subject", { ix: n.ix.short }), ...byCast(s, "ixOps", tx("mail.ixLive.body", { ix: ixName(n), site: ixSite(n) })) });
  }
  let changed = false;
  for (const r of s.ix.requests) {
    if (r.status !== "pending" || r.answerDay > s.day) continue;
    const m = memberByAsn(n, r.asn)!;
    const reason = decide(s, m);
    const org = { name: m.name, domain: domainFor(m.name) };
    const coordinator = n.ix.members.indexOf(m);
    const theirs = lanHost(n, m.host);
    if (reason === null) {
      r.status = "accepted";
      addPlayerToMember(s.world, n, m, player(s, port));
      changed = true;
      const lan = playerLan(n, port.host);
      send(s, { thread: `ix-peer-${m.asn}`, subject: tx("mail.ixAccepted.subject", { name: m.name }), ...byCoordinator(org, coordinator, tx("mail.ixAccepted.body", { name: m.name, asn: m.asn, v4: theirs.v4, v6: theirs.v6, ours4: lan.v4, ours6: lan.v6, company: s.company })) });
    } else {
      r.status = "declined";
      r.reason = reason;
      send(s, { thread: `ix-peer-${m.asn}`, subject: tx("mail.ixDeclined.subject", { name: m.name }), ...byCoordinator(org, coordinator, tx(reason === "small" ? "mail.ixDeclined.small" : "mail.ixDeclined.restrictive", { name: m.name, mbps: m.minMbps, company: s.company })) });
    }
  }
  if (changed) regenerateFilters(s.world, s.registry);
}

/** First address of a prefix: where traffic to a network is aimed. */
function firstHost(p: string) {
  const q = parsePrefix(p)!;
  return typeof q.addr === "number" ? q.addr + 1 : q.addr + 1n;
}

/** Share of each customer's outbound traffic that goes to the IX members' networks, by member traffic weight. */
export const CUSTOMER_TO_MEMBERS = 0.4;

/**
 * Traffic with the IX members, added to the customer flows (`customer`).
 *
 * From the members: part of the base inbound demand (Monitor's `demand` leaves it out), each member sends
 * `memberMbps` to the player's prefix. A member with a route to the player over the IX sends it there, and the first
 * router answers with a third of it, routed as the player's routing decides (over transit while transit is
 * preferred). A member without one reaches the player through its own transit, half over each upstream, as the
 * rest of the Internet does.
 *
 * To the members: `CUSTOMER_TO_MEMBERS` of each customer's outbound traffic is for members' networks. The part for a
 * member the customer's packets reach over the IX goes there; the rest stays where the customer flows send it, over
 * transit, so a network without peering carries exactly the customer flows.
 */
export function ixFlows(s: GameState, net: NetState, customer: readonly Flow[]): Flow[] {
  const n = s.names;
  const to = parseIp(n.prefix4.replace(/0\/24$/, "1"))!;
  const src = n.routers[0]!;
  // Members are only on the IX fabric: a packet that ends at the member's router went over the IX.
  const members = n.ix.members.map((m) => ({ id: memberId(n, m), mbps: memberMbps(n, m), host: firstHost(m.prefix4) }));
  const weight = members.reduce((t, x) => t + x.mbps, 0);
  const customers = new Set(s.business.customers.flatMap((c) => (c.device ? [c.device] : [])));
  const overIx = new Map<string, typeof members>();
  const reached = (dev: string) => {
    let out = overIx.get(dev);
    if (!out) overIx.set(dev, (out = members.filter((x) => forward(net, dev, x.host).hops.at(-1)?.dev === x.id)));
    return out;
  };
  const flows = customer.flatMap((f): Flow[] => {
    if (!customers.has(f.src) || weight === 0) return [f];
    const peers = reached(f.src);
    if (peers.length === 0) return [f];
    const diverted = peers.map((x) => ({ src: f.src, dst: x.host, mbps: (f.mbps * CUSTOMER_TO_MEMBERS * x.mbps) / weight }));
    return [{ ...f, mbps: f.mbps - diverted.reduce((t, d) => t + d.mbps, 0) }, ...diverted];
  });
  for (const x of members) {
    if (!net.fib.get(x.id)?.lookup(to)) flows.push(...n.upstreams.map((u) => ({ src: u.remote, dst: to, mbps: x.mbps / n.upstreams.length })));
    else flows.push({ src: x.id, dst: to, mbps: x.mbps }, { src, dst: x.host, mbps: Math.round(x.mbps / 3) });
  }
  return flows;
}
