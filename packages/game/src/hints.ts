/**
 * Guided mode (spec §9, M4 plan decision 7): every M1–M3 story step has three hint levels — the approach, manual
 * pages, and a reference configuration. Story mail carries the step's hint id; the Mail app reveals one level at a
 * time while guided mode is on. Revealing level 3 is recorded on the OKR page, without penalty.
 */
import { tx, type Text } from "@bgp-tycoon/i18n";
import { customerResources, customerOf } from "./business/customers.ts";
import { recordLevel3Hint } from "./okr/index.ts";
import type { GameState, Mail } from "./state.ts";
import { PLAYER, playerAddrs, PROBE4, UPSTREAM_A, UPSTREAM_B } from "./world.ts";

export type HintLevel = 1 | 2 | 3;

export interface StoryHint {
  /** Level 1: how to go about it. */
  approach: Text;
  /** Level 2: manual links (`slug.md` or `slug.md#anchor`). */
  manual: string[];
  /** Level 3: a reference configuration, ready to type in. */
  snippet: string;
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
  snippet?: string;
}

export const newGuided = (): GuidedState => ({ on: true, revealed: {}, level3: 0 });

const network = (iface: string, v4: string, v6: string) => `# /etc/systemd/network/10-${iface}.network
[Match]
Name=${iface}

[Network]
Address=${v4}
Address=${v6}`;

const upstreamSessions = (u: typeof UPSTREAM_A, name: string, imp: string) => {
  const a = playerAddrs(u);
  return `protocol bgp ${name} {
  local as ${PLAYER.asn};
  neighbor ${a.peer4} as ${u.asn};
  ipv4 { ${imp}; export filter announce; };
}

protocol bgp ${name}6 {
  local as ${PLAYER.asn};
  neighbor ${a.peer6} as ${u.asn};
  ipv6 { ${imp}; export filter announce; };
}`;
};

const linkNetwork = (u: typeof UPSTREAM_A) => {
  const a = playerAddrs(u);
  const len = (cidr: string) => cidr.slice(cidr.indexOf("/"));
  return network(u.playerIface, `${a.v4}${len(u.link4)}`, `${a.v6}${len(u.link6)}`);
};

const BASE_BIRD = `# /etc/bird/bird.conf
router id 203.0.113.1;

protocol device {}
protocol static { ipv4; route ${PLAYER.prefix4} blackhole; }
protocol static static6 { ipv6; route ${PLAYER.prefix6} blackhole; }

filter announce { if source = RTS_STATIC then accept; reject; }`;

const core = (me: 1 | 2) => `protocol direct { ipv4; ipv6; interface "lo"; }
protocol ospf v2 core { area 0 { interface "eth3"; interface "lo" { stub; }; }; }
protocol bgp ibgp {
  local as ${PLAYER.asn};
  neighbor 203.0.113.${3 - me} as ${PLAYER.asn};
  source address 203.0.113.${me};
  ipv4 { import all; export all; next hop self; };
}`;

/** The story customer's resources, or a placeholder customer 1 before its enquiry exists. */
function storyCustomer(s: GameState) {
  const id = s.business.storyCustomer;
  const c = id ? customerOf(s, id) : null;
  const n = c ? Number(c.id.slice(1)) : 1;
  return { name: c?.name ?? "the customer", ...customerResources(n), n };
}

