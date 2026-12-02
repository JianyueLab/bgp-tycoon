/** Player configs for scripted scenario tests: what a player writes in the editor. */

export const LO_NETWORK = `[Match]
Name=lo

[Network]
Address=203.0.113.1/32
Address=2001:db8:100::1/128
`;

export const ETH1_NETWORK = `[Match]
Name=eth1

[Network]
Address=198.51.100.1/31
Address=2001:db8:ffff::1/127
`;

export const ETH2_NETWORK = `[Match]
Name=eth2

[Network]
Address=198.51.100.3/31
Address=2001:db8:ffff::3/127
`;

const BASE = `router id 203.0.113.1;

protocol device {}
protocol static { ipv4; route 203.0.113.0/24 blackhole; }
protocol static static6 { ipv6; route 2001:db8:100::/48 blackhole; }

filter announce { if source = RTS_STATIC then accept; reject; }
`;

/** Step 2: upstream A in both families. `peerAs` and `exportFilter` let tests break it. */
export function birdA(opts: { peerAs?: number; exportFilter?: string; v6?: boolean } = {}): string {
  const exp = opts.exportFilter ?? "filter announce";
  return `${BASE}
protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as ${opts.peerAs ?? 64600};
  ipv4 { import all; export ${exp}; };
}
${
  opts.v6 === false
    ? ""
    : `
protocol bgp upstream_a6 {
  local as 64512;
  neighbor 2001:db8:ffff:: as ${opts.peerAs ?? 64600};
  ipv6 { import all; export ${exp}; };
}
`
}`;
}

/** Step 4: upstream B added; `prefB` is local-pref for B's routes (A keeps the default 100), `null` for no filter. */
export function birdAB(prefB: number | null, prefA: number | null = null): string {
  const imp = (pref: number | null) => (pref === null ? "import all" : `import filter { bgp_local_pref = ${pref}; accept; }`);
  return `${BASE}
protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { ${imp(prefA)}; export filter announce; };
}

protocol bgp upstream_a6 {
  local as 64512;
  neighbor 2001:db8:ffff:: as 64600;
  ipv6 { ${imp(prefA)}; export filter announce; };
}

protocol bgp upstream_b {
  local as 64512;
  neighbor 198.51.100.2 as 64700;
  ipv4 { ${imp(prefB)}; export filter announce; };
}

protocol bgp upstream_b6 {
  local as 64512;
  neighbor 2001:db8:ffff::2 as 64700;
  ipv6 { ${imp(prefB)}; export filter announce; };
}
`;
}
