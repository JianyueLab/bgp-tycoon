import { describe, expect, test } from "bun:test";
import { RIR_POOLS } from "../registry/registry.ts";
import { isExcludedAsn } from "./exclusions.ts";
import { CUSTOMER_BLOCKS, DEFAULT_COMPANY, domainOf, isExcludedPrefix, IX_MEMBER_BLOCKS, newNames, PLAYER_V4, PLAYER_V6, PROBES, UPSTREAM_BLOCKS, type WorldNames } from "./names.ts";

const SEEDS = Array.from({ length: 200 }, (_, i) => i);

/** Every ASN a world uses (joiners are open members). */
const asnsOf = (n: WorldNames): number[] => [n.asn, n.ix.rsAsn, ...n.upstreams.map((u) => u.asn), ...n.ix.members.map((m) => m.asn), ...n.customers.map((c) => c.asn)];

/** Every prefix and address a world uses. */
const addressesOf = (n: WorldNames): string[] => [
  n.prefix4,
  n.prefix6,
  n.ix.lan4,
  n.ix.lan6,
  n.probe4,
  ...n.upstreams.flatMap((u) => [u.link4, u.link6, u.core4, u.core6, u.target4, u.target6, u.specific4, u.specific6, ...u.synthetic.flat()]),
  ...n.customers.flatMap((c) => [c.prefix4, c.prefix6]),
  ...n.ix.members.flatMap((m) => [m.prefix4, m.prefix6]),
];

describe("the exclusion list", () => {
  test("refuses documentation, private and well-known numbers", () => {
    for (const asn of [64496, 64512, 65000, 65535, 4200000001, 23456, 0, 13335, 15169, 3356]) expect(isExcludedAsn(asn)).toBe(true);
    for (const p of ["192.0.2.1", "198.51.100.0/24", "203.0.113.0/24", "10.1.2.0/24", "172.20.0.0/24", "100.64.10.1", "8.8.8.8", "1.1.1.1", "2001:db8::1", "2001:db8:100::/48", "fd00::/8"]) expect(isExcludedPrefix(p)).toBe(true);
    expect(isExcludedAsn(207257)).toBe(false);
    expect(isExcludedPrefix("185.232.112.0/24")).toBe(false);
  });
});

describe("pools", () => {
  test("no pool entry overlaps the exclusion list", () => {
    for (const p of [...PLAYER_V4, ...PLAYER_V6, ...PROBES, RIR_POOLS[4], RIR_POOLS[6]]) expect([p, isExcludedPrefix(p)]).toEqual([p, false]);
    for (const [v4, v6] of [...UPSTREAM_BLOCKS, ...CUSTOMER_BLOCKS, ...IX_MEMBER_BLOCKS]) {
      expect([v4, isExcludedPrefix(`${v4}.0.0/16`)]).toEqual([v4, false]);
      expect([v6, isExcludedPrefix(`${v6}::/32`)]).toEqual([v6, false]);
    }
  });
});

describe(`${SEEDS.length} seeded worlds`, () => {
  const worlds = SEEDS.map((seed) => newNames(seed, DEFAULT_COMPANY));

  test("use no excluded or repeated ASN", () => {
    for (const n of worlds) {
      const asns = asnsOf(n);
      expect(asns.filter(isExcludedAsn)).toEqual([]);
      expect(new Set(asns).size).toBe(asns.length);
    }
  });

  test("use no excluded prefix or address", () => {
    for (const n of worlds) expect(addressesOf(n).filter(isExcludedPrefix)).toEqual([]);
  });

  test("identifiers are distinct and follow the site", () => {
    for (const n of worlds) {
      expect(n.routers.every((r) => r.endsWith(`.${n.site}`))).toBe(true);
      expect(new Set(n.racks).size).toBe(n.racks.length);
      expect(new Set(n.upstreams.map((u) => u.id)).size).toBe(2);
      expect(new Set(n.upstreams.map((u) => u.xc)).size).toBe(2);
    }
  });

  test("the same seed and company give the same world; the company only names the domain", () => {
    expect(newNames(7, DEFAULT_COMPANY)).toEqual(newNames(7, DEFAULT_COMPANY));
    expect({ ...newNames(7, "Kestrel Fibre"), domain: "" }).toEqual({ ...newNames(7, DEFAULT_COMPANY), domain: "" });
    expect(new Set(worlds.map((n) => n.city)).size).toBeGreaterThan(1);
  });
});

test("domainOf drops generic words and accents", () => {
  expect(domainOf(DEFAULT_COMPANY)).toBe("northline.net");
  expect(domainOf("Kestrel Fibre Ltd")).toBe("kestrel-fibre.net");
  expect(domainOf("Café Réseau")).toBe("cafe-reseau.net");
  expect(domainOf("Networks")).toBe("networks.net");
  expect(domainOf("!!!")).toBe("isp.net");
});
