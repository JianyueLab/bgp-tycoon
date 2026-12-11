/**
 * Filter programs: the small typed language a personality compiles its route filters to (BIRD filters), run by
 * `runPolicy`. The compiler checks types; values the interpreter still cannot use are filter runtime errors, which
 * reject the route and are logged, as in BIRD.
 */
import type { AsPathPattern, LargeCommunity, RoaState } from "./config.ts";
import { afOf, comparePrefix, formatIp, formatPrefix, prefixRangeMatches, type IpAddr, type Prefix, type PrefixRange } from "./ip.ts";
import type { BgpAttrs, NextHop, Origin, Route, RouteSource } from "./route.ts";
import { roaState, type RoaDb } from "./rpki.ts";

/** A route as seen by a policy. `attrs` is updated in place by actions and writes. */
export interface PolicyRoute {
  prefix: Prefix;
  source: RouteSource;
  attrs: BgpAttrs;
  /** OSPF routes: intra-area (`RTS_OSPF`) or inter-area (`RTS_OSPF_IA`); absent counts as intra-area. */
  ospf?: "intra" | "inter" | "ext2";
  /** Where the route points, for `gw` and `ifname`; absent: no gateway and no interface. */
  nexthop?: NextHop;
  /** Set by a program filter: the attributes it wrote. */
  written?: Set<WritableAttr>;
}

/** The policy view of a computed route, with `attrs` as the BGP attributes it starts with. */
export function policyRoute(r: Route, attrs: BgpAttrs): PolicyRoute {
  return { prefix: r.prefix, source: r.source, attrs, nexthop: r.nexthop, ...(r.ospf && { ospf: r.ospf.type }) };
}

/** BGP attributes of a route that has none: empty, origin incomplete, local-pref 100. */
export const emptyAttrs = (): BgpAttrs => ({ asPath: [], origin: "incomplete", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [] });

/** A copy a filter may change without touching the original. */
export const cloneAttrs = (a: BgpAttrs): BgpAttrs => ({
  ...a,
  asPath: [...a.asPath],
  ...(a.confed && { confed: [...a.confed] }),
  communities: a.communities.map(([x, y]) => [x, y]),
  largeCommunities: a.largeCommunities.map(([x, y, z]) => [x, y, z]),
  clusterList: [...a.clusterList],
});

/** Whole-path match: `asn` one AS, `one` any single AS, `any` any run (possibly empty). */
export function matchAsPath(pattern: AsPathPattern, path: readonly number[]): boolean {
  const go = (pi: number, ai: number): boolean => {
    if (pi === pattern.length) return ai === path.length;
    const t = pattern[pi]!;
    if (t.kind === "any") {
      for (let k = ai; k <= path.length; k++) if (go(pi + 1, k)) return true;
      return false;
    }
    if (ai === path.length) return false;
    return (t.kind === "one" || path[ai] === t.asn) && go(pi + 1, ai + 1);
  };
  return go(0, 0);
}

export type FType = "void" | "bool" | "int" | "quad" | "ip" | "prefix" | "pair" | "lc" | "string" | "path" | "clist" | "lclist" | "origin" | "source" | "roa";
/** BIRD's `RTS_*` route sources, lower-case without the prefix. */
export type SourceName = "static" | "static_device" | "device" | "bgp" | "ospf" | "ospf_ia" | "ospf_ext1" | "ospf_ext2";

export type FValue =
  | { t: "void" }
  | { t: "bool"; v: boolean }
  | { t: "int"; v: number }
  | { t: "quad"; v: number }
  | { t: "ip"; v: IpAddr }
  | { t: "prefix"; v: Prefix }
  | { t: "pair"; v: [number, number] }
  | { t: "lc"; v: LargeCommunity }
  | { t: "string"; v: string }
  | { t: "path"; v: number[] }
  | { t: "clist"; v: [number, number][] }
  | { t: "lclist"; v: LargeCommunity[] }
  | { t: "origin"; v: Origin }
  | { t: "source"; v: SourceName }
  | { t: "roa"; v: RoaState };

