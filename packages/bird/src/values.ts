import type { IpAddr, Prefix } from "@bgp-tycoon/core";
import { compareIp, comparePrefix, containsIp, containsPrefix, formatIp, formatPrefix, maxLen, prefixOf } from "@bgp-tycoon/core";
import type { PrefixMod } from "./ast.ts";
import { FilterError, type Lc, type LcPattern, type MaskPart, type Pair, type PairPattern, type PrefixPattern, type Range, type Ty, type Value } from "./types.ts";

/** `p` → `{len,len}`, `p+` → `{len,maxlen}`, `p-` → `{0,len}` (BIRD 2 user guide §5.2, prefix sets). */
export function prefixPattern(p: Prefix, mod: PrefixMod): PrefixPattern {
  switch (mod.k) {
    case "exact": return { p, lo: p.len, hi: p.len };
    case "plus": return { p, lo: p.len, hi: maxLen(p.af) };
    case "minus": return { p, lo: 0, hi: p.len };
    case "range": return { p, lo: mod.lo, hi: mod.hi };
  }
}

/** The first min(len1, len2) bits are identical and lo <= len1 <= hi. */
export function inPrefixSet(net: Prefix, set: readonly PrefixPattern[]): boolean {
  return set.some(({ p, lo, hi }) => {
    if (p.af !== net.af || net.len < lo || net.len > hi) return false;
    const m = Math.min(net.len, p.len);
    return prefixOf(net as IpAddr, m).v === prefixOf(p as IpAddr, m).v;
  });
}

export function inRanges(n: number, set: readonly Range[]): boolean {
  return set.some(([lo, hi]) => n >= lo && n <= hi);
}

export function inPairSet(p: Pair, set: readonly PairPattern[]): boolean {
  return set.some(({ a, b }) => inRanges(p[0], [a]) && inRanges(p[1], [b]));
}

export function inLcSet(l: Lc, set: readonly LcPattern[]): boolean {
  return set.some(({ a, b, c }) => inRanges(l[0], [a]) && inRanges(l[1], [b]) && inRanges(l[2], [c]));
}

/**
 * Masks always cover the whole path: `*` matches any (even empty) sequence, `?` one ASN, `+` one or
 * more of the previous item (BIRD 2 user guide §5.2, bgpmask).
 */
export function maskMatches(path: readonly number[], mask: readonly MaskPart[]): boolean {
  const n = path.length;
  const memo = new Map<number, boolean>();
  const go = (i: number, j: number): boolean => {
    if (i === mask.length) return j === n;
    const key = i * (n + 1) + j;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const m = mask[i]!;
    let r: boolean;
    if (m.k === "any") r = go(i + 1, j) || (j < n && go(i, j + 1));
    else if (j >= n) r = false;
    else if (m.k === "one") r = go(i + 1, j + 1);
    else r = inRanges(path[j]!, m.set) && (go(i + 1, j + 1) || (m.plus && go(i, j + 1)));
    memo.set(key, r);
    return r;
  };
  return go(0, 0);
}

function compareTuple(a: readonly number[], b: readonly number[]): number {
  for (let k = 0; k < a.length; k++) {
    const d = a[k]! - b[k]!;
    if (d !== 0) return d;
  }
  return 0;
}

/** Union that keeps the community list sorted and free of duplicates. */
export function listAdd<T extends readonly number[]>(list: readonly T[], add: readonly T[]): T[] {
  const out = [...list, ...add].sort(compareTuple);
  return out.filter((x, k) => k === 0 || compareTuple(out[k - 1]!, x) !== 0);
}

export function listRemove<T>(list: readonly T[], drop: (x: T) => boolean): T[] {
  return list.filter((x) => !drop(x));
}

