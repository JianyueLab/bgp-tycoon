/**
 * The acquisition target (M7 Task 1): a seeded regional ISP in a third city. Drawn from its own stream of the world
 * seed and from the world's names only, so the home world is the same whether or not it was ever generated, and the
 * same world always gets the same target. Pure: `unlockAcquisition` puts the result on the network.
 */
import { formatIp, formatPrefix, parseIp, parsePrefix, type IpAddr, type Prefix } from "@bgp-tycoon/net";
import { compileSet, newVxState } from "@bgp-tycoon/persona";
import { newCity } from "../city/names.ts";
import { isExcludedAsn } from "../world/exclusions.ts";
import { CITIES, CUSTOMER_BLOCKS, DC_OPERATORS, DC_SUFFIXES, rng, UPSTREAM_BLOCKS, UPSTREAM_COMPANIES, type OrgName, type UpstreamSpec, type WorldNames } from "../world/names.ts";
import { marketRate } from "../business/sales.ts";
import { VALUATION_MONTHS } from "../deal/index.ts";
import type { AcqCustomer, AcqMonth, AcqNames, AcqRegistry, AcqRouter, AcqState, AcqUpstream, FindingKind, TargetFlaw } from "./types.ts";

/** Regional ISPs a player may be offered. */
export const REGIONAL_ISPS: readonly OrgName[] = [
  { name: "Kestrel Valley Internet", short: "KVI", domain: "kestrelvalley.net" },
  { name: "Moorland Broadband", short: "MBB", domain: "moorland-bb.net" },
  { name: "Fenwick Telecom", short: "FWT", domain: "fenwick-tel.net" },
  { name: "Ridgeway Networks", short: "RWN", domain: "ridgeway-networks.net" },
  { name: "Heathfield Online", short: "HFO", domain: "heathfield-online.net" },
  { name: "Upland Fibre & Wireless", short: "UFW", domain: "uplandfibre.net" },
  { name: "Brackenridge Internet", short: "BRI", domain: "brackenridge-isp.net" },
  { name: "Coldharbour Net", short: "CHN", domain: "coldharbour-net.net" },
];

/** The target's own space: an IPv4 /22 and an IPv6 /32 (checked against `exclusions.ts` and every world pool). */
export const ACQ_V4: readonly string[] = ["185.112.148.0/22", "193.42.236.0/22", "185.205.60.0/22", "194.156.96.0/22", "185.84.216.0/22", "195.88.52.0/22", "185.130.12.0/22", "193.111.200.0/22"];
export const ACQ_V6: readonly string[] = ["2a0b:7e40::/32", "2a0c:3d80::/32", "2a0f:1b00::/32", "2a10:4f80::/32", "2a0e:d240::/32", "2a11:8a40::/32", "2a12:5b00::/32", "2a0d:6e80::/32"];

const SURNAMES = ["Ashby", "Brampton", "Calder", "Dunmore", "Elstow", "Fairley", "Garside", "Holloway", "Ingram", "Jessop", "Kirkby", "Linton", "Marsden", "Norbury", "Oakes", "Pryor", "Radcliffe", "Sowerby", "Thorne", "Varley", "Whitby", "Yardley"];
const TRADES = ["Logistics", "Dental Group", "Accountants", "Builders Merchants", "Veterinary Practice", "Law LLP", "Print Works", "Engineering", "Cold Store", "Estate Agents", "Garden Centre", "Brewery", "Media", "Hosting", "Schools Trust", "Medical Centre", "Motor Group", "Hotels"];

/** Due-diligence account on the target's routers until the transfer. */
export const ACQ_USER = "dd-audit";
/** Router ports: customers from `xe-0/0/0` on, the upstream on 46, the link between the routers on 47. */
export const UPSTREAM_PORT = "xe-0/0/46";
export const CORE_PORT = "xe-0/0/47";

/** Share of the fair price each finding takes off. */
const IMPACT: Record<FindingKind, number> = {
  "no-import-filter": 0.05,
  "stale-static": 0.02,
  "missing-roa": 0.03,
  "single-upstream": 0.07,
  "expiring-contract": 0.05,
  "no-prefix-limit": 0.02,
  "stale-irr": 0.02,
  "overdue-invoices": 0.04,
};
/** Valuation: three years of monthly margin (M7 Task 2's rule). */