/** Route attributes a program reads. */
export type Attr = "net" | "bgp_path" | "bgp_local_pref" | "bgp_med" | "bgp_origin" | "bgp_next_hop" | "bgp_community" | "bgp_large_community" | "gw" | "ifname" | "source";
/** Route attributes a program writes. */
export type WritableAttr = "bgp_path" | "bgp_local_pref" | "bgp_med" | "bgp_origin" | "bgp_next_hop" | "bgp_community" | "bgp_large_community";

/** Inclusive range of integers. */
export interface Range {
  lo: number;
  hi: number;
}

/** The right side of `~`, a case label, or the argument of `delete`/`filter`. */
export type FSet =
  | { k: "prefixes"; ranges: PrefixRange[] }
  | { k: "mask"; pattern: AsPathPattern }
  /** Communities: each item a pattern per half; a `clist` matches when any member does. */
  | { k: "pairs"; items: [Range, Range][] }
  | { k: "lcs"; items: [Range, Range, Range][] }
  | { k: "ints"; items: Range[] }
  | { k: "enums"; t: "origin" | "source" | "roa"; values: string[] };

export type CmpOp = "=" | "!=" | "<" | ">" | "<=" | ">=";

export type FExpr =
  | { k: "const"; v: FValue }
  | { k: "var"; slot: number }
  | { k: "attr"; a: Attr }
  /** `.len` of a prefix, path or list; `.ip` of a prefix; `.first`/`.last` of a path (0 when empty). */
  | { k: "method"; m: "len" | "ip" | "first" | "last"; e: FExpr; line: number }
  | { k: "cmp"; op: CmpOp; a: FExpr; b: FExpr; line: number }
  | { k: "in"; e: FExpr; set: FSet; negate: boolean; line: number }
  /** `item ~ list`: a pair in a clist, a large community in an lclist, an AS in a path. */
  | { k: "contains"; list: FExpr; item: FExpr; negate: boolean; line: number }
  | { k: "and" | "or"; a: FExpr; b: FExpr }
  | { k: "not"; a: FExpr }
  | { k: "call"; fn: string; args: FExpr[] }
  | { k: "defined"; e: FExpr }
  | { k: "pair"; a: FExpr; b: FExpr; line: number }
  | { k: "lc"; a: FExpr; b: FExpr; c: FExpr; line: number }
  /**
   * RFC 6811 state of the route in ROA `tables`; `origin` null: the last AS of the path (0 when empty). `needsPath`:
   * BIRD's `roa_check(table)`, a runtime error on a route without an AS path; `badTable`: not a ROA table.
   */
  | { k: "roa"; tables: string[]; origin: FExpr | null; needsPath: boolean; badTable: boolean; line: number };

export type FStmt =
  | { k: "if"; cond: FExpr; then: FStmt[]; else: FStmt[] }
  | { k: "case"; e: FExpr; arms: { set: FSet; body: FStmt[] }[]; else: FStmt[] }
  | { k: "accept" }
  | { k: "reject" }
  | { k: "let"; slot: number; e: FExpr }
  | { k: "set"; a: WritableAttr; e: FExpr; line: number }
  /** `prepend` an AS; `add` a member or list; `delete`/`filter` members matching `set`, or equal to `arg`. */
  | { k: "modify"; target: { attr: "bgp_path" | "bgp_community" | "bgp_large_community" } | { slot: number }; op: "prepend" | "add" | "delete" | "filter"; arg: FExpr | null; set: FSet | null; line: number }
  | { k: "call"; fn: string; args: FExpr[] }
  | { k: "return"; e: FExpr | null }
  /** `flush`: `print` (ends the log entry); `printn` leaves it open. */
  | { k: "print"; args: FExpr[]; flush: boolean };

/** A function: its arguments occupy the first `params` of `frame` slots. */
export interface FFunction {
  params: number;
  frame: number;
  body: FStmt[];
}

/** A filter: its name (absent: an inline filter), `frame` local slots, its statements, and every function it may call. */
export interface FilterProgram {
  name?: string;
  frame: number;
  body: FStmt[];
  functions: Record<string, FFunction>;
}

/** What filters wrote to the log in one pass: `print` entries and runtime errors (`filters, line N: …`). */
export interface FilterLog {
  prints: string[];
  errors: string[];
}

export const FILTER_LOG_CAP = 100;
export const newFilterLog = (): FilterLog => ({ prints: [], errors: [] });

