import type { BgpAttrs, BgpOrigin, FilterContext, FilterResult, RoaResult, RouteAttrs } from "@bgp-tycoon/core";
import { formatPrefix, maxLen, prefixOf } from "@bgp-tycoon/core";
import type { CaseArm, Expr, FunctionDecl, PatPart, SetItem, Stmt } from "./ast.ts";
import { ENUMS, FilterError, type Lc, type LcPattern, type MaskPart, type Pair, type PairPattern, type Range, type Value } from "./types.ts";
import { compareValues, formatValue, inLcSet, inPairSet, inRanges, listAdd, listRemove, matchValues, prefixPattern, valuesEqual } from "./values.ts";

/** What filters need from the checked config. */
export interface Program {
  consts: ReadonlyMap<string, Value>;
  functions: ReadonlyMap<string, FunctionDecl>;
  /** Set literals and case-arm labels, evaluated once by the checker. */
  sets: WeakMap<Expr | CaseArm, Value>;
}

const U32 = 0xffffffff;
const ORIGINS = ["ORIGIN_IGP", "ORIGIN_EGP", "ORIGIN_INCOMPLETE"] as const;
const ROA: Record<RoaResult, string> = { valid: "ROA_VALID", invalid: "ROA_INVALID", unknown: "ROA_UNKNOWN" };
/** Deep enough for any sane config, shallow enough for the JS stack. */
const MAX_DEPTH = 200;

class StepLimit extends Error {}
/** `accept`/`reject` inside a function ends the whole filter. */
class Terminate extends Error {
  constructor(readonly action: "accept" | "reject") {
    super(action);
  }
}
type Flow = null | { k: "accept" | "reject" } | { k: "return"; v: Value };

class Env {
  readonly vars = new Map<string, Value>();
  constructor(readonly parent: Env | null) {}
  find(name: string): Env | null {
    for (let e: Env | null = this; e !== null; e = e.parent) if (e.vars.has(name)) return e;
    return null;
  }
}

const int = (v: number): Value => ({ t: "int", v });
const bool = (v: boolean): Value => ({ t: "bool", v });

function want<T extends Value["t"]>(v: Value, t: T, what: string): Extract<Value, { t: T }> {
  if (v.t !== t) throw new FilterError(`${what} requires ${t}, got ${v.t}`);
  return v as Extract<Value, { t: T }>;
}

function cloneRoute(r: RouteAttrs): RouteAttrs {
  if (r.bgp === null) return { ...r };
  const b = r.bgp;
  return { ...r, bgp: { ...b, path: [...b.path], communities: [...b.communities], largeCommunities: [...b.largeCommunities], clusterList: [...b.clusterList] } };
}

const unspecified = (r: RouteAttrs): Value => (r.net.af === 4 ? { t: "ip", v: { af: 4, v: 0 } } : { t: "ip", v: { af: 6, v: 0n } });

/** Evaluates expressions and statements; `route` is null for constant expressions. */
class Machine {
  steps = 0;
  private depth = 0;

  constructor(
    private readonly prog: Program,
    readonly route: RouteAttrs | null,
    private readonly ctx: FilterContext | null,
    private readonly maxSteps: number,
  ) {}

  private tick(): void {
    if (++this.steps > this.maxSteps) throw new StepLimit();
  }

  // ---- statements ----

  stmts(list: readonly Stmt[], env: Env): Flow {
    for (const s of list) {
      const f = this.stmt(s, env);
      if (f !== null) return f;
    }
    return null;
  }

