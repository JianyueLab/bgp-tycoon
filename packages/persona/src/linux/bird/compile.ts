import {
  afOf,
  comparePrefix,
  formatIp,
  formatPrefix,
  hasHostBits,
  prefixKey,
  prefixOf,
  type Action,
  type AsPathToken,
  type BgpSession,
  type Interface,
  type IpAddr,
  type LargeCommunity,
  type LargeCommunityPattern,
  type Match,
  type OspfInstance,
  type Policy,
  type Prefix,
  type PrefixRange,
  type RoaTable,
  type RouteLimits,
  type RpkiCache,
  type Rule,
  type StaticRoute,
} from "@bgp-tycoon/net";
import { BirdError, fail, type Diagnostic, type IncludeSource, type Pos } from "./lexer.ts";
import { lookup, parseBird, parseBirdCond, ROA_STATES, type ChannelOpt, type Cond, type FStmt, type IpExpr, type NumExpr, type PairSet, type PathTok, type PolicyExpr, type PrefixItem, type ProtoItem, type ProtoType, type Stmt, type Value } from "./parser.ts";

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
}

export interface ProtocolInfo {
  name: string;
  proto: "Device" | "Direct" | "Kernel" | "Static" | "OSPF" | "BGP" | "RPKI";
  /** OSPF version; `null` for other protocols. */
  version: 2 | 3 | null;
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
  bgp: { localAs: number; sessions: BgpSession[] } | null;
  originate: Prefix[];
  originateOspf: boolean;
  /** ROA tables in declaration order, and the RPKI caches filling them. */
  roaTables: RoaTable[];
  rpki: RpkiCache[];
  protocols: ProtocolInfo[];
}

/** `included`: the files `include` read, in first-read order. */
export type BirdResult = { ok: true; config: BirdConfig; included: string[] } | { ok: false; error: Diagnostic };

type Source = "bgp" | "static" | "direct" | "ospf";
type Clause = Match[];
type Dnf = Clause[];
/** Route attributes a filter can both test and change. */
type AttrKind = "path" | "comm";
/** See `Compiler.rules`. */
interface Track {
  stale: Set<AttrKind>;
  changed: Set<AttrKind>;
}

const SOURCES: Source[] = ["bgp", "static", "direct", "ospf"];
const RTS: Record<string, Source> = {
  RTS_STATIC: "static",
  RTS_STATIC_DEVICE: "static",
  RTS_DEVICE: "direct",
  RTS_BGP: "bgp",
  RTS_OSPF: "ospf",
  RTS_OSPF_IA: "ospf",
  RTS_OSPF_EXT1: "ospf",
  RTS_OSPF_EXT2: "ospf",
};
const MAX_CLAUSES = 64;
const LABEL: Record<ProtoType, ProtocolInfo["proto"]> = { device: "Device", direct: "Direct", kernel: "Kernel", static: "Static", ospf: "OSPF", bgp: "BGP", rpki: "RPKI" };

type ProtoStmt = Stmt & { k: "protocol" };

interface FunctionDef {
  /** Predicate functions return a condition; procedures are inlined as statements. */
  pred: Cond | null;
  body: FStmt[];
}

interface ChannelSettings {
  pos: Pos;
  import: PolicyExpr | null;
  export: PolicyExpr | null;
  nextHopSelf: boolean;
  keepFiltered: boolean;
  limits: RouteLimits;
}

const unsupported = (pos: Pos, what: string, hint?: string): never =>
  fail(pos, `${what}: not supported by the game${hint ? `; ${hint}` : ""}`, "unsupported");

