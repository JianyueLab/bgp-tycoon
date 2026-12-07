import { formatIp, parseCidr, parseIp, parsePrefix, PREFERENCE, type IpAddr, type Route, type RouteSource } from "@bgp-tycoon/net";
import { birdConfigure, networkdReload } from "../linux/apply.ts";
import type { LinuxHost } from "../linux/host.ts";
import type { NetView, TraceView } from "../linux/netview.ts";

export const ip = (s: string): IpAddr => {
  const a = parseIp(s);
  if (a === null) throw new Error(`bad ip ${s}`);
  return a;
};

export const cidr = (s: string): { addr: IpAddr; len: number } => {
  const c = parseCidr(s);
  if (!c) throw new Error(`bad cidr ${s}`);
  return c;
};

const pfx = (s: string) => {
  const p = parsePrefix(s);
  if (!p) throw new Error(`bad prefix ${s}`);
  return p;
};

export const ETH1_NETWORK = `[Match]
Name=eth1

[Network]
Address=198.51.100.1/31
Address=2001:db8:ffff::1/127
`;

export const LO_NETWORK = `[Match]
Name=lo

[Network]
Address=203.0.113.1/32
`;

export const BIRD_CONF = `router id 203.0.113.1;

protocol device {}

protocol direct { ipv4; ipv6; interface "eth*", "lo"; }

protocol static {
  ipv4;
  route 203.0.113.0/24 blackhole;
}

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 {
    import all;
    export where source = RTS_STATIC;
  };
}

protocol bgp upstream_b {
  local as 64512;
  neighbor 198.51.100.4 as 64700;
  ipv4 { import all; export none; };
}
`;

/** r1.city1 after the player configured eth1, lo and BIRD and applied them with networkctl reload and birdc configure. */
export function fixtureHost(): LinuxHost {
  const host: LinuxHost = {
    ifaces: ["eth1", "eth2"],
    fs: {
      "/etc/hostname": "r1.city1\n",
      "/etc/systemd/network/10-eth1.network": ETH1_NETWORK,
      "/etc/systemd/network/05-lo.network": LO_NETWORK,
      "/etc/bird/bird.conf": BIRD_CONF,
      "/var/log/bird.log": "<INFO> Started\n",
      "/root/notes.txt": "upstream A: 198.51.100.0 AS64600\nupstream B: pending\n",
    },
    applied: null,
  };
  if (!networkdReload(host, []).ok || !birdConfigure(host, [], false).ok) throw new Error("fixture config does not apply");
  return host;
}

function route(prefix: string, source: RouteSource, proto: string, nexthop: Route["nexthop"], best: boolean, extra: Partial<Route> = {}): Route {
  return { prefix: pfx(prefix), source, proto, nexthop, metric: 0, pref: PREFERENCE[source], best, ospf: null, bgp: null, ...extra };
}

/** Network seen from r1 with the upstream session up and a remote prefix learned. */
export function stubNet(overrides: Partial<NetView> = {}): NetView {
  const traces: Record<string, TraceView> = {
    "192.0.2.1": {
      outcome: "reached",
      hops: [
        { addr: ip("198.51.100.0"), rttMs: 0.512 },
        { addr: ip("100.64.0.1"), rttMs: 4.25 },
        { addr: ip("192.0.2.1"), rttMs: 12.5 },
      ],
    },
    "198.51.100.0": { outcome: "reached", hops: [{ addr: ip("198.51.100.0"), rttMs: 0.512 }] },
    "10.9.9.9": { outcome: "timeout", hops: [{ addr: ip("198.51.100.0"), rttMs: 0.512 }] },
    "100.64.9.9": { outcome: "unreachable", hops: [{ addr: ip("198.51.100.0"), rttMs: 0.512 }] },
    "2001:db8:ffff::": { outcome: "reached", hops: [{ addr: ip("2001:db8:ffff::"), rttMs: 0.6 }] },
  };
  return {
    ifaces: () => [
      { name: "eth1", admin: true, oper: true, mtu: 1500, addrs: [cidr("198.51.100.1/31"), cidr("2001:db8:ffff::1/127")], mac: "52:54:00:00:01:01" },
      { name: "eth2", admin: true, oper: false, mtu: 1500, addrs: [], mac: "52:54:00:00:01:02" },
      { name: "lo", admin: true, oper: true, mtu: 65536, addrs: [cidr("203.0.113.1/32")], mac: "00:00:00:00:00:00" },
    ],
    routes: () => [
      route("198.51.100.0/31", "direct", "direct", { kind: "iface", iface: "eth1", via: null }, true),
      route("2001:db8:ffff::/127", "direct", "direct", { kind: "iface", iface: "eth1", via: null }, true),
      route("203.0.113.1/32", "direct", "direct", { kind: "iface", iface: "lo", via: null }, true),
      route("203.0.113.0/24", "static", "static", { kind: "blackhole" }, true),
      route("0.0.0.0/1", "bgp", "upstream_a", { kind: "iface", iface: "eth1", via: ip("198.51.100.0") }, true, {
        bgp: {
          asPath: [64600, 64999],
          origin: "igp",
          localPref: 100,
          med: null,
          communities: [[64600, 1]],
          largeCommunities: [],
          nextHop: ip("198.51.100.0"),
          originatorId: null,
          clusterList: [],
          ebgp: true,
          peerAddr: ip("198.51.100.0"),
          peerRouterId: ip("100.64.0.1") as number,
          peerAs: 64600,
          igpMetric: 0,
        },
      }),
    ],
    sessions: () => [
      { name: "upstream_a", state: "Established", info: "", neighborId: ip("100.64.0.1") as number, routes: [{ af: 4, imported: 1, filtered: 0, exported: [pfx("203.0.113.0/24")], preferred: 1 }] },
      { name: "upstream_b", state: "Active", info: "Socket: Connection refused", neighborId: null, routes: [] },
    ],
    ospfNeighbors: () => [{ version: 2, routerId: ip("10.0.0.2") as number, iface: "eth2", addr: ip("10.0.0.2"), state: "Full", priority: 1, role: "PtP" }],
    trace: (dst) => traces[formatIp(dst)] ?? { outcome: "noRoute", hops: [] },
    ...overrides,
  };
}