const HINTS: Record<string, (s: GameState) => StoryHint> = {
  "upstream-a": () => ({
    approach: tx("hint.upstream-a", { iface: UPSTREAM_A.playerIface, asn: UPSTREAM_A.asn }),
    manual: ["first-upstream.md", "networkd.md", "bird-bgp.md", "bird-filters.md#where-filters-go"],
    snippet: `${linkNetwork(UPSTREAM_A)}

${BASE_BIRD}

${upstreamSessions(UPSTREAM_A, "upstream_a", "import all")}`,
  }),
  traceroute: () => ({
    approach: tx("hint.traceroute", { target: UPSTREAM_A.target4 }),
    manual: ["cmd-traceroute.md", "cmd-birdc.md"],
    snippet: `ssh ${PLAYER.hostname}
traceroute ${UPSTREAM_A.target4}`,
  }),
  "prefer-b": () => ({
    approach: tx("hint.prefer-b", { iface: UPSTREAM_B.playerIface, probe: PROBE4 }),
    manual: ["bird-filters.md#filter-statements", "bgp.md", "transit.md#several-upstreams"],
    snippet: `${linkNetwork(UPSTREAM_B)}

# add to /etc/bird/bird.conf, keeping upstream_a and upstream_a6
${upstreamSessions(UPSTREAM_B, "upstream_b", "import filter { bgp_local_pref = 200; accept; }")}`,
  }),
  "r2-order": () => ({
    approach: tx("hint.r2-order"),
    manual: ["second-router.md#1-order-the-hardware", "second-router.md#2-rack-power-and-cable-it", "dc-optics.md#optic-types", "dc-racks-power.md#feeds", "dc-cabling.md#patch-panels"],
    snippet: `Catalogue, City1 Datacenter:
  1 × r-small
  3 × SFP+-10G-LR
  4 × patch cable SMF 3 m

DCIM:
  install r2 (r-small) in rack2, any free U
  r2 PSU 1 → feed A, PSU 2 → feed B
  optics SFP+-10G-LR in r1 eth3, r2 eth3, r2 eth2
  cable r1 eth3 → p1 port 12
  cable p1 port 12 → p2 port 12
  cable p2 port 12 → r2 eth3`,
  }),
  "r2-core": () => ({
    approach: tx("hint.r2-core"),
    manual: ["second-router.md#3-address-the-link", "second-router.md#4-ospf-and-ibgp", "ospf.md#stub-interfaces", "ibgp.md#next-hop-self"],
    snippet: `# r1: /etc/systemd/network/30-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.12.0/31
Address=fd00:12::0/127

# r1: add to /etc/bird/bird.conf
${core(1)}

# r2: /etc/systemd/network/05-lo.network
[Match]
Name=lo

[Network]
Address=203.0.113.2/32
Address=2001:db8:100::2/128

# r2: /etc/systemd/network/30-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.12.1/31
Address=fd00:12::1/127

# r2: /etc/bird/bird.conf
router id 203.0.113.2;
protocol device {}
protocol static { ipv4; route ${PLAYER.prefix4} blackhole; }
protocol static static6 { ipv6; route ${PLAYER.prefix6} blackhole; }
filter announce { if source = RTS_STATIC then accept; reject; }
${core(2)}`,
  }),
  "move-b": () => ({
    approach: tx("hint.move-b", { iface: UPSTREAM_B.playerIface }),
    manual: ["second-router.md#5-move-an-upstream", "remote-hands.md#mistakes", "dc-cabling.md#finding-a-wrong-cable", "dc-optics.md#los"],
    snippet: `DCIM: cable p2 port 1 → r2 eth2

# r1: /etc/systemd/network/20-eth2.network
[Match]
Name=eth2

[Link]
ActivationPolicy=down

# r1: remove upstream_b and upstream_b6 from /etc/bird/bird.conf

# r2: /etc/systemd/network/20-eth2.network
${linkNetwork(UPSTREAM_B).split("\n").slice(1).join("\n")}

# r2: add to /etc/bird/bird.conf
${upstreamSessions(UPSTREAM_B, "upstream_b", "import filter { bgp_local_pref = 200; accept; }")}`,
  }),
  maintenance: () => ({
    approach: tx("hint.maintenance"),
    manual: ["dc-racks-power.md#maintenance", "dc-racks-power.md#feeds", "app-dcim.md#actions"],
    snippet: `DCIM, Rack 1 and Rack 2, for r1 and r2:
  PSU 1 → feed A
  PSU 2 → feed B`,
  }),
  "m3-quote": (s) => ({
    approach: tx("hint.m3-quote"),
    manual: ["sales.md#a-quote", "sales.md#how-customers-decide", "sales.md#the-market", "transit.md#how-transit-is-priced"],
    snippet: `Quote form for ${storyCustomer(s).name}:
  Port        1000 Mbps
  Commit      200 Mbps
  Commit rate $6.00 per Mbps
  Burst rate  $7.50 per Mbps
  Term        12 months
  Delivery    15 working days`,
  }),
  "m3-deliver": (s) => {
    const c = storyCustomer(s);
    return {
      approach: tx("hint.m3-deliver", { asn: c.asn }),
      manual: ["provisioning.md#1-send-the-loa", "provisioning.md#2-order-the-cross-connect", "provisioning.md#4-check-its-irr-data", "provisioning.md#5-configure-the-sessions", "registry.md#irr-objects", "leaks.md#preventing-it"],
      snippet: `RIR portal: as-set ${s.registry.asSet.name} members += AS${c.asn}

# r1: /etc/systemd/network/40-eth4.network
[Match]
Name=eth4

[Network]
Address=${c.link4}
Address=${c.link6}

# r1: in /etc/bird/bird.conf, replace the announce filter
filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ ${c.prefix4} ] then accept;
  if net ~ [ ${c.prefix6} ] then accept;
  reject;
}

# r1: add to /etc/bird/bird.conf
protocol bgp cust_c${c.n} {
  local as ${PLAYER.asn};
  neighbor ${c.peer4} as ${c.asn};
  ipv4 { import where net ~ [ ${c.prefix4} ]; export all; };
}

protocol bgp cust_c${c.n}_6 {
  local as ${PLAYER.asn};
  neighbor ${c.peer6} as ${c.asn};
  ipv6 { import where net ~ [ ${c.prefix6} ]; export all; };
}`,
    };
  },
  "m3-visible": (s) => {
    const c = storyCustomer(s);
    return {
      approach: tx("hint.m3-visible", { asn: c.asn, prefix4: c.prefix4, prefix6: c.prefix6 }),
      manual: ["registry.md#irr-objects", "provisioning.md#5-configure-the-sessions", "bird-filters.md#prefix-sets"],
      snippet: `RIR portal: as-set ${s.registry.asSet.name} members += AS${c.asn}

# r1 (and r2 for Upstream B): /etc/bird/bird.conf
filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ ${c.prefix4} ] then accept;
  if net ~ [ ${c.prefix6} ] then accept;
  reject;
}`,
    };
  },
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
  if (!m?.hint) throw new Error(`mail ${mailId} has no hint`);
  if (!s.guided.on) throw new Error("guided mode is off");
  const level = Math.min(3, (s.guided.revealed[m.hint] ?? 0) + 1) as HintLevel;
  if (level === 3 && s.guided.revealed[m.hint] !== 3) {
    s.guided.level3 += 1;
    recordLevel3Hint(s);
  }
  s.guided.revealed[m.hint] = level;
  return level;
}
