import { formatIp, parseCidr, parseIp, parsePrefix, type IpAddr, type Link, type Policy, type Prefix, type RunningConfig } from "@bgp-tycoon/net";
import type { SyntheticHop } from "@bgp-tycoon/persona";
import { DEVICE_MODELS } from "./dc/catalogue.ts";
import type { AiDevice, PlayerDevice, World } from "./state.ts";
import type { UpstreamSpec, WorldNames } from "./world/names.ts";

/** The player's first router and resources in this world (plan decision 11, M5 decision 2). */
export interface PlayerSpec {
  id: string;
  hostname: string;
  asn: number;
  ifaces: readonly string[];
  prefix4: string;
  prefix6: string;
}

/** A player device's fully qualified hostname: `br1.hal1.northline.net`. */
export const fqdn = (n: WorldNames, id: string): string => `${id}.${n.domain}`;

export const playerOf = (n: WorldNames): PlayerSpec => ({ id: n.routers[0]!, hostname: fqdn(n, n.routers[0]!), asn: n.asn, ifaces: ["eth1", "eth2"], prefix4: n.prefix4, prefix6: n.prefix6 });

/** The remote Internet's "full table": 16 aggregates per family (plan decision 6). */
export const AGGREGATES: readonly string[] = [
  ...Array.from({ length: 16 }, (_, i) => `${i * 16}.0.0.0/4`),
  ...Array.from({ length: 16 }, (_, i) => `2${i.toString(16)}00::/8`),
];

const ip = (s: string): IpAddr => parseIp(s)!;
const pfx = (s: string): Prefix => parsePrefix(s)!;
/** The `n`th address of a link net (0-based). */
const nth = (net: string, n: number): IpAddr => {
  const p = pfx(net);
  return typeof p.addr === "number" ? p.addr + n : p.addr + BigInt(n);
};
const cidr = (net: string, n: number) => ({ addr: nth(net, n), len: pfx(net).len });

/** Player-side addresses of an upstream link. */
export const playerAddrs = (u: UpstreamSpec) => ({ v4: formatIp(nth(u.link4, 1)), v6: formatIp(nth(u.link6, 1)), peer4: formatIp(nth(u.link4, 0)), peer6: formatIp(nth(u.link6, 0)) });

/** Loopback addresses of story router `k` (1-based): the `k`th address of each player prefix. */
export const loopback = (n: WorldNames, k: number) => ({ v4: formatIp(nth(n.prefix4, k)), v6: formatIp(nth(n.prefix6, k)) });

export function synthetic(n: WorldNames): Record<string, SyntheticHop[]> {
  return Object.fromEntries(
    n.upstreams.map((u) => [u.remote, u.synthetic.map(([v4, v6]) => ({ v4: ip(v4) as number, v6: ip(v6) as bigint, latencyUs: 2500 }))]),
  );
}

const ALL: Policy = { kind: "all" };

export function upstreamConfig(n: WorldNames, u: UpstreamSpec): RunningConfig {
  // Accept the player's prefixes and nothing else, as an upstream with an IRR-built filter would.
  const customer: Policy = {
    kind: "rules",
    rules: [
      {
        match: [{ kind: "prefix", set: [{ prefix: pfx(n.prefix4), ge: 24, le: 24 }, { prefix: pfx(n.prefix6), ge: 48, le: 48 }], negate: false }],
        actions: [],
        terminal: "accept",
      },
    ],
    default: "reject",
  };
  return {
    hostname: u.hostname,
    routerId: nth(u.link4, 0) as number,
    interfaces: [
      { name: "eth1", up: true, mtu: 1500, addrs: [cidr(u.link4, 0), cidr(u.link6, 0)] },
      { name: "eth2", up: true, mtu: 9000, addrs: [cidr(u.core4, 0), cidr(u.core6, 0)] },
    ],
    statics: [],
    ospf: [],
    bgp: {
      localAs: u.asn,
      sessions: [
        // The IPv4 session also carries IPv6 if the customer asks for it.
        {
          name: "customer",
          peer: nth(u.link4, 1),
          peerAs: n.asn,
          source: null,
          multihop: false,
          rrClient: false,
          families: [
            { af: 4, import: customer, export: ALL, nextHopSelf: false },
            { af: 6, import: customer, export: ALL, nextHopSelf: false },
          ],
        },
        { name: "customer6", peer: nth(u.link6, 1), peerAs: n.asn, source: null, multihop: false, rrClient: false, families: [{ af: 6, import: customer, export: ALL, nextHopSelf: false }] },
        {
          name: "core",
          peer: nth(u.core4, 1),
          peerAs: u.asn,
          source: null,
          multihop: false,
          rrClient: false,
          families: [
            { af: 4, import: ALL, export: ALL, nextHopSelf: true },
            { af: 6, import: ALL, export: ALL, nextHopSelf: true },
          ],
        },
      ],
    },
    // The link nets must be announced inwards, or the remote cannot answer the player's pings and traceroutes.
    originate: [pfx(u.link4), pfx(u.link6)],
    originateOspf: false,
  };
}