const pfx = (s: string): Prefix => parsePrefix(s)!;
const norm = (s: string): string => formatPrefix(pfx(s));
const normIp = (s: string): string => formatIp(parseIp(s)!);
/** The `n`th address of a prefix (0-based). */
const nth = (p: string, n: number): string => {
  const x = pfx(p);
  return formatIp(typeof x.addr === "number" ? ((x.addr + n) >>> 0) : x.addr + BigInt(n));
};
const host = (p: string): IpAddr => {
  const x = pfx(p);
  return typeof x.addr === "number" ? x.addr + 1 : x.addr + 1n;
};
const round = (x: number, step: number): number => Math.round(x / step) * step;

/** The router a target customer hangs off and the customer router's port. */
export const CUSTOMER_IFACE = "eth1";

/** The target of world `n` (seed `seed`). */
export function newAcquisition(seed: number, n: WorldNames): Omit<AcqState, "day" | "owned" | "asnReturned"> {
  const r = rng((seed ^ 0x4a7c15) >>> 0);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const int = (lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
  const draw = <T>(xs: readonly T[], k: number): T[] => {
    const pool = [...xs];
    return Array.from({ length: Math.min(k, pool.length) }, () => pool.splice(Math.floor(r() * pool.length), 1)[0]!);
  };
  const city2 = newCity(seed, n);
  const usedAsns = new Set([n.asn, n.ix.rsAsn, ...n.upstreams.map((u) => u.asn), ...n.ix.members.map((m) => m.asn), ...n.customers.map((c) => c.asn), city2.upstream.asn]);
  const asn = (lo: number, hi: number): number => {
    for (;;) {
      const a = int(lo, hi);
      if (!usedAsns.has(a) && !isExcludedAsn(a)) {
        usedAsns.add(a);
        return a;
      }
    }
  };

  // The company, its city and point of presence.
  const company = pick(REGIONAL_ISPS);
  const city = pick(CITIES.filter((c) => c.city !== n.city && c.city !== city2.names.city));
  const site = `${city.code.toLowerCase()}1`;
  const operator = pick(DC_OPERATORS);
  const takenRacks = new Set([...n.racks, ...city2.names.racks]);
  let rackAt = "";
  do rackAt = `0${int(1, 4)}${String(int(1, 15)).padStart(2, "0")}`;
  while (takenRacks.has(`R${rackAt}`));
  const names: AcqNames = {
    name: company.name,
    short: company.short,
    domain: company.domain,
    city: city.city,
    site,
    siteCode: site.toUpperCase(),
    dc: { name: `${city.stem} ${pick(DC_SUFFIXES)} DC${int(1, 4)}`, operator: operator.name, domain: operator.domain },
    rack: `R${rackAt}`,
    panel: `PP-${rackAt}`,
    asn: asn(8000, 19999),
    prefix4: pick(ACQ_V4),
    prefix6: pick(ACQ_V6),
  };
  const xcBase = int(1000, 8000);
  const xc = (k: number) => `XC-${names.siteCode}-${String(xcBase + k * 37).padStart(6, "0")}`;

  // Its upstream: a transit company the world does not use yet, with its own block.
  const upCompany = pick(UPSTREAM_COMPANIES.filter((c) => !n.upstreams.some((u) => u.name === c.name) && c.name !== city2.upstream.name));
  const usedBlocks = [...n.upstreams.map((u) => u.link4), city2.upstream.link4];
  const [b4, b6] = pick(UPSTREAM_BLOCKS.filter(([b]) => !usedBlocks.some((l) => l.startsWith(`${b}.`))));
  const uSlug = upCompany.short.toLowerCase();
  const link = int(0, 120) * 2;
  const linkNet = int(16, 120);
  const spec = int(130, 250);
  const upstream: UpstreamSpec = {
    id: uSlug,
    remote: `${uSlug}-core`,
    // `label` keys the player's own transit price list; the target's contract carries its own quote.
    label: "C",
    name: upCompany.name,
    short: upCompany.short,
    domain: upCompany.domain,
    policy: "selective",
    hostname: `edge1.${site}.${upCompany.domain}`,
    remoteHostname: `core1.${upCompany.domain}`,
    xc: xc(0),
    asn: asn(20000, 49999),
    playerIface: UPSTREAM_PORT,
    link4: `${b4}.${linkNet}.${link}/31`,
    link6: norm(`${b6}:${(0x100 + linkNet).toString(16)}::${link.toString(16)}/127`),
    core4: `${b4}.255.${link}/31`,
    core6: norm(`${b6}:ffff::${link.toString(16)}/127`),
    target4: `${b4}.${spec}.1`,
    target6: normIp(`${b6}:${(0x2000 + spec).toString(16)}::1`),
    specific4: `${b4}.${spec}.0/24`,
    specific6: norm(`${b6}:${(0x2000 + spec).toString(16)}::/48`),
    synthetic: [
      [`${b4}.254.1`, normIp(`${b6}:ff00::1`)],
      [`${b4}.254.5`, normIp(`${b6}:ff00::5`)],
    ],
    linkLatencyUs: 500,
  };

  // Address plan: loopbacks and the core link in the first /24, customer link nets in the last /24.
  const p4 = pfx(names.prefix4).addr as number;
  const base4 = formatIp(p4).split(".").slice(0, 2).join(".");
  const third = (p4 >>> 8) & 255;
  const v6 = names.prefix6.replace(/::\/32$/, "");
  const routerIds = ["edge1", "edge2"].map((h) => `${h}.${site}`);
  const loop = (k: number) => ({ v4: `${base4}.${third}.${k + 1}`, v6: normIp(`${v6}::${k + 1}`) });
  const core4 = `${base4}.${third}.254/31`;
  const core6 = norm(`${v6}:ffff::/127`);

  // Customers: own ASN and provider-independent space from a customer block the world does not use.
  const worldBlock = n.customers[0]!.prefix4.split(".").slice(0, 2).join(".");
  const [c4, c6] = pick(CUSTOMER_BLOCKS.filter(([b]) => b !== worldBlock));
  const count = int(15, 25);
  const nameList = draw(SURNAMES.flatMap((sur) => TRADES.map((t) => `${sur} ${t}`)), count);
  const customers: AcqCustomer[] = Array.from({ length: count }, (_, i): AcqCustomer => {
    const k = i + 1;
    const router = routerIds[i % 2]!;
    const portIndex = Math.floor(i / 2);
    const commitMbps = round(int(50, 500), 50);
    const demandMbps = Math.round(commitMbps * (0.8 + r() * 0.5));
    // A regional ISP charges about the market rate for its size of port.
    const commitRate = round(marketRate(commitMbps) * (0.9 + r() * 0.25), 0.05);
    return {
      id: `acq-c${k}`,
      name: nameList[i]!,
      asn: asn(196608, 203999),
      prefix4: `${c4}.${200 + k}.0/24`,
      prefix6: norm(`${c6}:${(0xe000 + k).toString(16)}::/48`),
      device: `acq-c${k}`,
      portMbps: demandMbps > 800 ? 10000 : 1000,
      commitMbps,
      commitRate,
      burstRate: round(commitRate * 1.3, 0.05),
      monthsLeft: int(1, 36),
      router,
      port: `xe-0/0/${portIndex}`,
      link4: `${base4}.${third + 3}.${2 * k}/31`,
      link6: norm(`${v6}:fc00::${(2 * k).toString(16)}/127`),
      contract: `${names.short}-${String(int(1000, 1999) + k * 13)}`,
      demandMbps,
      overdue: 0,
    };
  });

  // Which optional findings are real this time.
  const optional = { prefixLimit: r() < 0.5, staleIrr: r() < 0.5, overdue: r() < 0.5 };
  const unfiltered = customers[int(0, customers.length - 1)]!;
  if (optional.overdue) for (const c of draw(customers.filter((x) => x !== unfiltered), int(1, 2))) c.overdue = round(c.commitMbps * c.commitRate * int(2, 3), 10);

  // Former customers: link nets and prefixes that no longer exist, left behind as static routes and IRR objects.
  const formerCount = int(1, 2);
  const former = Array.from({ length: formerCount }, (_, i) => ({ prefix: `${c4}.${190 + i}.0/24`, via: nth(`${base4}.${third + 3}.${2 * (count + 3 + i)}/31`, 1) }));
  const staleRouter = routerIds[int(0, 1)]!;

  // The upstream contract: about 70% of the traffic committed, expiring within two months.
  const totalDemand = customers.reduce((t, c) => t + c.demandMbps, 0);
  const upCommit = round(totalDemand * 0.7, 100);
  const upRate = round(1.6 + r() * 0.8, 0.05);
  const up: AcqUpstream = {
    spec: upstream,
    contract: `${upCompany.short}-TR-${int(10000, 99999)}`,
    quote: { portMbps: totalDemand > 800 ? 10000 : 1000, commitMbps: upCommit, commitRate: upRate, burstRate: round(upRate * 1.35, 0.05), termMonths: pick([12, 24]), deliveryDays: 0 },
    monthsLeft: int(1, 2),
  };

  const routers = routerIds.map((id, k): AcqRouter => {
    const text = routerConfig({ id, k, names, upstream, customers, loop, core4, core6, unfiltered: unfiltered.id, prefixLimit: !optional.prefixLimit, statics: id === staleRouter ? former : [] });
    const res = compileSet(text, { hostname: `${id}.${names.domain}` });
    if (!res.ok) throw new Error(`${id} config: ${res.errors.join("; ")}`);
    return { id, hostname: `${id}.${names.domain}`, vx: { ...newVxState(), committed: res.stored } };
  });

  // Financials: twelve months growing into today's revenue; costs keep a positive margin.
  const mrr = (c: AcqCustomer) => c.commitMbps * c.commitRate + Math.max(0, Math.round(c.demandMbps * 0.9) - c.commitMbps) * c.burstRate;
  const revenue = Math.round(customers.reduce((t, c) => t + mrr(c), 0));
  const transit = Math.round(upCommit * upRate + Math.max(0, Math.round(totalDemand * 0.9) - upCommit) * up.quote.burstRate);
  const colocation = round(2400 + r() * 1600, 50);
  const staff = round(revenue * (0.22 + r() * 0.08), 50);
  const other = round(revenue * (0.05 + r() * 0.04), 50);
  const growth = 0.06 + r() * 0.14;
  const months: AcqMonth[] = Array.from({ length: 12 }, (_, i): AcqMonth => {
    const ago = 12 - i;
    const f = ago === 1 ? 1 : (1 - (growth * (ago - 1)) / 11) * (0.98 + r() * 0.04);
    return { ago, revenue: Math.round(revenue * f), transit: Math.round(transit * (ago === 1 ? 1 : 0.85 + 0.15 * f)), colocation, staff: ago === 1 ? staff : round(staff * (0.97 + r() * 0.03), 50), other: ago === 1 ? other : round(other * (0.9 + r() * 0.2), 50) };
  });
  const last = months.at(-1)!;
  const margin = last.revenue - (last.transit + last.colocation + last.staff + last.other);
  if (margin <= revenue * 0.12) throw new Error(`acquisition target margin too small (${margin} of ${revenue})`);

  // RIR objects: route objects for both prefixes, a ROA for at most one of them.
  const roaFor = r() < 0.5 ? null : r() < 0.5 ? names.prefix4 : names.prefix6;
  const registry: AcqRegistry = {
    roas: roaFor === null ? [] : [{ prefix: roaFor, maxLen: roaFor === names.prefix4 ? 24 : 48, asn: names.asn }],
    routes: [names.prefix4, names.prefix6, ...(optional.staleIrr ? [former[0]!.prefix] : [])].map((prefix) => ({ prefix, origin: names.asn })),
  };

  const value = margin * VALUATION_MONTHS;
  const impact = (kind: FindingKind, share = 1) => round(value * IMPACT[kind] * share, 1000);
  const flaws: TargetFlaw[] = [
    { id: `no-import-filter:${unfiltered.router}:${unfiltered.id}`, kind: "no-import-filter", subject: unfiltered.name, impact: impact("no-import-filter") },
    ...former.map((f): TargetFlaw => ({ id: `stale-static:${staleRouter}:${f.prefix}`, kind: "stale-static", subject: f.prefix, impact: impact("stale-static", 1 / formerCount) })),
    ...[names.prefix4, names.prefix6].filter((p) => p !== roaFor).map((p): TargetFlaw => ({ id: `missing-roa:${p}`, kind: "missing-roa", subject: p, impact: impact("missing-roa", roaFor === null ? 0.5 : 1) })),
    { id: `single-upstream:${upstream.id}`, kind: "single-upstream", subject: upstream.name, impact: impact("single-upstream") },
    { id: `expiring-contract:${up.contract}`, kind: "expiring-contract", subject: up.contract, impact: impact("expiring-contract") },
    ...(optional.prefixLimit ? routers.map((x): TargetFlaw => ({ id: `no-prefix-limit:${x.id}`, kind: "no-prefix-limit", subject: x.hostname, impact: impact("no-prefix-limit", 0.5) })) : []),
    ...(optional.staleIrr ? [{ id: `stale-irr:${former[0]!.prefix}`, kind: "stale-irr" as const, subject: former[0]!.prefix, impact: impact("stale-irr") }] : []),
    ...customers.filter((c) => c.overdue > 0).map((c): TargetFlaw => ({ id: `overdue-invoices:${c.id}`, kind: "overdue-invoices", subject: c.name, impact: Math.max(round(c.overdue, 1000), impact("overdue-invoices", 0.5)) })),
  ];
  return { names, routers, customers, upstream: up, months, registry, flaws };
}

interface RouterSpec {
  id: string;
  /** 0: edge1 (the upstream), 1: edge2. */
  k: number;
  names: AcqNames;
  upstream: UpstreamSpec;
  customers: AcqCustomer[];
  loop: (k: number) => { v4: string; v6: string };
  core4: string;
  core6: string;
  /** The customer whose session imports everything. */
  unfiltered: string;
  prefixLimit: boolean;
  /** Static routes to former customers, next hops on link nets no interface has any more. */
  statics: { prefix: string; via: string }[];
}

/** A target router's configuration as set commands, flaws included. */
function routerConfig(x: RouterSpec): string {
  const { names, upstream: u } = x;
  const mine = x.customers.filter((c) => c.router === x.id);
  const me = x.loop(x.k);
  const other = x.loop(1 - x.k);
  const lines: string[] = [
    `set system host-name ${x.id}`,
    `set interfaces lo0 unit 0 family inet address ${me.v4}/32`,
    `set interfaces lo0 unit 0 family inet6 address ${me.v6}/128`,
    `set interfaces ${CORE_PORT} description "core: edge${2 - x.k}.${names.site}"`,
    `set interfaces ${CORE_PORT} unit 0 family inet address ${nth(x.core4, x.k)}/31`,
    `set interfaces ${CORE_PORT} unit 0 family inet6 address ${nth(x.core6, x.k)}/127`,
  ];
  if (x.k === 0) {
    lines.push(
      `set interfaces ${UPSTREAM_PORT} description "transit: ${u.name} circuit ${u.xc}"`,
      `set interfaces ${UPSTREAM_PORT} unit 0 family inet address ${nth(u.link4, 1)}/31`,
      `set interfaces ${UPSTREAM_PORT} unit 0 family inet6 address ${nth(u.link6, 1)}/127`,
    );
  }
  for (const c of mine) {
    lines.push(
      `set interfaces ${c.port} description "${c.name}"`,
      `set interfaces ${c.port} unit 0 family inet address ${nth(c.link4, 0)}/31`,
      `set interfaces ${c.port} unit 0 family inet6 address ${nth(c.link6, 0)}/127`,
    );
  }
  lines.push(`set routing-options router-id ${me.v4}`, `set routing-options autonomous-system ${names.asn}`);
  if (x.k === 0) lines.push(`set routing-options static route ${names.prefix4} discard`, `set routing-options rib inet6.0 static route ${names.prefix6} discard`);
  for (const s of x.statics) lines.push(`set routing-options static route ${s.prefix} next-hop ${s.via}`);
  lines.push(
    `set protocols ospf area 0.0.0.0 interface ${CORE_PORT}.0 metric 10`,
    "set protocols ospf area 0.0.0.0 interface lo0.0 passive",
    `set protocols ospf3 area 0.0.0.0 interface ${CORE_PORT}.0 metric 10`,
    "set protocols ospf3 area 0.0.0.0 interface lo0.0 passive",
    "set protocols bgp group core type internal",
    "set protocols bgp group core export core-out",
    `set protocols bgp group core neighbor ${other.v4} local-address ${me.v4}`,
    `set protocols bgp group core neighbor ${other.v6} local-address ${me.v6}`,
  );
  if (x.k === 0) {
    lines.push(
      "set protocols bgp group transit type external",
      `set protocols bgp group transit description "${u.name}"`,
      `set protocols bgp group transit peer-as ${u.asn}`,
      "set protocols bgp group transit import from-transit",
      "set protocols bgp group transit export to-transit",
      `set protocols bgp group transit neighbor ${nth(u.link4, 0)}`,
      `set protocols bgp group transit neighbor ${nth(u.link6, 0)}`,
    );
  }
  if (mine.length > 0) {
    lines.push("set protocols bgp group customers type external", "set protocols bgp group customers export to-customers");
    if (x.prefixLimit) for (const fam of ["inet", "inet6"]) lines.push(`set protocols bgp group customers family ${fam} unicast prefix-limit maximum 10`, `set protocols bgp group customers family ${fam} unicast prefix-limit teardown idle-timeout 30`);
    for (const c of mine) {
      const policy = c.id === x.unfiltered ? "accept-all" : `from-${c.id}`;
      for (const peer of [nth(c.link4, 1), nth(c.link6, 1)]) {
        lines.push(`set protocols bgp group customers neighbor ${peer} description "${c.name}"`, `set protocols bgp group customers neighbor ${peer} peer-as ${c.asn}`, `set protocols bgp group customers neighbor ${peer} import ${policy}`);
      }
    }
  }
  // Policies.
  lines.push("set policy-options policy-statement core-out term nhs then next-hop self", "set policy-options policy-statement to-customers term bgp from protocol bgp", "set policy-options policy-statement to-customers term bgp then accept", "set policy-options policy-statement to-customers then reject");
  for (const c of mine) {
    if (c.id === x.unfiltered) continue;
    lines.push(
      `set policy-options prefix-list ${c.id} ${c.prefix4}`,
      `set policy-options prefix-list ${c.id} ${c.prefix6}`,
      `set policy-options policy-statement from-${c.id} term own from prefix-list ${c.id}`,
      `set policy-options policy-statement from-${c.id} term own then accept`,
      `set policy-options policy-statement from-${c.id} then reject`,
    );
  }
  if (mine.some((c) => c.id === x.unfiltered)) lines.push("set policy-options policy-statement accept-all then accept");
  if (x.k === 0) {
    lines.push(
      ...x.customers.flatMap((c) => [`set policy-options prefix-list all-customers ${c.prefix4}`, `set policy-options prefix-list all-customers ${c.prefix6}`]),
      "set policy-options policy-statement from-transit then accept",
      `set policy-options policy-statement to-transit term own from route-filter ${names.prefix4} exact`,
      `set policy-options policy-statement to-transit term own from route-filter ${names.prefix6} exact`,
      "set policy-options policy-statement to-transit term own then accept",
      "set policy-options policy-statement to-transit term customers from prefix-list all-customers",
      "set policy-options policy-statement to-transit term customers then accept",
      "set policy-options policy-statement to-transit then reject",
    );
  }
  return `${lines.join("\n")}\n`;
}

/** A target customer router's addresses. */
export const customerAddrs = (c: AcqCustomer) => ({ ours4: nth(c.link4, 0), ours6: nth(c.link6, 0), peer4: nth(c.link4, 1), peer6: nth(c.link6, 1), host4: host(c.prefix4), host6: host(c.prefix6) });