  private stmt(s: Stmt, env: Env): Flow {
    this.tick();
    switch (s.k) {
      case "if":
        if (want(this.expr(s.cond, env), "bool", "if").v) return this.stmt(s.then, new Env(env));
        return s.else === null ? null : this.stmt(s.else, new Env(env));
      case "block":
        return this.stmts(s.body, new Env(env));
      case "case": {
        const v = this.expr(s.e, env);
        for (const arm of s.arms) {
          if (matchValues(v, this.prog.sets.get(arm)!)) return this.stmts(arm.body, new Env(env));
        }
        return s.else === null ? null : this.stmts(s.else, new Env(env));
      }
      case "accept":
      case "reject":
        if (s.msg !== null) this.ctx?.log(formatValue(this.expr(s.msg, env)));
        return { k: s.k };
      case "return":
        return { k: "return", v: s.e === null ? { t: "void" } : this.expr(s.e, env) };
      case "print":
        this.ctx?.log(s.args.map((a) => formatValue(this.expr(a, env))).join(""));
        return null;
      case "assign":
        this.store(s.name, this.expr(s.e, env), env);
        return null;
      case "methodStmt": {
        const cur = this.load(s.target, env);
        const v = s.name === "empty" ? this.empty(cur) : this.method(cur, s.name, s.args.map((a) => this.expr(a, env)));
        this.store(s.target, v, env);
        return null;
      }
      case "call":
        this.call(s.name, s.args, env);
        return null;
      case "decl":
        env.vars.set(s.name, s.init === null ? { t: "void" } : this.expr(s.init, env));
        return null;
      case "for":
        throw new FilterError("loops are not supported by the game");
    }
  }

  // ---- expressions ----

  expr(e: Expr, env: Env): Value {
    this.tick();
    switch (e.k) {
      case "num": return int(e.v);
      case "bool": return bool(e.v);
      case "ip": return { t: "ip", v: e.v };
      case "prefix": return { t: "prefix", v: e.v };
      case "str": return { t: "string", v: e.v };
      case "empty": return { t: e.t, v: [] };
      case "pair": {
        const a = want(this.expr(e.a, env), "int", "pair").v;
        const b = want(this.expr(e.b, env), "int", "pair").v;
        if (a > 0xffff || b > 0xffff) throw new FilterError("Can't operate with value out of bounds in pair constructor");
        return { t: "pair", v: [a, b] };
      }
      case "lc":
        return { t: "lc", v: [want(this.expr(e.a, env), "int", "lc").v, want(this.expr(e.b, env), "int", "lc").v, want(this.expr(e.c, env), "int", "lc").v] };
      case "set":
        return this.prog.sets.get(e) ?? this.buildSet(e.items, env);
      case "mask":
        return { t: "bgpmask", v: e.items.map((m): MaskPart => {
          if (m.k === "any" || m.k === "one") return { k: m.k };
          if (m.k === "asn") {
            const n = want(this.expr(m.e, env), "int", "path mask").v;
            return { k: "asn", set: [[n, n]], plus: m.plus };
          }
          if (m.k === "range") return { k: "asn", set: [[want(this.expr(m.lo, env), "int", "path mask").v, want(this.expr(m.hi, env), "int", "path mask").v]], plus: m.plus };
          return { k: "asn", set: want(this.expr(m.set, env), "int set", "path mask").v, plus: m.plus };
        }) };
      case "name": return this.load(e.name, env);
      case "unary": {
        const v = this.expr(e.e, env);
        if (e.op === "!") return bool(!want(v, "bool", "!").v);
        return int((-want(v, "int", "-").v) >>> 0);
      }
      case "binary": return this.binary(e, env);
      case "prop": return this.prop(this.expr(e.e, env), e.name);
      case "method": return this.method(this.expr(e.e, env), e.name, e.args.map((a) => this.expr(a, env)));
      case "call": return this.call(e.name, e.args, env);
    }
  }

  private binary(e: Extract<Expr, { k: "binary" }>, env: Env): Value {
    if (e.op === "&&" || e.op === "||") {
      const l = want(this.expr(e.l, env), "bool", e.op).v;
      if (e.op === "&&" ? !l : l) return bool(l);
      return bool(want(this.expr(e.r, env), "bool", e.op).v);
    }
    const l = this.expr(e.l, env);
    const r = this.expr(e.r, env);
    switch (e.op) {
      case "=": return bool(valuesEqual(l, r));
      case "!=": return bool(!valuesEqual(l, r));
      case "<": return bool(compareValues(l, r) < 0);
      case ">": return bool(compareValues(l, r) > 0);
      case "<=": return bool(compareValues(l, r) <= 0);
      case ">=": return bool(compareValues(l, r) >= 0);
      case "~": return bool(matchValues(l, r));
      case "!~": return bool(!matchValues(l, r));
    }
    const a = want(l, "int", e.op).v;
    const b = want(r, "int", e.op).v;
    switch (e.op) {
      case "+": return int((a + b) >>> 0);
      case "-": return int((a - b) >>> 0);
      case "*": return int(Math.imul(a, b) >>> 0);
      case "/":
        if (b === 0) throw new FilterError("Division by zero");
        return int(Math.floor(a / b));
    }
  }

