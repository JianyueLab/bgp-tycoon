/**
 * The second city (M6 Task 3): a seeded city other than the home one, a remote datacenter there, a transit upstream
 * with its own address block, and the long-haul carriers. Drawn from its own stream of the world seed, so the home
 * world is the same whether or not the city was ever unlocked.
 */
import { formatIp, formatPrefix, parseIp, parsePrefix } from "@bgp-tycoon/net";
import { isExcludedAsn } from "../world/exclusions.ts";
import { CITIES, DC_OPERATORS, DC_SUFFIXES, rng, UPSTREAM_BLOCKS, UPSTREAM_COMPANIES, type OrgName, type UpstreamSpec, type WorldNames } from "../world/names.ts";
import type { CarrierSpec, CityNames } from "./types.ts";

/** Long-haul fibre carriers: none of them sells IP transit in the game. */
const CARRIERS: readonly OrgName[] = [
  { name: "Ridgeline Fibre", short: "RLF", domain: "ridgeline-fibre.net" },
  { name: "Coastal Wave Networks", short: "CWN", domain: "coastalwave.net" },
  { name: "Trans-Valley Optical", short: "TVO", domain: "transvalley-optical.net" },
  { name: "Granite Path Telecom", short: "GPT", domain: "granitepath-tel.net" },
  { name: "Lowland Lightwave", short: "LLW", domain: "lowland-lightwave.net" },
];

const norm = (s: string) => formatPrefix(parsePrefix(s)!);
const normIp = (s: string) => formatIp(parseIp(s)!);

/** Cross-connect number `k` at the second city's site (its upstream is 0, long-haul B ends 20 and up). */
export const cityXcId = (c: CityNames, k: number): string => `XC-${c.siteCode}-${String(c.xcBase + k * 37).padStart(6, "0")}`;

export interface NewCity {
  names: CityNames;
  upstream: UpstreamSpec;
  carriers: CarrierSpec[];
}

/** The second city of world `n` (seed `seed`). Pure: the same world always gets the same city. */
export function newCity(seed: number, n: WorldNames): NewCity {
  const r = rng((seed ^ 0x2c17a5) >>> 0);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const round = (x: number, step: number) => Math.round(x / step) * step;

  const city = pick(CITIES.filter((c) => c.city !== n.city));
  const site = `${city.code.toLowerCase()}1`;
  const operator = pick(DC_OPERATORS.filter((o) => o.name !== n.dc.operator));
  const row = int(1, 4);
  const pos1 = int(1, 9);
  const pos2 = pos1 + int(2, 6);
  const at = (p: number) => `0${row}${String(p).padStart(2, "0")}`;
  const names: CityNames = {
    city: city.city,
    stem: city.stem,
    site,
    siteCode: site.toUpperCase(),
    dc: { name: `${city.stem} ${pick(DC_SUFFIXES)} DC${int(1, 4)}`, operator: operator.name, domain: operator.domain },
    racks: [`R${at(pos1)}`, `R${at(pos2)}`],
    panels: [`PP-${at(pos1)}`, `PP-${at(pos2)}`],
    distanceKm: int(280, 900),
    xcBase: int(1000, 8000),
  };

  const company = pick(UPSTREAM_COMPANIES.filter((c) => !n.upstreams.some((u) => u.name === c.name)));
  const [v4, v6] = pick(UPSTREAM_BLOCKS.filter(([b]) => !n.upstreams.some((u) => u.link4.startsWith(`${b}.`))));
  const used = new Set([n.asn, n.ix.rsAsn, ...n.upstreams.map((u) => u.asn), ...n.ix.members.map((m) => m.asn), ...n.customers.map((c) => c.asn)]);
  let asn = int(35000, 49999);
  while (used.has(asn) || isExcludedAsn(asn)) asn = int(35000, 49999);
  const slug = company.short.toLowerCase();
  const link = int(0, 120) * 2;
  const linkNet = int(16, 120);
  const spec = int(130, 250);
  const upstream: UpstreamSpec = {
    id: slug,
    remote: `${slug}-core`,
    label: "C",
    name: company.name,
    short: company.short,
    domain: company.domain,
    policy: "selective",
    hostname: `edge1.${site}.${company.domain}`,
    remoteHostname: `core1.${company.domain}`,
    xc: cityXcId(names, 0),
    asn,
    playerIface: "eth1",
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
    linkLatencyUs: 500,
  };

  // Three carriers: the direct route costs most, the long way round least.
  const pool = [...CARRIERS];
  const carriers = [
    { factor: 1.15 + r() * 0.07, price: 1.25 },
    { factor: 1.3 + r() * 0.08, price: 1 },
    { factor: 1.48 + r() * 0.1, price: 0.8 },
  ].map(({ factor, price }): CarrierSpec => {
    const org = pool.splice(Math.floor(r() * pool.length), 1)[0]!;
    return { ...org, routeFactor: round(factor, 0.01), price: round(price * (0.95 + r() * 0.1), 0.01), leadDays: int(10, 20) };
  });
  return { names, upstream, carriers };
}