/** Shell-like pattern: `*` any sequence, `?` one character. */
export function globMatch(s: string, pattern: string): boolean {
  const re = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${re}$`, "s").test(s);
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

const INCOMPATIBLE = "Can't compare values of incompatible types";

function sameType(a: Value, b: Value): boolean {
  if (a.t !== b.t) return false;
  return a.t !== "enum" || a.kind === (b as typeof a).kind;
}

export function valuesEqual(a: Value, b: Value): boolean {
  if (!sameType(a, b)) throw new FilterError(INCOMPATIBLE);
  return deepEqual(a, b);
}

/** Ordering for `< > <= >=`: integers, addresses, prefixes, strings, pairs and large communities. */
export function compareValues(a: Value, b: Value): number {
  if (!sameType(a, b)) throw new FilterError(INCOMPATIBLE);
  switch (a.t) {
    case "int": return a.v - (b as typeof a).v;
    case "ip": return compareIp(a.v, (b as typeof a).v);
    case "prefix": return comparePrefix(a.v, (b as typeof a).v);
    case "string": return a.v < (b as typeof a).v ? -1 : a.v > (b as typeof a).v ? 1 : 0;
    case "pair":
    case "lc": return compareTuple(a.v, (b as typeof a).v);
    default: throw new FilterError(INCOMPATIBLE);
  }
}

const ORDERED: readonly Ty[] = ["int", "ip", "prefix", "string", "pair", "lc"];
export function orderedType(t: Ty): boolean {
  return t === "any" || ORDERED.includes(t);
}

/** Operand types accepted by `~` / `!~` (BIRD 2 user guide §5.3). */
const MATCH_TYPES: readonly (readonly [Ty, Ty])[] = [
  ["prefix", "prefix set"], ["prefix", "prefix"], ["ip", "prefix"], ["int", "int set"], ["pair", "pair set"], ["lc", "lc set"],
  ["string", "string"], ["bgppath", "bgpmask"], ["int", "bgppath"], ["bgppath", "int set"], ["pair", "clist"], ["clist", "pair set"],
  ["lc", "lclist"], ["lclist", "lc set"],
];
export function matchTypesOk(a: Ty, b: Ty): boolean {
  if (a === "any" || b === "any") return true;
  if (b === "enum set") return a === "enum" || a.startsWith("enum:");
  return MATCH_TYPES.some(([x, y]) => x === a && y === b);
}

export function matchValues(a: Value, b: Value): boolean {
  switch (b.t) {
    case "prefix set": if (a.t === "prefix") return inPrefixSet(a.v, b.v); break;
    case "prefix":
      if (a.t === "prefix") return containsPrefix(b.v, a.v);
      if (a.t === "ip") return containsIp(b.v, a.v);
      break;
    case "int set":
      if (a.t === "int") return inRanges(a.v, b.v);
      if (a.t === "bgppath") return a.v.some((asn) => inRanges(asn, b.v));
      break;
    case "pair set":
      if (a.t === "pair") return inPairSet(a.v, b.v);
      if (a.t === "clist") return a.v.some((p) => inPairSet(p, b.v));
      break;
    case "lc set":
      if (a.t === "lc") return inLcSet(a.v, b.v);
      if (a.t === "lclist") return a.v.some((l) => inLcSet(l, b.v));
      break;
    case "enum set": if (a.t === "enum" && a.kind === b.kind) return b.v.includes(a.v); break;
    case "string": if (a.t === "string") return globMatch(a.v, b.v); break;
    case "bgpmask": if (a.t === "bgppath") return maskMatches(a.v, b.v); break;
    case "bgppath": if (a.t === "int") return b.v.includes(a.v); break;
    case "clist": if (a.t === "pair") return b.v.some((p) => compareTuple(p, a.v) === 0); break;
    case "lclist": if (a.t === "lc") return b.v.some((l) => compareTuple(l, a.v) === 0); break;
  }
  throw new FilterError("~ applied on unknown type pair");
}

const range = ([lo, hi]: Range) => (lo === hi ? `${lo}` : `${lo}..${hi}`);

/** Text for `print`, close to BIRD's own formatting. */
export function formatValue(v: Value): string {
  switch (v.t) {
    case "int": return `${v.v}`;
    case "bool": return v.v ? "TRUE" : "FALSE";
    case "ip": return formatIp(v.v);
    case "prefix": return formatPrefix(v.v);
    case "string": return v.v;
    case "pair": return `(${v.v[0]},${v.v[1]})`;
    case "lc": return `(${v.v[0]}, ${v.v[1]}, ${v.v[2]})`;
    case "enum": return v.v;
    case "bgppath": return `(path${v.v.map((a) => ` ${a}`).join("")})`;
    case "clist": return `(clist${v.v.map((p) => ` (${p[0]},${p[1]})`).join("")})`;
    case "lclist": return `(lclist${v.v.map((l) => ` (${l[0]}, ${l[1]}, ${l[2]})`).join("")})`;
    case "prefix set": return `[${v.v.map((p) => `${formatPrefix(p.p)}{${p.lo},${p.hi}}`).join(", ")}]`;
    case "int set": return `[${v.v.map(range).join(", ")}]`;
    case "pair set": return `[${v.v.map((p) => `(${range(p.a)},${range(p.b)})`).join(", ")}]`;
    case "lc set": return `[${v.v.map((p) => `(${range(p.a)}, ${range(p.b)}, ${range(p.c)})`).join(", ")}]`;
    case "enum set": return `[${v.v.join(", ")}]`;
    case "bgpmask":
      return `[=${v.v.map((m) => (m.k === "any" ? " *" : m.k === "one" ? " ?" : ` ${m.set.length === 1 ? range(m.set[0]!) : `[${m.set.map(range).join(", ")}]`}${m.plus ? "+" : ""}`)).join("")} =]`;
    case "void": return "(void)";
  }
}
