import {
  afOf,
  comparePrefix,
  formatIp,
  formatPrefix,
  hasHostBits,
  MAX_PATHS,
  prefixKey,
  prefixOf,
  type AsPathToken,
  type Attr,
  type BgpSession,
  type FExpr as IrExpr,
  type FFunction,
  type FilterProgram,
  type FSet,
  type FStmt as IrStmt,
  type FType,
  type FValue,
  type Interface,
  type IpAddr,
  type KernelChannels,
  type LargeCommunity,
  type Origin,
  type OspfInstance,
  type Policy,
  type Prefix,
  type PrefixRange,
  type Range,
  type RoaTable,
  type RouteLimits,
  type RpkiCache,
  type SourceName,
  type StaticRoute,
  type WritableAttr,
} from "@bgp-tycoon/net";
import { BirdError, fail, type Diagnostic, type IncludeSource, type Pos } from "./lexer.ts";
import { lookup, parseBird, parseBirdCond, ROA_STATES, type ChannelOpt, type Expr, type FStmt, type IpExpr, type NumExpr, type PathTok, type PolicyExpr, type PrefixItem, type ProtoItem, type ProtoType, type SetItem, type SetPart, type Stmt, type Value } from "./parser.ts";

export interface BirdContext {
  /** Physical interface names of the device. */
  ifaces: string[];
  /** Applied interface configuration (from networkd): default router id and `protocol direct` prefixes. */
  interfaces: Interface[];
  /**
   * Router id BIRD already runs with, for a config without `router id` when no interface has an IPv4 address any
   * more: the running daemon keeps its id, only a new configure needs one.
   */
  runningRouterId?: number | undefined;
  /** Protocols running disabled (`/run/bird/disabled`): they contribute no routes, adjacencies or ROAs. */
  disabled?: readonly string[];
}

export interface ProtocolInfo {
  name: string;
  proto: "Device" | "Direct" | "Kernel" | "Static" | "OSPF" | "BGP" | "RPKI";
  /** OSPF version; `null` for other protocols. */
  version: 2 | 3 | null;
  /** Running disabled. */
  disabled?: true;
  /** Static protocols: the routes they installed, so `birdc show route` names the right protocol. */
  nets?: Prefix[];
  /** BGP protocols: channels with `import keep filtered`. */
  keepFiltered?: (4 | 6)[];
  /** RPKI protocols: the cache and timers, for `birdc show protocols all`. */
  rpki?: { remote: IpAddr; port: number; retry: number; refresh: number; expire: number; tables: RpkiCache["tables"] };
}

/** The routing half of a `RunningConfig`, plus the protocol list for `birdc show protocols`. */
export interface BirdConfig {
  routerId: number;
  statics: StaticRoute[];
  ospf: OspfInstance[];
  bgp: { localAs: number; sessions: BgpSession[]; confederation?: number } | null;
  originate: Prefix[];
  originateOspf: boolean;
  /** ROA tables in declaration order, and the RPKI caches filling them. */
  roaTables: RoaTable[];
  rpki: RpkiCache[];
  /** Kernel protocols per family: only routes their export filter accepts enter the FIB. */
  kernel: KernelChannels;
  /** A `protocol device` runs. */
  device: boolean;
  protocols: ProtocolInfo[];
}

/** `included`: the files `include` read, in first-read order. */
export type BirdResult = { ok: true; config: BirdConfig; included: string[] } | { ok: false; error: Diagnostic };

const LABEL: Record<ProtoType, ProtocolInfo["proto"]> = { device: "Device", direct: "Direct", kernel: "Kernel", static: "Static", ospf: "OSPF", bgp: "BGP", rpki: "RPKI" };

type ProtoStmt = Stmt & { k: "protocol" };

/** A compiled function: argument types, return type (null: it returns no value), the code and the functions it calls. */
interface FnInfo {
  params: FType[];
  ret: FType | null;
  fn: FFunction;
  calls: Set<string>;
}

interface ChannelSettings {
  pos: Pos;
  import: PolicyExpr | null;
  export: PolicyExpr | null;
  nextHopSelf: boolean;
  keepFiltered: boolean;
  limits: RouteLimits;
  /** Kernel channels: `merge paths`. */
  merge: { on: boolean; limit: number | null } | null;
  /** BGP channels: `add paths`. */
  addPaths: "rx" | "tx" | "both" | null;
}

/** An expression with its static type. */
interface Typed {
  x: IrExpr;
  t: FType;
}

/** Route attributes by name: their program attribute, type, and whether a filter may set them. */
const ATTRS: Record<string, { a: Attr; t: FType; write: boolean }> = {
  net: { a: "net", t: "prefix", write: false },
  bgp_path: { a: "bgp_path", t: "path", write: true },
  bgp_local_pref: { a: "bgp_local_pref", t: "int", write: true },
  bgp_med: { a: "bgp_med", t: "int", write: true },
  bgp_origin: { a: "bgp_origin", t: "origin", write: true },
  bgp_next_hop: { a: "bgp_next_hop", t: "ip", write: true },
  bgp_community: { a: "bgp_community", t: "clist", write: true },
  bgp_large_community: { a: "bgp_large_community", t: "lclist", write: true },
  gw: { a: "gw", t: "ip", write: false },
  ifname: { a: "ifname", t: "string", write: false },
  source: { a: "source", t: "source", write: false },
};

/** BIRD's route source constants (Resolution 19: exact kinds). */
const RTS: Record<string, SourceName> = {
  RTS_STATIC: "static",
  RTS_STATIC_DEVICE: "static_device",
  RTS_DEVICE: "device",
  RTS_BGP: "bgp",
  RTS_OSPF: "ospf",
  RTS_OSPF_IA: "ospf_ia",
  RTS_OSPF_EXT1: "ospf_ext1",
  RTS_OSPF_EXT2: "ospf_ext2",
};
const ORIGINS: Record<string, Origin> = { ORIGIN_IGP: "igp", ORIGIN_EGP: "egp", ORIGIN_INCOMPLETE: "incomplete" };
const LOCAL_TYPE: Record<string, FType> = { int: "int", bool: "bool", ip: "ip", prefix: "prefix", pair: "pair", quad: "quad", string: "string", clist: "clist", lclist: "lclist", bgppath: "path" };
/** BIRD's `f_type_name`. */
const TYPE_NAME: Record<FType, string> = {
  void: "void",
  bool: "bool",
  int: "int",
  quad: "quad",
  ip: "ip",
  prefix: "prefix",
  pair: "pair",
  lc: "lc",
  string: "string",
  path: "bgppath",
  clist: "clist",
  lclist: "lclist",
  origin: "enum bgp_origin",
  source: "enum rts",
  roa: "enum roa",
};
const MODIFIERS = new Set(["add", "delete", "filter", "prepend"]);

const unsupported = (pos: Pos, what: string, hint?: string): never =>
  fail(pos, `${what}: not supported by the game${hint ? `; ${hint}` : ""}`, "unsupported");

const cnst = (v: FValue): Typed => ({ x: { k: "const", v }, t: v.t });

/** The value a declared variable starts with. */
function zeroOf(t: FType): FValue {
  switch (t) {
    case "bool":
      return { t, v: false };
    case "int":
    case "quad":
      return { t, v: 0 };
    case "ip":
      return { t, v: 0 };
    case "prefix":
      return { t, v: { addr: 0, len: 0 } };
    case "pair":
      return { t, v: [0, 0] };
    case "lc":
      return { t, v: [0, 0, 0] };
    case "string":
      return { t, v: "" };
    case "path":
      return { t, v: [] };
    case "clist":
      return { t, v: [] };
    case "lclist":
      return { t, v: [] };
    default:
      return { t: "void" };
  }
}

const exprText = (e: Expr): string => (e.k === "sym" ? e.name : e.k === "dot" ? `${exprText(e.e)}.${e.name}` : "value");