  private prop(v: Value, name: string): Value {
    switch (`${v.t}.${name}`) {
      case "bgppath.len": return int((v as Extract<Value, { t: "bgppath" }>).v.length);
      case "bgppath.first": return int((v as Extract<Value, { t: "bgppath" }>).v[0] ?? 0);
      case "bgppath.last": return int((v as Extract<Value, { t: "bgppath" }>).v.at(-1) ?? 0);
      case "clist.len":
      case "lclist.len": return int((v as Extract<Value, { t: "clist" | "lclist" }>).v.length);
      case "prefix.len": return int((v as Extract<Value, { t: "prefix" }>).v.len);
      case "prefix.ip": {
        const p = (v as Extract<Value, { t: "prefix" }>).v;
        return { t: "ip", v: p.af === 4 ? { af: 4, v: p.v } : { af: 6, v: p.v } };
      }
      case "prefix.type": return { t: "enum", kind: "net", v: (v as Extract<Value, { t: "prefix" }>).v.af === 4 ? "NET_IP4" : "NET_IP6" };
      case "ip.is_v4": return bool((v as Extract<Value, { t: "ip" }>).v.af === 4);
      case "pair.asn": return int((v as Extract<Value, { t: "pair" }>).v[0]);
      case "pair.data": return int((v as Extract<Value, { t: "pair" }>).v[1]);
      case "lc.asn": return int((v as Extract<Value, { t: "lc" }>).v[0]);
      case "lc.data1": return int((v as Extract<Value, { t: "lc" }>).v[1]);
      case "lc.data2": return int((v as Extract<Value, { t: "lc" }>).v[2]);
    }
    throw new FilterError(`Unknown property .${name} of ${v.t}`);
  }

  private empty(v: Value): Value {
    if (v.t === "bgppath" || v.t === "clist" || v.t === "lclist") return { t: v.t, v: [] };
    throw new FilterError(`.empty requires bgppath, clist or lclist, got ${v.t}`);
  }

  /** `.prepend/.delete/.filter/.add/.mask`; the receiver is never modified (BIRD 2 user guide §5.2). */
  method(v: Value, name: string, args: Value[]): Value {
    const [a] = args;
    if (args.length !== 1 || a === undefined) throw new FilterError(`.${name} takes 1 argument`);
    if (v.t === "ip" && name === "mask") {
      const n = want(a, "int", ".mask").v;
      if (n > maxLen(v.v.af)) throw new FilterError(`Invalid mask length ${n}`);
      const p = prefixOf(v.v, n);
      return { t: "ip", v: p.af === 4 ? { af: 4, v: p.v } : { af: 6, v: p.v } };
    }
    if (v.t === "bgppath") {
      if (name === "prepend") return { t: "bgppath", v: [want(a, "int", ".prepend").v, ...v.v] };
      if (name === "delete" && a.t === "int") return { t: "bgppath", v: v.v.filter((x) => x !== a.v) };
      if (name === "delete" && a.t === "int set") return { t: "bgppath", v: v.v.filter((x) => !inRanges(x, a.v)) };
      if (name === "filter" && a.t === "int set") return { t: "bgppath", v: v.v.filter((x) => inRanges(x, a.v)) };
    }
    if (v.t === "clist") {
      const r = this.listOp(v.v, name, a, "pair", "pair set", inPairSet);
      if (r !== null) return { t: "clist", v: r };
    }
    if (v.t === "lclist") {
      const r = this.listOp(v.v, name, a, "lc", "lc set", inLcSet);
      if (r !== null) return { t: "lclist", v: r };
    }
    throw new FilterError(`.${name}(${a.t}) is not defined for ${v.t}`);
  }

