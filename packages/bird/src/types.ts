import type { IpAddr, Prefix } from "@bgp-tycoon/core";

/** BIRD enums are incompatible with each other, so each value carries its kind. */
export type EnumKind = "rts" | "net" | "origin" | "roa";

/** Every enum name the filter language knows, with its kind (BIRD 2 user guide §5.5, §5.3, §6.4). */
export const ENUMS: Record<string, EnumKind> = {
  RTS_STATIC: "rts", RTS_INHERIT: "rts", RTS_DEVICE: "rts", RTS_RIP: "rts", RTS_OSPF: "rts", RTS_OSPF_IA: "rts",
  RTS_OSPF_EXT1: "rts", RTS_OSPF_EXT2: "rts", RTS_BGP: "rts", RTS_PIPE: "rts", RTS_BABEL: "rts",
  NET_IP4: "net", NET_IP6: "net", NET_VPN4: "net", NET_VPN6: "net", NET_ROA4: "net", NET_ROA6: "net",
  NET_FLOW4: "net", NET_FLOW6: "net", NET_IP6_SADR: "net", NET_MPLS: "net",
  ORIGIN_IGP: "origin", ORIGIN_EGP: "origin", ORIGIN_INCOMPLETE: "origin",
  ROA_UNKNOWN: "roa", ROA_VALID: "roa", ROA_INVALID: "roa",
};

/** Inclusive range of unsigned integers. */
export type Range = readonly [number, number];
/** Prefix `p` matches nets whose first min(len) bits equal `p` and whose length is in `lo..hi` (BIRD 2 user guide §5.2). */
export interface PrefixPattern { p: Prefix; lo: number; hi: number }
export interface PairPattern { a: Range; b: Range }
export interface LcPattern { a: Range; b: Range; c: Range }
/** Path mask item after evaluation: an ASN, range or set becomes a list of ranges. */
export type MaskPart = { k: "any" } | { k: "one" } | { k: "asn"; set: Range[]; plus: boolean };

export type Pair = readonly [number, number];
export type Lc = readonly [number, number, number];

export type Value =
  | { t: "int"; v: number }
  | { t: "bool"; v: boolean }
  | { t: "ip"; v: IpAddr }
  | { t: "prefix"; v: Prefix }
  | { t: "string"; v: string }
  | { t: "pair"; v: Pair }
  | { t: "lc"; v: Lc }
  | { t: "enum"; kind: EnumKind; v: string }
  | { t: "bgppath"; v: readonly number[] }
  | { t: "clist"; v: readonly Pair[] }
  | { t: "lclist"; v: readonly Lc[] }
  | { t: "prefix set"; v: PrefixPattern[] }
  | { t: "int set"; v: Range[] }
  | { t: "pair set"; v: PairPattern[] }
  | { t: "lc set"; v: LcPattern[] }
  | { t: "enum set"; kind: EnumKind; v: string[] }
  | { t: "bgpmask"; v: MaskPart[] }
  | { t: "void" };

/**
 * Static type of an expression: a value type, `enum:<kind>` for enum values, `enum` for a declared
 * enum variable (any kind), `roatable` for a ROA table name, `any` when unknown until run time.
 */
export type Ty =
  | Exclude<Value["t"], "enum" | "enum set"> | `enum:${EnumKind}` | "enum" | "enum set" | "roatable" | "any";

export function typeOf(v: Value): Ty {
  return v.t === "enum" ? `enum:${v.kind}` : v.t;
}

/** A run-time filter error: the route is rejected and the message lands in `FilterResult.error`. */
export class FilterError extends Error {
  override name = "FilterError";
}