/**
 * The remote Internet behind upstream `u`: the aggregates, its own specifics, and the IX members' prefixes (members buy
 * transit too), passed on with the member's AS in the path, so the player learns them as `[upstream, member]`.
 */
export function remoteConfig(n: WorldNames, u: UpstreamSpec): RunningConfig {
  const members = n.ix.members.map((m) => ({ asn: m.asn, prefixes: [m.prefix4, m.prefix6].map(pfx) }));
  const announced = [...[...AGGREGATES, u.specific4, u.specific6].map(pfx), ...members.flatMap((m) => m.prefixes)];
  const viaMember: Policy = {
    kind: "rules",
    rules: members.map((m) => ({
      match: [{ kind: "prefix" as const, set: m.prefixes.map((prefix) => ({ prefix, ge: prefix.len, le: prefix.len })), negate: false }],
      actions: [{ kind: "prepend" as const, asn: m.asn, count: 1 }],
      terminal: "accept" as const,
    })),
    default: "accept",
  };
  return {
    hostname: u.remoteHostname,
    routerId: ip(u.target4) as number,
    interfaces: [
      { name: "eth1", up: true, mtu: 9000, addrs: [cidr(u.core4, 1), cidr(u.core6, 1)] },
      { name: "lo", up: true, mtu: 65536, addrs: [parseCidr(`${u.target4}/32`)!, parseCidr(`${u.target6}/128`)!] },
    ],
    statics: announced.map((net) => ({ net, via: null, blackhole: true })),
    ospf: [],
    bgp: {
      localAs: u.asn,
      sessions: [
        {
          name: "border",
          peer: nth(u.core4, 0),
          peerAs: u.asn,
          source: null,
          multihop: false,
          rrClient: false,
          families: [
            { af: 4, import: ALL, export: viaMember, nextHopSelf: false },
            { af: 6, import: ALL, export: viaMember, nextHopSelf: false },
          ],
        },
      ],
    },
    originate: announced,
    originateOspf: false,
  };
}

/** The stub bird.conf of a new linux-bird router. */
export const birdStub = (hostname: string): string => `# /etc/bird/bird.conf: BIRD 2 configuration for ${hostname}.
# Apply changes with: birdc configure

log syslog all;

protocol device {
}

protocol kernel {
  ipv4 { export all; };
}

protocol kernel {
  ipv6 { export all; };
}
`;

/** A new linux-bird player device. */
export function linuxDevice(id: string, hostname: string, installedDay = 1): PlayerDevice {
  return {
    id,
    hostname,
    persona: "linux-bird",
    fs: {
      "/etc/hostname": `${hostname}\n`,
      "/etc/bird/bird.conf": birdStub(hostname),
      "/var/log/bird.log": "<INFO> Started\n",
    },
    applied: null,
    installedDay,
  };
}

/** Day-1 world without player-side links: those come from the DC layer (`physical.ts`). */
export function newWorld(n: WorldNames): World {
  const player = playerOf(n);
  const ai: AiDevice[] = n.upstreams.flatMap((u) => [
    { id: u.id, role: "upstream" as const, config: upstreamConfig(n, u) },
    { id: u.remote, role: "remote" as const, config: remoteConfig(n, u) },
  ]);
  return {
    topology: {
      devices: [
        { id: player.id, asn: player.asn, ifaces: DEVICE_MODELS["r-small"].ports.map((p) => p.name) },
        ...n.upstreams.flatMap((u) => [
          { id: u.id, asn: u.asn, ifaces: ["eth1", "eth2"] },
          { id: u.remote, asn: u.asn, ifaces: ["eth1"] },
        ]),
      ],
      links: [
        ...n.upstreams.map((u): Link => ({ a: { dev: u.id, iface: "eth2" }, b: { dev: u.remote, iface: "eth1" }, mbps: 100_000, latencyUs: 1000, up: true })),
      ],
    },
    devices: [linuxDevice(player.id, player.hostname)],
    ai,
  };
}

/** Whether upstream `u` is cabled to a player router (to `dev` when given). */
export function isCabled(world: World, u: UpstreamSpec, dev?: string): boolean {
  return world.topology.links.some((l) => (dev === undefined ? world.devices.some((d) => d.id === l.a.dev) : l.a.dev === dev) && l.b.dev === u.id);
}