  private listOp<T extends Pair | Lc, P extends PairPattern | LcPattern>(
    list: readonly T[], name: string, a: Value, item: "pair" | "lc", setType: "pair set" | "lc set", inSet: (x: T, s: P[]) => boolean,
  ): T[] | null {
    const listType = item === "pair" ? "clist" : "lclist";
    const same = (x: T, y: T) => x.every((n, k) => n === y[k]);
    const items = a.t === item ? [a.v as T] : a.t === listType ? (a.v as T[]) : null;
    if (name === "add" && items !== null) return listAdd(list, items);
    if (name === "delete" || name === "filter") {
      const keep = name === "filter";
      if (items !== null && (a.t === listType || !keep)) return listRemove(list, (x) => items.some((y) => same(x, y)) !== keep);
      if (a.t === setType) return listRemove(list, (x) => inSet(x, a.v as P[]) !== keep);
    }
    return null;
  }

  private call(name: string, args: readonly Expr[], env: Env): Value {
    if (name === "defined") return bool(this.defined(args[0]!));
    if (name === "roa_check") return this.roaCheck(args, env);
    const f = this.prog.functions.get(name);
    if (f === undefined) throw new FilterError(`Unknown function ${name}`);
    if (args.length !== f.params.length) throw new FilterError(`Function ${name} takes ${f.params.length} arguments`);
    const frame = new Env(null);
    f.params.forEach((p, k) => frame.vars.set(p.name, this.expr(args[k]!, env)));
    if (++this.depth > MAX_DEPTH) throw new FilterError("Function call depth exceeded");
    try {
      const flow = this.stmts(f.body, frame);
      if (flow === null) return { t: "void" };
      if (flow.k === "return") return flow.v;
      throw new Terminate(flow.k);
    } finally {
      this.depth--;
    }
  }

  private defined(e: Expr): boolean {
    if (e.k !== "name") throw new FilterError("defined() requires an attribute");
    const r = this.needRoute(e.name);
    const b = r.bgp;
    switch (e.name) {
      case "gw": case "from": return r.nextHop !== null || b !== null;
      case "ifname": return r.iface !== null;
      case "bgp_med": return b !== null && b.med !== null;
      case "bgp_community": return b !== null && b.communities.length > 0;
      case "bgp_large_community": return b !== null && b.largeCommunities.length > 0;
      case "bgp_path": case "bgp_local_pref": case "bgp_next_hop": case "bgp_origin": return b !== null;
      default: return true;
    }
  }

  private roaCheck(args: readonly Expr[], env: Env): Value {
    const [table, net, asn] = args;
    if (table?.k !== "name") throw new FilterError("roa_check() requires a ROA table");
    const r = this.needRoute("roa_check");
    const p = net === undefined ? r.net : want(this.expr(net, env), "prefix", "roa_check").v;
    const a = asn === undefined ? (r.bgp?.path.at(-1) ?? 0) : want(this.expr(asn, env), "int", "roa_check").v;
    return { t: "enum", kind: "roa", v: ROA[this.ctx!.roaCheck(table.name, p, a)] };
  }

  // ---- names and route attributes ----

  private needRoute(name: string): RouteAttrs {
    if (this.route === null) throw new FilterError(`${name} is not a constant`);
    return this.route;
  }

  private load(name: string, env: Env): Value {
    const scope = env.find(name);
    if (scope !== null) {
      const v = scope.vars.get(name)!;
      if (v.t === "void") throw new FilterError(`Variable ${name} is used before it is set`);
      return v;
    }
    const c = this.prog.consts.get(name);
    if (c !== undefined) return c;
    const kind = ENUMS[name];
    if (kind !== undefined && Object.hasOwn(ENUMS, name)) return { t: "enum", kind, v: name };
    return this.readAttr(name);
  }

