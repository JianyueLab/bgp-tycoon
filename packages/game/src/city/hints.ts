/** Guided-mode hints for chapter 6 (M6 Task 4): the approach, manual links and a reference with this world's names. */
import { tx, type Text } from "@bgp-tycoon/i18n";
import { customerResources, dualLink, dualXcIdOf, xcIdOf } from "../business/customers.ts";
import type { StoryHint } from "../hints.ts";
import { freeSfpPort, noFreePortHint } from "../ix/story.ts";
import type { GameState } from "../state.ts";
import { loopback, playerAddrs } from "../world.ts";
import type { UpstreamSpec, WorldNames } from "../world/names.ts";
import { quotesOf } from "./carrier.ts";
import { circuitPorts } from "./longhaul.ts";
import { newCity } from "./names.ts";
import { cityRouterId, cityRouters, dualCustomer, homeRouters } from "./story.ts";
import type { Circuit, CityState } from "./types.ts";

/** The second city, or the one this world will get, so hints read the same before the unlock. */
const cityOf = (s: GameState): CityState => s.city2 ?? { ...newCity(s.seed, s.names), circuits: [], transit: "" };

/** The second city's router: the one racked there, or the one the chapter suggests. */
const routerOf = (s: GameState, city: CityState): string => cityRouters(s)[0] ?? cityRouterId(city);

/** BIRD protocol names take letters, digits and underscores: the device id's first label. */
const label = (dev: string) => dev.split(".")[0]!.replace(/[^a-z0-9]/gi, "_");

/** The loopback of player router `dev`: story routers by position, the second city's router the fourth address. */
function loopbackOf(s: GameState, dev: string) {
  const i = s.names.routers.indexOf(dev);
  return loopback(s.names, i >= 0 ? i + 1 : 4);
}

/** Home routers racked now (the first story router before any is). */
const homes = (s: GameState): string[] => (homeRouters(s).length > 0 ? homeRouters(s) : [s.names.routers[0]!]);

/** Long-haul circuit `k` (1-based): its link nets, home end `.0`, second city `.1`. */
const lhNets = (k: number) => ({ a4: `10.0.${12 + k}.0/31`, a6: `fd00:${12 + k}::/127`, b4: `10.0.${12 + k}.1/31`, b6: `fd00:${12 + k}::1/127` });

const network = (iface: string, v4: string, v6: string) => `[Match]\nName=${iface}\n\n[Network]\nAddress=${v4}\nAddress=${v6}`;

/**
 * Where circuit `c` lands at home and in the second city: the patched ports, or the ones the hints suggest. Null
 * while the home end is unpatched and no home router has a free SFP+ port.
 */
function ends(s: GameState, city: CityState, c: Circuit | undefined, k: number) {
  const patched = c ? circuitPorts(s, c) : { a: null, b: null };
  const home = patched.a ?? freeSfpPort(s);
  if (!home) return null;
  const xc = (id: string | undefined) => s.dc.crossConnects.find((x) => x.id === id)?.panelPort ?? null;
  return {
    home: home.dev,
    homePort: home.iface,
    city: patched.b?.dev ?? routerOf(s, city),
    cityPort: patched.b?.iface ?? `eth${2 + k}`,
    panelA: xc(c?.xcA),
    panelB: xc(c?.xcB),
  };
}

/** The iBGP session from `me` to `peer`'s loopback, over loopbacks. */
const ibgp = (s: GameState, me: string, peer: string) => `protocol bgp ibgp_${label(peer)} {
  local as ${s.names.asn};
  neighbor ${loopbackOf(s, peer).v4} as ${s.names.asn};
  source address ${loopbackOf(s, me).v4};
  ipv4 { import all; export all; next hop self; };
}`;

/** `filter announce` with our statics and every signed customer's prefixes, the dual-homed one included. */
function announce(s: GameState): string {
  const cs = s.business.customers.filter((c) => c.contract !== null && c.state !== "churned");
  return `filter announce {
  if source = RTS_STATIC then accept;
${cs.flatMap((c) => [c.prefix4, c.prefix6]).map((p) => `  if net ~ [ ${p} ] then accept;\n`).join("")}  reject;
}`;
}

const upstreamSessions = (n: WorldNames, u: UpstreamSpec, imp: string) => {
  const a = playerAddrs(u);
  return `protocol bgp ${u.id} {
  local as ${n.asn};
  neighbor ${a.peer4} as ${u.asn};
  ipv4 { ${imp}; export filter announce; };
}

protocol bgp ${u.id}6 {
  local as ${n.asn};
  neighbor ${a.peer6} as ${u.asn};
  ipv6 { ${imp}; export filter announce; };
}`;
};

interface LegNets {
  link4: string;
  link6: string;
  peer4: string;
  peer6: string;
}