class FilterError extends Error {
  constructor(
    readonly line: number,
    message: string,
  ) {
    super(message);
  }
}

/** `accept`/`reject` inside a function: the whole filter ends. */
class Terminate {
  constructor(readonly accept: boolean) {}
}

const VOID: FValue = { t: "void" };
const ORIGIN_ORDER: Record<Origin, number> = { igp: 0, egp: 1, incomplete: 2 };
/** BIRD's RTS_* codes, for ordering. */
const SOURCE_ORDER: Record<SourceName, number> = { static: 1, device: 3, static_device: 4, ospf: 7, ospf_ia: 8, ospf_ext1: 9, ospf_ext2: 10, bgp: 11 };
const ROA_ORDER: Record<RoaState, number> = { unknown: 0, valid: 1, invalid: 2 };

interface Run {
  p: FilterProgram;
  r: PolicyRoute;
  roa: RoaDb | undefined;
  log: FilterLog | undefined;
  /** `print`/`printn` text not yet written. */
  buf: string;
  /** Attributes this run set: a non-BGP route has `bgp_local_pref` and `bgp_origin` once set. */
  written: Set<WritableAttr>;
}

export function sourceName(r: PolicyRoute): SourceName {
  switch (r.source) {
    case "direct":
      return "device";
    case "static":
      return "static";
    case "bgp":
      return "bgp";
    case "ospf":
      return r.ospf === "inter" ? "ospf_ia" : r.ospf === "ext2" ? "ospf_ext2" : "ospf";
  }
}

function readAttr(run: Run, a: Attr): FValue {
  const { r } = run;
  const at = r.attrs;
  const bgp = r.source === "bgp";
  switch (a) {
    case "net":
      return { t: "prefix", v: r.prefix };
    case "bgp_path":
      return { t: "path", v: at.asPath };
    case "bgp_community":
      return { t: "clist", v: at.communities };
    case "bgp_large_community":
      return { t: "lclist", v: at.largeCommunities };
    case "bgp_local_pref":
      return bgp || run.written.has(a) ? { t: "int", v: at.localPref } : VOID;
    case "bgp_med":
      return at.med === null ? VOID : { t: "int", v: at.med };
    case "bgp_origin":
      return bgp || run.written.has(a) ? { t: "origin", v: at.origin } : VOID;
    case "bgp_next_hop":
      return at.nextHop === null ? VOID : { t: "ip", v: at.nextHop };
    case "gw": {
      const nh = r.nexthop;
      if (nh?.kind === "iface" && nh.via !== null) return { t: "ip", v: nh.via };
      return { t: "ip", v: afOf(r.prefix.addr) === 4 ? 0 : 0n };
    }
    case "ifname":
      return { t: "string", v: r.nexthop?.kind === "iface" ? r.nexthop.iface : "" };
    case "source":
      return { t: "source", v: sourceName(r) };
  }
}

const cmpNum = (a: number | bigint, b: number | bigint): number => (a < b ? -1 : a > b ? 1 : 0);

/** BIRD keeps an IPv4 address as the IPv4-mapped IPv6 address `::ffff:a.b.c.d`. */
const mapped = (a: IpAddr): bigint => (typeof a === "number" ? 0xffff00000000n + BigInt(a) : a);

