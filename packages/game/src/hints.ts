/**
 * Guided mode (spec §9, M4 plan decision 7): every story step (M1–M3, chapters 4 to 7) has three hint levels — the approach, manual
 * pages, and a reference configuration. Story mail carries the step's hint id; the Mail app reveals one level at a
 * time while guided mode is on. Revealing level 3 is recorded on the OKR page, without penalty.
 */
import { TextError, tx, type Text } from "@bgp-tycoon/i18n";
import { customerResources, customerOf } from "./business/customers.ts";
import { recordLevel3Hint } from "./okr/index.ts";
import type { GameState, Mail } from "./state.ts";
import { IX_HINTS } from "./ix/hints.ts";
import { CITY_HINTS } from "./city/hints.ts";
import { CH5_HINTS } from "./ch5/hints.ts";
import { CH7_HINTS } from "./ch7/hints.ts";
import { loopback, playerAddrs } from "./world.ts";
import type { UpstreamSpec, WorldNames } from "./world/names.ts";

export type HintLevel = 1 | 2 | 3;

export interface StoryHint {
  /** Level 1: how to go about it. */
  approach: Text;
  /** Level 2: manual links (`slug.md` or `slug.md#anchor`). */
  manual: string[];
  /** Level 3: a reference configuration, ready to type in; instructions around the configuration are catalogue text. */
  snippet: Text;
}

/** Guided mode, stored in `GameState.guided`. */
export interface GuidedState {
  on: boolean;
  /** Highest level revealed per hint id. */
  revealed: Record<string, HintLevel>;
  /** Level-3 hints revealed in this game, onboarding quarter included. */
  level3: number;
}

/** What the Mail app shows under a story message: the levels revealed so far. */
export interface HintView {
  id: string;
  level: 0 | HintLevel;
  approach?: Text;
  manual?: string[];
  snippet?: Text;
}

export const newGuided = (): GuidedState => ({ on: true, revealed: {}, level3: 0 });

const network = (iface: string, v4: string, v6: string) => `# /etc/systemd/network/10-${iface}.network
[Match]
Name=${iface}

[Network]
Address=${v4}
Address=${v6}`;

/** The BIRD protocol name the hints use for an upstream's sessions: its id (`mgn`, `mgn6`). */
export const protoOf = (u: UpstreamSpec): string => u.id;

const upstreamSessions = (n: WorldNames, u: UpstreamSpec, imp: string) => {
  const a = playerAddrs(u);
  return `protocol bgp ${protoOf(u)} {
  local as ${n.asn};
  neighbor ${a.peer4} as ${u.asn};
  ipv4 { ${imp}; export filter announce; };
}

protocol bgp ${protoOf(u)}6 {
  local as ${n.asn};
  neighbor ${a.peer6} as ${u.asn};
  ipv6 { ${imp}; export filter announce; };
}`;
};

const linkNetwork = (u: UpstreamSpec) => {
  const a = playerAddrs(u);
  const len = (cidr: string) => cidr.slice(cidr.indexOf("/"));
  return network(u.playerIface, `${a.v4}${len(u.link4)}`, `${a.v6}${len(u.link6)}`);
};

const baseBird = (n: WorldNames) => `# /etc/bird/bird.conf
router id ${loopback(n, 1).v4};

protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol kernel { ipv6 { export all; }; }
protocol static { ipv4; route ${n.prefix4} blackhole; }
protocol static static6 { ipv6; route ${n.prefix6} blackhole; }

filter announce { if source = RTS_STATIC then accept; reject; }`;

const core = (n: WorldNames, me: 1 | 2) => `protocol direct { ipv4; ipv6; interface "lo"; }
protocol ospf v2 core { area 0 { interface "eth3"; interface "lo" { stub; }; }; }
protocol bgp ibgp {
  local as ${n.asn};
  neighbor ${loopback(n, 3 - me).v4} as ${n.asn};
  source address ${loopback(n, me).v4};
  ipv4 { import all; export all; next hop self; };
}`;

/** The announce filter that also carries a customer's prefixes. */
const announceFilter = (c: { prefix4: string; prefix6: string }) => `filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ ${c.prefix4} ] then accept;
  if net ~ [ ${c.prefix6} ] then accept;
  reject;
}`;

/** The story customer's resources, or a placeholder customer 1 before its enquiry exists. */
function storyCustomer(s: GameState) {
  const id = s.business.storyCustomer;
  const c = id ? customerOf(s, id) : null;
  const n = c ? Number(c.id.slice(1)) : 1;
  return { name: c?.name ?? tx("hint.theCustomer"), ...customerResources(s.names, n), n };
}

