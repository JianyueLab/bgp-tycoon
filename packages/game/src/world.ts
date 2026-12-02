import { formatIp, parseCidr, parseIp, parsePrefix, type IpAddr, type Link, type Policy, type Prefix, type RunningConfig } from "@bgp-tycoon/net";
import type { SyntheticHop } from "@bgp-tycoon/persona";
import type { AiDevice, PlayerDevice, World } from "./state.ts";

/** The player's router (plan decision 11). */
export const PLAYER = {
  id: "r1",
  hostname: "r1.city1",
  asn: 64512,
  ifaces: ["eth1", "eth2"],
  prefix4: "203.0.113.0/24",
  prefix6: "2001:db8:100::/48",
} as const;

export interface UpstreamSpec {
  /** Device ids: the upstream's border router and its remote Internet device. */
  id: string;
  remote: string;
  label: "A" | "B";
  asn: number;
  /** The player's interface the upstream is cabled to. */
  playerIface: string;
  /** Link nets to the player: the upstream takes the first address, the player the second. */
  link4: string;
  link6: string;
  /** Internal link between upstream and remote. */
  core4: string;
  core6: string;
  /** Traceroute targets on the remote, inside prefixes only that remote announces. */
  target4: string;
  target6: string;
  specific4: string;
  specific6: string;
  /** Routers shown between the upstream and its remote. */
  synthetic: [string, string][];
  linkLatencyUs: number;
}

export const UPSTREAM_A: UpstreamSpec = {
  id: "upa",
  remote: "rema",
  label: "A",
  asn: 64600,
  playerIface: "eth1",
  link4: "198.51.100.0/31",
  link6: "2001:db8:ffff::/127",
  core4: "100.64.0.0/31",
  core6: "fd00:a::/127",
  target4: "192.0.2.1",
  target6: "2001:db8:aaaa::1",
  specific4: "192.0.2.0/24",
  specific6: "2001:db8:aaaa::/48",
  synthetic: [
    ["100.64.10.1", "2001:db8:aaaa:ff::1"],
    ["100.64.10.5", "2001:db8:aaaa:ff::5"],
  ],
  linkLatencyUs: 450,
};

export const UPSTREAM_B: UpstreamSpec = {
  id: "upb",
  remote: "remb",
  label: "B",
  asn: 64700,
  playerIface: "eth2",
  link4: "198.51.100.2/31",
  link6: "2001:db8:ffff::2/127",
  core4: "100.64.0.2/31",
  core6: "fd00:b::/127",
  target4: "198.18.0.1",
  target6: "2001:db8:bbbb::1",
  specific4: "198.18.0.0/24",
  specific6: "2001:db8:bbbb::/48",
  synthetic: [
    ["100.64.20.1", "2001:db8:bbbb:ff::1"],
    ["100.64.20.5", "2001:db8:bbbb:ff::5"],
  ],
  linkLatencyUs: 600,
};

export const UPSTREAMS = [UPSTREAM_A, UPSTREAM_B] as const;

/** The remote Internet's "full table": 16 aggregates per family (plan decision 6). */
export const AGGREGATES: readonly string[] = [
  ...Array.from({ length: 16 }, (_, i) => `${i * 16}.0.0.0/4`),
  ...Array.from({ length: 16 }, (_, i) => `2${i.toString(16)}00::/8`),
];

/** A remote IPv4 destination both remotes announce only through an aggregate (step 4 checks its FIB entry). */
export const PROBE4 = "8.8.8.8";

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

export function synthetic(): Record<string, SyntheticHop[]> {
  return Object.fromEntries(
    UPSTREAMS.map((u) => [u.remote, u.synthetic.map(([v4, v6]) => ({ v4: ip(v4) as number, v6: ip(v6) as bigint, latencyUs: 2500 }))]),
  );
}

const ALL: Policy = { kind: "all" };