  private readAttr(name: string): Value {
    const r = this.needRoute(name);
    switch (name) {
      case "net": return { t: "prefix", v: r.net };
      case "source": return { t: "enum", kind: "rts", v: r.source === "bgp" ? "RTS_BGP" : r.source === "ospf" ? "RTS_OSPF" : r.source === "static" ? "RTS_STATIC" : "RTS_DEVICE" };
      case "proto": return { t: "string", v: r.proto };
      case "from": return r.bgp !== null ? { t: "ip", v: r.bgp.fromAddr } : r.nextHop !== null ? { t: "ip", v: r.nextHop } : unspecified(r);
      case "gw": return r.nextHop !== null ? { t: "ip", v: r.nextHop } : unspecified(r);
      case "ifname": return { t: "string", v: r.iface ?? "" };
      // Undefined bgppath and *clist attributes read as empty (BIRD 2 user guide §5.5).
      case "bgp_path": return { t: "bgppath", v: r.bgp?.path ?? [] };
      case "bgp_community": return { t: "clist", v: r.bgp?.communities ?? [] };
      case "bgp_large_community": return { t: "lclist", v: r.bgp?.largeCommunities ?? [] };
    }
    const b = r.bgp;
    if (b === null || (name === "bgp_med" && b.med === null)) throw new FilterError(`Attribute ${name} is not defined`);
    switch (name) {
      case "bgp_local_pref": return int(b.localPref);
      case "bgp_med": return int(b.med!);
      case "bgp_next_hop": return { t: "ip", v: b.nextHop };
      case "bgp_origin": return { t: "enum", kind: "origin", v: ORIGINS[b.origin] };
    }
    throw new FilterError(`Unknown symbol ${name}`);
  }

  private store(name: string, v: Value, env: Env): void {
    const scope = env.find(name);
    if (scope !== null) {
      scope.vars.set(name, v);
      return;
    }
    const r = this.needRoute(name);
    const b = r.bgp;
    if (!name.startsWith("bgp_")) throw new FilterError(`Attribute ${name} is read-only`);
    if (b === null) throw new FilterError(`Cannot set ${name} on a non-BGP route`);
    switch (name) {
      case "bgp_path": b.path = [...want(v, "bgppath", name).v]; return;
      case "bgp_local_pref": b.localPref = want(v, "int", name).v; return;
      case "bgp_med": b.med = want(v, "int", name).v; return;
      case "bgp_next_hop": b.nextHop = want(v, "ip", name).v; return;
      case "bgp_origin": {
        const o = want(v, "enum", name);
        if (o.kind !== "origin") throw new FilterError(`${name} requires an ORIGIN_* value`);
        b.origin = ORIGINS.indexOf(o.v as (typeof ORIGINS)[number]) as BgpOrigin;
        return;
      }
      case "bgp_community": b.communities = want(v, "clist", name).v.map((p) => [p[0], p[1]]); return;
      case "bgp_large_community": b.largeCommunities = want(v, "lclist", name).v.map((l) => [l[0], l[1], l[2]]); return;
    }
    throw new FilterError(`Unknown symbol ${name}`);
  }

  // ---- set literals ----