/** Story routers, panels and racks as hint params. */
const ids = (n: WorldNames) => ({ r1: n.routers[0]!, r2: n.routers[1]!, p1: n.panels[0]!, p2: n.panels[1]!, rack1: n.racks[0]!, rack2: n.racks[1]! });

const HINTS: Record<string, (s: GameState) => StoryHint> = {
  "upstream-a": ({ names: n }) => {
    const a = n.upstreams[0]!;
    return {
      approach: tx("hint.upstream-a", { r1: n.routers[0]!, upstream: a.name, iface: a.playerIface, asn: a.asn }),
      manual: ["first-upstream.md", "networkd.md", "bird-bgp.md", "bird-filters.md#where-filters-go"],
      snippet: tx("common.verbatim", { text: `${linkNetwork(a)}

${baseBird(n)}

${upstreamSessions(n, a, "import all")}` }),
    };
  },
  traceroute: ({ names: n }) => {
    const a = n.upstreams[0]!;
    return {
      approach: tx("hint.traceroute", { r1: n.routers[0]!, target: a.target4, proto: protoOf(a) }),
      manual: ["cmd-traceroute.md", "cmd-birdc.md"],
      snippet: tx("common.verbatim", { text: `ssh ${n.routers[0]}
traceroute ${a.target4}` }),
    };
  },
  "prefer-b": ({ names: n }) => {
    const [a, b] = n.upstreams as [UpstreamSpec, UpstreamSpec];
    return {
      approach: tx("hint.prefer-b", { first: a.name, short: b.short, iface: b.playerIface, probe: n.probe4 }),
      manual: ["bird-filters.md#filter-statements", "bgp.md", "transit.md#several-upstreams"],
      snippet: tx("hint.snippet.prefer-b", { network: linkNetwork(b), proto: protoOf(a), sessions: upstreamSessions(n, b, "import filter { bgp_local_pref = 200; accept; }") }),
    };
  },
  "r2-order": ({ names: n }) => ({
    approach: tx("hint.r2-order", ids(n)),
    manual: ["second-router.md#1-order-the-hardware", "second-router.md#2-rack-power-and-cable-it", "dc-optics.md#optic-types", "dc-racks-power.md#feeds", "dc-cabling.md#patch-panels"],
    snippet: tx("hint.snippet.r2-order", { ...ids(n), dc: n.dc.name }),
  }),
  "r2-core": ({ names: n }) => {
    const [r1, r2] = n.routers as [string, string];
    const lo = loopback(n, 2);
    return {
      approach: tx("hint.r2-core", { r1, r2 }),
      manual: ["second-router.md#3-address-the-link", "second-router.md#4-ospf-and-ibgp", "ospf.md#stub-interfaces", "ibgp.md#next-hop-self"],
      snippet: tx("hint.snippet.r2-core", {
        r1,
        r2,
        r1net: `# ${r1}: /etc/systemd/network/30-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.12.0/31
Address=fd00:12::0/127`,
        r1core: core(n, 1),
        r2files: `# ${r2}: /etc/systemd/network/05-lo.network
[Match]
Name=lo

[Network]
Address=${lo.v4}/32
Address=${lo.v6}/128

# ${r2}: /etc/systemd/network/30-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.12.1/31
Address=fd00:12::1/127`,
        r2bird: `router id ${lo.v4};
protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol kernel { ipv6 { export all; }; }
protocol static { ipv4; route ${n.prefix4} blackhole; }
protocol static static6 { ipv6; route ${n.prefix6} blackhole; }
filter announce { if source = RTS_STATIC then accept; reject; }
${core(n, 2)}`,
      }),
    };
  },
  "move-b": ({ names: n }) => {
    const b = n.upstreams[1]!;
    const [r1, r2] = n.routers as [string, string];
    return {
      approach: tx("hint.move-b", { iface: b.playerIface, proto: protoOf(b), r1, r2, p2: n.panels[1]! }),
      manual: ["second-router.md#5-move-an-upstream", "remote-hands.md#mistakes", "dc-cabling.md#finding-a-wrong-cable", "dc-optics.md#los"],
      snippet: tx("hint.snippet.move-b", {
        r1,
        r2,
        p2: n.panels[1]!,
        proto: protoOf(b),
        r1net: `# ${r1}: /etc/systemd/network/20-eth2.network
[Match]
Name=eth2

[Link]
ActivationPolicy=down`,
        r2net: linkNetwork(b).split("\n").slice(1).join("\n"),
        sessions: upstreamSessions(n, b, "import filter { bgp_local_pref = 200; accept; }"),
      }),
    };
  },
  maintenance: ({ names: n }) => ({
    approach: tx("hint.maintenance"),
    manual: ["dc-racks-power.md#maintenance", "dc-racks-power.md#feeds", "app-dcim.md#actions"],
    snippet: tx("hint.snippet.maintenance", { r1: n.routers[0]!, r2: n.routers[1]!, rack1: n.racks[0]!, rack2: n.racks[1]! }),
  }),
  "m3-quote": (s) => ({
    approach: tx("hint.m3-quote"),
    manual: ["sales.md#a-quote", "sales.md#how-customers-decide", "sales.md#the-market", "transit.md#how-transit-is-priced"],
    snippet: tx("hint.snippet.m3-quote", { name: storyCustomer(s).name }),
  }),
  "m3-deliver": (s) => {
    const c = storyCustomer(s);
    const n = s.names;
    const r1 = n.routers[0]!;
    return {
      approach: tx("hint.m3-deliver", { asn: c.asn, r1, p1: n.panels[0]! }),
      manual: ["provisioning.md#1-send-the-loa", "provisioning.md#2-order-the-cross-connect", "provisioning.md#4-check-its-irr-data", "provisioning.md#5-configure-the-sessions", "registry.md#irr-objects", "leaks.md#preventing-it"],
      snippet: tx("hint.snippet.m3-deliver", {
        r1,
        asSet: s.registry.asSet.name,
        asn: c.asn,
        net: `# ${r1}: /etc/systemd/network/40-eth4.network
[Match]
Name=eth4

[Network]
Address=${c.link4}
Address=${c.link6}`,
        filter: announceFilter(c),
        sessions: `protocol bgp cust_c${c.n} {
  local as ${n.asn};
  neighbor ${c.peer4} as ${c.asn};
  ipv4 { import where net ~ [ ${c.prefix4} ]; export all; };
}

protocol bgp cust_c${c.n}_6 {
  local as ${n.asn};
  neighbor ${c.peer6} as ${c.asn};
  ipv6 { import where net ~ [ ${c.prefix6} ]; export all; };
}`,
      }),
    };
  },
  "m3-visible": (s) => {
    const c = storyCustomer(s);
    const n = s.names;
    return {
      approach: tx("hint.m3-visible", { asn: c.asn, prefix4: c.prefix4, prefix6: c.prefix6, r1: n.routers[0]!, proto: protoOf(n.upstreams[0]!) }),
      manual: ["registry.md#irr-objects", "provisioning.md#5-configure-the-sessions", "bird-filters.md#prefix-sets"],
      snippet: tx("hint.snippet.m3-visible", { asSet: s.registry.asSet.name, asn: c.asn, filter: announceFilter(c), r1: n.routers[0]!, r2: n.routers[1]!, second: n.upstreams[1]!.name }),
    };
  },
  ...IX_HINTS,
  ...CITY_HINTS,
  ...CH5_HINTS,
  ...CH7_HINTS,
};