/** BIRD's `as_path_compare`: AS by AS; a path that has ended keeps its last AS (0 when empty) in the comparison. */
function comparePaths(a: readonly number[], b: readonly number[]): number {
  let x = 0;
  let y = 0;
  for (let i = 0; i < a.length || i < b.length; i++) {
    if (i < a.length) x = a[i]!;
    if (i < b.length) y = b[i]!;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * BIRD's `val_compare`: an order between two values, or null when they have none. Void (an undefined attribute) sorts
 * before every other value; a quad and an IPv4 address compare as numbers.
 */
function compare(a: FValue, b: FValue): number | null {
  if (a.t !== b.t) {
    if (a.t === "void") return -1;
    if (b.t === "void") return 1;
    if (a.t === "quad" && b.t === "ip" && typeof b.v === "number") return cmpNum(a.v, b.v);
    if (a.t === "ip" && typeof a.v === "number" && b.t === "quad") return cmpNum(a.v, b.v);
    return null;
  }
  switch (a.t) {
    case "void":
      return 0;
    case "int":
    case "quad":
      return b.t === a.t ? cmpNum(a.v, b.v) : null;
    case "bool":
      return b.t === "bool" ? cmpNum(Number(a.v), Number(b.v)) : null;
    case "ip":
      return b.t === "ip" ? cmpNum(mapped(a.v), mapped(b.v)) : null;
    case "prefix":
      return b.t === "prefix" ? comparePrefix(a.v, b.v) : null;
    case "pair":
      return b.t === "pair" ? cmpNum(a.v[0], b.v[0]) || cmpNum(a.v[1], b.v[1]) : null;
    case "lc":
      return b.t === "lc" ? cmpNum(a.v[0], b.v[0]) || cmpNum(a.v[1], b.v[1]) || cmpNum(a.v[2], b.v[2]) : null;
    case "string":
      return b.t === "string" ? (a.v < b.v ? -1 : a.v > b.v ? 1 : 0) : null;
    case "path":
      return b.t === "path" ? comparePaths(a.v, b.v) : null;
    case "origin":
      return b.t === "origin" ? cmpNum(ORIGIN_ORDER[a.v], ORIGIN_ORDER[b.v]) : null;
    case "source":
      return b.t === "source" ? cmpNum(SOURCE_ORDER[a.v], SOURCE_ORDER[b.v]) : null;
    case "roa":
      return b.t === "roa" ? cmpNum(ROA_ORDER[a.v], ROA_ORDER[b.v]) : null;
    default:
      return null;
  }
}

/** BIRD's `val_same`: values `compare` orders are the same when it says so; lists compare member by member. */
function same(a: FValue, b: FValue): boolean {
  const c = compare(a, b);
  if (c !== null) return c === 0;
  if ((a.t === "clist" && b.t === "clist") || (a.t === "lclist" && b.t === "lclist")) return JSON.stringify(a.v) === JSON.stringify(b.v);
  return false;
}

const inRange = (n: number, r: Range): boolean => n >= r.lo && n <= r.hi;

/** Whether `set` holds `v`; null when the set is not of `v`'s type. */
function inSet(v: FValue, set: FSet): boolean | null {
  switch (set.k) {
    case "prefixes":
      if (v.t === "ip") return set.ranges.some((x) => prefixRangeMatches(x, { addr: v.v, len: afOf(v.v) === 4 ? 32 : 128 }));
      return v.t === "prefix" ? set.ranges.some((x) => prefixRangeMatches(x, v.v)) : null;
    case "mask":
      return v.t === "path" ? matchAsPath(set.pattern, v.v) : null;
    case "pairs": {
      const one = (p: [number, number]): boolean => set.items.some(([a, b]) => inRange(p[0], a) && inRange(p[1], b));
      return v.t === "pair" ? one(v.v) : v.t === "clist" ? v.v.some(one) : null;
    }
    case "lcs": {
      const one = (x: LargeCommunity): boolean => set.items.some(([a, b, d]) => inRange(x[0], a) && inRange(x[1], b) && inRange(x[2], d));
      return v.t === "lc" ? one(v.v) : v.t === "lclist" ? v.v.some(one) : null;
    }
    case "ints":
      return v.t === "int" ? set.items.some((x) => inRange(v.v, x)) : null;
    case "enums":
      return (v.t === "origin" || v.t === "source" || v.t === "roa") && v.t === set.t ? set.values.includes(v.v) : null;
  }
}

const bool = (v: boolean): FValue => ({ t: "bool", v });

function intOf(v: FValue, line: number): number {
  if (v.t !== "int") throw new FilterError(line, `Integer expected, got ${v.t}`);
  return v.v;
}

function method(m: "len" | "ip" | "first" | "last", v: FValue, line: number): FValue {
  if (m === "len") {
    if (v.t === "prefix") return { t: "int", v: v.v.len };
    if (v.t === "path" || v.t === "clist" || v.t === "lclist") return { t: "int", v: v.v.length };
  } else if (m === "ip") {
    if (v.t === "prefix") return { t: "ip", v: v.v.addr };
  } else if (v.t === "path") return { t: "int", v: (m === "first" ? v.v[0] : v.v.at(-1)) ?? 0 };
  throw new FilterError(line, `Method ${m} not applicable to ${v.t}`);
}

function truth(run: Run, e: FExpr, frame: FValue[]): boolean {
  const v = evalExpr(run, e, frame);
  return v.t === "bool" && v.v;
}

function evalExpr(run: Run, e: FExpr, frame: FValue[]): FValue {
  switch (e.k) {
    case "const":
      return e.v;
    case "var":
      return frame[e.slot] ?? VOID;
    case "attr":
      return readAttr(run, e.a);
    case "method":
      return method(e.m, evalExpr(run, e.e, frame), e.line);
    case "cmp": {
      const a = evalExpr(run, e.a, frame);
      const b = evalExpr(run, e.b, frame);
      if (e.op === "=") return bool(same(a, b));
      if (e.op === "!=") return bool(!same(a, b));
      const c = compare(a, b);
      if (c === null) throw new FilterError(e.line, "Can't compare values of incompatible types");
      return bool(e.op === "<" ? c < 0 : e.op === ">" ? c > 0 : e.op === "<=" ? c <= 0 : c >= 0);
    }
    case "in": {
      const hit = inSet(evalExpr(run, e.e, frame), e.set);
      if (hit === null) throw new FilterError(e.line, "~ applied on unknown type pair");
      return bool(hit !== e.negate);
    }
    case "contains": {
      const list = evalExpr(run, e.list, frame);
      const item = evalExpr(run, e.item, frame);
      let hit: boolean | null = null;
      if (list.t === "clist" && item.t === "pair") hit = list.v.some(([a, b]) => a === item.v[0] && b === item.v[1]);
      else if (list.t === "lclist" && item.t === "lc") hit = list.v.some((x) => x[0] === item.v[0] && x[1] === item.v[1] && x[2] === item.v[2]);
      else if (list.t === "path" && item.t === "int") hit = list.v.includes(item.v);
      if (hit === null) throw new FilterError(e.line, "~ applied on unknown type pair");
      return bool(hit !== e.negate);
    }
    case "and":
      return bool(truth(run, e.a, frame) && truth(run, e.b, frame));
    case "or":
      return bool(truth(run, e.a, frame) || truth(run, e.b, frame));
    case "not":
      return bool(!truth(run, e.a, frame));
    case "call":
      return call(run, e.fn, e.args, frame) ?? VOID;
    case "defined": {
      const v = evalExpr(run, e.e, frame);
      return bool(!(v.t === "void" || ((v.t === "path" || v.t === "clist" || v.t === "lclist") && v.v.length === 0)));
    }
    case "pair": {
      const a = intOf(evalExpr(run, e.a, frame), e.line);
      const b = intOf(evalExpr(run, e.b, frame), e.line);
      if (a < 0 || a > 0xffff || b < 0 || b > 0xffff) throw new FilterError(e.line, "Can't operate with value out of bounds in pair constructor");
      return { t: "pair", v: [a, b] };
    }
    case "lc": {
      const v: LargeCommunity = [intOf(evalExpr(run, e.a, frame), e.line), intOf(evalExpr(run, e.b, frame), e.line), intOf(evalExpr(run, e.c, frame), e.line)];
      if (v.some((n) => n < 0 || n > 0xffffffff)) throw new FilterError(e.line, "Can't operate with value out of bounds in LC constructor");
      return { t: "lc", v };
    }
    case "roa": {
      if (e.badTable) throw new FilterError(e.line, "Table type must be either ROA4 or ROA6");
      if (e.needsPath && run.r.source !== "bgp") throw new FilterError(e.line, "Missing AS_PATH attribute");
      const origin = e.origin === null ? (run.r.attrs.asPath.at(-1) ?? 0) : intOf(evalExpr(run, e.origin, frame), e.line);
      return { t: "roa", v: roaState(run.roa, e.tables, run.r.prefix, origin) };
    }
  }
}

function setAttr(run: Run, a: WritableAttr, v: FValue, line: number): void {
  const at = run.r.attrs;
  run.written.add(a);
  const bad = (want: string): never => {
    throw new FilterError(line, `Argument 1 of EA_SET must be of type ${want}, got type ${v.t}`);
  };
  switch (a) {
    case "bgp_local_pref":
      at.localPref = intOf(v, line);
      return;
    case "bgp_med":
      at.med = intOf(v, line);
      return;
    case "bgp_origin":
      if (v.t !== "origin") return bad("enum bgp_origin");
      at.origin = v.v;
      return;
    case "bgp_next_hop":
      if (v.t !== "ip") return bad("ip");
      at.nextHop = v.v;
      return;
    case "bgp_path":
      if (v.t !== "path") return bad("bgppath");
      at.asPath = [...v.v];
      return;
    case "bgp_community":
      if (v.t !== "clist") return bad("clist");
      at.communities = v.v.map(([x, y]) => [x, y]);
      return;
    case "bgp_large_community":
      if (v.t !== "lclist") return bad("lclist");
      at.largeCommunities = v.v.map(([x, y, z]) => [x, y, z]);
      return;
  }
}

function modify(run: Run, s: FStmt & { k: "modify" }, frame: FValue[]): void {
  const cur = "attr" in s.target ? readAttr(run, s.target.attr) : (frame[s.target.slot] ?? VOID);
  const arg = s.arg === null ? VOID : evalExpr(run, s.arg, frame);
  let next: FValue = cur;
  if (s.op === "prepend") {
    if (cur.t === "path") next = { t: "path", v: [intOf(arg, s.line), ...cur.v] };
  } else if (s.op === "add") {
    if (cur.t === "clist") {
      const more = arg.t === "pair" ? [arg.v] : arg.t === "clist" ? arg.v : [];
      const out = cur.v.map(([x, y]): [number, number] => [x, y]);
      for (const p of more) if (!out.some(([x, y]) => x === p[0] && y === p[1])) out.push([p[0], p[1]]);
      next = { t: "clist", v: out };
    } else if (cur.t === "lclist") {
      const more = arg.t === "lc" ? [arg.v] : arg.t === "lclist" ? arg.v : [];
      const out = cur.v.map(([x, y, z]): LargeCommunity => [x, y, z]);
      for (const p of more) if (!out.some((x) => x[0] === p[0] && x[1] === p[1] && x[2] === p[2])) out.push([p[0], p[1], p[2]]);
      next = { t: "lclist", v: out };
    }
  } else {
    const keep = (hit: boolean): boolean => (s.op === "delete" ? !hit : hit);
    const hits = (x: FValue): boolean => (s.set ? inSet(x, s.set) === true : same(x, arg));
    if (cur.t === "clist") next = { t: "clist", v: cur.v.filter((p) => keep(hits({ t: "pair", v: p }))) };
    else if (cur.t === "lclist") next = { t: "lclist", v: cur.v.filter((p) => keep(hits({ t: "lc", v: p }))) };
  }
  if ("attr" in s.target) setAttr(run, s.target.attr, next, s.line);
  else frame[s.target.slot] = next;
}

type Done = "accept" | "reject" | { ret: FValue } | null;

function exec(run: Run, body: FStmt[], frame: FValue[]): Done {
  for (const s of body) {
    const d = step(run, s, frame);
    if (d !== null) return d;
  }
  return null;
}

function step(run: Run, s: FStmt, frame: FValue[]): Done {
  switch (s.k) {
    case "if":
      return exec(run, truth(run, s.cond, frame) ? s.then : s.else, frame);
    case "case": {
      const v = evalExpr(run, s.e, frame);
      const arm = s.arms.find((a) => inSet(v, a.set) === true);
      return exec(run, arm ? arm.body : s.else, frame);
    }
    case "accept":
    case "reject":
      return s.k;
    case "let":
      frame[s.slot] = evalExpr(run, s.e, frame);
      return null;
    case "set":
      setAttr(run, s.a, evalExpr(run, s.e, frame), s.line);
      return null;
    case "modify":
      modify(run, s, frame);
      return null;
    case "call":
      call(run, s.fn, s.args, frame);
      return null;
    case "return":
      return { ret: s.e === null ? VOID : evalExpr(run, s.e, frame) };
    case "print":
      run.buf += s.args.map((a) => formatValue(evalExpr(run, a, frame))).join("");
      if (s.flush) flush(run);
      return null;
  }
}

function call(run: Run, name: string, args: FExpr[], frame: FValue[]): FValue | null {
  const fn = run.p.functions[name];
  if (!fn) throw new FilterError(0, `Function ${name} is not defined`);
  const local = new Array<FValue>(fn.frame).fill(VOID);
  args.forEach((a, i) => {
    local[i] = evalExpr(run, a, frame);
  });
  const d = exec(run, fn.body, local);
  if (d === "accept" || d === "reject") throw new Terminate(d === "accept");
  return d === null ? null : d.ret;
}

function flush(run: Run): void {
  if (run.buf === "") return;
  if (run.log && run.log.prints.length < FILTER_LOG_CAP) run.log.prints.push(run.buf);
  run.buf = "";
}

/** Runs a program; returns whether it accepted the route. Falling off the end rejects, logged as in BIRD. */
export function runProgram(p: FilterProgram, r: PolicyRoute, roa?: RoaDb, log?: FilterLog): boolean {
  const run: Run = { p, r, roa, log, buf: "", written: (r.written = new Set()) };
  try {
    const d = exec(run, p.body, new Array<FValue>(p.frame).fill(VOID));
    if (d === "accept" || d === "reject") return d === "accept";
    if (log && log.errors.length < FILTER_LOG_CAP) log.errors.push(`Filter ${p.name ?? "(unnamed)"} did not return accept nor reject. Make up your mind`);
    return false;
  } catch (e) {
    if (e instanceof Terminate) return e.accept;
    if (!(e instanceof FilterError)) throw e;
    if (log && log.errors.length < FILTER_LOG_CAP) log.errors.push(`filters, line ${e.line}: ${e.message}`);
    return false;
  } finally {
    flush(run);
  }
}

/** BIRD's `val_format`, except that enum values print as their constant names. */
export function formatValue(v: FValue): string {
  switch (v.t) {
    case "void":
      return "(void)";
    case "bool":
      return v.v ? "TRUE" : "FALSE";
    case "int":
      return String(v.v);
    case "quad":
    case "ip":
      return formatIp(v.v);
    case "prefix":
      return formatPrefix(v.v);
    case "pair":
      return `(${v.v[0]},${v.v[1]})`;
    case "lc":
      return `(${v.v[0]}, ${v.v[1]}, ${v.v[2]})`;
    case "string":
      return v.v;
    case "path":
      return `(path ${v.v.join(" ")})`;
    case "clist":
      return `(clist ${v.v.map(([a, b]) => `(${a},${b})`).join(" ")})`;
    case "lclist":
      return `(lclist ${v.v.map(([a, b, c]) => `(${a}, ${b}, ${c})`).join(" ")})`;
    case "origin":
      return `ORIGIN_${v.v.toUpperCase()}`;
    case "source":
      return `RTS_${v.v.toUpperCase()}`;
    case "roa":
      return `ROA_${v.v.toUpperCase()}`;
  }
}

/** ROA tables a program validates against. */
export function programRoaTables(p: FilterProgram): string[] {
  const out = new Set<string>();
  const ex = (e: FExpr): void => {
    switch (e.k) {
      case "roa":
        for (const t of e.tables) out.add(t);
        if (e.origin) ex(e.origin);
        return;
      case "method":
      case "in":
        ex(e.e);
        return;
      case "defined":
        ex(e.e);
        return;
      case "cmp":
      case "and":
      case "or":
      case "pair":
        ex(e.a);
        ex(e.b);
        return;
      case "lc":
        ex(e.a);
        ex(e.b);
        ex(e.c);
        return;
      case "contains":
        ex(e.list);
        ex(e.item);
        return;
      case "not":
        ex(e.a);
        return;
      case "call":
        e.args.forEach(ex);
        return;
      default:
        return;
    }
  };
  const st = (list: FStmt[]): void => {
    for (const s of list) {
      if (s.k === "if") {
        ex(s.cond);
        st(s.then);
        st(s.else);
      } else if (s.k === "case") {
        ex(s.e);
        for (const a of s.arms) st(a.body);
        st(s.else);
      } else if (s.k === "let" || s.k === "set") ex(s.e);
      else if (s.k === "modify" && s.arg) ex(s.arg);
      else if (s.k === "call" || s.k === "print") s.args.forEach(ex);
      else if (s.k === "return" && s.e) ex(s.e);
    }
  };
  st(p.body);
  for (const f of Object.values(p.functions)) st(f.body);
  return [...out];
}
