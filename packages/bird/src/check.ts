import type { Af, CompileOptions, Diagnostic, DiagnosticKind } from "@bgp-tycoon/core";
import { formatPrefix } from "@bgp-tycoon/core";
import type {
  Ast, CaseArm, ChannelOpt, Expr, FilterDecl, FilterSpec, FunctionDecl, Pos, ProtocolDecl, ProtoKind, ProtoOpt, SetItem, Stmt, TypeName,
} from "./ast.ts";
import { evalConst, evalSet, type Program } from "./interp.ts";
import { ENUMS, FilterError, type Ty, type Value, typeOf } from "./types.ts";
import { matchTypesOk, orderedType } from "./values.ts";

/** A protocol with its generated name and its options merged with its template chain. */
export interface ResolvedProtocol { decl: ProtocolDecl; name: string; opts: ProtoOpt[]; ibgp: boolean }

export interface Symbols extends Program {
  /** 0 when the config sets none: the engine uses the loopback IPv4 address. */
  routerId: number;
  consts: Map<string, Value>;
  functions: Map<string, FunctionDecl>;
  filters: Map<string, FilterDecl>;
  roaTables: { name: string; af: Af }[];
  protocols: ResolvedProtocol[];
}

export interface CheckResult { diagnostics: Diagnostic[]; symbols: Symbols }

interface AttrInfo { ty: Ty; write: "rw" | "ro" | "unsupported"; community?: true }
/** Route attributes of the game's subset (BIRD 2 user guide §5.5 and §6.4 "Attributes"). */
const ATTRS: Record<string, AttrInfo> = {
  net: { ty: "prefix", write: "ro" },
  source: { ty: "enum:rts", write: "ro" },
  proto: { ty: "string", write: "ro" },
  from: { ty: "ip", write: "unsupported" },
  gw: { ty: "ip", write: "unsupported" },
  ifname: { ty: "string", write: "unsupported" },
  bgp_path: { ty: "bgppath", write: "rw" },
  bgp_local_pref: { ty: "int", write: "rw" },
  bgp_med: { ty: "int", write: "rw" },
  bgp_next_hop: { ty: "ip", write: "rw" },
  bgp_origin: { ty: "enum:origin", write: "rw" },
  bgp_community: { ty: "clist", write: "rw", community: true },
  bgp_large_community: { ty: "lclist", write: "rw", community: true },
};
/** Valid BIRD 2 attributes outside the subset. */
const OTHER_ATTRS = new Set([
  "scope", "preference", "dest", "ifindex", "onlink", "weight", "gw_mpls", "igp_metric", "mpls_label", "mpls_policy", "mpls_class",
  "bgp_atomic_aggr", "bgp_aggregator", "bgp_ext_community", "bgp_originator_id", "bgp_cluster_list", "bgp_aigp", "bgp_otc",
  "ospf_metric1", "ospf_metric2", "ospf_tag", "ospf_router_id", "rip_metric", "rip_tag", "babel_metric", "krt_prefsrc", "krt_realm",
  "krt_scope", "krt_metric",
]);
const OTHER_FUNCS = new Set(["unset", "from_hex", "aspa_check", "aspa_check_upstream", "aspa_check_downstream", "format", "prepend", "add", "delete"]);
const OTHER_PROPS = new Set(["last_nonaggregated", "min", "max", "src", "dst", "rd", "maxlen"]);

/** Declared type → static type; null = valid BIRD type the game does not support. */
const TYPES: Record<TypeName, Ty | null> = {
  int: "int", bool: "bool", ip: "ip", prefix: "prefix", string: "string", pair: "pair", lc: "lc", enum: "enum", bgppath: "bgppath",
  bgpmask: "bgpmask", clist: "clist", lclist: "lclist", "int set": "int set", "pair set": "pair set", "prefix set": "prefix set",
  "lc set": "lc set", "enum set": "enum set",
  quad: null, ec: null, rd: null, bytestring: null, eclist: null, "quad set": null, "ip set": null, "ec set": null, "rd set": null, "string set": null,
};
const COMMUNITY_TYPES = new Set<Ty>(["pair", "lc", "clist", "lclist", "pair set", "lc set"]);