/** Every hint id, in story order. */
export const HINT_IDS: readonly string[] = Object.keys(HINTS);

export const storyHint = (s: GameState, id: string): StoryHint => {
  const f = HINTS[id];
  if (!f) throw new Error(`no hint ${id}`);
  return f(s);
};

/** The revealed levels of a story message's hint, or undefined for other mail. */
export function hintView(s: GameState, m: Mail): HintView | undefined {
  if (m.hint === undefined) return undefined;
  const level = s.guided.revealed[m.hint] ?? 0;
  if (level === 0) return { id: m.hint, level };
  const h = storyHint(s, m.hint);
  return { id: m.hint, level, approach: h.approach, ...(level >= 2 && { manual: h.manual }), ...(level >= 3 && { snippet: h.snippet }) };
}

/** Reveals the next level of a story message's hint; the first level-3 reveal of a step is recorded. Returns the level. */
export function revealHint(s: GameState, mailId: string): HintLevel {
  const m = s.mail.find((x) => x.id === mailId);
  if (!m?.hint) throw new TextError(tx("error.hint.none", { mail: mailId }));
  if (!s.guided.on) throw new TextError(tx("error.hint.off"));
  const level = Math.min(3, (s.guided.revealed[m.hint] ?? 0) + 1) as HintLevel;
  if (level === 3 && s.guided.revealed[m.hint] !== 3) {
    s.guided.level3 += 1;
    recordLevel3Hint(s);
  }
  s.guided.revealed[m.hint] = level;
  return level;
}
