/** Player configs for scripted scenario tests: what a player writes in the editor, for the world's names. */
import { protoOf } from "./hints.ts";
import { loopback, playerAddrs } from "./world.ts";
import type { UpstreamSpec, WorldNames } from "./world/names.ts";

const network = (iface: string, v4: string, v6: string) => `[Match]
Name=${iface}

[Network]
Address=${v4}
Address=${v6}
`;

/** The story configs of world `n`: networkd files and bird.conf for the first router. */
export function playerConfigs(n: WorldNames) {
  const [a, b] = n.upstreams as [UpstreamSpec, UpstreamSpec];
  const lo = loopback(n, 1);
  const pa = playerAddrs(a);
  const pb = playerAddrs(b);
  const base = `router id ${lo.v4};

protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol kernel { ipv6 { export all; }; }
protocol static { ipv4; route ${n.prefix4} blackhole; }
protocol static static6 { ipv6; route ${n.prefix6} blackhole; }

filter announce { if source = RTS_STATIC then accept; reject; }
`;
  const session = (u: UpstreamSpec, af: 4 | 6, imp: string, exp: string, peerAs = u.asn) => {
    const p = playerAddrs(u);
    return `
protocol bgp ${protoOf(u)}${af === 6 ? "6" : ""} {
  local as ${n.asn};
  neighbor ${af === 4 ? p.peer4 : p.peer6} as ${peerAs};
  ipv${af} { ${imp}; export ${exp}; };
}
`;
  };
  const imp = (pref: number | null) => (pref === null ? "import all" : `import filter { bgp_local_pref = ${pref}; accept; }`);
  return {
    a,
    b,
    /** Device id of the first and second story router. */
    r1: n.routers[0]!,
    r2: n.routers[1]!,
    LO_NETWORK: network("lo", `${lo.v4}/32`, `${lo.v6}/128`),
    /** bird.conf without sessions: router id, statics, announce filter. */
    base,
    ETH1_NETWORK: network(a.playerIface, `${pa.v4}/31`, `${pa.v6}/127`),
    ETH2_NETWORK: network(b.playerIface, `${pb.v4}/31`, `${pb.v6}/127`),
    /** Step 2: the first upstream in both families. `peerAs` and `exportFilter` let tests break it. */
    birdA(opts: { peerAs?: number; exportFilter?: string; v6?: boolean } = {}): string {
      const exp = opts.exportFilter ?? "filter announce";
      return base + session(a, 4, "import all", exp, opts.peerAs) + (opts.v6 === false ? "" : session(a, 6, "import all", exp, opts.peerAs));
    },
    /** Step 4: the second upstream added; `prefB` is local-pref for its routes (the first keeps 100), `null` for no filter. */
    birdAB(prefB: number | null, prefA: number | null = null): string {
      const exp = "filter announce";
      return base + session(a, 4, imp(prefA), exp) + session(a, 6, imp(prefA), exp) + session(b, 4, imp(prefB), exp) + session(b, 6, imp(prefB), exp);
    },
  };
}