const PROPS: Record<string, Record<string, Ty>> = {
  bgppath: { len: "int", first: "int", last: "int" },
  prefix: { len: "int", ip: "ip", type: "enum:net" },
  clist: { len: "int" },
  lclist: { len: "int" },
  pair: { asn: "int", data: "int" },
  lc: { asn: "int", data1: "int", data2: "int" },
  ip: { is_v4: "bool" },
};
/** Accepted argument types per method; the result has the receiver's type (BIRD 2 user guide §5.2). */
const METHODS: Record<string, Record<string, Ty[]>> = {
  ip: { mask: ["int"] },
  bgppath: { prepend: ["int"], delete: ["int", "int set"], filter: ["int set"] },
  clist: { add: ["pair", "clist"], delete: ["pair", "pair set", "clist"], filter: ["pair set", "clist"] },
  lclist: { add: ["lc", "lclist"], delete: ["lc", "lc set", "lclist"], filter: ["lc set", "lclist"] },
};

const own = <T>(rec: Record<string, T>, k: string): T | undefined => (Object.hasOwn(rec, k) ? rec[k] : undefined);
const ENUM_NAMES: Record<string, string> = { rts: "RTS_* enum", net: "NET_* enum", origin: "ORIGIN_* enum", roa: "ROA_* enum" };
const show = (t: Ty): string => (t.startsWith("enum:") ? ENUM_NAMES[t.slice(5)]! : t);
function compat(want: Ty, got: Ty): boolean {
  if (want === "any" || got === "any" || want === got) return true;
  return (want === "enum" && got.startsWith("enum:")) || (got === "enum" && want.startsWith("enum:"));
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

class Scope {
  readonly vars = new Map<string, Ty>();
  constructor(readonly parent: Scope | null) {}
  find(name: string): Ty | undefined {
    for (let s: Scope | null = this; s !== null; s = s.parent) {
      const t = s.vars.get(name);
      if (t !== undefined) return t;
    }
    return undefined;
  }
}

/** `fn` is null in filters; `constant` restricts names to constants and enums. */
interface Cx { fn: FunctionDecl | null; constant: boolean }
const CONST_CX: Cx = { fn: null, constant: true };

interface TemplateEntry { kind: ProtoKind; opts: ProtoOpt[] }

export function check(ast: Ast, opts: CompileOptions): CheckResult {
  return new Checker(ast.file, opts).run(ast);
}

class Checker {
  private readonly diagnostics: Diagnostic[] = [];
  private readonly symbols: Symbols = {
    routerId: 0, consts: new Map(), functions: new Map(), filters: new Map(), sets: new WeakMap(), roaTables: [], protocols: [],
  };
  private readonly names = new Map<string, string>();
  private readonly constTypes = new Map<string, Ty>();
  private readonly templates = new Map<string, TemplateEntry>();

  constructor(private readonly file: string, private readonly opts: CompileOptions) {}

  private report(pos: Pos, kind: DiagnosticKind, message: string, severity: "error" | "warning" = "error"): void {
    this.diagnostics.push({ file: this.file, line: pos.line, col: pos.col, severity, kind, message });
  }
  private mismatch(pos: Pos, what: string, want: Ty | Ty[], got: Ty): void {
    const w = Array.isArray(want) ? want.map(show).join(" or ") : show(want);
    this.report(pos, "semantic", `Type mismatch: ${what} is ${w}, got ${show(got)}`);
  }
  /** `subject` includes its verb: "pair literals are", "bgp_community is". */
  private lockCommunities(pos: Pos, subject: string): void {
    if (this.opts.locked.communities) this.report(pos, "locked", `${subject} locked: communities are not available yet`);
  }
  private declare(name: string, pos: Pos, label: string): boolean {
    if (this.names.has(name)) {
      this.report(pos, "semantic", `Duplicate ${label} name ${name}`);
      return false;
    }
    this.names.set(name, label);
    return true;
  }

  run(ast: Ast): CheckResult {
    let routerIdSet = false;
    const autoNumbers = new Map<string, number>();
    const protocols: ResolvedProtocol[] = [];
    for (const d of ast.decls) {
      if (d.k === "filter" && this.declare(d.name, d.namePos, "filter")) this.symbols.filters.set(d.name, d);
      if (d.k === "function" && this.declare(d.name, d.namePos, "function")) this.symbols.functions.set(d.name, d);
    }
    for (const d of ast.decls) {
      switch (d.k) {
        case "routerId":
          if (!routerIdSet) this.symbols.routerId = d.v;
          routerIdSet = true;
          break;
        case "define": {
          const errors = this.diagnostics.length;
          let t = this.ty(d.e, new Scope(null), CONST_CX);
          if (this.diagnostics.length === errors) {
            try {
              const v = evalConst(d.e, this.symbols);
              this.symbols.consts.set(d.name, v);
              t = typeOf(v);
            } catch (e) {
              if (!(e instanceof FilterError)) throw e;
              this.report(d.e.pos, "semantic", e.message);
              t = "any";
            }
          } else t = "any";
          if (this.declare(d.name, d.namePos, "constant")) this.constTypes.set(d.name, t);
          break;
        }
        case "roaTable":
          if (this.declare(d.name, d.namePos, "table")) this.symbols.roaTables.push({ name: d.name, af: d.af });
          break;
        case "template":
          this.channelDupes(d.opts);
          if (this.declare(d.name, d.namePos, "template")) this.templates.set(d.name, { kind: "bgp", opts: this.inherit("bgp", d.from, d.fromPos, d.opts) });
          break;
        case "protocol": {
          let name = d.name;
          if (name === null) {
            let n = autoNumbers.get(d.kind) ?? 1;
            while (this.names.has(`${d.kind}${n}`)) n++;
            autoNumbers.set(d.kind, n + 1);
            name = `${d.kind}${n}`;
          }
          this.channelDupes(d.opts);
          const merged = this.inherit(d.kind, d.from, d.fromPos, d.opts);
          if (this.declare(name, d.namePos, "protocol")) {
            this.templates.set(name, { kind: d.kind, opts: merged });
            protocols.push({ decl: d, name, opts: merged, ibgp: false });
          }
          break;
        }
        case "filter":
        case "function":
          break;
      }
    }
    if (!routerIdSet) this.report({ line: 1, col: 1 }, "semantic", "router id is not set, the game uses the loopback IPv4 address", "warning");
    for (const f of this.symbols.functions.values()) this.functionBody(f);
    for (const f of this.symbols.filters.values()) this.stmts(f.body, new Scope(null), { fn: null, constant: false });
    for (const d of ast.decls) {
      if (d.k === "template") this.channelOpts("bgp", d.opts);
      if (d.k === "protocol") this.channelOpts(d.kind, d.opts);
    }
    for (const p of protocols) this.protocol(p);
    this.symbols.protocols = protocols;
    return { diagnostics: this.diagnostics, symbols: this.symbols };
  }

  // ---- protocols ----

  /** Options of the `from` chain, then the own options; channels of the same family merge (BIRD 2 user guide §3.5). */
  private inherit(kind: ProtoKind, from: string | null, fromPos: Pos | null, opts: ProtoOpt[]): ProtoOpt[] {
    if (from === null) return opts;
    const base = this.templates.get(from);
    if (base === undefined || base.kind !== kind) {
      this.report(fromPos!, "semantic", `Unknown template ${from}`);
      return opts;
    }
    const out: ProtoOpt[] = [];
    for (const o of [...base.opts, ...opts]) {
      if (o.k !== "channel") {
        out.push(o);
        continue;
      }
      const k = out.findIndex((x) => x.k === "channel" && x.af === o.af);
      const prev = out[k];
      if (prev?.k !== "channel") out.push(o);
      else out[k] = { ...o, opts: [...prev.opts, ...o.opts] };
    }
    return out;
  }

  private channelDupes(opts: ProtoOpt[]): void {
    const seen = new Set<string>();
    for (const o of opts) {
      if (o.k !== "channel" && o.k !== "roaChannel") continue;
      const key = `${o.k}${o.af}`;
      if (seen.has(key)) this.report(o.pos, "semantic", `Multiple ${o.k === "channel" ? "ipv" : "roa"}${o.af} channels`);
      seen.add(key);
    }
  }

  /** Checks a declaration's own channel options once, so templates are not re-checked per protocol. */
  private channelOpts(kind: ProtoKind, opts: ProtoOpt[]): void {
    for (const o of opts) {
      if (o.k === "roaChannel" && o.table !== null) {
        const t = this.symbols.roaTables.find((r) => r.name === o.table);
        if (t === undefined) this.report(o.tablePos, "semantic", `Unknown table ${o.table}`);
        else if (t.af !== o.af) this.report(o.tablePos, "semantic", "Incompatible table type");
      }
      if (o.k !== "channel") continue;
      for (const c of o.opts) this.channelOpt(kind, o.af, c);
    }
  }

  private channelOpt(kind: ProtoKind, af: Af, c: ChannelOpt): void {
    switch (c.k) {
      case "table":
        if (c.name !== "master4" && c.name !== "master6") this.report(c.pos, "semantic", `Unknown table ${c.name}`);
        else if (c.name !== `master${af}`) this.report(c.pos, "semantic", "Incompatible table type");
        break;
      case "nextHopSelf":
        if (kind !== "bgp") this.report(c.pos, "semantic", "next hop self is only valid in BGP channels");
        break;
      case "import":
      case "export":
        this.filterSpec(c.spec);
        break;
      case "importLimit":
        break;
    }
  }

  private filterSpec(s: FilterSpec): void {
    if (s.k === "named" && !this.symbols.filters.has(s.name)) this.report(s.pos, "semantic", `Unknown filter ${s.name}`);
    if (s.k === "inline") this.stmts(s.body, new Scope(null), { fn: null, constant: false });
    if (s.k === "where") {
      const t = this.ty(s.e, new Scope(null), { fn: null, constant: false });
      if (!compat("bool", t)) this.mismatch(s.e.pos, "condition", "bool", t);
    }
  }

  private protocol(p: ResolvedProtocol): void {
    const d = p.decl;
    const channels = p.opts.filter((o) => o.k === "channel");
    switch (d.kind) {
      case "direct":
        if (channels.length === 0) this.report(d.namePos, "semantic", "At least one channel must be specified");
        break;
      case "static": {
        const ch = channels[0];
        if (ch === undefined) this.report(d.namePos, "semantic", "Channel not specified");
        else if (channels.length > 1) this.report(channels[1]!.pos, "semantic", "Static protocol accepts only one channel");
        else {
          for (const o of p.opts) {
            if (o.k === "route" && o.net.af !== ch.af) this.report(o.pos, "semantic", `Route ${formatPrefix(o.net)} incompatible with channel type`);
          }
        }
        break;
      }
      case "ospf": {
        const want = d.version === 2 ? 4 : 6;
        for (const c of channels) {
          if (c.af !== want) this.report(c.pos, "semantic", `Channel ipv${c.af} not supported by OSPFv${d.version}`);
        }
        break;
      }
      case "bgp":
        this.bgp(p, channels);
        break;
      case "device":
      case "rpki":
        break;
    }
  }

  private bgp(p: ResolvedProtocol, channels: Extract<ProtoOpt, { k: "channel" }>[]): void {
    const pos = p.decl.namePos;
    let localAs: number | null = null;
    let neighborIp = false;
    let neighborAs: number | null = null;
    let rrClient = false;
    for (const o of p.opts) {
      if (o.k === "local" && o.asn !== null) localAs = o.asn;
      if (o.k === "neighbor") {
        if (o.ip !== null) neighborIp = true;
        if (o.asn !== null) neighborAs = o.asn;
      }
      if (o.k === "rrClient") rrClient = o.on;
    }
    // Required options and their messages follow BIRD's bgp_postconfig (BIRD 2 user guide §6.4 "local", "neighbor").
    if (localAs === null) return this.report(pos, "semantic", "Local AS number must be set");
    if (!neighborIp) return this.report(pos, "semantic", "Neighbor must be configured");
    if (neighborAs === null) return this.report(pos, "semantic", "Remote AS number must be set");
    p.ibgp = localAs === neighborAs;
    if (rrClient && !p.ibgp) this.report(pos, "semantic", "Only internal neighbor can be RR client");
    if (channels.length === 0) this.report(pos, "semantic", "At least one channel must be specified");
    if (p.ibgp) return;
    for (const c of channels) {
      if (!c.opts.some((o) => o.k === "import") || !c.opts.some((o) => o.k === "export")) {
        this.report(c.pos, "semantic", "RFC 8212: no filter on eBGP channel, defaulting to none", "warning");
      }
    }
  }

  // ---- filter bodies ----

  private typeTy(t: TypeName, pos: Pos): Ty {
    const ty = TYPES[t];
    if (ty === null) {
      this.report(pos, "unsupported", `type ${t} is not supported by the game`);
      return "any";
    }
    if (COMMUNITY_TYPES.has(ty)) this.lockCommunities(pos, `type ${t} is`);
    return ty;
  }

  private functionBody(f: FunctionDecl): void {
    const scope = new Scope(null);
    for (const p of f.params) scope.vars.set(p.name, this.typeTy(p.type, p.pos));
    if (f.ret !== null) this.typeTy(f.ret, f.namePos);
    this.stmts(f.body, scope, { fn: f, constant: false });
  }

  private stmts(list: readonly Stmt[], scope: Scope, cx: Cx): void {
    for (const s of list) this.stmt(s, scope, cx);
  }

  private stmt(s: Stmt, scope: Scope, cx: Cx): void {
    switch (s.k) {
      case "if": {
        const t = this.ty(s.cond, scope, cx);
        if (!compat("bool", t)) this.mismatch(s.cond.pos, "condition", "bool", t);
        this.stmt(s.then, new Scope(scope), cx);
        if (s.else !== null) this.stmt(s.else, new Scope(scope), cx);
        return;
      }
      case "block":
        return this.stmts(s.body, new Scope(scope), cx);
      case "case":
        return this.caseStmt(s, scope, cx);
      case "accept":
      case "reject":
        if (s.msg !== null) this.ty(s.msg, scope, cx);
        return;
      case "return": {
        if (cx.fn === null) return this.report(s.pos, "semantic", "return is not allowed in filters");
        const got = s.e === null ? null : this.ty(s.e, scope, cx);
        if (cx.fn.ret === null) return;
        const want = TYPES[cx.fn.ret] ?? "any";
        if (got === null || !compat(want, got)) this.report(s.pos, "semantic", `Type mismatch: ${cx.fn.name} returns ${show(want)}, got ${got === null ? "void" : show(got)}`);
        return;
      }
      case "print":
        for (const a of s.args) this.ty(a, scope, cx);
        return;
      case "assign": {
        const want = this.target(s.name, s.pos, scope);
        const got = this.ty(s.e, scope, cx);
        if (want !== null && !compat(want, got)) this.mismatch(s.e.pos, s.name, want, got);
        return;
      }
      case "methodStmt": {
        const t = this.target(s.target, s.pos, scope);
        if (t === null) {
          for (const a of s.args) this.ty(a, scope, cx);
          return;
        }
        if (s.name === "empty") {
          if (t !== "any" && t !== "bgppath" && t !== "clist" && t !== "lclist") this.report(s.pos, "semantic", `.empty requires bgppath, clist or lclist, got ${show(t)}`);
          return;
        }
        this.methodTy(t, s.name, s.args, s.pos, scope, cx);
        return;
      }
      case "call":
        this.callTy(s.name, s.args, s.pos, scope, cx);
        return;
      case "decl": {
        const t = this.typeTy(s.type, s.pos);
        if (scope.vars.has(s.name)) this.report(s.pos, "semantic", `Duplicate variable ${s.name}`);
        if (s.init !== null) {
          const got = this.ty(s.init, scope, cx);
          if (!compat(t, got)) this.mismatch(s.init.pos, s.name, t, got);
        }
        scope.vars.set(s.name, t);
        return;
      }
      case "for":
        // BIRD 2 has `for` loops (user guide §5.4); the game's filter language has none.
        return this.report(s.pos, "unsupported", "loops are not supported by the game");
    }
  }

  private caseStmt(s: Extract<Stmt, { k: "case" }>, scope: Scope, cx: Cx): void {
    const et = this.ty(s.e, scope, cx);
    for (const arm of s.arms) {
      if (arm.labels.some((l) => l.k === "prefix")) {
        // "prefix type ... can be used in sets but not in case structure" (BIRD 2 user guide §5.4).
        this.report(arm.pos, "semantic", "Prefixes are not allowed in case labels");
      } else {
        const lt = this.setTy(arm, arm.labels, arm.pos);
        const v = this.symbols.sets.get(arm);
        const want: Ty | null = et === "int" ? "int set" : et === "pair" ? "pair set" : et === "lc" ? "lc set" : et === "enum" || et.startsWith("enum:") ? "enum set" : null;
        const kindOk = v?.t !== "enum set" || !et.startsWith("enum:") || et === `enum:${v.kind}`;
        if (et !== "any" && lt !== "any" && (want !== lt || !kindOk)) {
          this.report(arm.pos, "semantic", `Type mismatch: case labels are ${lt}, expression is ${show(et)}`);
        }
      }
      this.stmts(arm.body, new Scope(scope), cx);
    }
    if (s.else !== null) this.stmts(s.else, new Scope(scope), cx);
  }

  /** Type of an assignment target, or null when it cannot be assigned (already reported). */
  private target(name: string, pos: Pos, scope: Scope): Ty | null {
    const v = scope.find(name);
    if (v !== undefined) return v;
    if (this.constTypes.has(name)) {
      this.report(pos, "semantic", `Cannot assign to constant ${name}`);
      return null;
    }
    const a = own(ATTRS, name);
    if (a !== undefined) {
      if (a.write === "ro") this.report(pos, "semantic", `Attribute ${name} is read-only`);
      else if (a.write === "unsupported") this.report(pos, "unsupported", `modifying ${name} is not supported by the game`);
      else {
        if (a.community) this.lockCommunities(pos, `${name} is`);
        return a.ty;
      }
      return null;
    }
    if (OTHER_ATTRS.has(name)) this.report(pos, "unsupported", `attribute ${name} is not supported by the game`);
    else this.report(pos, "semantic", `Unknown symbol ${name}`);
    return null;
  }

  // ---- expressions ----

  private ty(e: Expr, scope: Scope, cx: Cx): Ty {
    switch (e.k) {
      case "num": return "int";
      case "bool": return "bool";
      case "ip": return "ip";
      case "prefix": return "prefix";
      case "str": return "string";
      case "empty":
        if (e.t !== "bgppath") this.lockCommunities(e.pos, "empty community lists are");
        return e.t;
      case "pair":
      case "lc":
        this.lockCommunities(e.pos, e.k === "pair" ? "pair literals are" : "large community literals are");
        for (const part of e.k === "pair" ? [e.a, e.b] : [e.a, e.b, e.c]) {
          const t = this.ty(part, scope, cx);
          if (!compat("int", t)) this.mismatch(part.pos, `${e.k} component`, "int", t);
        }
        return e.k;
      case "set": return this.setTy(e, e.items, e.pos);
      case "mask":
        for (const m of e.items) {
          const parts = m.k === "asn" ? [m.e] : m.k === "range" ? [m.lo, m.hi] : [];
          for (const part of parts) {
            const t = this.ty(part, scope, cx);
            if (!compat("int", t)) this.mismatch(part.pos, "path mask item", "int", t);
          }
          if (m.k === "set") {
            const t = this.ty(m.set, scope, cx);
            if (!compat("int set", t)) this.mismatch(m.pos, "path mask item", "int set", t);
          }
        }
        return "bgpmask";
      case "name": return this.nameTy(e.name, e.pos, scope, cx);
      case "unary": {
        const want: Ty = e.op === "!" ? "bool" : "int";
        const t = this.ty(e.e, scope, cx);
        if (!compat(want, t)) this.mismatch(e.e.pos, `operand of ${e.op}`, want, t);
        return want;
      }
      case "binary": return this.binaryTy(e, scope, cx);
      case "prop": {
        const rt = this.ty(e.e, scope, cx);
        if (rt === "any") return "any";
        if (e.name === "empty") {
          this.report(e.pos, "semantic", ".empty can't be used as a value");
          return "any";
        }
        const t = own(PROPS, rt) === undefined ? undefined : own(PROPS[rt]!, e.name);
        if (t !== undefined) return t;
        if (OTHER_PROPS.has(e.name)) this.report(e.pos, "unsupported", `.${e.name} is not supported by the game`);
        else this.report(e.pos, "semantic", `Unknown property .${e.name} of ${show(rt)}`);
        return "any";
      }
      case "method": return this.methodTy(this.ty(e.e, scope, cx), e.name, e.args, e.pos, scope, cx);
      case "call": return this.callTy(e.name, e.args, e.pos, scope, cx);
    }
  }

  private nameTy(name: string, pos: Pos, scope: Scope, cx: Cx): Ty {
    const v = scope.find(name);
    if (v !== undefined) return v;
    const c = this.constTypes.get(name);
    if (c !== undefined) return c;
    const a = own(ATTRS, name);
    if (a !== undefined) {
      if (cx.constant) {
        this.report(pos, "semantic", `${name} is not a constant`);
        return "any";
      }
      if (a.community) this.lockCommunities(pos, `${name} is`);
      return a.ty;
    }
    if (OTHER_ATTRS.has(name)) {
      this.report(pos, "unsupported", `attribute ${name} is not supported by the game`);
      return "any";
    }
    const kind = own(ENUMS, name);
    if (kind !== undefined) return `enum:${kind}`;
    if (this.symbols.roaTables.some((r) => r.name === name)) return "roatable";
    this.report(pos, "semantic", `Unknown symbol ${name}`);
    return "any";
  }

  private binaryTy(e: Extract<Expr, { k: "binary" }>, scope: Scope, cx: Cx): Ty {
    const l = this.ty(e.l, scope, cx);
    const r = this.ty(e.r, scope, cx);
    switch (e.op) {
      case "&&":
      case "||":
      case "+":
      case "-":
      case "*":
      case "/": {
        const want: Ty = e.op === "&&" || e.op === "||" ? "bool" : "int";
        if (!compat(want, l)) this.mismatch(e.l.pos, `operand of ${e.op}`, want, l);
        if (!compat(want, r)) this.mismatch(e.r.pos, `operand of ${e.op}`, want, r);
        return want;
      }
      case "=":
      case "!=":
        if (!compat(l, r)) this.report(e.pos, "semantic", `Incompatible types for ${e.op}: ${show(l)} and ${show(r)}`);
        return "bool";
      case "<":
      case ">":
      case "<=":
      case ">=":
        if (!compat(l, r) || !orderedType(l) || !orderedType(r)) this.report(e.pos, "semantic", `Incompatible types for ${e.op}: ${show(l)} and ${show(r)}`);
        return "bool";
      case "~":
      case "!~":
        if (!matchTypesOk(l, r)) this.report(e.pos, "semantic", `Incompatible types for ${e.op}: ${show(l)} and ${show(r)}`);
        return "bool";
    }
  }

  private methodTy(rt: Ty, name: string, args: readonly Expr[], pos: Pos, scope: Scope, cx: Cx): Ty {
    const ats = args.map((a) => this.ty(a, scope, cx));
    if (rt === "any") return "any";
    const accepted = own(METHODS, rt) === undefined ? undefined : own(METHODS[rt]!, name);
    if (accepted === undefined) {
      this.report(pos, "semantic", `Unknown method .${name} of ${show(rt)}`);
      return "any";
    }
    if (args.length !== 1) this.report(pos, "semantic", `Method .${name} takes 1 argument, ${args.length} given`);
    else if (!accepted.some((t) => compat(t, ats[0]!))) this.mismatch(args[0]!.pos, `argument 1 of ${rt}.${name}`, accepted, ats[0]!);
    return rt;
  }

  private callTy(name: string, args: readonly Expr[], pos: Pos, scope: Scope, cx: Cx): Ty {
    if (cx.constant) {
      this.report(pos, "semantic", `${name}() is not a constant`);
      return "any";
    }
    if (name === "defined") {
      const a = args[0];
      if (args.length !== 1 || a?.k !== "name" || own(ATTRS, a.name) === undefined) this.report(pos, "semantic", "defined() requires an attribute");
      else this.ty(a, scope, cx);
      return "bool";
    }
    if (name === "roa_check") {
      if (this.opts.locked.rpki) this.report(pos, "locked", "roa_check is locked: RPKI is not available yet");
      const [table, net, asn] = args;
      if (args.length !== 1 && args.length !== 3) this.report(pos, "semantic", `roa_check() takes 1 or 3 arguments, ${args.length} given`);
      if (table !== undefined) {
        if (table.k !== "name" || !this.symbols.roaTables.some((r) => r.name === table.name)) {
          this.report(table.pos, "semantic", `Unknown table ${table.k === "name" ? table.name : "in roa_check()"}`);
        }
      }
      if (net !== undefined) {
        const t = this.ty(net, scope, cx);
        if (!compat("prefix", t)) this.mismatch(net.pos, "argument 2 of roa_check", "prefix", t);
      }
      if (asn !== undefined) {
        const t = this.ty(asn, scope, cx);
        if (!compat("int", t)) this.mismatch(asn.pos, "argument 3 of roa_check", "int", t);
      }
      return "enum:roa";
    }
    if (OTHER_FUNCS.has(name)) {
      this.report(pos, "unsupported", `${name}() is not supported by the game`);
      return "any";
    }
    const f = this.symbols.functions.get(name);
    const ats = args.map((a) => this.ty(a, scope, cx));
    if (f === undefined) {
      this.report(pos, "semantic", `Unknown function ${name}`);
      return "any";
    }
    if (args.length !== f.params.length) {
      this.report(pos, "semantic", `Function ${name} takes ${plural(f.params.length, "argument")}, ${args.length} given`);
    } else {
      f.params.forEach((p, k) => {
        const want = TYPES[p.type] ?? "any";
        if (!compat(want, ats[k]!)) this.mismatch(args[k]!.pos, `argument ${k + 1} of ${name}`, want, ats[k]!);
      });
    }
    return f.ret === null ? "any" : (TYPES[f.ret] ?? "any");
  }

  /** Set literals and case labels are constants (BIRD 2 user guide §5.2): evaluate them once here. */
  private setTy(key: Expr | CaseArm, items: readonly SetItem[], pos: Pos): Ty {
    const errors = this.diagnostics.length;
    const scope = new Scope(null);
    for (const i of items) {
      if (i.k === "scalar") {
        this.ty(i.lo, scope, CONST_CX);
        if (i.hi !== null) this.ty(i.hi, scope, CONST_CX);
      } else if (i.k === "pair" || i.k === "lc") {
        this.lockCommunities(i.pos, i.k === "pair" ? "pair literals are" : "large community literals are");
        for (const p of i.k === "pair" ? [i.a, i.b] : [i.a, i.b, i.c]) {
          if (p.k === "val") this.ty(p.e, scope, CONST_CX);
          if (p.k === "range") {
            this.ty(p.lo, scope, CONST_CX);
            this.ty(p.hi, scope, CONST_CX);
          }
        }
      }
    }
    if (this.diagnostics.slice(errors).some((d) => d.severity === "error" && d.kind !== "locked")) return "any";
    try {
      const v = evalSet(items, this.symbols);
      this.symbols.sets.set(key, v);
      return typeOf(v);
    } catch (e) {
      if (!(e instanceof FilterError)) throw e;
      this.report(pos, "semantic", e.message);
      return "any";
    }
  }
}
