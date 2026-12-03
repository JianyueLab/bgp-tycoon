/**
 * The IX as devices on the network core (M5 plan decision 5): a peering fabric (an L2 switch), two route servers
 * running BIRD with `rs client` sessions and IRR-built import filters, and the member routers.
 */
import { parseCidr, parseIp, parsePrefix, type BgpSession, type Interface, type Link, type Policy, type RunningConfig } from "@bgp-tycoon/net";
import { compileBird } from "@bgp-tycoon/persona";
import type { AiDevice, World } from "../state.ts";
import type { IxMemberName, WorldNames } from "../world/names.ts";

/** Route servers on the LAN: hosts 1 and 2. */
export const RS_HOSTS = [1, 2] as const;
/** The fabric port the player's cross-connect lands on. */
export const PLAYER_FABRIC_PORT = "port1";
/** Fabric ports are 10G for the route servers and members. */
const MEMBER_PORT_MBPS = 10_000;
const FABRIC_LATENCY_US = 50;

/**
 * The members' traffic to the player is part of the base inbound demand from the Internet (Monitor's `demand`,
 * 300 Mbps from behind each upstream): together they send at most this much, 90% of it.
 */
export const MEMBER_TRAFFIC_CAP_MBPS = 540;

/** What member `m` sends the player each day, Mbps: its `mbps`, scaled down when the members' sum exceeds the cap. */
export function memberMbps(n: WorldNames, m: IxMemberName): number {
  const sum = n.ix.members.reduce((t, x) => t + x.mbps, 0);
  return sum > MEMBER_TRAFFIC_CAP_MBPS ? Math.round((m.mbps * MEMBER_TRAFFIC_CAP_MBPS) / sum) : m.mbps;
}

const stem = (n: WorldNames) => n.ix.short.toLowerCase();
export const fabricId = (n: WorldNames): string => `${stem(n)}-fabric`;
export const rsId = (n: WorldNames, k: number): string => `${stem(n)}-rs${k}`;
export const memberId = (n: WorldNames, m: IxMemberName): string => `${stem(n)}-as${m.asn}`;
/** Fabric port of a route server or member host. */
const fabricPort = (host: number) => `p${host}`;

/** Host `k` of the peering LAN in each family: `185.1.42.k` and `2001:7f8:b3::<k hex>:1`. */
export function lanHost(n: WorldNames, k: number): { v4: string; v6: string } {
  const [a, b, c] = n.ix.lan4.split(".");
  return { v4: `${a}.${b}.${c}.${k}`, v6: `${n.ix.lan6.replace(/\/64$/, "")}${k.toString(16)}:1` };
}
/** Route server `k`'s addresses (`…::fffc:k` in IPv6, as IXes number them). */
export function rsAddrs(n: WorldNames, k: number): { v4: string; v6: string } {
  return { v4: lanHost(n, k).v4, v6: `${n.ix.lan6.replace(/\/64$/, "")}fffc:${k}` };
}
/** The host number the IX assigns the player. */
export const playerHost = (n: WorldNames): number => 40 + (n.asn % 150);

/** Interface on the LAN with host addresses in both families. */
function lanIface(name: string, a: { v4: string; v6: string }): Interface {
  return { name, up: true, mtu: 1500, addrs: [parseCidr(`${a.v4}/24`)!, parseCidr(`${a.v6}/64`)!] };
}

/** First address of a prefix (a member's loopback). */
const firstHost = (p: string) => {
  const q = parsePrefix(p)!;
  return typeof q.addr === "number" ? q.addr + 1 : q.addr + 1n;
};

/** Accepts exactly `prefixes`: a member's own routes. */
function own(prefixes: string[]): Policy {
  return {
    kind: "rules",
    rules: prefixes.map((p) => {
      const prefix = parsePrefix(p)!;
      return { match: [{ kind: "prefix" as const, set: [{ prefix, ge: prefix.len, le: prefix.len }], negate: false }], actions: [], terminal: "accept" as const };
    }),
    default: "reject",
  };
}

const ALL: Policy = { kind: "all" };
const NONE: Policy = { kind: "none" };

/** The player as the IX knows it once a port is assigned. */
export interface IxPeer {
  asn: number;
  host: number;
}

/**
 * Route server `k`'s bird.conf: one `rs client` session per family to every member on the route servers, importing
 * only the member's IRR-registered prefixes from its own AS, and to the player when it has a port. The player's
 * import filter is rebuilt from the player's IRR data (`regenerateFilters`), so the text starts it at `none`.
 */
export function routeServerConf(n: WorldNames, k: number, player: IxPeer | null): string {
  const lines = [`# /etc/bird/bird.conf on rs${k}.${n.ix.domain}: generated nightly from the IRR.`, `router id ${rsAddrs(n, k).v4};`, "", "protocol device {", "}", ""];
  const session = (name: string, addr: string, asn: number, af: 4 | 6, filter: string) =>
    lines.push(`protocol bgp ${name} {`, `  local as ${n.ix.rsAsn};`, `  neighbor ${addr} as ${asn};`, "  rs client;", `  ipv${af} { import ${filter}; export all; };`, "}", "");
  for (const m of n.ix.members.filter((x) => x.routeServer)) {
    const a = lanHost(n, m.host);
    session(`as${m.asn}_v4`, a.v4, m.asn, 4, `where net ~ [ ${m.prefix4} ] && bgp_path ~ [= ${m.asn} =]`);
    session(`as${m.asn}_v6`, a.v6, m.asn, 6, `where net ~ [ ${m.prefix6} ] && bgp_path ~ [= ${m.asn} =]`);
  }
  if (player) {
    const a = lanHost(n, player.host);
    session(`as${player.asn}_v4`, a.v4, player.asn, 4, "none");
    session(`as${player.asn}_v6`, a.v6, player.asn, 6, "none");
  }
  return lines.join("\n");
}