  buildSet(items: readonly SetItem[], env: Env): Value {
    const first = items[0];
    if (first === undefined) return { t: "int set", v: [] };
    if (items.some((i) => (i.k === "prefix") !== (first.k === "prefix"))) throw new FilterError("Mixed types in set");
    if (first.k === "prefix") {
      const pats = items.map((i) => {
        const it = i as Extract<SetItem, { k: "prefix" }>;
        const pat = prefixPattern(it.p, it.mod);
        if (pat.lo > pat.hi || pat.hi > maxLen(it.p.af)) throw new FilterError(`Invalid prefix pattern range {${pat.lo}, ${pat.hi}} for ${formatPrefix(it.p)}`);
        return pat;
      });
      if (pats.some((p) => p.p.af !== pats[0]!.p.af)) throw new FilterError("It is not possible to mix IPv4 and IPv6 prefixes in a prefix set");
      return { t: "prefix set", v: pats };
    }
    const kinds = new Set<string>();
    const ints: Range[] = [];
    const pairs: PairPattern[] = [];
    const lcs: LcPattern[] = [];
    const enums: string[] = [];
    let enumKind: string | null = null;
    const part = (p: PatPart, max: number): Range => {
      if (p.k === "any") return [0, max];
      const lo = want(this.expr(p.k === "val" ? p.e : p.lo, env), "int", "set").v;
      const hi = p.k === "val" ? lo : want(this.expr(p.hi, env), "int", "set").v;
      if (hi > max) throw new FilterError(`Value ${hi} out of range for a ${max === 0xffff ? "pair" : "large community"}`);
      if (lo > hi) throw new FilterError(`Invalid range ${lo}..${hi}`);
      return [lo, hi];
    };
    for (const i of items) {
      if (i.k === "pair") {
        kinds.add("pair set");
        pairs.push({ a: part(i.a, 0xffff), b: part(i.b, 0xffff) });
      } else if (i.k === "lc") {
        kinds.add("lc set");
        const fields = [i.a, i.b, i.c];
        // A range or wildcard in one field requires wildcards in all later fields (BIRD 2 user guide §5.2).
        const firstLoose = fields.findIndex((f) => f.k !== "val");
        if (firstLoose >= 0 && fields.slice(firstLoose + 1).some((f) => f.k !== "any")) throw new FilterError("Invalid large community set item: fields after a range or * must be *");
        lcs.push({ a: part(i.a, U32), b: part(i.b, U32), c: part(i.c, U32) });
      } else if (i.k === "scalar") {
        const lo = this.expr(i.lo, env);
        const hi = i.hi === null ? lo : this.expr(i.hi, env);
        if (lo.t === "int" && hi.t === "int") {
          if (lo.v > hi.v) throw new FilterError(`Invalid range ${lo.v}..${hi.v}`);
          kinds.add("int set");
          ints.push([lo.v, hi.v]);
        } else if (lo.t === "enum" && i.hi === null) {
          if (enumKind !== null && enumKind !== lo.kind) throw new FilterError("Mixed types in set");
          enumKind = lo.kind;
          kinds.add("enum set");
          enums.push(lo.v);
        } else if (lo.t === "pair" && i.hi === null) {
          kinds.add("pair set");
          pairs.push({ a: [lo.v[0], lo.v[0]], b: [lo.v[1], lo.v[1]] });
        } else if (lo.t === "lc" && i.hi === null) {
          kinds.add("lc set");
          lcs.push({ a: [lo.v[0], lo.v[0]], b: [lo.v[1], lo.v[1]], c: [lo.v[2], lo.v[2]] });
        } else throw new FilterError(`${lo.t} values are not allowed in sets`);
      }
    }
    if (kinds.size !== 1) throw new FilterError("Mixed types in set");
    const kind = [...kinds][0];
    if (kind === "int set") return { t: "int set", v: ints };
    if (kind === "pair set") return { t: "pair set", v: pairs };
    if (kind === "lc set") return { t: "lc set", v: lcs };
    return { t: "enum set", kind: enumKind as Extract<Value, { t: "enum" }>["kind"], v: enums };
  }
}

/** Evaluates a constant expression (`define`, set items); throws `FilterError` for anything that needs a route. */
export function evalConst(e: Expr, prog: Program): Value {
  return new Machine(prog, null, null, Number.MAX_SAFE_INTEGER).expr(e, new Env(null));
}

/** Evaluates set items (a set literal or case labels) as constants. */
export function evalSet(items: readonly SetItem[], prog: Program): Value {
  return new Machine(prog, null, null, Number.MAX_SAFE_INTEGER).buildSet(items, new Env(null));
}

/**
 * Runs a filter body on a copy of `route`. Falling off the end, a run-time error or the step cap
 * rejects the route with `error` set.
 */
export function evalFilter(name: string, body: readonly Stmt[], route: RouteAttrs, ctx: FilterContext, prog: Program): FilterResult {
  const m = new Machine(prog, cloneRoute(route), ctx, ctx.maxSteps);
  const done = (action: "accept" | "reject", error?: string): FilterResult => {
    const r: FilterResult = { action, route: m.route!, steps: Math.min(m.steps, ctx.maxSteps) };
    if (error !== undefined) r.error = error;
    return r;
  };
  try {
    const flow = m.stmts(body, new Env(null));
    if (flow !== null && flow.k !== "return") return done(flow.k);
    // BIRD 2 logs this and drops the route (filter/filter.c, f_run).
    return done("reject", `Filter ${name} did not return accept nor reject. Make up your mind`);
  } catch (e) {
    if (e instanceof Terminate) return done(e.action);
    if (e instanceof StepLimit) return done("reject", "step limit exceeded");
    if (e instanceof FilterError) return done("reject", e.message);
    throw e;
  }
}