/** BIRD interface patterns: `*` and `?` are wildcards, every other character is literal. */
function globRegex(pattern: string): RegExp {
  const body = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${body}$`);
}

interface Local {
  slot: number;
  t: FType;
}

/** One filter or function body being compiled: its scopes, frame size and the functions it calls. */
class Body {
  readonly scopes: Map<string, Local>[] = [new Map()];
  frame = 0;
  readonly calls = new Set<string>();
  /** In a function: its name, declared return type, the type of the first value returned, whether returns carry values. */
  constructor(readonly fn: { name: string; ret: FType | null; seen: FType | null; values: boolean | null } | null) {}

  local(name: string): Local | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const l = this.scopes[i]!.get(name);
      if (l) return l;
    }
    return undefined;
  }

  declare(name: string, t: FType, pos: Pos): number {
    const top = this.scopes.at(-1)!;
    if (top.has(name)) fail(pos, `Symbol '${name}' already defined (as a variable)`);
    const slot = this.frame++;
    top.set(name, { slot, t });
    return slot;
  }

  /** Runs `f` in a new scope. */
  scoped<T>(f: () => T): T {
    this.scopes.push(new Map());
    try {
      return f();
    } finally {
      this.scopes.pop();
    }
  }
}

class Compiler {
  readonly defines = new Map<string, Value>();
  readonly filters = new Map<string, Policy>();
  readonly functions = new Map<string, FnInfo>();
  readonly templates = new Map<string, ProtoStmt>();
  readonly symbols = new Map<string, string>();
  /** All protocol names and types (pass 1), for `proto = "name"`. */
  readonly protoTypes = new Map<string, ProtoType>();
  readonly autoNames = new Map<ProtoStmt, string>();
  /** Routes of each static/direct protocol, so `proto = "name"` can tell protocols of one type apart. */
  readonly protoPrefixes = new Map<string, PrefixRange[]>();
  /** ROA tables declared so far, in order. */
  readonly roaTables = new Map<string, RoaTable>();

  constructor(
    stmts: Stmt[],
    readonly ctx: BirdContext,
  ) {
    const counters = new Map<string, number>();
    const taken = new Set(stmts.flatMap((s) => (s.k === "protocol" && s.name !== null ? [s.name] : [])));
    for (const s of stmts) {
      if (s.k !== "protocol" || s.template) continue;
      let name = s.name;
      if (name === null) {
        let n = counters.get(s.proto) ?? 0;
        do name = `${s.proto}${++n}`;
        while (taken.has(name));
        counters.set(s.proto, n);
        taken.add(name);
      }
      this.autoNames.set(s, name);
      this.protoPrefixes.set(name, this.ownPrefixes(s));
      if (!this.protoTypes.has(name)) this.protoTypes.set(name, s.proto);
    }
  }

  ownPrefixes(s: ProtoStmt): PrefixRange[] {
    const exact = (p: Prefix): PrefixRange => ({ prefix: p, ge: p.len, le: p.len });
    if (s.proto === "static") {
      return s.items.flatMap((i) => (i.k === "route" && !hasHostBits(i.net.addr, i.net.len) ? [exact({ addr: i.net.addr, len: i.net.len })] : []));
    }
    if (s.proto !== "direct") return [];
    const patterns = s.items.flatMap((i) => (i.k === "interfaces" ? i.patterns : []));
    const names = patterns.length > 0 ? this.matchIfaces(patterns) : ["lo", ...this.ctx.ifaces];
    const afs = s.items.flatMap((i) => (i.k === "channel" ? [i.af] : []));
    return this.ctx.interfaces
      .filter((i) => names.includes(i.name))
      .flatMap((i) => i.addrs.filter((a) => afs.includes(afOf(a.addr))).map((a) => exact(prefixOf(a.addr, a.len))));
  }

  declare(name: string, kind: string, pos: Pos): void {
    if (this.symbols.has(name)) fail(pos, `Symbol '${name}' already defined (as a ${this.symbols.get(name)})`);
    this.symbols.set(name, kind);
  }

  define(name: string, pos: Pos): Value {
    const v = this.defines.get(name);
    if (v) return v;
    const kind = this.symbols.get(name);
    return fail(pos, kind ? `'${name}' is a ${kind}, not a constant` : `Undefined symbol '${name}'`);
  }

  // ------------------------------------------------ values

  num(e: NumExpr): number {
    if (e.k === "num") return e.v;
    const v = this.define(e.name, e.pos);
    if (v.k !== "num") fail(e.pos, `Number expected, '${e.name}' is not a number`);
    return (v as Value & { k: "num" }).v;
  }

  asn(e: NumExpr): number {
    const v = this.num(e);
    if (v < 1 || v > 0xffffffff) fail(e.pos, `AS number out of range: ${v}`);
    return v;
  }

  ip(e: IpExpr): IpAddr {
    if (e.k === "ip") return e.v;
    const v = this.define(e.name, e.pos);
    if (v.k !== "ip") fail(e.pos, `IP address expected, '${e.name}' is not an address`);
    return (v as Value & { k: "ip" }).v;
  }

  checkPrefix(addr: IpAddr, len: number, pos: Pos): Prefix {
    if (hasHostBits(addr, len)) {
      fail(pos, `Invalid IPv${afOf(addr)} prefix ${formatIp(addr)}/${len}, maybe you wanted ${formatPrefix(prefixOf(addr, len))}`);
    }
    return { addr, len };
  }

  /** BIRD prefix pattern → net prefix ranges; lengths below the pattern length become exact entries. */
  ranges(items: PrefixItem[]): PrefixRange[] {
    const out: PrefixRange[] = [];
    const af = afOf(items[0]!.addr);
    for (const it of items) {
      if (afOf(it.addr) !== af) fail(it.pos, "Mixed IPv4/IPv6 prefixes in a prefix set");
      const prefix = this.checkPrefix(it.addr, it.len, it.pos);
      for (let l = it.low; l <= Math.min(it.high, it.len - 1); l++) out.push({ prefix: prefixOf(it.addr, l), ge: l, le: l });
      if (it.high >= it.len) out.push({ prefix, ge: Math.max(it.low, it.len), le: it.high });
    }
    return out;
  }

  /** BIRD AS path mask → net pattern. */
  path(pattern: PathTok[]): AsPathToken[] {
    return pattern.map((t) => (t.k === "asn" ? { kind: "asn", asn: this.asn(t.e) } : { kind: t.k }));
  }

  /** A number written as a literal or a `define`d constant. */
  constInt(e: Expr): number {
    if (e.k === "num") return e.v;
    if (e.k === "sym") return this.num({ k: "sym", name: e.name, pos: e.pos });
    return fail(e.pos, "Constant expression required");
  }

  isConst(e: Expr): boolean {
    return e.k === "num" || (e.k === "sym" && this.defines.get(e.name)?.k === "num");
  }

  /**
   * Community tuples as ranges per part: `(a, b)` when `!large`, `(a, b, c)` when `large`. `*` and `lo..hi` only when
   * `matching` (Resolution 11).
   */
  communityRanges(tuples: { parts: SetPart[]; pos: Pos }[], large: boolean, matching: boolean): Range[][] {
    const max = large ? 0xffffffff : 0xffff;
    return tuples.map(({ parts, pos }) => {
      if (parts.length !== (large ? 3 : 2)) fail(pos, large ? "Large community expected: (ASN, data1, data2)" : "Community expected: (ASN, value); use bgp_large_community for (a, b, c)");
      if (!matching && parts.some((p) => p.k !== "expr")) fail(pos, "Wildcard '*' is only allowed when matching");
      const ranges = parts.map((p): Range => {
        if (p.k === "any") return { lo: 0, hi: max };
        if (p.k === "range") return { lo: this.constInt(p.lo), hi: this.constInt(p.hi) };
        const n = this.constInt(p.e);
        return { lo: n, hi: n };
      });
      if (ranges.some((r) => r.hi > max || r.lo > r.hi)) {
        const text = parts.map((p, i) => (p.k === "any" ? "*" : p.k === "range" ? `${ranges[i]!.lo}..${ranges[i]!.hi}` : String(ranges[i]!.lo))).join(",");
        fail(pos, large ? `Large community value out of range: (${text})` : `Community value out of range: (${text}); a 32-bit AS number needs bgp_large_community`);
      }
      return ranges;
    });
  }

  communitySet(tuples: { parts: SetPart[]; pos: Pos }[], large: boolean): FSet {
    const ranges = this.communityRanges(tuples, large, true);
    return large ? { k: "lcs", items: ranges as [Range, Range, Range][] } : { k: "pairs", items: ranges as [Range, Range][] };
  }

  // ------------------------------------------------ expressions

  typeError(pos: Pos, n: number, inst: string, want: FType, got: FType): never {
    return fail(pos, `Argument ${n} of ${inst} must be of type ${TYPE_NAME[want]}, got type ${TYPE_NAME[got]}`);
  }

  expect(b: Body, e: Expr, want: FType, n: number, inst: string, stack: string[]): IrExpr {
    const v = this.expr(b, e, stack);
    if (v.t !== want) this.typeError(e.pos, n, inst, want, v.t);
    return v.x;
  }

  /** A name in an expression: local variable, constant, attribute, enum constant or boolean. */
  symbol(b: Body, name: string, pos: Pos): Typed {
    const l = b.local(name);
    if (l) return { x: { k: "var", slot: l.slot }, t: l.t };
    const d = this.defines.get(name);
    if (d) {
      if (d.k === "num") return cnst({ t: "int", v: d.v });
      if (d.k === "ip") return cnst({ t: "ip", v: d.v });
      if (d.k === "prefix") return cnst({ t: "prefix", v: this.checkPrefix(d.addr, d.len, pos) });
      return fail(pos, `'${name}' is a set, not a value; use it after '~'`);
    }
    const attr = lookup(ATTRS, name);
    if (attr) return { x: { k: "attr", a: attr.a }, t: attr.t };
    if (name === "proto") return unsupported(pos, "proto outside a comparison with a string");
    const src = lookup(RTS, name);
    if (src) return cnst({ t: "source", v: src });
    if (name.startsWith("RTS_")) return unsupported(pos, name);
    const origin = lookup(ORIGINS, name);
    if (origin) return cnst({ t: "origin", v: origin });
    const roa = lookup(ROA_STATES, name);
    if (roa) return cnst({ t: "roa", v: roa });
    if (name === "true" || name === "false") return cnst({ t: "bool", v: name === "true" });
    const kind = this.symbols.get(name);
    return fail(pos, kind ? `'${name}' is a ${kind}, not a constant` : `Undefined symbol '${name}'`);
  }

  expr(b: Body, e: Expr, stack: string[]): Typed {
    switch (e.k) {
      case "num":
        return cnst({ t: "int", v: e.v });
      case "ip":
        return cnst({ t: "ip", v: e.v });
      case "prefix":
        return cnst({ t: "prefix", v: this.checkPrefix(e.addr, e.len, e.pos) });
      case "str":
        return cnst({ t: "string", v: e.v });
      case "empty":
        return cnst(e.list === "path" ? { t: "path", v: [] } : { t: "clist", v: [] });
      case "sym":
        return this.symbol(b, e.name, e.pos);
      case "dot":
        return this.method(b, e, stack);
      case "tuple":
        return this.tuple(b, e.parts, e.pos, stack);
      case "set":
      case "mask":
        return fail(e.pos, "Sets and AS path masks are only allowed after '~', in case labels and in delete/filter");
      case "not":
        return { x: { k: "not", a: this.expect(b, e.a, "bool", 1, "NOT", stack) }, t: "bool" };
      case "bin":
        return this.binary(b, e, stack);
      case "call":
        return this.callExpr(b, e, stack);
    }
  }

  method(b: Body, e: Expr & { k: "dot" }, stack: string[]): Typed {
    const base = this.expr(b, e.e, stack);
    const m = e.name;
    if (m === "len" && (base.t === "prefix" || base.t === "path" || base.t === "clist" || base.t === "lclist")) return { x: { k: "method", m, e: base.x, line: e.pos.line }, t: "int" };
    if (m === "ip" && base.t === "prefix") return { x: { k: "method", m, e: base.x, line: e.pos.line }, t: "ip" };
    if ((m === "first" || m === "last") && base.t === "path") return { x: { k: "method", m, e: base.x, line: e.pos.line }, t: "int" };
    if (m === "len" || m === "ip" || m === "first" || m === "last") return fail(e.pos, `Method '${m}' is not defined for type ${TYPE_NAME[base.t]}`);
    return unsupported(e.pos, `${exprText(e.e)}.${m}`);
  }

  /** A pair or large community value; constant ones are folded. */
  tuple(b: Body, parts: SetPart[], pos: Pos, stack: string[]): Typed {
    if (parts.some((p) => p.k !== "expr")) return fail(pos, "Wildcard '*' is only allowed when matching");
    const inst = parts.length === 2 ? "PAIR_CONSTRUCT" : "LC_CONSTRUCT";
    const xs = parts.map((p, i) => this.expect(b, (p as SetPart & { k: "expr" }).e, "int", i + 1, inst, stack));
    if (xs.every((x) => x.k === "const")) {
      const [range] = this.communityRanges([{ parts, pos }], parts.length === 3, false);
      const nums = range!.map((r) => r.lo);
      return cnst(parts.length === 2 ? { t: "pair", v: [nums[0]!, nums[1]!] } : { t: "lc", v: [nums[0]!, nums[1]!, nums[2]!] });
    }
    return parts.length === 2 ? { x: { k: "pair", a: xs[0]!, b: xs[1]!, line: pos.line }, t: "pair" } : { x: { k: "lc", a: xs[0]!, b: xs[1]!, c: xs[2]!, line: pos.line }, t: "lc" };
  }

  binary(b: Body, e: Expr & { k: "bin" }, stack: string[]): Typed {
    if (e.op === "&&" || e.op === "||") {
      const inst = e.op === "&&" ? "AND" : "OR";
      return { x: { k: e.op === "&&" ? "and" : "or", a: this.expect(b, e.a, "bool", 1, inst, stack), b: this.expect(b, e.b, "bool", 2, inst, stack) }, t: "bool" };
    }
    if (e.op === "~" || e.op === "!~") {
      if (e.a.k === "sym" && e.a.name === "proto" && !b.local("proto")) return unsupported(e.a.pos, "proto outside a comparison with a string");
      return { x: this.match(b, e.a, e.b, e.op === "!~", e.pos, stack), t: "bool" };
    }
    if ((e.op === "=" || e.op === "!=") && e.a.k === "sym" && e.a.name === "proto" && !b.local("proto")) {
      if (e.b.k !== "str") return unsupported(e.a.pos, "proto outside a comparison with a string");
      return { x: this.protoCond(e.b.v, e.op === "!=", e.a.pos), t: "bool" };
    }
    const op = e.op;
    return { x: { k: "cmp", op, a: this.expr(b, e.a, stack).x, b: this.expr(b, e.b, stack).x, line: e.pos.line }, t: "bool" };
  }

  /** `left ~ right`, negated for `!~`. */
  match(b: Body, left: Expr, right: Expr, negate: boolean, pos: Pos, stack: string[]): IrExpr {
    const line = pos.line;
    // A community on the left of a list: a constant pattern (`(64600, *) ~ bgp_community`) or a computed member.
    if (left.k === "tuple") {
      const list = this.expr(b, right, stack);
      if (list.t === "clist" || list.t === "lclist") {
        if (left.parts.every((p) => p.k !== "expr" || this.isConst(p.e))) return { k: "in", e: list.x, set: this.communitySet([{ parts: left.parts, pos: left.pos }], list.t === "lclist"), negate, line };
        return { k: "contains", list: list.x, item: this.tuple(b, left.parts, left.pos, stack).x, negate, line };
      }
    }
    const l = this.expr(b, left, stack);
    const named = right.k === "sym" && !b.local(right.name) && this.defines.has(right.name) && !["num", "ip"].includes(this.defines.get(right.name)!.k);
    if (right.k === "set" || right.k === "mask" || right.k === "tuple" || right.k === "prefix" || named) return { k: "in", e: l.x, set: this.setFor(right, l.t, pos), negate, line };
    const r = this.expr(b, right, stack);
    if ((r.t === "clist" && l.t === "pair") || (r.t === "lclist" && l.t === "lc") || (r.t === "path" && l.t === "int")) return { k: "contains", list: r.x, item: l.x, negate, line };
    return fail(pos, `~ applied on unknown type pair (${TYPE_NAME[l.t]}, ${TYPE_NAME[r.t]})`);
  }

  /** The right side of `~` as a set of `elem` values. */
  setFor(right: Expr, elem: FType, pos: Pos): FSet {
    const large = elem === "lc" || elem === "lclist";
    const subnet = (p: Prefix): FSet => ({ k: "prefixes", ranges: [{ prefix: p, ge: p.len, le: afOf(p.addr) === 4 ? 32 : 128 }] });
    switch (right.k) {
      case "set":
        return this.setOf(right.items, elem, right.pos);
      case "mask":
        if (elem !== "path") return fail(right.pos, `AS path mask needs a bgppath, got type ${TYPE_NAME[elem]}`);
        return { k: "mask", pattern: this.path(right.toks) };
      case "prefix":
        if (elem !== "prefix" && elem !== "ip") return fail(right.pos, `Prefix needs a prefix on the left, got type ${TYPE_NAME[elem]}`);
        return subnet(this.checkPrefix(right.addr, right.len, right.pos));
      case "tuple":
        if (elem !== "pair" && elem !== "clist" && !large) return fail(right.pos, `Community pattern needs a clist or lclist, got type ${TYPE_NAME[elem]}`);
        return this.communitySet([{ parts: right.parts, pos: right.pos }], large);
      case "sym": {
        const v = this.defines.get(right.name)!;
        if (elem === "prefix" || elem === "ip") {
          if (v.k === "prefix") return subnet(this.checkPrefix(v.addr, v.len, right.pos));
          if (v.k === "prefixSet") return { k: "prefixes", ranges: this.ranges(v.items) };
          return fail(right.pos, `Prefix set expected, '${right.name}' is not a prefix set`);
        }
        if (elem === "path") {
          if (v.k === "path") return { k: "mask", pattern: this.path(v.pattern) };
          return fail(right.pos, `AS path mask expected, '${right.name}' is not a path mask`);
        }
        if (v.k !== "pairSet") return fail(right.pos, `Community expected, '${right.name}' is not a community`);
        return this.communitySet(v.tuples, large);
      }
      default:
        return fail(pos, "~ applied on unknown type pair");
    }
  }

  /** `[ … ]` as a set of `elem` values. */
  setOf(items: SetItem[], elem: FType, pos: Pos): FSet {
    switch (elem) {
      case "prefix":
        return { k: "prefixes", ranges: this.ranges(items.map((i): PrefixItem => (i.k === "prefix" ? i.item : fail(i.pos, "Prefix expected in a prefix set")))) };
      case "pair":
      case "clist":
      case "lc":
      case "lclist": {
        const large = elem === "lc" || elem === "lclist";
        return this.communitySet(
          items.map((i) => (i.k === "tuple" ? { parts: i.parts, pos: i.pos } : fail(i.pos, large ? "Large community expected: (ASN, data1, data2)" : "Community expected: (ASN, value)"))),
          large,
        );
      }
      case "int":
        return {
          k: "ints",
          items: items.map((i): Range => {
            if (i.k === "range") return { lo: this.constInt(i.lo), hi: this.constInt(i.hi) };
            if (i.k !== "value") return fail(i.pos, "Integer expected in an integer set");
            const n = this.constInt(i.e);
            return { lo: n, hi: n };
          }),
        };
      case "origin":
      case "source":
      case "roa":
        return { k: "enums", t: elem, values: items.map((i) => this.enumValue(i, elem)) };
      default:
        return unsupported(pos, `sets of ${TYPE_NAME[elem]} values`);
    }
  }

  enumValue(i: SetItem, t: "origin" | "source" | "roa"): string {
    if (i.k !== "value" || i.e.k !== "sym") return fail(i.pos, `Constant of type ${TYPE_NAME[t]} expected`);
    const name = i.e.name;
    const v = t === "source" ? lookup(RTS, name) : t === "origin" ? lookup(ORIGINS, name) : lookup(ROA_STATES, name);
    if (v) return v;
    if (t === "source" && name.startsWith("RTS_")) return unsupported(i.pos, name);
    return fail(i.pos, `Undefined symbol '${name}'`);
  }

  /** `proto = "NAME"` (negated for `!=`): the protocol's routes, told apart by type and, for several, by prefix. */
  protoCond(name: string, negate: boolean, pos: Pos): IrExpr {
    const line = pos.line;
    const type = this.protoTypes.get(name);
    if (type === "bgp") unsupported(pos, `proto = "${name}" for a BGP protocol`, "match on bgp_path or communities instead");
    const several = [...this.protoTypes.values()].filter((t) => t === type).length > 1;
    if (type === "ospf" && several) unsupported(pos, `proto = "${name}" with several OSPF protocols`);
    const maybeNot = (x: IrExpr): IrExpr => (negate ? { k: "not", a: x } : x);
    const source = (values: SourceName[]): IrExpr => ({ k: "in", e: { k: "attr", a: "source" }, set: { k: "enums", t: "source", values }, negate: false, line });
    if (type === "ospf") return maybeNot(source(["ospf", "ospf_ia", "ospf_ext1", "ospf_ext2"]));
    if (type === "static" || type === "direct") {
      const src = source([type === "static" ? "static" : "device"]);
      if (!several) return maybeNot(src);
      const set = this.protoPrefixes.get(name) ?? [];
      if (set.length === 0) return { k: "const", v: { t: "bool", v: negate } };
      return maybeNot({ k: "and", a: src, b: { k: "in", e: { k: "attr", a: "net" }, set: { k: "prefixes", ranges: set }, negate: false, line } });
    }
    // Device and kernel protocols originate no routes; unknown names never match (BIRD compares strings).
    return { k: "const", v: { t: "bool", v: negate } };
  }

  callExpr(b: Body, e: Expr & { k: "call" }, stack: string[]): Typed {
    if (e.name === "defined") {
      if (e.args.length !== 1) fail(e.pos, `Function call 'defined' got ${e.args.length} arguments, need 1 arguments`);
      return { x: { k: "defined", e: this.expr(b, e.args[0]!, stack).x }, t: "bool" };
    }
    if (e.name === "roa_check") return this.roaCheck(b, e, stack);
    if (MODIFIERS.has(e.name) && !this.functions.has(e.name)) return unsupported(e.pos, `${e.name}() outside an assignment to its first argument`);
    const { info, args } = this.callArgs(b, e.name, e.args, e.pos, stack);
    if (info.ret === null) return fail(e.pos, `Function ${e.name}() does not return a value`);
    return { x: { k: "call", fn: e.name, args }, t: info.ret };
  }

  callArgs(b: Body, name: string, args: Expr[], pos: Pos, stack: string[]): { info: FnInfo; args: IrExpr[] } {
    if (stack.includes(name)) unsupported(pos, "recursive functions");
    const info = this.functions.get(name);
    if (!info) return fail(pos, this.symbols.has(name) ? `'${name}' is a ${this.symbols.get(name)}, not a function` : `Undefined function '${name}'`);
    if (args.length !== info.params.length) fail(pos, `Function call '${name}' got ${args.length} arguments, need ${info.params.length} arguments`);
    const xs = args.map((a, i) => {
      const want = info.params[i]!;
      if (a.k === "empty" && (want === "clist" || want === "lclist" || want === "path")) return cnst(zeroOf(want)).x;
      const v = this.expr(b, a, stack);
      if (v.t !== want) fail(a.pos, `Argument ${i + 1} of function ${name} must be of type ${TYPE_NAME[want]}, got type ${TYPE_NAME[v.t]}`);
      return v.x;
    });
    b.calls.add(name);
    return { info, args: xs };
  }

  /** `roa_check(table)` or `roa_check(table, net, ORIGIN)`; ORIGIN `bgp_path.last` is the path's last AS. */
  roaCheck(b: Body, e: Expr & { k: "call" }, stack: string[]): Typed {
    const [t, net, origin, ...extra] = e.args;
    if (!t || t.k !== "sym" || extra.length > 0 || (net !== undefined && origin === undefined)) return fail(e.pos, "roa_check takes (table) or (table, net, origin)");
    if (net !== undefined && !(net.k === "sym" && net.name === "net")) unsupported(net.pos, "roa_check with a prefix other than net");
    // BIRD accepts any table here; roa_check on a routing table fails each time the filter runs.
    const bad = t.name === "master4" || t.name === "master6";
    const table = bad ? t.name : this.roaTable({ name: t.name, pos: t.pos }).name;
    let o: IrExpr | null = null;
    if (origin !== undefined) {
      const last = origin.k === "dot" && origin.e.k === "sym" && origin.e.name === "bgp_path" && (origin.name === "last" || origin.name === "last_nonaggregated");
      if (!last) o = this.expect(b, origin, "int", 3, "ROA_CHECK", stack);
    }
    return { x: { k: "roa", tables: [table], origin: o, needsPath: net === undefined, badTable: bad, line: e.pos.line }, t: "roa" };
  }

  /** A ROA table named in a filter or a channel. */
  roaTable(ref: { name: string; pos: Pos }): RoaTable {
    const t = this.roaTables.get(ref.name);
    if (t) return t;
    const kind = this.symbols.get(ref.name);
    return fail(ref.pos, kind ? `'${ref.name}' is a ${kind}, not a table` : `Undefined symbol '${ref.name}'`);
  }

  // ------------------------------------------------ statements

  stmts(b: Body, list: FStmt[], stack: string[]): IrStmt[] {
    return list.flatMap((s) => this.stmt(b, s, stack));
  }

  stmt(b: Body, s: FStmt, stack: string[]): IrStmt[] {
    switch (s.k) {
      case "if": {
        const cond = this.expect(b, s.cond, "bool", 1, "CONDITION", stack);
        const then = b.scoped(() => this.stmts(b, s.then, stack));
        const els = s.else;
        return [{ k: "if", cond, then, else: els ? b.scoped(() => this.stmts(b, els, stack)) : [] }];
      }
      case "case": {
        const e = this.expr(b, s.e, stack);
        const arms = s.arms.map((a) => ({ set: this.caseSet(a.labels, e.t, a.pos), body: b.scoped(() => this.stmts(b, a.body, stack)) }));
        const els = s.else;
        return [{ k: "case", e: e.x, arms, else: els ? b.scoped(() => this.stmts(b, els, stack)) : [] }];
      }
      case "term":
        return [{ k: s.v }];
      case "decl": {
        const t = lookup(LOCAL_TYPE, s.type) ?? unsupported(s.pos, `local variables of type ${s.type}`);
        const init = s.init ? this.assignable(b, s.init, t, "VAR_SET", stack) : cnst(zeroOf(t)).x;
        return [{ k: "let", slot: b.declare(s.name, t, s.pos), e: init }];
      }
      case "assign":
        return [this.assign(b, s, stack)];
      case "method":
        return [this.methodStmt(b, s, stack)];
      case "call":
        return [{ k: "call", fn: s.name, args: this.callArgs(b, s.name, s.args, s.pos, stack).args }];
      case "return":
        return [this.returnStmt(b, s, stack)];
      case "print":
        return [{ k: "print", args: s.args.map((a) => this.expr(b, a, stack).x), flush: s.newline }];
    }
  }

  /** Case labels as a set; labels must be constants of the expression's type. */
  caseSet(labels: SetItem[], t: FType, pos: Pos): FSet {
    for (const l of labels) {
      if (l.k !== "value") continue;
      const v = this.expr(new Body(null), l.e, []);
      if (v.x.k !== "const") fail(l.pos, "Constant expression required");
      if (v.t !== t) fail(l.pos, `Case label of type ${TYPE_NAME[v.t]} does not match the case expression of type ${TYPE_NAME[t]}`);
    }
    return this.setOf(labels, t, pos);
  }

  /** `e` as a value of type `t` (`-empty-` and `+empty+` for lists). */
  assignable(b: Body, e: Expr, t: FType, inst: string, stack: string[]): IrExpr {
    if (e.k === "empty" && (t === "clist" || t === "lclist" || t === "path")) return cnst(zeroOf(t)).x;
    const v = this.expr(b, e, stack);
    if (v.t !== t) this.typeError(e.pos, 1, inst, t, v.t);
    return v.x;
  }

  assign(b: Body, s: FStmt & { k: "assign" }, stack: string[]): IrStmt {
    const l = b.local(s.name);
    if (l) return this.modifyCall(b, s, { slot: l.slot }, l.t, stack) ?? { k: "let", slot: l.slot, e: this.assignable(b, s.e, l.t, "VAR_SET", stack) };
    const attr = lookup(ATTRS, s.name);
    if (!attr) {
      const kind = this.symbols.get(s.name);
      return fail(s.pos, kind ? `'${s.name}' is a ${kind}, not a variable` : `Undefined symbol '${s.name}'`);
    }
    if (!attr.write) return unsupported(s.pos, `setting ${s.name}`);
    if (attr.t === "path" || attr.t === "clist" || attr.t === "lclist") {
      const mod = this.modifyCall(b, s, { attr: attr.a as "bgp_path" | "bgp_community" | "bgp_large_community" }, attr.t, stack);
      if (mod) return mod;
    }
    return { k: "set", a: attr.a as WritableAttr, e: this.assignable(b, s.e, attr.t, "EA_SET", stack), line: s.pos.line };
  }

  /** BIRD's older `A = add(A, X)`, `delete(A, X)`, `filter(A, X)`, `prepend(A, N)`; null for any other value. */
  modifyCall(b: Body, s: FStmt & { k: "assign" }, target: (IrStmt & { k: "modify" })["target"], t: FType, stack: string[]): IrStmt | null {
    const e = s.e;
    if (e.k !== "call" || !MODIFIERS.has(e.name) || this.functions.has(e.name)) return null;
    const [first, arg, ...extra] = e.args;
    if (!first || first.k !== "sym" || first.name !== s.name || !arg || extra.length > 0) return unsupported(e.pos, `${e.name}() outside an assignment to its first argument`);
    return this.modifyOp(b, target, t, e.name, arg, e.pos, stack);
  }

  methodStmt(b: Body, s: FStmt & { k: "method" }, stack: string[]): IrStmt {
    const l = b.local(s.target);
    const attr = lookup(ATTRS, s.target);
    if (!l && !attr) {
      const kind = this.symbols.get(s.target);
      return fail(s.pos, kind ? `'${s.target}' is a ${kind}, not a variable` : `Undefined symbol '${s.target}'`);
    }
    const t = l ? l.t : attr!.t;
    const listAttr = attr && (attr.t === "path" || attr.t === "clist" || attr.t === "lclist") ? (attr.a as "bgp_path" | "bgp_community" | "bgp_large_community") : null;
    const target = l ? { slot: l.slot } : listAttr ? { attr: listAttr } : null;
    if (!target || !MODIFIERS.has(s.m) || s.args.length !== 1) return unsupported(s.mpos, `${s.target}.${s.m}`);
    return this.modifyOp(b, target, t, s.m, s.args[0]!, s.pos, stack);
  }

  /** Community tuples written as a pattern: `(a, b)`, `[ (…), … ]`, or a `define`d set; null for anything else. */
  patternTuples(arg: Expr): { parts: SetPart[]; pos: Pos }[] | null {
    if (arg.k === "tuple") return [{ parts: arg.parts, pos: arg.pos }];
    if (arg.k === "set") return arg.items.map((i) => (i.k === "tuple" ? { parts: i.parts, pos: i.pos } : fail(i.pos, "Community expected: (ASN, value)")));
    if (arg.k === "sym") {
      const v = this.defines.get(arg.name);
      if (v?.k === "pairSet") return v.tuples;
      if (v) fail(arg.pos, `Community expected, '${arg.name}' is not a community`);
    }
    return null;
  }

  modifyOp(b: Body, target: (IrStmt & { k: "modify" })["target"], t: FType, op: string, arg: Expr, pos: Pos, stack: string[]): IrStmt {
    const line = pos.line;
    if (op === "prepend") {
      if (t !== "path") return unsupported(pos, `prepend on a ${TYPE_NAME[t]}`);
      return { k: "modify", target, op, arg: this.expect(b, arg, "int", 1, "PATH_PREPEND", stack), set: null, line };
    }
    if (t !== "clist" && t !== "lclist") return unsupported(pos, `${op} on a ${TYPE_NAME[t]}`);
    const large = t === "lclist";
    if (op === "add") {
      // Constant members: a pair or large community, a `[ … ]` list of them, or a constant naming them.
      const constant = !(arg.k === "tuple" && arg.parts.some((p) => p.k === "expr" && !this.isConst(p.e)));
      const tuples = constant ? this.patternTuples(arg) : null;
      if (tuples) {
        const members = this.communityRanges(tuples, large, false).map((rs) => rs.map((r) => r.lo));
        return { k: "modify", target, op, arg: cnst(large ? { t: "lclist", v: members as LargeCommunity[] } : { t: "clist", v: members as [number, number][] }).x, set: null, line };
      }
      const v = this.expr(b, arg, stack);
      if (large ? v.t !== "lc" && v.t !== "lclist" : v.t !== "pair" && v.t !== "clist") this.typeError(arg.pos, 1, large ? "LC_ADD" : "CLIST_ADD", large ? "lc" : "pair", v.t);
      return { k: "modify", target, op, arg: v.x, set: null, line };
    }
    const kind = op as "delete" | "filter";
    const tuples = this.patternTuples(arg);
    if (tuples) return { k: "modify", target, op: kind, arg: null, set: this.communitySet(tuples, large), line };
    const v = this.expr(b, arg, stack);
    if (large ? v.t !== "lc" : v.t !== "pair") this.typeError(arg.pos, 1, large ? "LC_DEL" : "CLIST_DEL", large ? "lc" : "pair", v.t);
    return { k: "modify", target, op: kind, arg: v.x, set: null, line };
  }

  returnStmt(b: Body, s: FStmt & { k: "return" }, stack: string[]): IrStmt {
    const fn = b.fn;
    if (!fn) return unsupported(s.pos, "return outside a function that returns a value");
    const valued = s.e !== null;
    if (fn.values !== null && fn.values !== valued) fail(s.pos, `Function ${fn.name}() returns a value elsewhere; 'return;' needs one too`);
    fn.values = valued;
    if (s.e === null) return { k: "return", e: null };
    const want = fn.ret ?? fn.seen;
    if (want) return { k: "return", e: this.assignable(b, s.e, want, "RETURN", stack) };
    const v = this.expr(b, s.e, stack);
    fn.seen = v.t;
    return { k: "return", e: v.x };
  }

  // ------------------------------------------------ filters and functions

  functionDef(s: Stmt & { k: "function" }): FnInfo {
    const params = s.params.map((p) => lookup(LOCAL_TYPE, p.type) ?? unsupported(p.pos, `local variables of type ${p.type}`));
    const ret = s.ret === null ? null : (lookup(LOCAL_TYPE, s.ret.type) ?? unsupported(s.ret.pos, `functions returning ${s.ret.type}`));
    const fn = { name: s.name, ret, seen: null as FType | null, values: null as boolean | null };
    const b = new Body(fn);
    s.params.forEach((p, i) => b.declare(p.name, params[i]!, p.pos));
    const body = this.stmts(b, s.body, [s.name]);
    return { params, ret: ret ?? (fn.values ? fn.seen : null), fn: { params: params.length, frame: b.frame, body }, calls: b.calls };
  }

  /** A program for `body`, with every function it may call. */
  programOf(b: Body, body: IrStmt[]): FilterProgram {
    const functions: Record<string, FFunction> = {};
    const visit = (name: string): void => {
      if (Object.hasOwn(functions, name)) return;
      const f = this.functions.get(name)!;
      functions[name] = f.fn;
      for (const n of f.calls) visit(n);
    };
    for (const n of b.calls) visit(n);
    return { frame: b.frame, body, functions };
  }

  filterPolicy(body: FStmt[], name?: string): Policy {
    const b = new Body(null);
    const ir = this.stmts(b, body, []);
    if (ir.length === 1 && ir[0]!.k === "reject") return { kind: "none" };
    if (ir[0]?.k === "accept") return { kind: "all" };
    return { kind: "program", program: { ...this.programOf(b, ir), ...(name !== undefined && { name }) } };
  }

  policy(p: PolicyExpr): Policy {
    switch (p.k) {
      case "all":
      case "none":
        return { kind: p.k };
      case "where":
        return this.filterPolicy([{ k: "if", pos: p.pos, cond: p.cond, then: [{ k: "term", pos: p.pos, v: "accept" }], else: null }]);
      case "inline":
        return this.filterPolicy(p.body);
      case "filter": {
        const f = this.filters.get(p.name);
        if (!f) return fail(p.pos, this.symbols.has(p.name) ? `'${p.name}' is a ${this.symbols.get(p.name)}, not a filter` : `Undefined filter '${p.name}'`);
        return f;
      }
    }
  }

  // ------------------------------------------------ protocols

  matchIfaces(patterns: { v: string; pos: Pos }[]): string[] {
    const names = ["lo", ...this.ctx.ifaces];
    return names.filter((n) => patterns.some((p) => globRegex(p.v).test(n)));
  }

  template(from: { name: string; pos: Pos }, proto: ProtoType, seen: string[] = []): ProtoItem[] {
    const t = this.templates.get(from.name);
    if (!t) return fail(from.pos, this.symbols.has(from.name) ? `'${from.name}' is a ${this.symbols.get(from.name)}, not a template` : `Undefined template '${from.name}'`);
    if (t.proto !== proto) fail(from.pos, `Template '${from.name}' is a ${t.proto} template, not ${proto}`);
    if (seen.includes(from.name)) fail(from.pos, `Template '${from.name}' inherits from itself`);
    return [...(t.from ? this.template(t.from, proto, [...seen, from.name]) : []), ...t.items];
  }

  channels(items: ProtoItem[]): Map<4 | 6, ChannelSettings> {
    const out = new Map<4 | 6, ChannelSettings>();
    for (const it of items) {
      if (it.k !== "channel") continue;
      const ch: ChannelSettings = out.get(it.af) ?? { pos: it.pos, import: null, export: null, nextHopSelf: false, keepFiltered: false, limits: {}, merge: null, addPaths: null };
      for (const o of it.opts as ChannelOpt[]) {
        if (o.k === "nextHopSelf") ch.nextHopSelf = true;
        else if (o.k === "keepFiltered") ch.keepFiltered = o.on;
        else if (o.k === "merge") ch.merge = { on: o.on, limit: o.limit };
        else if (o.k === "addPaths") ch.addPaths = o.mode;
        else if (o.k === "limit") {
          if (o.max === null) delete ch.limits[o.dir];
          else ch.limits[o.dir] = { max: this.num(o.max), action: o.action };
        } else ch[o.k] = o.policy;
      }
      out.set(it.af, ch);
    }
    return out;
  }

  /** Non-BGP channels accept only `all`/`none`; filters are validated, then refused. */
  simplePolicy(p: PolicyExpr | null, fallback: "all" | "none", what: string): "all" | "none" {
    if (p === null) return fallback;
    if (p.k === "all" || p.k === "none") return p.k;
    this.policy(p);
    return unsupported(p.pos, what);
  }
}

/**
 * Compiles BIRD configuration text. The first error stops compilation (BIRD reports one error). `source` gives the
 * file's path and the files `include` reads; without it every include fails.
 */
export function compileBird(src: string, ctx: BirdContext, source?: IncludeSource): BirdResult {
  try {
    const { stmts, included } = parseBird(src, source);
    return { ok: true, config: compile(stmts, ctx).config, included };
  } catch (e) {
    if (e instanceof BirdError) return { ok: false, error: e.diag };
    throw e;
  }
}

/**
 * `birdc show route where COND`: the condition compiled against the configuration (its constants, functions and
 * tables) to a policy accepting the matching routes. Positions in errors refer to `cond`.
 */
export function compileBirdWhere(src: string, ctx: BirdContext, source: IncludeSource, cond: string): { ok: true; policy: Policy } | { ok: false; error: Diagnostic } {
  try {
    const { compiler } = compile(parseBird(src, source).stmts, ctx);
    return { ok: true, policy: compiler.policy({ k: "where", cond: parseBirdCond(cond), pos: { line: 1, col: 1 } }) };
  } catch (e) {
    if (e instanceof BirdError) return { ok: false, error: e.diag };
    throw e;
  }
}

function compile(stmts: Stmt[], ctx: BirdContext): { config: BirdConfig; compiler: Compiler } {
  const c = new Compiler(stmts, ctx);
  let routerId: number | null = null;
  const statics: StaticRoute[] = [];
  const ospf: OspfInstance[] = [];
  const sessions: BgpSession[] = [];
  /** Each BGP protocol's `local as`, in order. */
  const sessionAses: number[] = [];
  const originate = new Map<string, Prefix>();
  const protocols: ProtocolInfo[] = [];
  const rpki: RpkiCache[] = [];
  const kernel: KernelChannels = { 4: null, 6: null };
  const off = new Set(ctx.disabled ?? []);
  const kernelSeen = new Set<4 | 6>();
  let device = false;
  let confederation: number | null = null;
  const addOrigin = (p: Prefix): void => {
    originate.set(prefixKey(p), p);
  };

  for (const s of stmts) {
    switch (s.k) {
      case "routerId": {
        const id = c.ip(s.value);
        if (typeof id !== "number") fail(s.value.pos, "Router ID must be an IPv4 address");
        routerId = id as number;
        break;
      }
      case "define":
        c.declare(s.name, "constant", s.pos);
        c.defines.set(s.name, s.value);
        break;
      case "table":
        c.declare(s.name, "table", s.pos);
        c.roaTables.set(s.name, { name: s.name, af: s.af });
        break;
      case "filter":
        c.declare(s.name, "filter", s.pos);
        c.filters.set(s.name, c.filterPolicy(s.body, s.name));
        break;
      case "function":
        c.declare(s.name, "function", s.pos);
        c.functions.set(s.name, c.functionDef(s));
        break;
      case "protocol": {
        if (s.template) {
          c.declare(s.name!, "template", s.namePos);
          const items = [...(s.from ? c.template(s.from, s.proto) : []), ...s.items];
          for (const ch of c.channels(items).values()) {
            if (ch.import) c.policy(ch.import);
            if (ch.export) c.policy(ch.export);
          }
          c.templates.set(s.name!, s);
          break;
        }
        const name = c.autoNames.get(s)!;
        c.declare(name, "protocol", s.namePos);
        const disabled = off.has(name);
        protocols.push({ name, proto: LABEL[s.proto], version: s.proto === "ospf" ? s.version : null, ...(disabled && { disabled: true as const }) });
        const items = [...(s.from ? c.template(s.from, s.proto) : []), ...s.items];
        const channels = c.channels(items);
        switch (s.proto) {
          case "device":
            if (!disabled) device = true;
            break;
          case "kernel": {
            const list = [...channels];
            if (list.length === 0) fail(s.namePos, "Channel not specified");
            if (list.length > 1) fail(list[1]![1].pos, "Multiple channels not supported");
            const [af, ch] = list[0]!;
            // Learning kernel routes is not modelled: the import filter is checked and ignored.
            if (ch.import) c.policy(ch.import);
            if (kernelSeen.has(af)) unsupported(ch.pos, `several kernel protocols for ipv${af}`);
            kernelSeen.add(af);
            const exp: Policy = ch.export ? c.policy(ch.export) : { kind: "none" };
            // `merge paths` as a protocol option (BIRD 1 style) or a channel option; the channel's wins.
            const merge = ch.merge ?? items.reduce<{ on: boolean; limit: number | null } | null>((m, it) => (it.k === "merge" ? { on: it.on, limit: it.limit } : m), null);
            if (!disabled) kernel[af] = { export: exp, ...(merge?.on && { mergePaths: Math.min(merge.limit ?? MAX_PATHS, MAX_PATHS) }) };
            break;
          }
          case "direct": {
            const patterns = items.flatMap((i) => (i.k === "interfaces" ? i.patterns : []));
            const names = patterns.length > 0 ? c.matchIfaces(patterns) : ["lo", ...ctx.ifaces];
            for (const [af, ch] of channels) {
              if (c.simplePolicy(ch.import, "all", "import filters on direct protocols") === "none") continue;
              c.simplePolicy(ch.export, "none", "export filters on direct protocols");
              for (const i of ctx.interfaces) {
                if (!names.includes(i.name)) continue;
                for (const a of i.addrs) if (afOf(a.addr) === af && !disabled) addOrigin(prefixOf(a.addr, a.len));
              }
            }
            break;
          }
          case "static": {
            const imports = new Map<4 | 6, "all" | "none">();
            for (const [af, ch] of channels) {
              imports.set(af, c.simplePolicy(ch.import, "all", "import filters on static protocols"));
              c.simplePolicy(ch.export, "none", "export filters on static protocols");
            }
            for (const it of items) {
              if (it.k !== "route") continue;
              const net = c.checkPrefix(it.net.addr, it.net.len, it.net.pos);
              const af = afOf(net.addr);
              if (channels.size > 0 && !channels.has(af)) fail(it.net.pos, `Route ${formatPrefix(net)} does not match the ipv${[...channels.keys()][0]} channel of ${name}`);
              const vias = it.vias.map((v) => {
                const via = c.ip(v.via);
                if (afOf(via) !== af) fail(v.via.pos, `Next hop ${formatIp(via)} does not match the address family of ${formatPrefix(net)}`);
                return { via, weight: v.weight ?? 1 };
              });
              if (imports.get(af) === "none" || disabled) continue;
              statics.push({ net, via: vias[0]?.via ?? null, blackhole: it.kind === "blackhole", ...(vias.length > 1 && { multipath: vias }) });
              (protocols.at(-1)!.nets ??= []).push(net);
              addOrigin(net);
            }
            break;
          }
          case "ospf": {
            const af = s.version === 2 ? 4 : 6;
            let exp: Policy | null = null;
            for (const [chAf, ch] of channels) {
              if (chAf !== af) unsupported(ch.pos, `OSPFv${s.version} with an ipv${chAf} channel`);
              if (c.simplePolicy(ch.import, "all", "OSPF import filters") === "none") unsupported(ch.import!.pos, "OSPF import none");
              // Redistribution: static routes and direct-protocol prefixes the filter accepts become externals.
              if (ch.export) exp = c.policy(ch.export);
            }
            const areas: OspfInstance["areas"] = [];
            for (const it of items) {
              if (it.k !== "area") continue;
              let area = areas.find((a) => a.id === it.id);
              if (!area) areas.push((area = { id: it.id, ifaces: [] }));
              if (it.type) area.type = it.type;
              if (it.summary) area.summary = true;
              if (it.defaultCost !== null) area.defaultCost = it.defaultCost;
              if (it.translator) area.translator = true;
              if (it.vlinks.length > 0) {
                if (it.type) unsupported(it.vlinks[0]!.pos, "virtual links through a stub or NSSA area");
                area.vlinks = [...(area.vlinks ?? []), ...it.vlinks.map((v) => v.id)];
              }
              for (const iface of it.ifaces) {
                if (s.version === 3 && iface.auth?.type === "simple") fail(iface.auth.pos, "Plaintext authentication not supported in OSPFv3");
                const first = iface.passwords[0];
                const auth = iface.auth && iface.auth.type !== "none" ? { type: iface.auth.type, password: first?.v ?? "", id: first?.id ?? 1 } : null;
                for (const n of c.matchIfaces(iface.patterns)) {
                  if (areas.some((a) => a.ifaces.some((x) => x.name === n))) continue;
                  area.ifaces.push({ name: n, cost: iface.cost ?? 10, passive: iface.stub ?? n === "lo", ...(iface.priority !== null && { priority: iface.priority }), ...(iface.weight !== null && { weight: iface.weight }), ...(auth && { auth }) });
                }
              }
            }
            // BIRD's default: ECMP on, limit 16 (the game's FIB holds no more).
            const ecmp = items.reduce<{ on: boolean; limit: number | null }>((e, it) => (it.k === "ecmp" ? { on: it.on, limit: it.limit } : e), { on: true, limit: null });
            const limit = ecmp.on ? Math.max(1, Math.min(ecmp.limit ?? MAX_PATHS, MAX_PATHS)) : 1;
            if (!disabled) ospf.push({ version: s.version, areas, ecmp: limit, name, ...(exp && exp.kind !== "none" && { export: exp }) });
            break;
          }
          case "bgp": {
            const session = bgpSession(c, s, name, items, channels);
            sessionAses.push(session.localAs);
            if (session.confederation) {
              if (confederation !== null && confederation !== session.confederation.as) unsupported(session.confederation.pos, "different confederations on one router");
              confederation = session.confederation.as;
            }
            sessions.push(disabled ? { ...session.session, disabled: true } : session.session);
            const keep = [...channels].filter(([, ch]) => ch.keepFiltered).map(([af]) => af);
            if (keep.length > 0) protocols.at(-1)!.keepFiltered = keep;
            break;
          }
          case "rpki": {
            const cache = rpkiCache(c, s, name, items);
            if (!disabled) rpki.push(cache.cache);
            protocols.at(-1)!.rpki = cache.info;
            break;
          }
        }
        break;
      }
    }
  }

  if (routerId === null) {
    const v4 = ctx.interfaces.flatMap((i) => i.addrs.map((a) => a.addr)).filter((a): a is number => typeof a === "number" && a >>> 24 !== 127);
    if (v4.length > 0) routerId = Math.min(...v4);
    else if (ctx.runningRouterId !== undefined) routerId = ctx.runningRouterId;
    else routerId = fail({ line: 1, col: 1 }, "Cannot determine router ID, please configure it manually");
  }
  // BIRD has no router-wide AS: each protocol speaks as its own `local as`. The network core takes the AS most of
  // them use as the router's; a protocol with another one is a separate speaker of that AS (M7: AS migrations).
  const counts = new Map<number, number>();
  for (const a of sessionAses) counts.set(a, (counts.get(a) ?? 0) + 1);
  const routerAs = sessionAses.reduce<number | null>((best, a) => (best === null || counts.get(a)! > counts.get(best)! ? a : best), null);
  sessions.forEach((x, i) => {
    if (sessionAses[i] !== routerAs) x.localAs = { asn: sessionAses[i]!, private: true, alias: false, noPrependGlobal: true, separate: true };
  });
  return {
    config: {
      routerId,
      statics,
      ospf,
      bgp: routerAs === null ? null : { localAs: routerAs, sessions, ...(confederation !== null && { confederation }) },
      originate: [...originate.values()].sort(comparePrefix),
      // OSPF routes are in BIRD's table, so BGP export filters see them.
      originateOspf: ospf.length > 0,
      roaTables: [...c.roaTables.values()],
      rpki,
      kernel,
      device,
      protocols,
    },
    compiler: c,
  };
}

/** `protocol rpki`: one cache, its timers and the ROA tables of its channels (defaults: port 323, BIRD's timers). */
function rpkiCache(c: Compiler, s: ProtoStmt, name: string, items: ProtoItem[]): { cache: RpkiCache; info: NonNullable<ProtocolInfo["rpki"]> } {
  let remote: IpAddr | null = null;
  let local: IpAddr | null = null;
  let port = 323;
  const timers = { retry: 600, refresh: 3600, expire: 7200 };
  const tables = new Map<4 | 6, string>();
  for (const it of items) {
    if (it.k === "remote") {
      if (remote !== null) fail(it.pos, "Only one cache server per protocol allowed");
      remote = c.ip(it.addr);
      if (it.port !== null) port = it.port;
    } else if (it.k === "port") port = it.port;
    else if (it.k === "localAddress") local = c.ip(it.addr);
    else if (it.k === "timer") timers[it.which] = it.value;
    else if (it.k === "roaChannel") {
      let t: RoaTable | undefined;
      if (it.table) {
        if (it.table.name === "master4" || it.table.name === "master6") fail(it.table.pos, "Incompatible table type");
        t = c.roaTable(it.table);
        if (t.af !== it.af) fail(it.table.pos, "Incompatible table type");
      } else t = [...c.roaTables.values()].find((x) => x.af === it.af);
      if (!t) fail(it.pos, "Routing table not specified");
      tables.set(it.af, t!.name);
    }
  }
  if (remote === null) return fail(s.namePos, "IP address or hostname of cache server must be set");
  if (tables.size === 0) return fail(s.namePos, "Channel not specified");
  const list = [...tables].sort((a, b) => a[0] - b[0]).map(([af, table]) => ({ af, table }));
  return { cache: { name, remote, port, tables: list, expire: timers.expire, ...(local === null ? {} : { local }) }, info: { remote, port, ...timers, tables: list } };
}

function bgpSession(c: Compiler, s: ProtoStmt, name: string, items: ProtoItem[], channels: Map<4 | 6, ChannelSettings>): { localAs: number; confederation: { as: number; pos: Pos } | null; session: BgpSession } {
  let localAs: number | null = null;
  let source: IpAddr | null = null;
  let neighbor: (ProtoItem & { k: "neighbor" }) | null = null;
  let multihop: boolean | null = null;
  let rrClient = false;
  let rsClient = false;
  let passive = false;
  let allowLocalAs: number | "all" | null = null;
  let disableAfterError = false;
  let confederation: { as: number; pos: Pos } | null = null;
  let confedMember = false;
  let iface: string | null = null;
  let dynamicName: string | null = null;
  let defaultLocalPref: number | null = null;
  for (const it of items) {
    if (it.k === "local") {
      if (it.as) localAs = c.asn(it.as);
      if (it.addr) source = c.ip(it.addr);
    } else if (it.k === "neighbor") neighbor = it;
    else if (it.k === "source") source = c.ip(it.addr);
    else if (it.k === "multihop") multihop = it.on;
    else if (it.k === "rrClient") rrClient = it.on;
    else if (it.k === "rsClient") rsClient = it.on;
    else if (it.k === "passive") passive = it.on;
    else if (it.k === "allowLocalAs") allowLocalAs = it.n ?? "all";
    else if (it.k === "disableAfterError") disableAfterError = it.on;
    else if (it.k === "confederation") confederation = { as: c.asn(it.as), pos: it.pos };
    else if (it.k === "confedMember") confedMember = it.on;
    else if (it.k === "iface") iface = it.name;
    else if (it.k === "dynamicName") dynamicName = it.name;
    else if (it.k === "defaultLocalPref") defaultLocalPref = it.value;
  }
  if (neighbor?.iface) iface = neighbor.iface;
  const pos = s.namePos;
  if (localAs === null) return fail(pos, "Local AS number must be set");
  if (neighbor === null) return fail(pos, "Neighbor must be configured");
  const peer = c.ip(neighbor.addr);
  let peerAs: number;
  if (neighbor.kind === "as") peerAs = c.asn(neighbor.as!);
  else if (neighbor.kind === "internal") peerAs = localAs;
  else if (neighbor.kind === "external") return unsupported(neighbor.pos, "neighbor … external (any remote AS)");
  else return fail(neighbor.pos, "Remote AS number must be set");
  const ebgp = peerAs !== localAs;
  if (rrClient && ebgp) fail(pos, "Only internal neighbor can be RR client");
  if (rsClient && !ebgp) fail(pos, "Only external neighbor can be RS client");
  if (confedMember && confederation === null) fail(pos, "Confederation ID must be set for member sessions");
  // proto/bgp/bgp.c bgp_postconfig.
  const linkLocal = typeof peer === "bigint" && peer >> 118n === 0x3fan;
  if (linkLocal && iface === null) fail(pos, "Link-local neighbor address requires specified interface");
  if (linkLocal && multihop === true) fail(pos, "Multihop BGP cannot be used with link-local addresses");
  if (linkLocal && channels.has(4)) unsupported(channels.get(4)!.pos, "IPv4 channel on a link-local session");
  if (source !== null && afOf(source) !== afOf(peer)) fail(pos, `Source address ${formatIp(source)} does not match the neighbor address family`);
  const families: BgpSession["families"] = [];
  const list: [4 | 6, ChannelSettings | null][] = channels.size > 0 ? [...channels] : [[afOf(peer), null]];
  for (const [af, ch] of list.sort((a, b) => a[0] - b[0])) {
    families.push({
      af,
      // RFC 8212: eBGP without explicit filters imports and exports nothing.
      import: ch?.import ? c.policy(ch.import) : { kind: ebgp ? "none" : "all" },
      export: ch?.export ? c.policy(ch.export) : { kind: "none" },
      nextHopSelf: ch?.nextHopSelf ?? false,
      ...(ch && Object.keys(ch.limits).length > 0 && { limits: { ...ch.limits } }),
      ...(ch?.keepFiltered && { keepFiltered: true as const }),
      ...(ch?.addPaths && { addPaths: ch.addPaths }),
    });
  }
  return {
    localAs,
    confederation,
    session: {
      name,
      peer,
      peerAs,
      source,
      multihop: multihop ?? (!ebgp && !linkLocal),
      rrClient,
      ...(rsClient && { rsClient: true as const }),
      ...(passive && { passive: true as const }),
      ...(allowLocalAs !== null && { allowLocalAs }),
      ...(disableAfterError && { disableAfterError: true as const }),
      ...(confedMember && { confedMember: true as const }),
      ...(iface !== null && { iface }),
      ...(neighbor.range && { range: prefixOf(neighbor.range.addr, neighbor.range.len) }),
      ...(dynamicName !== null && { dynamicName }),
      ...(defaultLocalPref !== null && { defaultLocalPref }),
      families,
    },
  };
}