/** The dual-homed customer as the hints show it: number, name, resources, both legs and both cross-connects. */
interface Dual {
  k: number;
  name: string | Text;
  asn: number;
  prefix4: string;
  prefix6: string;
  a: LegNets;
  b: LegNets;
  xcA: string;
  xcB: string;
}

/** The dual-homed customer, or a placeholder for the next customer before the lead. */
function dual(s: GameState): Dual {
  const c = dualCustomer(s);
  const k = c ? Number(c.id.slice(1)) : s.business.customers.length + 1;
  const r = customerResources(s.names, k);
  return { k, name: c?.name ?? tx("hint.theCustomer"), asn: r.asn, prefix4: r.prefix4, prefix6: r.prefix6, a: r, b: dualLink(k), xcA: c ? xcIdOf(s.names, c) : "", xcB: c ? dualXcIdOf(s.names, c) : "" };
}

/** BIRD sessions with the dual-homed customer on one leg (b: names end in `_b`). */
const custSessions = (s: GameState, d: Dual, leg: "a" | "b") => {
  const l = leg === "a" ? d.a : d.b;
  const name = `cust_c${d.k}${leg === "a" ? "" : "_b"}`;
  return `protocol bgp ${name} {
  local as ${s.names.asn};
  neighbor ${l.peer4} as ${d.asn};
  ipv4 { import where net ~ [ ${d.prefix4} ]; export all; };
}

protocol bgp ${name}_6 {
  local as ${s.names.asn};
  neighbor ${l.peer6} as ${d.asn};
  ipv6 { import where net ~ [ ${d.prefix6} ]; export all; };
}`;
};

