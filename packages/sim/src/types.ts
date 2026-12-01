export type AsKind = "player" | "tier1" | "tier2" | "eyeball" | "content" | "bad";
export type PeeringPolicy = "open" | "selective" | "restrictive";

/** p2c: `a` is the provider of `b`. p2p: settlement-free peers. */
export type LinkRel = "p2c" | "p2p";

export interface City {
  id: number;
  name: string;
  /** Map position in tiles, 0 <= x < MAP_W, 0 <= y < MAP_H. */
  x: number;
  y: number;
  /** Relative population, 1..100. Drives traffic in later plans. */
  population: number;
}

export interface Ix {
  id: number;
  name: string;
  city: number;
}

export interface As {
  asn: number;
  name: string;
  kind: AsKind;
  policy: PeeringPolicy;
  home: number;
  /** City ids with a PoP, ascending. Always contains `home`. */
  cities: number[];
}

export interface Link {
  id: number;
  a: number;
  b: number;
  rel: LinkRel;
  city: number;
  /** IX id when the session runs over an IX port, else null (private interconnect). */
  ix: number | null;
  capacityMbps: number;
}

export interface Prefix {
  id: number;
  label: string;
  owner: number;
}

export interface Roa {
  prefix: number;
  asn: number;
}

export interface World {
  seed: string;
  cities: City[];
  ixes: Ix[];
  /** Sorted by asn. */
  ases: As[];
  /** Sorted by id; id equals index. */
  links: Link[];
  /** Sorted by id; id equals index. */
  prefixes: Prefix[];
  /** Sorted by prefix. */
  roas: Roa[];
  playerAsn: number;
}