function routeServerConfig(n: WorldNames, k: number, player: IxPeer | null): RunningConfig {
  const interfaces = [lanIface("eth1", rsAddrs(n, k))];
  const res = compileBird(routeServerConf(n, k, player), { ifaces: ["eth1"], interfaces });
  if (!res.ok) throw new Error(`route server config: ${res.error.message}`);
  const { protocols: _, ...bird } = res.config;
  return { hostname: `rs${k}.${n.ix.domain}`, interfaces, ...bird };
}

/** A member router: its LAN port, its prefixes on a loopback, sessions to the route servers and to the player once it peers. */
function memberConfig(n: WorldNames, m: IxMemberName, player: IxPeer | null): RunningConfig {
  const a = lanHost(n, m.host);
  const mine = own([m.prefix4, m.prefix6]);
  const session = (name: string, peer: string, peerAs: number, af: 4 | 6, imp: Policy): BgpSession => ({
    name,
    peer: parseIp(peer)!,
    peerAs,
    source: null,
    multihop: false,
    rrClient: false,
    families: [{ af, import: imp, export: mine, nextHopSelf: false }],
  });
  const sessions: BgpSession[] = [];
  if (m.routeServer) {
    for (const k of RS_HOSTS) {
      const rs = rsAddrs(n, k);
      sessions.push(session(`rs${k}_v4`, rs.v4, n.ix.rsAsn, 4, ALL), session(`rs${k}_v6`, rs.v6, n.ix.rsAsn, 6, ALL));
    }
  }
  if (player) {
    // The import filter is rebuilt from the player's IRR data (`regenerateFilters`).
    const p = lanHost(n, player.host);
    sessions.push(session("peer_v4", p.v4, player.asn, 4, NONE), session("peer_v6", p.v6, player.asn, 6, NONE));
  }
  const prefixes = [parsePrefix(m.prefix4)!, parsePrefix(m.prefix6)!];
  return {
    hostname: `rtr1.${stem(n)}.${m.name.toLowerCase().replace(/[^a-z]+/g, "")}.net`,
    routerId: parseIp(a.v4) as number,
    interfaces: [
      lanIface("eth1", a),
      { name: "lo", up: true, mtu: 65536, addrs: [{ addr: firstHost(m.prefix4), len: 32 }, { addr: firstHost(m.prefix6), len: 128 }] },
    ],
    statics: prefixes.map((net) => ({ net, via: null, blackhole: true })),
    ospf: [],
    bgp: { localAs: m.asn, sessions },
    originate: prefixes,
    originateOspf: false,
  };
}

/** The fabric has no configuration; the core switches frames between its ports (`Device.bridge`). */
function fabricConfig(n: WorldNames): RunningConfig {
  return { hostname: `fabric.${n.ix.domain}`, routerId: 0, interfaces: [], statics: [], ospf: [], bgp: null, originate: [], originateOspf: false };
}

/** Adds the IX to a new world: fabric, route servers and member routers, each member and route server on a fabric port. */
export function addIx(world: World, n: WorldNames): void {
  const fabric = fabricId(n);
  const hosts = [...RS_HOSTS, ...n.ix.members.map((m) => m.host)];
  world.topology.devices.push({ id: fabric, asn: n.ix.rsAsn, ifaces: [...hosts.map(fabricPort), PLAYER_FABRIC_PORT], bridge: true });
  const link = (dev: string, host: number): Link => ({ a: { dev: fabric, iface: fabricPort(host) }, b: { dev, iface: "eth1" }, mbps: MEMBER_PORT_MBPS, latencyUs: FABRIC_LATENCY_US, up: true });
  const ai: AiDevice[] = [{ id: fabric, role: "fabric", config: fabricConfig(n) }];
  for (const k of RS_HOSTS) {
    world.topology.devices.push({ id: rsId(n, k), asn: n.ix.rsAsn, ifaces: ["eth1"] });
    world.topology.links.push(link(rsId(n, k), k));
    ai.push({ id: rsId(n, k), role: "routeserver", config: routeServerConfig(n, k, null) });
  }
  for (const m of n.ix.members) {
    world.topology.devices.push({ id: memberId(n, m), asn: m.asn, ifaces: ["eth1"] });
    world.topology.links.push(link(memberId(n, m), m.host));
    ai.push({ id: memberId(n, m), role: "member", config: memberConfig(n, m, null) });
  }
  world.ai.push(...ai);
}

const configOf = (world: World, id: string): AiDevice => world.ai.find((d) => d.id === id)!;

/** The route servers get sessions to the player's port (filters still to be rebuilt from the IRR). */
export function addPlayerToRouteServers(world: World, n: WorldNames, player: IxPeer): void {
  for (const k of RS_HOSTS) configOf(world, rsId(n, k)).config = routeServerConfig(n, k, player);
}

/** Member `m` configures its side of a bilateral session with the player (filters still to be rebuilt from the IRR). */
export function addPlayerToMember(world: World, n: WorldNames, m: IxMemberName, player: IxPeer): void {
  configOf(world, memberId(n, m)).config = memberConfig(n, m, player);
}

/** The player's addresses on the LAN with their prefix lengths, as the port mail and portal show them. */
export function playerLan(n: WorldNames, host: number): { v4: string; v6: string } {
  const a = lanHost(n, host);
  return { v4: `${a.v4}/24`, v6: `${a.v6}/64` };
}