function upstreamConfig(u: UpstreamSpec): RunningConfig {
  // Accept the player's prefixes and nothing else, as an upstream with an IRR-built filter would.
  const customer: Policy = {
    kind: "rules",
    rules: [
      {
        match: [{ kind: "prefix", set: [{ prefix: pfx(PLAYER.prefix4), ge: 24, le: 24 }, { prefix: pfx(PLAYER.prefix6), ge: 48, le: 48 }], negate: false }],
        actions: [],
        terminal: "accept",
      },
    ],
    default: "reject",
  };
  return {
    hostname: `border1.upstream-${u.label.toLowerCase()}`,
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
          peerAs: PLAYER.asn,
          source: null,
          multihop: false,
          rrClient: false,
          families: [
            { af: 4, import: customer, export: ALL, nextHopSelf: false },
            { af: 6, import: customer, export: ALL, nextHopSelf: false },
          ],
        },
        { name: "customer6", peer: nth(u.link6, 1), peerAs: PLAYER.asn, source: null, multihop: false, rrClient: false, families: [{ af: 6, import: customer, export: ALL, nextHopSelf: false }] },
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

function remoteConfig(u: UpstreamSpec): RunningConfig {
  const announced = [...AGGREGATES, u.specific4, u.specific6].map(pfx);
  return {
    hostname: `internet.upstream-${u.label.toLowerCase()}`,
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
            { af: 4, import: ALL, export: ALL, nextHopSelf: false },
            { af: 6, import: ALL, export: ALL, nextHopSelf: false },
          ],
        },
      ],
    },
    originate: announced,
    originateOspf: false,
  };
}

export const BIRD_CONF_STUB = `# /etc/bird/bird.conf: BIRD 2 configuration for r1.city1.
# Apply changes with: birdc configure

log syslog all;

protocol device {
}
`;

function playerDevice(): PlayerDevice {
  return {
    id: PLAYER.id,
    hostname: PLAYER.hostname,
    persona: "linux-bird",
    fs: {
      "/etc/hostname": `${PLAYER.hostname}\n`,
      "/etc/bird/bird.conf": BIRD_CONF_STUB,
      "/var/log/bird.log": "<INFO> Started\n",
    },
    applied: null,
  };
}

/** The cable between the player's router and an upstream. */
export function playerLink(u: UpstreamSpec): Link {
  return { a: { dev: PLAYER.id, iface: u.playerIface }, b: { dev: u.id, iface: "eth1" }, mbps: 1000, latencyUs: u.linkLatencyUs, up: true };
}

/** Day-1 world: r1 cabled to upstream A; upstream B exists but is not cabled yet. */
export function newWorld(): World {
  const ai: AiDevice[] = UPSTREAMS.flatMap((u) => [
    { id: u.id, role: "upstream" as const, config: upstreamConfig(u) },
    { id: u.remote, role: "remote" as const, config: remoteConfig(u) },
  ]);
  return {
    topology: {
      devices: [
        { id: PLAYER.id, asn: PLAYER.asn, ifaces: [...PLAYER.ifaces] },
        ...UPSTREAMS.flatMap((u) => [
          { id: u.id, asn: u.asn, ifaces: ["eth1", "eth2"] },
          { id: u.remote, asn: u.asn, ifaces: ["eth1"] },
        ]),
      ],
      links: [
        playerLink(UPSTREAM_A),
        ...UPSTREAMS.map((u): Link => ({ a: { dev: u.id, iface: "eth2" }, b: { dev: u.remote, iface: "eth1" }, mbps: 100_000, latencyUs: 1000, up: true })),
      ],
    },
    devices: [playerDevice()],
    ai,
  };
}

/** Whether upstream `u` is cabled to the player's router. */
export function isCabled(world: World, u: UpstreamSpec): boolean {
  return world.topology.links.some((l) => l.a.dev === PLAYER.id && l.b.dev === u.id);
}

/** Small seeded PRNG (mulberry32): same seed, same world. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COMPANIES = ["Harbourline Networks", "Copperleaf Telecom", "Northgate Internet", "Bluefin Transit", "Lanternfish Networks", "Stonebridge Telecom", "Kitefield Internet", "Riverside Data"];

export function companyName(seed: number): string {
  return COMPANIES[Math.floor(rng(seed)() * COMPANIES.length)]!;
}
