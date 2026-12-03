/**
 * World naming (M5 plan decisions 1–2): a seeded city, datacenter, IX, upstream companies, the player's resources and
 * every identifier the story uses. All of it is fictional; the ASNs and address blocks come from curated pools that
 * look like ordinary public resources and stay clear of `exclusions.ts`. Generated once at new game and saved.
 */
import { formatIp, formatPrefix, parseIp, parsePrefix, prefixCovers, type Prefix } from "@bgp-tycoon/net";
import { isExcludedAsn, WELL_KNOWN_V4, WELL_KNOWN_V6 } from "./exclusions.ts";

export const DEFAULT_COMPANY = "Northline Networks";
/** The calendar year of game day 1 (remote hands ticket numbers carry the year). */
export const START_YEAR = 2026;

export type PeeringPolicy = "open" | "selective" | "restrictive";

export interface OrgName {
  name: string;
  short: string;
  domain: string;
}

export interface UpstreamSpec {
  /** Device ids: the upstream's border router and its remote Internet device. */
  id: string;
  remote: string;
  /** Internal key (transit quote, map place); never shown. `C` is the second city's upstream (M6, `city/`). */
  label: "A" | "B" | "C";
  name: string;
  short: string;
  domain: string;
  policy: PeeringPolicy;
  /** Hostnames of the border router and the remote device. */
  hostname: string;
  remoteHostname: string;
  /** The cross-connect order that lands this upstream in the player's datacenter. */
  xc: string;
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

export interface IxMemberName {
  name: string;
  asn: number;
  policy: PeeringPolicy;
  routeServer: boolean;
  /** M5 Task 3: prefixes it announces, its host number on the peering LAN, traffic it exchanges with the player
   * (Mbps, busier direction) and the player's external traffic it asks for before peering (0: none). */
  prefix4: string;
  prefix6: string;
  host: number;
  mbps: number;
  minMbps: number;
}

/** Resources of customer `n` (1-based) are `customers[n - 1]`. */
export interface CustomerBlock {
  asn: number;
  prefix4: string;
  prefix6: string;
}

export interface WorldNames {
  /** The player's domain, derived from the company name. */
  domain: string;
  city: string;
  /** Lower-case site in hostnames and the datacenter id (`hal1`); upper-case in order numbers (`HAL1`). */
  site: string;
  siteCode: string;
  dc: { name: string; operator: string; domain: string };
  ix: { name: string; short: string; domain: string; lan4: string; lan6: string; rsAsn: number; members: IxMemberName[]; joiners: { name: string; asn: number }[] };
  rir: OrgName;
  /** The player's ASN and first prefixes. */
  asn: number;
  prefix4: string;
  prefix6: string;
  /** Story routers by order: the first router, the second (M2), a third (core). */
  routers: string[];
  /** Story racks and their patch panels, by order. */
  racks: string[];
  panels: string[];
  /** A remote IPv4 destination both remotes announce only through an aggregate. */
  probe4: string;
  upstreams: UpstreamSpec[];
  customers: CustomerBlock[];
  /** The customer companies the recurring cast works for. */
  recurring: { hosting: string; eyeball: string };
  xcBase: number;
  rhBase: number;
}

// --- Lexicons -------------------------------------------------------------------------------------------------

export const CITIES: readonly { city: string; stem: string; code: string; ix: string }[] = [
  { city: "Port Halden", stem: "Halden", code: "HAL", ix: "HDIX" },
  { city: "Vossberg", stem: "Vossberg", code: "VSB", ix: "VBIX" },
  { city: "Kellmouth", stem: "Kellmouth", code: "KLM", ix: "KMIX" },
  { city: "Aldermere", stem: "Aldermere", code: "ALD", ix: "AMIX" },
  { city: "Brennick", stem: "Brennick", code: "BRK", ix: "BNIX" },
  { city: "Saltford", stem: "Saltford", code: "SLF", ix: "SFIX" },
  { city: "Marrow Bay", stem: "Marrow", code: "MRB", ix: "MBIX" },
  { city: "Linnhaven", stem: "Linnhaven", code: "LNH", ix: "LHIX" },
  { city: "Carrick Cross", stem: "Carrick", code: "CRK", ix: "CCIX" },
  { city: "Eastwick Sound", stem: "Eastwick", code: "EWK", ix: "EWIX" },
  { city: "Torvale", stem: "Torvale", code: "TRV", ix: "TVIX" },
  { city: "Greywater", stem: "Greywater", code: "GRW", ix: "GWIX" },
];
export const DC_SUFFIXES = ["North", "East", "Harbour", "Central", "West", "Park", "Riverside", "Gate"];
export const DC_OPERATORS: readonly { name: string; domain: string }[] = [
  { name: "Keystone Colocation", domain: "keystone-colo.net" },
  { name: "Quayside Data Centres", domain: "quaysidedc.net" },
  { name: "Ironvault Colo", domain: "ironvault-colo.net" },
  { name: "Northpoint Datacentres", domain: "northpoint-dc.net" },
];
export const UPSTREAM_COMPANIES: readonly OrgName[] = [
  { name: "Meridian Global Networks", short: "MGN", domain: "meridian-gn.net" },
  { name: "Pacific Crossing Transit", short: "PCT", domain: "pacxtransit.net" },
  { name: "Aurora Backbone", short: "ABX", domain: "aurora-bb.net" },
  { name: "Nordwave Carrier Services", short: "NWC", domain: "nordwave-cs.net" },
  { name: "Continental Fibre Transit", short: "CFT", domain: "contfibre-transit.net" },
  { name: "Ironbridge Telecom", short: "IBT", domain: "ironbridge-tel.net" },
  { name: "Silverline Transit", short: "SLT", domain: "silverline-ip.net" },
  { name: "Bastion IP Transit", short: "BIT", domain: "bastion-transit.net" },
];
/** Customer companies by kind (business generator). */
export const CUSTOMER_COMPANIES = {
  hosting: ["Lantau Cloud Hosting", "Brightlane Hosting", "Ferncloud Servers", "Quayside Hosting", "Rookery Cloud", "Saltmarsh Hosting", "Ironbark Hosting"],
  eyeball: ["Harbourline Broadband", "Larkspur Broadband", "Millpond Fibre", "Hollowway Broadband", "Tidewater Fibre", "Elmstead Broadband", "Copperfield Fibre"],
  enterprise: ["Orchard Logistics", "Pemberton & Hale", "Granary Insurance", "Wexley Engineering", "Northmoor University", "Ashgrove Clinics"],
} as const;
/** Networks that misbehave on the Internet: hijacks, leaks, attacks (fault engine). */
export const BAD_ACTORS: readonly string[] = ["Greyreef Hosting", "Blacktide Networks", "Velvet Route", "Shoal Bay Servers", "Driftnet Media"];
const IX_COMPANIES: readonly string[] = [
  "Kestrel CDN", "Openmoor Video", "Gullwing Games", "Thistle Search", "Brackwater Mobile", "Puffin Social", "Metro Fibre", "CloudNorth",
  "StreamBox CDN", "Wrenfield Mobile", "Harrier DNS", "Lumen Bay Hosting", "Fieldfare Cloud", "Ospray Media",
];

// --- Pools (checked against exclusions.ts) ---------------------------------------------------------------------

export const PLAYER_V4: readonly string[] = [
  "185.232.112.0/24", "185.241.98.0/24", "185.177.148.0/24", "185.213.22.0/24", "185.226.37.0/24", "185.237.205.0/24",
  "193.47.214.0/24", "194.48.201.0/24", "195.226.85.0/24", "185.103.46.0/24", "185.150.190.0/24", "194.110.12.0/24",
];
export const PLAYER_V6: readonly string[] = [
  "2a0e:8f00:100::/48", "2a0f:5a80:100::/48", "2a0d:3c40:100::/48", "2a10:c940:100::/48", "2a0e:b7c0:100::/48",
  "2a12:e4c0:100::/48", "2a0c:9a40:100::/48", "2a11:6c80:100::/48",
];
/** Upstream address space: an IPv4 /16 (first two octets) and an IPv6 /32 (first two groups). */
export const UPSTREAM_BLOCKS: readonly [string, string][] = [
  ["87.247", "2a02:2f8"], ["94.142", "2a01:5d0"], ["212.103", "2a00:9e8"], ["62.209", "2a02:c50"],
  ["213.187", "2a03:6f0"], ["81.95", "2a01:7e8"], ["89.149", "2a02:1e8"], ["217.79", "2a00:1c48"],
];
/** Customer provider-independent space, same shape. */
export const CUSTOMER_BLOCKS: readonly [string, string][] = [
  ["176.124", "2a0b:4d80"], ["188.95", "2a0a:e5c0"], ["91.218", "2a09:3f00"], ["46.243", "2a0c:b640"], ["109.70", "2a0d:8d00"], ["31.172", "2a0e:46c0"],
];
export const PROBES: readonly string[] = ["83.137.149.10", "92.243.25.18", "109.234.106.7", "146.185.29.40", "178.209.50.12", "77.73.4.20"];
/** IX members' address space (M5 Task 3), same shape as the upstream blocks. */
export const IX_MEMBER_BLOCKS: readonly [string, string][] = [
  ["82.197", "2a01:4b8"], ["95.128", "2a02:7a0"], ["141.105", "2a03:b40"], ["158.181", "2a0a:1c0"], ["176.57", "2a0b:9e0"], ["178.239", "2a06:f20"],
  ["188.126", "2a05:3d0"], ["45.137", "2a07:c80"], ["5.148", "2a04:5e0"], ["37.120", "2a01:a90"], ["151.236", "2a03:d20"], ["92.205", "2a02:e60"],
];

const pfx = (s: string): Prefix => parsePrefix(s)!;
const overlaps = (a: Prefix, b: Prefix) => typeof a.addr === typeof b.addr && (prefixCovers(a, b) || prefixCovers(b, a));
const WELL_KNOWN = [...WELL_KNOWN_V4, ...WELL_KNOWN_V6].map(pfx);
/** Whether a prefix or address (as a host prefix) overlaps the exclusion list. */
export function isExcludedPrefix(p: string): boolean {
  const q = parsePrefix(p) ?? (parseIp(p) !== null ? { addr: parseIp(p)!, len: typeof parseIp(p) === "number" ? 32 : 128 } : null);
  return q === null || WELL_KNOWN.some((w) => overlaps(w, q));
}
/** Canonical text of a prefix written loosely. */
const norm = (s: string) => formatPrefix(pfx(s));
const normIp = (s: string) => formatIp(parseIp(s)!);

// --- Generation ------------------------------------------------------------------------------------------------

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

const GENERIC_WORDS = new Set(["networks", "network", "net", "telecom", "telecoms", "internet", "communications", "ltd", "limited", "inc", "co", "company", "group", "services", "the", "and"]);

/** The player's domain from the company name: `Northline Networks` → `northline.net`. */
export function domainOf(company: string): string {
  const words = company.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const core = words.filter((w) => !GENERIC_WORDS.has(w));
  const label = (core.length ? core : words).join("-").slice(0, 40).replace(/-+$/, "");
  return `${label || "isp"}.net`;
}

/** Cross-connect order number `k` at the home site: upstreams 0 and 1, customer `n` at 10 + n. */
export const xcId = (n: WorldNames, k: number): string => `XC-${n.siteCode}-${String(n.xcBase + k * 37).padStart(6, "0")}`;
/** Remote hands ticket number `k` (1-based), in the year of `day`. */
export const rhId = (n: WorldNames, k: number, day: number): string => `RH-${START_YEAR + Math.floor((day - 1) / 336)}-${String(n.rhBase + k).padStart(4, "0")}`;

export function newNames(seed: number, company: string): WorldNames {
  const r = rng((seed ^ 0x51ed27) >>> 0);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const used = new Set<number>();
  const asn = (lo: number, hi: number) => {
    for (;;) {
      const a = int(lo, hi);
      if (!used.has(a) && !isExcludedAsn(a)) {
        used.add(a);
        return a;
      }
    }
  };
  const draw = <T>(xs: readonly T[], k: number): T[] => {
    const pool = [...xs];
    return Array.from({ length: k }, () => pool.splice(Math.floor(r() * pool.length), 1)[0]!);
  };

  const city = pick(CITIES);
  const site = `${city.code.toLowerCase()}1`;
  const siteCode = site.toUpperCase();
  const operator = pick(DC_OPERATORS);
  const row = int(1, 4);
  const pos1 = int(1, 9);
  const pos2 = pos1 + int(2, 6);
  const at = (p: number) => `0${row}${String(p).padStart(2, "0")}`;

  const [b1, b2] = draw(UPSTREAM_BLOCKS, 2) as [[string, string], [string, string]];
  const [c1, c2] = draw(UPSTREAM_COMPANIES, 2) as [OrgName, OrgName];
  const xcBase = int(1000, 8000);
  const names: Omit<WorldNames, "upstreams"> & { upstreams: UpstreamSpec[] } = {
    domain: domainOf(company),
    city: city.city,
    site,
    siteCode,
    dc: { name: `${city.stem} ${pick(DC_SUFFIXES)} DC${int(1, 4)}`, operator: operator.name, domain: operator.domain },
    ix: {
      name: `${city.stem} Internet Exchange`,
      short: city.ix,
      domain: `${city.ix.toLowerCase()}.net`,
      lan4: `185.1.${int(10, 240)}.0/24`,
      lan6: norm(`2001:7f8:${(0xa0 + int(0, 0x5f)).toString(16)}::/64`),
      rsAsn: asn(50000, 59999),
      members: [],
      joiners: [],
    },
    rir: { name: "Continental Internet Registry", short: "CIR", domain: "cir-ncc.net" },
    asn: asn(204000, 215999),
    prefix4: pick(PLAYER_V4),
    prefix6: pick(PLAYER_V6),
    routers: [`br1.${site}`, `br2.${site}`, `cr1.${site}`],
    racks: [`R${at(pos1)}`, `R${at(pos2)}`],
    panels: [`PP-${at(pos1)}`, `PP-${at(pos2)}`],
    probe4: pick(PROBES),
    upstreams: [],
    customers: [],
    recurring: { hosting: CUSTOMER_COMPANIES.hosting[0], eyeball: CUSTOMER_COMPANIES.eyeball[0] },
    xcBase,
    rhBase: int(100, 800),
  };
  names.upstreams = ([[c1, b1, "A"], [c2, b2, "B"]] as const).map(([c, [v4, v6], label], i) => {
    const slug = c.short.toLowerCase();
    const link = int(0, 120) * 2;
    const linkNet = int(16, 120);
    const spec = int(130, 250);
    return {
      id: slug,
      remote: `${slug}-core`,
      label,
      name: c.name,
      short: c.short,
      domain: c.domain,
      policy: i === 0 ? "selective" : "restrictive",
      hostname: `edge${i + 1}.${site}.${c.domain}`,
      remoteHostname: `core1.${c.domain}`,
      xc: "",
      asn: asn(20000 + i * 15000, 34999 + i * 15000),
      playerIface: `eth${i + 1}`,
      link4: `${v4}.${linkNet}.${link}/31`,
      link6: norm(`${v6}:${(0x100 + linkNet).toString(16)}::${link.toString(16)}/127`),
      core4: `${v4}.255.${link}/31`,
      core6: norm(`${v6}:ffff::${link.toString(16)}/127`),
      target4: `${v4}.${spec}.1`,
      target6: normIp(`${v6}:${(0x2000 + spec).toString(16)}::1`),
      specific4: `${v4}.${spec}.0/24`,
      specific6: norm(`${v6}:${(0x2000 + spec).toString(16)}::/48`),
      synthetic: [
        [`${v4}.254.1`, normIp(`${v6}:ff00::1`)],
        [`${v4}.254.5`, normIp(`${v6}:ff00::5`)],
      ],
      linkLatencyUs: i === 0 ? 450 : 600,
    } satisfies UpstreamSpec;
  });
  names.upstreams.forEach((u, i) => (u.xc = xcId(names, i)));
  const [cv4, cv6] = pick(CUSTOMER_BLOCKS);
  names.customers = Array.from({ length: 120 }, (_, i) => ({
    asn: asn(196608, 203999),
    prefix4: `${cv4}.${i + 1}.0/24`,
    prefix6: norm(`${cv6}:${(0xc000 + i + 1).toString(16)}::/48`),
  }));
  // M5 Task 3 (IX): 8–12 members on the peering LAN, each with its own prefixes and traffic with the player.
  const ixNames = draw(IX_COMPANIES, IX_COMPANIES.length);
  const blocks = draw(IX_MEMBER_BLOCKS, IX_MEMBER_BLOCKS.length);
  const count = int(8, 12);
  names.ix.members = Array.from({ length: count }, (_, i): IxMemberName => {
    // One restrictive member off the route servers, two selective, one open member that peers only bilaterally.
    const policy: PeeringPolicy = i === 0 ? "restrictive" : i <= 2 ? "selective" : "open";
    const [v4, v6] = blocks[i]!;
    return {
      name: i === 1 ? `${city.stem} University` : ixNames[i]!,
      asn: asn(39000, 62000),
      policy,
      routeServer: policy !== "restrictive" && i !== 3,
      prefix4: `${v4}.${16 * int(0, 15)}.0/20`,
      prefix6: norm(`${v6}::/32`),
      host: 10 + i,
      mbps: int(20, 160),
      minMbps: policy === "open" ? 0 : policy === "selective" ? 100 * int(30, 50) : 20000,
    };
  });
  // Peering invitations come from open members.
  names.ix.joiners = names.ix.members.filter((m) => m.policy === "open").map((m) => ({ name: m.name, asn: m.asn }));
  return names;
}
