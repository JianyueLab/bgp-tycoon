/**
 * Numbers the world must never use (M5 plan decision 1). The game's ASNs and address blocks are meant to look like
 * ordinary public resources, so they come from curated pools in `names.ts`; this list keeps those pools clear of
 * networks a player would recognise, and of special-purpose space that would read as fake.
 *
 * Chosen as: the large transit carriers and content networks (by ASN, and their best-known anycast prefixes), the
 * RIRs' own and the big IX peering LANs, plus every IANA special-purpose block (documentation, private, CGNAT,
 * benchmarking, ULA, 6to4, Teredo). It is deliberately small: anything it misses is still fictional in the game, and
 * the game says so at new game. `names.test.ts` checks every pool and many seeded worlds against it.
 */

export const WELL_KNOWN_ASNS: readonly number[] = [
  // Tier-1 and large transit carriers.
  174, 209, 701, 702, 1239, 1273, 1299, 2828, 2914, 3257, 3320, 3356, 3491, 3549, 4134, 4637, 4809, 4837, 5400, 5511,
  6453, 6461, 6762, 6830, 6939, 7018, 7473, 7922, 9002, 9498, 12956, 17676, 20485, 31133,
  // Content, cloud and CDN networks.
  714, 2906, 8075, 8068, 13335, 13414, 14618, 15133, 15169, 16509, 16276, 19551, 20940, 22822, 24940, 32934, 36040,
  36351, 46489, 54113, 63949, 396982,
  // Registries, root servers and IX route servers.
  3333, 12654, 25152, 26415, 6695, 8714, 1200, 5459,
  // Documentation, private and reserved ranges are refused by range in `isExcludedAsn`.
];

/** Special-purpose and well-known IPv4 blocks. */
export const WELL_KNOWN_V4: readonly string[] = [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24",
  "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24",
  "224.0.0.0/3",
  // Public resolvers and famous anycast.
  "1.0.0.0/24", "1.1.1.0/24", "8.8.4.0/24", "8.8.8.0/24", "9.9.9.0/24", "149.112.112.0/24", "208.67.216.0/21",
  "4.2.2.0/24", "64.6.64.0/22", "76.76.2.0/24", "94.140.14.0/23", "185.228.168.0/22",
  // Well-known content networks inside the RIPE ranges the pools draw from.
  "185.199.108.0/22", "185.60.216.0/22", "185.70.40.0/22", "185.125.188.0/22", "185.15.56.0/22", "185.31.16.0/22",
  "157.240.0.0/16", "31.13.24.0/21", "151.101.0.0/16", "104.16.0.0/12", "172.64.0.0/13",
  // RIPE NCC, root servers, IX peering LANs.
  "193.0.0.0/21", "193.0.14.0/23", "192.5.5.0/24", "199.7.83.0/24", "80.249.208.0/21", "195.66.224.0/22",
  "80.81.192.0/21", "206.126.236.0/22",
];

/** Special-purpose and well-known IPv6 blocks. */
export const WELL_KNOWN_V6: readonly string[] = [
  "::/8", "64:ff9b::/96", "100::/64", "2001::/32", "2001:2::/48", "2001:10::/28", "2001:20::/28", "2001:db8::/32",
  "2002::/16", "fc00::/7", "fe80::/10", "ff00::/8", "3fff::/20",
  "2001:4860::/32", "2606:4700::/32", "2620:fe::/48", "2a03:2880::/29", "2620:0:860::/46", "2001:67c:2e8::/48",
  // The big IX peering LANs (the world draws its own IX LAN from elsewhere in the IXP block 2001:7f8::/32).
  "2001:7f8::/64", "2001:7f8:1::/64", "2001:7f8:4::/64", "2001:504:0:2::/64",
];

/** Documentation (64496–64511, 65536–65551), private (64512–65534, 4200000000+) and reserved ASNs, plus the list. */
export function isExcludedAsn(asn: number): boolean {
  if (!Number.isInteger(asn) || asn <= 0 || asn === 23456) return true;
  if (asn >= 64496 && asn <= 131071) return true;
  if (asn >= 4200000000) return true;
  return WELL_KNOWN_ASNS.includes(asn);
}