export const CITY_HINTS: Record<string, (s: GameState) => StoryHint> = {
  "city-gear": (s) => {
    const city = cityOf(s);
    const n = city.names;
    const router = routerOf(s, city);
    return {
      approach: tx("hint.city-gear", { dc: n.dc.name, router, rack: n.racks[0]! }),
      manual: ["second-city.md#1-a-router-in-the-second-city", "remote-datacenter.md#planning-the-work", "remote-hands.md#mistakes", "app-catalogue.md"],
      snippet: tx("hint.snippet.city-gear", { dc: n.dc.name, router, rack: n.racks[0]! }),
    };
  },
  "city-circuit": (s) => {
    const city = cityOf(s);
    const rows = city.carriers.map((k) => {
      const q = quotesOf(city, k)[0]!;
      return tx("hint.city-circuit.row", { site: `portal.${k.domain}`, carrier: k.name, km: q.km, rtt: q.rttMs, monthly: q.monthly, days: q.leadDays });
    });
    return {
      approach: tx("hint.city-circuit", { home: s.names.dc.name, dc: city.names.dc.name }),
      manual: ["second-city.md#2-a-long-haul-circuit", "carrier-portal.md#the-price-list", "carrier-portal.md#ordering", "app-browser.md"],
      snippet: tx("hint.snippet.city-circuit", { rows }),
    };
  },
  "city-core": (s) => {
    const city = cityOf(s);
    const e = ends(s, city, city.circuits[0], 1);
    if (!e) return noFreePortHint(s);
    const lo = loopbackOf(s, e.city);
    const nets = lhNets(1);
    const others = homes(s);
    return {
      approach: tx("hint.city-core", { home: e.home, homePort: e.homePort, router: e.city, cityPort: e.cityPort }),
      manual: ["second-city.md#3-ospf-and-ibgp-across-the-cities", "remote-datacenter.md#connecting-the-cities", "ospf.md#costs", "ibgp.md#the-full-mesh-rule"],
      snippet: tx("hint.snippet.city-core", {
        home: e.home,
        homePort: e.homePort,
        router: e.city,
        cityPort: e.cityPort,
        dc: city.names.dc.name,
        panelA: e.panelA ? `${e.panelA.panel} port ${e.panelA.port}` : "?",
        panelB: e.panelB ? `${e.panelB.panel} port ${e.panelB.port}` : "?",
        homeNet: `# ${e.home}: /etc/systemd/network/60-${e.homePort}.network\n${network(e.homePort, nets.a4, nets.a6)}`,
        homeOspf: `interface "${e.homePort}" { cost 100; };`,
        homeIbgp: others.map((h) => `# ${h}: add to /etc/bird/bird.conf\n${ibgp(s, h, e.city)}`).join("\n\n"),
        cityFiles: `# ${e.city}: /etc/systemd/network/05-lo.network
${network("lo", `${lo.v4}/32`, `${lo.v6}/128`)}

# ${e.city}: /etc/systemd/network/30-${e.cityPort}.network
${network(e.cityPort, nets.b4, nets.b6)}

# ${e.city}: /etc/bird/bird.conf
router id ${lo.v4};
protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol kernel { ipv6 { export all; }; }
protocol direct { ipv4; ipv6; interface "lo"; }
protocol static { ipv4; route ${s.names.prefix4} blackhole; }
protocol static static6 { ipv6; route ${s.names.prefix6} blackhole; }
${announce(s)}
protocol ospf v2 core { area 0 { interface "${e.cityPort}" { cost 100; }; interface "lo" { stub; }; }; }
${others.map((h) => ibgp(s, e.city, h)).join("\n")}`,
      }),
    };
  },
  "city-upstream": (s) => {
    const city = cityOf(s);
    const u = city.upstream;
    const router = routerOf(s, city);
    const a = playerAddrs(u);
    const len = (cidr: string) => cidr.slice(cidr.indexOf("/"));
    return {
      approach: tx("hint.city-upstream", { upstream: u.name, router, iface: u.playerIface, panel: city.names.panels[0]!, asn: u.asn }),
      manual: ["second-city.md#4-upstream-in-the-second-city", "remote-datacenter.md#what-you-get", "first-upstream.md", "bird-bgp.md"],
      snippet: tx("hint.snippet.city-upstream", {
        router,
        iface: u.playerIface,
        panel: city.names.panels[0]!,
        dc: city.names.dc.name,
        network: `# ${router}: /etc/systemd/network/10-${u.playerIface}.network\n${network(u.playerIface, `${a.v4}${len(u.link4)}`, `${a.v6}${len(u.link6)}`)}`,
        sessions: `# ${router}: add to /etc/bird/bird.conf\n${upstreamSessions(s.names, u, "import all")}`,
      }),
    };
  },
  "city-dual": (s) => {
    const city = cityOf(s);
    const d = dual(s);
    const router = routerOf(s, city);
    const home = freeSfpPort(s);
    if (!home) return noFreePortHint(s);
    return {
      approach: tx("hint.city-dual", { name: d.name, home: home.dev, router, asn: d.asn }),
      manual: ["second-city.md#5-a-customer-in-both-cities", "provisioning.md#1-send-the-loa", "provisioning.md#5-configure-the-sessions", "registry.md#irr-objects"],
      snippet: tx("hint.snippet.city-dual", {
        name: d.name,
        xcA: d.xcA || "XC",
        xcB: d.xcB || "XC",
        home: home.dev,
        homePort: home.iface,
        router,
        asn: d.asn,
        asSet: s.registry.asSet.name,
        homeFiles: `# ${home.dev}: /etc/systemd/network/40-${home.iface}.network\n${network(home.iface, d.a.link4, d.a.link6)}\n\n# ${home.dev}: add to /etc/bird/bird.conf\n${custSessions(s, d, "a")}`,
        cityFiles: `# ${router}: /etc/systemd/network/40-eth2.network\n${network("eth2", d.b.link4, d.b.link6)}\n\n# ${router}: add to /etc/bird/bird.conf\n${custSessions(s, d, "b")}`,
        announce: announce(s),
      }),
    };
  },
  "city-potato": (s) => {
    const city = cityOf(s);
    const d = dual(s);
    const router = routerOf(s, city);
    const u = city.upstream;
    return {
      approach: tx("hint.city-potato", { router, upstream: u.short, name: d.name, probe: s.names.probe4 }),
      manual: ["second-city.md#6-hot-or-cold-potato", "bgp.md#best-path-selection", "bird-filters.md#filter-statements", "transit.md#several-upstreams"],
      snippet: tx("hint.snippet.city-potato", {
        router,
        upstream: u.short,
        home: homes(s)[0]!,
        probe: s.names.probe4,
        hot: upstreamSessions(s.names, u, "import filter { bgp_local_pref = 200; accept; }"),
        near: "filter med_near { bgp_med = 10; accept; }",
        far: "filter med_far { bgp_med = 50; accept; }",
        homeSession: `cust_c${d.k}`,
        citySession: `cust_c${d.k}_b`,
      }),
    };
  },
  "city-drill": (s) => {
    const city = cityOf(s);
    const d = dual(s);
    const drill = s.ch6.drill;
    const c = city.circuits.find((x) => x.id === drill?.circuit) ?? city.circuits[0];
    const carrier = city.carriers.find((k) => k.short === c?.carrier) ?? city.carriers[0]!;
    const other = city.carriers.find((k) => !city.circuits.some((x) => x.carrier === k.short)) ?? city.carriers.at(-1)!;
    return {
      approach: tx("hint.city-drill", { name: d.name, carrier: carrier.name }),
      manual: ["second-city.md#7-the-cut", "carrier-portal.md#when-a-circuit-fails", "app-tickets.md#supplier-tickets", "app-tickets.md#sla"],
      snippet: tx("hint.snippet.city-drill", {
        router: routerOf(s, city),
        home: homes(s)[0]!,
        probe: s.names.probe4,
        prefix: d.prefix4,
        carrier: carrier.name,
        circuit: c?.id ?? "",
        site: `portal.${other.domain}`,
      }),
    };
  },
};