/** BIRD interface patterns: `*` and `?` are wildcards, every other character is literal. */
function globRegex(pattern: string): RegExp {
  const body = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${body}$`);
}

function terminates(stmts: FStmt[], fns: Map<string, FunctionDef>): boolean {
  return stmts.some((s) => {
    if (s.k === "term") return true;
    if (s.k === "if") return s.else !== null && terminates(s.then, fns) && terminates(s.else, fns);
    if (s.k === "call") return terminates(fns.get(s.name)?.body ?? [], fns);
    return false;
  });
}

function clauseKinds(clause: Clause): Set<AttrKind> {
  const out = new Set<AttrKind>();
  for (const m of clause) {
    if (m.kind === "asPath") out.add("path");
    else if (m.kind === "community" || m.kind === "largeCommunity") out.add("comm");
  }
  return out;
}

function actionKinds(stmts: FStmt[], fns: Map<string, FunctionDef>, out = new Set<"path" | "comm" | "other">()): Set<"path" | "comm" | "other"> {
  for (const s of stmts) {
    if (s.k === "prepend") out.add("path");
    else if (s.k === "comm") out.add("comm");
    else if (s.k === "set") out.add("other");
    else if (s.k === "if") {
      actionKinds(s.then, fns, out);
      actionKinds(s.else ?? [], fns, out);
    } else if (s.k === "call") actionKinds(fns.get(s.name)?.body ?? [], fns, out);
  }
  return out;
}

function condKinds(c: Cond, fns: Map<string, FunctionDef>, out = new Set<string>()): Set<string> {
  if (c.k === "and" || c.k === "or") {
    condKinds(c.a, fns, out);
    condKinds(c.b, fns, out);
  } else if (c.k === "not") condKinds(c.a, fns, out);
  else if (c.k === "call") {
    const p = fns.get(c.name)?.pred;
    if (p) condKinds(p, fns, out);
  } else out.add(c.k);
  return out;
}

function hasValueReturn(stmts: FStmt[]): boolean {
  return stmts.some((s) => (s.k === "return" && s.value !== null) || (s.k === "if" && (hasValueReturn(s.then) || hasValueReturn(s.else ?? []))));
}

class Compiler {
  readonly defines = new Map<string, Value>();
  readonly filters = new Map<string, Policy>();
  readonly functions = new Map<string, FunctionDef>();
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
    readonly stmts: Stmt[],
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

  /** The entries of a community set: `(a, b)` when `!large`, `(a, b, c)` when `large`; `*` only where `wildcard`. */
  communityEntries(set: PairSet, large: boolean, wildcard: boolean): (number | null)[][] {
    if (set.k === "sym") {
      const v = this.define(set.name, set.pos);
      if (v.k !== "pairSet") fail(set.pos, `Community expected, '${set.name}' is not a community`);
      return this.communityEntries({ k: "pairs", pairs: (v as Value & { k: "pairSet" }).pairs, pos: set.pos }, large, wildcard);
    }
    return set.pairs.map((p) => {
      if (p.nums.length !== (large ? 3 : 2)) fail(p.pos, large ? "Large community expected: (ASN, data1, data2)" : "Community expected: (ASN, value); use bgp_large_community for (a, b, c)");
      if (!wildcard && p.nums.includes(null)) fail(p.pos, "Wildcard '*' is only allowed when matching");
      if (!large && p.nums.includes(null)) unsupported(p.pos, "community wildcards", "use a large community set, or list the values");
      const nums = p.nums.map((e) => (e === null ? null : this.num(e)));
      const max = large ? 0xffffffff : 0xffff;
      if (nums.some((n) => n !== null && n > max)) fail(p.pos, large ? `Large community value out of range: (${nums.join(",")})` : `Community value out of range: (${nums.join(",")}); a 32-bit AS number needs bgp_large_community`);
      return nums;
    });
  }

  pairs(set: PairSet): [number, number][] {
    return this.communityEntries(set, false, false) as [number, number][];
  }

  path(pattern: PathTok[] | { name: string; pos: Pos }): AsPathToken[] {
    if (!Array.isArray(pattern)) {
      const v = this.define(pattern.name, pattern.pos);
      if (v.k !== "path") fail(pattern.pos, `AS path mask expected, '${pattern.name}' is not a path mask`);
      return this.path((v as Value & { k: "path" }).pattern);
    }
    return pattern.map((t) => (t.k === "asn" ? { kind: "asn", asn: this.asn(t.e) } : { kind: t.k }));
  }

  // ------------------------------------------------ conditions → DNF

  and(a: Dnf, b: Dnf, pos: Pos): Dnf {
    const out: Dnf = [];
    for (const x of a) {
      for (const y of b) {
        const c = [...x, ...y];
        const sources = new Set(c.flatMap((m) => (m.kind === "source" ? [m.source] : [])));
        if (sources.size > 1) continue;
        out.push(c.filter((m, i) => m.kind !== "source" || c.findIndex((n) => n.kind === "source") === i));
      }
    }
    if (out.length > MAX_CLAUSES) unsupported(pos, "conditions this complex");
    return out;
  }

  sources(list: Source[], negate: boolean): Dnf {
    return (negate ? SOURCES.filter((s) => !list.includes(s)) : list).map((source) => [{ kind: "source", source }]);
  }

  /** Disjunctive normal form of `c` (negated when `neg`); `pos` locates "too complex" errors. */
  dnf(c: Cond, neg: boolean, stack: string[], pos: Pos): Dnf {
    switch (c.k) {
      case "and":
      case "or": {
        const a = this.dnf(c.a, neg, stack, pos);
        const b = this.dnf(c.b, neg, stack, pos);
        return (c.k === "and") !== neg ? this.and(a, b, pos) : [...a, ...b];
      }
      case "not":
        return this.dnf(c.a, !neg, stack, pos);
      case "const":
        return c.v !== neg ? [[]] : [];
      case "net": {
        let set: PrefixRange[];
        if (c.set.k === "items") set = this.ranges(c.set.items);
        else {
          const v = this.define(c.set.name, c.set.pos);
          if (v.k === "prefix") {
            const p = this.checkPrefix(v.addr, v.len, c.set.pos);
            set = [{ prefix: p, ge: p.len, le: afOf(p.addr) === 4 ? 32 : 128 }];
          } else if (v.k === "prefixSet") set = this.ranges(v.items);
          else return fail(c.set.pos, `Prefix set expected, '${c.set.name}' is not a prefix set`);
        }
        return [[{ kind: "prefix", set, negate: c.negate !== neg }]];
      }
      case "path":
        return [[{ kind: "asPath", pattern: this.path(c.pattern), negate: c.negate !== neg }]];
      case "comm":
        return c.large
          ? [[{ kind: "largeCommunity", values: this.communityEntries(c.set, true, true) as LargeCommunityPattern[], negate: c.negate !== neg }]]
          : [[{ kind: "community", values: this.pairs(c.set), negate: c.negate !== neg }]];
      case "source": {
        const list = c.sources.map((s) => {
          const src = lookup(RTS, s.name);
          if (src) return src;
          if (s.name.startsWith("RTS_")) return unsupported(s.pos, s.name);
          return fail(s.pos, `Undefined symbol '${s.name}'`);
        });
        return this.sources(list, c.negate !== neg);
      }
      case "proto": {
        const type = this.protoTypes.get(c.name);
        const negate = c.negate !== neg;
        if (type === "bgp") unsupported(c.pos, `proto = "${c.name}" for a BGP protocol`, "match on bgp_path or communities instead");
        const several = [...this.protoTypes.values()].filter((t) => t === type).length > 1;
        if (type === "ospf" && several) unsupported(c.pos, `proto = "${c.name}" with several OSPF protocols`);
        if (type === "ospf" || ((type === "static" || type === "direct") && !several)) return this.sources([type], negate);
        if (type === "static" || type === "direct") {
          // source = type AND net is one of this protocol's routes.
          const set = this.protoPrefixes.get(c.name) ?? [];
          if (set.length === 0) return negate ? [[]] : [];
          const routes: Match = { kind: "prefix", set, negate };
          return negate ? [...this.sources([type], true), [routes]] : this.and(this.sources([type], false), [[routes]], c.pos);
        }
        // Device and kernel protocols originate no routes; unknown names never match (BIRD compares strings).
        return negate ? [[]] : [];
      }
      case "call": {
        const fn = this.callee(c.name, c.pos, stack);
        if (!fn.pred) return fail(c.pos, `Function ${c.name}() does not return a value`);
        return this.dnf(fn.pred, neg, [...stack, c.name], pos);
      }
      case "roa": {
        // BIRD accepts any table here; roa_check on a routing table fails each time the filter runs.
        const bad = c.table.name === "master4" || c.table.name === "master6";
        const table = bad ? c.table.name : this.roaTable(c.table).name;
        const states = c.states.map((s) => lookup(ROA_STATES, s.name) ?? fail(s.pos, `Undefined symbol '${s.name}'`));
        const origin = c.origin === null || c.origin === "last" ? null : this.num(c.origin);
        return [[{ kind: "roa", tables: [table], origin, states, negate: c.negate !== neg, ...(c.origin === null && { needsPath: true as const }), ...(bad && { badTable: true as const }), line: c.pos.line }]];
      }
    }
  }

  /** A ROA table named in a filter or a channel. */
  roaTable(ref: { name: string; pos: Pos }): RoaTable {
    const t = this.roaTables.get(ref.name);
    if (t) return t;
    const kind = this.symbols.get(ref.name);
    return fail(ref.pos, kind ? `'${ref.name}' is a ${kind}, not a table` : `Undefined symbol '${ref.name}'`);
  }

  callee(name: string, pos: Pos, stack: string[]): FunctionDef {
    const fn = this.functions.get(name);
    if (!fn) return fail(pos, this.symbols.has(name) ? `'${name}' is a ${this.symbols.get(name)}, not a function` : `Undefined function '${name}'`);
    if (stack.includes(name)) unsupported(pos, "recursive functions");
    return fn;
  }

  // ------------------------------------------------ statements → rules

  /**
   * Appends rules for `stmts` evaluated when `clause` holds. Stops after an unconditional accept/reject.
   *
   * net re-tests a rule's whole match on the route as earlier rules left it, while BIRD tested the enclosing `if`
   * conditions once, before the branch changed the route. So once a branch has changed bgp_path or bgp_community, a
   * later rule whose clause carries a test of that attribute would be judged on the changed route: `track.stale`
   * holds the attributes inherited clause tests went stale on, `track.changed` what this branch changed so far.
   */
  rules(stmts: FStmt[], clause: Clause, out: Rule[], stack: string[], track: Track = { stale: new Set(), changed: new Set() }): void {
    const tested = clauseKinds(clause);
    const push = (action: Action | null, terminal: Rule["terminal"], pos: Pos): void => {
      const last = out[out.length - 1];
      if (last && last.match === clause && last.terminal === null) {
        if (action) last.actions.push(action);
        last.terminal = terminal;
      } else {
        if ([...tested].some((k) => track.stale.has(k) || track.changed.has(k))) {
          unsupported(pos, "a statement after changing bgp_path or bgp_community under an 'if' that tests it", "end the branch with accept or reject right after the change, or test again in a separate if");
        }
        out.push({ match: clause, actions: action ? [action] : [], terminal });
      }
      if (action?.kind === "prepend") track.changed.add("path");
      if (action?.kind === "communityAdd" || action?.kind === "communityDelete" || action?.kind === "largeCommunityAdd" || action?.kind === "largeCommunityDelete") track.changed.add("comm");
    };
    /**
     * Compiles a nested block under `sub`. Tests `sub` shares with `clause` are stale for what this block changed so
     * far; what the nested block changes carries on to later statements unless the block always ends the filter.
     */
    const nested = (body: FStmt[], sub: Clause): void => {
      const t: Track = { stale: new Set([...track.stale, ...[...tested].filter((k) => track.changed.has(k))]), changed: new Set() };
      this.rules(body, sub, out, stack, t);
      if (!terminates(body, this.functions)) for (const k of t.changed) track.changed.add(k);
    };
    for (const s of stmts) {
      switch (s.k) {
        case "term":
          push(null, s.v, s.pos);
          return;
        case "set": {
          const value = this.num(s.value);
          push({ kind: s.attr, value }, null, s.pos);
          break;
        }
        case "prepend":
          push({ kind: "prepend", asn: this.asn(s.asn), count: 1 }, null, s.pos);
          break;
        case "comm":
          if (s.large) for (const value of this.communityEntries(s.set, true, false) as LargeCommunity[]) push({ kind: s.op === "add" ? "largeCommunityAdd" : "largeCommunityDelete", value }, null, s.pos);
          else for (const value of this.pairs(s.set)) push({ kind: s.op === "add" ? "communityAdd" : "communityDelete", value }, null, s.pos);
          break;
        case "return":
          return unsupported(s.pos, "return outside a function that returns a value");
        case "call": {
          const fn = this.callee(s.name, s.pos, stack);
          if (fn.pred) return fail(s.pos, `Function ${s.name}() returns a value; use it in a condition`);
          this.rules(fn.body, clause, out, [...stack, s.name], track);
          if (terminates(fn.body, this.functions)) return;
          break;
        }
        case "if": {
          const fns = this.functions;
          const branch = (body: FStmt[], ctx: Dnf): void => {
            if (ctx.length > 1 && !terminates(body, fns) && actionKinds(body, fns).size > 0) {
              unsupported(s.pos, "changing the route under an 'if' that needs '||'", "split it into separate if statements");
            }
            // Each disjunct gets its own copy; safe because the copy either ends the filter or only accepts/rejects.
            for (const c of ctx) nested(body, c);
          };
          branch(s.then, this.and([clause], this.dnf(s.cond, false, stack, s.pos), s.pos));
          if (s.else === null) break;
          if (terminates(s.then, fns)) {
            // Routes reach these rules only when the then branch did not end them, i.e. when the condition failed.
            nested(s.else, clause);
          } else {
            const changed = actionKinds(s.then, fns);
            const condTested = condKinds(s.cond, fns);
            if ((changed.has("path") && condTested.has("path")) || (changed.has("comm") && condTested.has("comm"))) {
              unsupported(s.pos, "an else branch after the then branch changed the attributes the condition tests");
            }
            branch(s.else, this.and([clause], this.dnf(s.cond, true, stack, s.pos), s.pos));
          }
          if (terminates([s], fns)) return;
          break;
        }
      }
    }
  }

  filterPolicy(body: FStmt[]): Policy {
    const out: Rule[] = [];
    this.rules(body, [], out, []);
    const bare = (r: Rule | undefined, t: Rule["terminal"]): boolean => !!r && r.match.length === 0 && r.actions.length === 0 && r.terminal === t;
    // Falling off the end rejects, so a final bare `reject;` adds nothing.
    if (bare(out[out.length - 1], "reject")) out.pop();
    if (out.length === 0) return { kind: "none" };
    if (bare(out[0], "accept")) return { kind: "all" };
    return { kind: "rules", rules: out, default: "reject" };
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

  predicate(name: string, pos: Pos, stmts: FStmt[]): Cond {
    const [s, ...rest] = stmts;
    if (!s) return fail(pos, `Function ${name}() can end without returning a value`);
    if (s.k === "return") {
      if (s.value === null) return fail(s.pos, `Function ${name}() returns a value elsewhere; 'return;' needs one too`);
      return s.value;
    }
    if (s.k === "if") {
      const yes = this.predicate(name, pos, [...s.then, ...rest]);
      const no = this.predicate(name, pos, [...(s.else ?? []), ...rest]);
      return { k: "or", a: { k: "and", a: s.cond, b: yes }, b: { k: "and", a: { k: "not", a: s.cond }, b: no } };
    }
    return unsupported(s.pos, "functions that both return a value and change the route");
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
      const ch = out.get(it.af) ?? { pos: it.pos, import: null, export: null, nextHopSelf: false, keepFiltered: false, limits: {} };
      for (const o of it.opts as ChannelOpt[]) {
        if (o.k === "nextHopSelf") ch.nextHopSelf = true;
        else if (o.k === "keepFiltered") ch.keepFiltered = o.on;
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
        c.filters.set(s.name, c.filterPolicy(s.body));
        break;
      case "function": {
        c.declare(s.name, "function", s.pos);
        if (hasValueReturn(s.body)) {
          const pred = c.predicate(s.name, s.pos, s.body);
          c.dnf(pred, false, [s.name], s.pos);
          c.functions.set(s.name, { pred, body: s.body });
        } else {
          c.rules(s.body, [], [], [s.name]);
          c.functions.set(s.name, { pred: null, body: s.body });
        }
        break;
      }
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
        protocols.push({ name, proto: LABEL[s.proto], version: s.proto === "ospf" ? s.version : null });
        const items = [...(s.from ? c.template(s.from, s.proto) : []), ...s.items];
        const channels = c.channels(items);
        switch (s.proto) {
          case "device":
            break;
          case "kernel":
            for (const ch of channels.values()) {
              if (ch.import) c.policy(ch.import);
              if (ch.export) c.policy(ch.export);
            }
            break;
          case "direct": {
            const patterns = items.flatMap((i) => (i.k === "interfaces" ? i.patterns : []));
            const names = patterns.length > 0 ? c.matchIfaces(patterns) : ["lo", ...ctx.ifaces];
            for (const [af, ch] of channels) {
              if (c.simplePolicy(ch.import, "all", "import filters on direct protocols") === "none") continue;
              c.simplePolicy(ch.export, "none", "export filters on direct protocols");
              for (const i of ctx.interfaces) {
                if (!names.includes(i.name)) continue;
                for (const a of i.addrs) if (afOf(a.addr) === af) addOrigin(prefixOf(a.addr, a.len));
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
              let via: IpAddr | null = null;
              if (it.via) {
                via = c.ip(it.via);
                if (afOf(via) !== af) fail(it.via.pos, `Next hop ${formatIp(via)} does not match the address family of ${formatPrefix(net)}`);
              }
              if (imports.get(af) === "none") continue;
              statics.push({ net, via, blackhole: it.kind === "blackhole" });
              (protocols.at(-1)!.nets ??= []).push(net);
              addOrigin(net);
            }
            break;
          }
          case "ospf": {
            const af = s.version === 2 ? 4 : 6;
            for (const [chAf, ch] of channels) {
              if (chAf !== af) unsupported(ch.pos, `OSPFv${s.version} with an ipv${chAf} channel`);
              if (c.simplePolicy(ch.import, "all", "OSPF import filters") === "none") unsupported(ch.import!.pos, "OSPF import none");
              if (c.simplePolicy(ch.export, "none", "OSPF export filters (redistribution into OSPF)") === "all") {
                unsupported(ch.export!.pos, "OSPF export all (redistribution into OSPF)");
              }
            }
            const areas: OspfInstance["areas"] = [];
            for (const it of items) {
              if (it.k !== "area") continue;
              let area = areas.find((a) => a.id === it.id);
              if (!area) areas.push((area = { id: it.id, ifaces: [] }));
              for (const iface of it.ifaces) {
                for (const n of c.matchIfaces(iface.patterns)) {
                  if (areas.some((a) => a.ifaces.some((x) => x.name === n))) continue;
                  area.ifaces.push({ name: n, cost: iface.cost ?? 10, passive: iface.stub ?? n === "lo" });
                }
              }
            }
            ospf.push({ version: s.version, areas });
            break;
          }
          case "bgp": {
            const session = bgpSession(c, s, name, items, channels);
            sessionAses.push(session.localAs);
            sessions.push(session.session);
            const keep = [...channels].filter(([, ch]) => ch.keepFiltered).map(([af]) => af);
            if (keep.length > 0) protocols.at(-1)!.keepFiltered = keep;
            break;
          }
          case "rpki": {
            const cache = rpkiCache(c, s, name, items);
            rpki.push(cache.cache);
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
      bgp: routerAs === null ? null : { localAs: routerAs, sessions },
      originate: [...originate.values()].sort(comparePrefix),
      // OSPF routes are in BIRD's table, so BGP export filters see them.
      originateOspf: ospf.length > 0,
      roaTables: [...c.roaTables.values()],
      rpki,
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

function bgpSession(c: Compiler, s: ProtoStmt, name: string, items: ProtoItem[], channels: Map<4 | 6, ChannelSettings>): { localAs: number; session: BgpSession } {
  let localAs: number | null = null;
  let source: IpAddr | null = null;
  let neighbor: (ProtoItem & { k: "neighbor" }) | null = null;
  let multihop: boolean | null = null;
  let rrClient = false;
  let rsClient = false;
  for (const it of items) {
    if (it.k === "local") {
      if (it.as) localAs = c.asn(it.as);
      if (it.addr) source = c.ip(it.addr);
    } else if (it.k === "neighbor") neighbor = it;
    else if (it.k === "source") source = c.ip(it.addr);
    else if (it.k === "multihop") multihop = it.on;
    else if (it.k === "rrClient") rrClient = it.on;
    else if (it.k === "rsClient") rsClient = it.on;
  }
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
    });
  }
  return {
    localAs,
    session: {
      name,
      peer,
      peerAs,
      source,
      multihop: multihop ?? !ebgp,
      rrClient,
      ...(rsClient && { rsClient: true as const }),
      families,
    },
  };
}
