/**
 * Guided mode (spec §9, M4 plan decision 7): every M1–M3 story step has three hint levels — the approach, manual
 * pages, and a reference configuration. Story mail carries the step's hint id; the Mail app reveals one level at a
 * time while guided mode is on. Revealing level 3 is recorded on the OKR page, without penalty.
 */
import { customerResources, customerOf } from "./business/customers.ts";
import { recordLevel3Hint } from "./okr/index.ts";
import type { GameState, Mail } from "./state.ts";
import { PLAYER, playerAddrs, PROBE4, UPSTREAM_A, UPSTREAM_B } from "./world.ts";

export type HintLevel = 1 | 2 | 3;

export interface StoryHint {
  /** Level 1: how to go about it. */
  approach: string;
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
  approach?: string;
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
    approach: `Two parts on r1: addresses, then BGP. Put the "You" addresses from Upstream A's mail on ${UPSTREAM_A.playerIface} in a .network file and run "networkctl reload". Then in bird.conf announce our two prefixes (static blackhole routes plus an export filter) and add one BGP session per family to the "Us" addresses, AS${UPSTREAM_A.asn}. Apply with "birdc configure" and watch "birdc show protocols" until both say Established.`,
    manual: ["first-upstream.md", "networkd.md", "bird-bgp.md", "bird-filters.md#where-filters-go"],
    snippet: `${linkNetwork(UPSTREAM_A)}

${BASE_BIRD}

${upstreamSessions(UPSTREAM_A, "upstream_a", "import all")}`,
  }),
  traceroute: () => ({
    approach: `Nothing to configure: log in to r1 and run traceroute to the address in the mail. If it stops at the first hop, check "birdc show route for ${UPSTREAM_A.target4}" — the route should come from upstream_a.`,
    manual: ["cmd-traceroute.md", "cmd-birdc.md"],
    snippet: `ssh ${PLAYER.hostname}
traceroute ${UPSTREAM_A.target4}`,
  }),
  "prefer-b": () => ({
    approach: `Same as Upstream A, on ${UPSTREAM_B.playerIface}: a .network file with B's addresses and two more BGP sessions. To prefer B, give B's routes a higher bgp_local_pref than the default 100 in their import filter; the highest local preference wins. Check with "birdc show route for ${PROBE4} all".`,
    manual: ["bird-filters.md#filter-statements", "bgp.md", "transit.md#several-upstreams"],
    snippet: `${linkNetwork(UPSTREAM_B)}

# add to /etc/bird/bird.conf, keeping upstream_a and upstream_a6
${upstreamSessions(UPSTREAM_B, "upstream_b", "import filter { bgp_local_pref = 200; accept; }")}`,
  }),
  "r2-order": () => ({
    approach: `Order first, then wait for the delivery mail (3 working days; End day). In DCIM drag r2 from the inventory into Rack 2, click each PSU to pick feed A and feed B, click r1 eth3, r2 eth3 and r2 eth2 to insert the LR optics, then drag cables r1 eth3 → p1, p1 → p2 (same port number) and p2 → r2 eth3.`,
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
    approach: `On r2: a loopback .network file and an eth3 address; on r1 the other end of eth3. Then on both routers add OSPF over eth3 (loopbacks as stub interfaces) so each learns the other's loopback, and an iBGP session between the loopbacks with "source address" and "next hop self". r2 needs its own router id. Check "birdc show ospf neighbors" (Full) and "birdc show protocols" (ibgp Established) on both.`,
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
    approach: `Wait for the remote hands mail, then patch p2 port 1 to r2 eth2 in DCIM. Move ${UPSTREAM_B.playerIface}'s .network file and the upstream_b sessions from r1 to r2 (shut eth2 on r1 with ActivationPolicy=down). If Monitor shows LOS on r2 eth2, the connection table tells you where the cross-connect really landed: order a correction from DCIM.`,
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
    approach: `Nothing to type: make sure every router has one PSU on feed A and the other on feed B before the maintenance day. DCIM's rack view shows each PSU's feed; Monitor raises a single-fed alert for devices on one feed.`,
    manual: ["dc-racks-power.md#maintenance", "dc-racks-power.md#feeds", "app-dcim.md#actions"],
    snippet: `DCIM, Rack 1 and Rack 2, for r1 and r2:
  PSU 1 → feed A
  PSU 2 → feed B`,
  }),
  "m3-quote": (s) => ({
    approach: `Open the enquiry's quote form in Mail. Start near the market price for its size and keep the commit price above what transit costs us; a delivery time at or under what the customer asked helps. If they counter, accepting is usually fine.`,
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
      approach: `Send the LOA from the contract mail, order the cross-connect onto a free p1 port in DCIM, then insert an LR optic in r1 eth4 and patch it to that port. When the customer mails its details: add AS${c.asn} to our as-set in the RIR portal, give r1 eth4 our side of the link, and add one BGP session per family that imports only the customer's prefixes. Add those prefixes to the announce filter so the upstreams hear them.`,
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
      approach: `The upstreams need two things: AS${c.asn} in our as-set (their filters are built from it), and r1 exporting ${c.prefix4} and ${c.prefix6} to them. "birdc show route export upstream_a" on r1 lists what we send.`,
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
