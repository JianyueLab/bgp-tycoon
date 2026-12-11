import type { IpAddr, LimitAction, LimitDir } from "@bgp-tycoon/net";
import { fail, lex, type IncludeSource, type Pos, type Token } from "./lexer.ts";

// ---------------------------------------------------------------- AST

export type NumExpr = { k: "num"; v: number; pos: Pos } | { k: "sym"; name: string; pos: Pos };
export type IpExpr = { k: "ip"; v: IpAddr; pos: Pos } | { k: "sym"; name: string; pos: Pos };
/** One prefix-set entry: prefixes sharing the first `len` bits of `addr`, of length `low..high` (BIRD semantics). */
export interface PrefixItem {
  addr: IpAddr;
  len: number;
  low: number;
  high: number;
  pos: Pos;
}
export type PathTok = { k: "asn"; e: NumExpr } | { k: "any" } | { k: "one" };

/** One part of a community tuple: `*`, a value, or a range `a..b` (the last two only when matching). */
export type SetPart = { k: "any" } | { k: "expr"; e: Expr } | { k: "range"; lo: Expr; hi: Expr };

/** An entry of `[ … ]` or a case label. */
export type SetItem =
  | { k: "prefix"; item: PrefixItem; pos: Pos }
  | { k: "tuple"; parts: SetPart[]; pos: Pos }
  | { k: "value"; e: Expr; pos: Pos }
  | { k: "range"; lo: Expr; hi: Expr; pos: Pos };

/** Right-hand side of `define`. */
export type Value =
  | { k: "num"; v: number; pos: Pos }
  | { k: "ip"; v: IpAddr; pos: Pos }
  /** A single prefix: `net ~ P` means "net is a subnet of P". */
  | { k: "prefix"; addr: IpAddr; len: number; pos: Pos }
  | { k: "prefixSet"; items: PrefixItem[]; pos: Pos }
  | { k: "pairSet"; tuples: { parts: SetPart[]; pos: Pos }[]; pos: Pos }
  | { k: "path"; pattern: PathTok[]; pos: Pos };

export type CmpOp = "=" | "!=" | "<" | ">" | "<=" | ">=";

export type Expr =
  | { k: "num"; v: number; pos: Pos }
  | { k: "ip"; v: IpAddr; pos: Pos }
  | { k: "prefix"; addr: IpAddr; len: number; pos: Pos }
  | { k: "str"; v: string; pos: Pos }
  /** A variable, constant, attribute, enum constant, `true` or `false`. */
  | { k: "sym"; name: string; pos: Pos }
  /** `.len`, `.ip`, `.first`, `.last` …; `pos` is the method name. */
  | { k: "dot"; e: Expr; name: string; pos: Pos }
  /** `(a, b)` or `(a, b, c)`. */
  | { k: "tuple"; parts: SetPart[]; pos: Pos }
  | { k: "set"; items: SetItem[]; pos: Pos }
  | { k: "mask"; toks: PathTok[]; pos: Pos }
  /** `pos` is the operator. */
  | { k: "bin"; op: CmpOp | "~" | "!~" | "&&" | "||"; a: Expr; b: Expr; pos: Pos }
  | { k: "not"; a: Expr; pos: Pos }
  | { k: "call"; name: string; args: Expr[]; pos: Pos }
  /** `-empty-` (a list) or `+empty+` (a path). */
  | { k: "empty"; list: "clist" | "path"; pos: Pos };

export interface CaseArm {
  pos: Pos;
  labels: SetItem[];
  body: FStmt[];
}

export type FStmt =
  | { k: "if"; pos: Pos; cond: Expr; then: FStmt[]; else: FStmt[] | null }
  | { k: "case"; pos: Pos; e: Expr; arms: CaseArm[]; else: FStmt[] | null }
  | { k: "term"; pos: Pos; v: "accept" | "reject" }
  | { k: "decl"; pos: Pos; type: string; name: string; init: Expr | null }
  | { k: "assign"; pos: Pos; name: string; e: Expr }
  /** `target.m(args)`; `mpos` is the method name. */
  | { k: "method"; pos: Pos; target: string; m: string; mpos: Pos; args: Expr[] }
  | { k: "call"; pos: Pos; name: string; args: Expr[] }
  | { k: "return"; pos: Pos; e: Expr | null }
  | { k: "print"; pos: Pos; args: Expr[]; newline: boolean };

export interface Param {
  type: string;
  name: string;
  pos: Pos;
}

export type PolicyExpr =
  | { k: "all" | "none"; pos: Pos }
  | { k: "filter"; name: string; pos: Pos }
  | { k: "inline"; body: FStmt[]; pos: Pos }
  | { k: "where"; cond: Expr; pos: Pos };

export type ChannelOpt =
  | { k: "import" | "export"; policy: PolicyExpr; pos: Pos }
  | { k: "nextHopSelf"; pos: Pos }
  | { k: "keepFiltered"; on: boolean; pos: Pos }
  /** `receive|import|export limit (N [action A] | off)`; `max` null for off. BIRD's default action is disable. */
  | { k: "limit"; dir: LimitDir; max: NumExpr | null; action: LimitAction; pos: Pos }
  /** `add paths switch|rx|tx` (BGP channels); `mode` null for off. */
  | { k: "addPaths"; mode: "rx" | "tx" | "both" | null; pos: Pos }
  /** `merge paths [switch] [limit N]` (kernel channels only); `limit` null for the default. */
  | { k: "merge"; on: boolean; limit: number | null; pos: Pos };

export interface OspfIfaceAst {
  pos: Pos;
  patterns: { v: string; pos: Pos }[];
  cost: number | null;
  stub: boolean | null;
  priority: number | null;
  /** `ecmp weight N`. */
  weight: number | null;
  /** `authentication none|simple|cryptographic`. */
  auth: { type: "none" | "simple" | "cryptographic"; pos: Pos } | null;
  /** `password "TEXT" [{ id N; … }]`, in order. */
  passwords: { v: string; id: number | null }[];
}

export type ProtoItem =
  | { k: "channel"; af: 4 | 6; pos: Pos; opts: ChannelOpt[] }
  | { k: "interfaces"; pos: Pos; patterns: { v: string; pos: Pos }[] }
  /** `vias`: every gateway of a `via` route with its `weight` (null: the default). */
  | { k: "route"; pos: Pos; net: { addr: IpAddr; len: number; pos: Pos }; kind: "via" | "blackhole" | "unreachable"; vias: { via: IpExpr; weight: number | null }[] }
  /** OSPF `ecmp switch [limit N]`. */
  | { k: "ecmp"; pos: Pos; on: boolean; limit: number | null }
  /** Kernel protocol `merge paths switch [limit N]`. */
  | { k: "merge"; pos: Pos; on: boolean; limit: number | null }
  /** `type` null: a normal area. */
  | { k: "area"; pos: Pos; id: number; ifaces: OspfIfaceAst[]; type: "stub" | "nssa" | null; summary: boolean; defaultCost: number | null; translator: boolean; vlinks: { id: number; pos: Pos }[] }
  | { k: "local"; pos: Pos; addr: IpExpr | null; as: NumExpr | null }
  /** `range`: `neighbor range PREFIX` (then `addr` is the range's address); `iface`: `neighbor ADDR%IFACE`. */
  | { k: "neighbor"; pos: Pos; addr: IpExpr; as: NumExpr | null; kind: "as" | "internal" | "external" | null; range: { addr: IpAddr; len: number; pos: Pos } | null; iface: string | null }
  /** BGP `interface "NAME"`. */
  | { k: "iface"; pos: Pos; name: string }
  /** BGP `dynamic name "TEXT"`. */
  | { k: "dynamicName"; pos: Pos; name: string }
  /** BGP `default bgp_local_pref N`. */
  | { k: "defaultLocalPref"; pos: Pos; value: number }
  | { k: "source"; pos: Pos; addr: IpExpr }
  | { k: "multihop"; pos: Pos; on: boolean }
  | { k: "rrClient"; pos: Pos; on: boolean }
  | { k: "rsClient"; pos: Pos; on: boolean }
  | { k: "passive"; pos: Pos; on: boolean }
  /** `allow local as [n]`; `n` null without a number. */
  | { k: "allowLocalAs"; pos: Pos; n: number | null }
  | { k: "disableAfterError"; pos: Pos; on: boolean }
  /** `confederation ASN`. */
  | { k: "confederation"; pos: Pos; as: NumExpr }
  | { k: "confedMember"; pos: Pos; on: boolean }
  /** RPKI: `roa4 [{ table T; }]`; `table: null` uses the first table of that type. */
  | { k: "roaChannel"; af: 4 | 6; pos: Pos; table: { name: string; pos: Pos } | null }
  | { k: "remote"; pos: Pos; addr: IpExpr; port: number | null }
  | { k: "port"; pos: Pos; port: number }
  /** RPKI: `local address IP`, the source of the RTR connection. */
  | { k: "localAddress"; pos: Pos; addr: IpExpr }
  | { k: "timer"; pos: Pos; which: "retry" | "refresh" | "expire"; keep: boolean; value: number };

export type ProtoType = "device" | "direct" | "kernel" | "static" | "ospf" | "bgp" | "rpki";

export type Stmt =
  | { k: "routerId"; pos: Pos; value: IpExpr }
  | { k: "define"; pos: Pos; name: string; value: Value }
  | {
      k: "protocol";
      pos: Pos;
      template: boolean;
      proto: ProtoType;
      version: 2 | 3;
      name: string | null;
      namePos: Pos;
      from: { name: string; pos: Pos } | null;
      items: ProtoItem[];
    }
  | { k: "filter"; pos: Pos; name: string; body: FStmt[] }
  | { k: "function"; pos: Pos; name: string; params: Param[]; ret: { type: string; pos: Pos } | null; body: FStmt[] }
  /** `roa4 table NAME;` / `roa6 table NAME;` */
  | { k: "table"; pos: Pos; af: 4 | 6; name: string };

// ---------------------------------------------------------------- vocabulary

/** `table[key]` for the table's own keys only: words from the config must never find `Object.prototype` members. */
export const lookup = <V>(table: Readonly<Record<string, V>>, key: string): V | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/** Real BIRD constructs the game does not model; reported as `unsupported`, never as syntax errors. */
const UNSUPPORTED_TOP: Record<string, string> = {
  ipv4: "custom routing tables",
  ipv6: "custom routing tables",
  attribute: "custom attributes",
  eval: "eval",
  hostname: "hostname",
  mrtdump: "mrtdump",
  graceful: "graceful restart",
  cli: "cli sockets",
  threads: "threads",
  mpls: "MPLS",
  vpn4: "VPN tables",
  vpn6: "VPN tables",
  flow4: "flowspec",
  flow6: "flowspec",
};
const UNSUPPORTED_PROTOCOLS = new Set(["rip", "babel", "bfd", "pipe", "radv", "mrt", "perf", "aggregator", "l3vpn", "bmp"]);
const PROTO_TYPES = new Set<string>(["device", "direct", "kernel", "static", "ospf", "bgp", "rpki"]);
/** BIRD's `ROA_*` enum constants. */
export const ROA_STATES: Record<string, "valid" | "invalid" | "unknown"> = { ROA_VALID: "valid", ROA_INVALID: "invalid", ROA_UNKNOWN: "unknown" };
const LIMIT_ACTIONS: readonly LimitAction[] = ["warn", "block", "restart", "disable"];
/** Route attributes and accessors that exist in BIRD but are outside the policy model. */
const UNSUPPORTED_ATTRS = new Set([
  "bgp_ext_community",
  "bgp_atomic_aggr",
  "bgp_aggregator",
  "bgp_originator_id",
  "bgp_cluster_list",
  "bgp_otc",
  "preference",
  "dest",
  "ifindex",
  "from",
  "scope",
  "weight",
  "igp_metric",
  "ospf_metric1",
  "ospf_metric2",
  "ospf_tag",
  "ospf_router_id",
  "krt_prefsrc",
  "krt_metric",
  "krt_realm",
  "aspa_check",
  "unset",
  "mpls_label",
]);
const LOCAL_TYPES = new Set(["int", "bool", "ip", "prefix", "pair", "quad", "string", "bgppath", "bgpmask", "clist", "eclist", "lclist", "enum", "rd"]);
const CMP_OPS = new Set(["=", "==", "!=", "<", ">", "<=", ">=", "~", "!~"]);
const PROTOCOL_IGNORED = new Set(["description", "debug", "mrtdump"]);
const BGP_IGNORED = new Set([
  "hold",
  "keepalive",
  "connect",
  "startup",
  "graceful",
  "long",
  "enable",
  "interpret",
  "prefer",
  "deterministic",
  "advertise",
  "capabilities",
  "error",
  "strict",
  "ttl",
  "check",
  "min",
]);
const BGP_UNSUPPORTED: Record<string, string> = {
  password: "BGP passwords",
  bfd: "BFD",
  igp: "igp table",
  vrf: "VRFs",
  disabled: "disabled protocols",
  router: "per-protocol router id",
  route: "route limits",
  gateway: "gateway selection",
};
const CHANNEL_IGNORED = new Set(["gateway", "extended", "missing", "secondary", "rpki", "aigp", "mandatory", "require"]);
const OSPF_IFACE_IGNORED = new Set(["type", "hello", "dead", "retransmit", "wait", "poll", "transmit", "rx", "tx", "link", "real", "check", "strict"]);
const OSPF_IFACE_UNSUPPORTED: Record<string, string> = { bfd: "BFD", neighbors: "OSPF neighbor lists" };
const OSPF_IGNORED = new Set(["rfc1583compat", "rfc5838", "tick", "merge", "instance", "stub", "graceful"]);

// ---------------------------------------------------------------- parser

const describe = (t: Token): string => (t.t === "eof" ? "end of file" : `'${t.text}'`);

class Parser {
  i = 0;
  constructor(readonly toks: Token[]) {}

  peek(n = 0): Token {
    return this.toks[Math.min(this.i + n, this.toks.length - 1)]!;
  }
  next(): Token {
    const t = this.peek();
    if (t.t !== "eof") this.i++;
    return t;
  }
  isP(v: string, n = 0): boolean {
    const t = this.peek(n);
    return t.t === "punct" && t.v === v;
  }
  isW(v: string, n = 0): boolean {
    const t = this.peek(n);
    return t.t === "sym" && t.v === v;
  }
  unexpected(t: Token = this.peek(), expecting?: string): never {
    return fail(t, `syntax error, unexpected ${describe(t)}${expecting ? `, expecting ${expecting}` : ""}`, "syntax");
  }
  punct(v: string): Token {
    if (!this.isP(v)) this.unexpected(this.peek(), `'${v}'`);
    return this.next();
  }
  word(v: string): Token {
    if (!this.isW(v)) this.unexpected(this.peek(), v.toUpperCase());
    return this.next();
  }
  optP(v: string): boolean {
    if (!this.isP(v)) return false;
    this.next();
    return true;
  }
  optW(v: string): boolean {
    if (!this.isW(v)) return false;
    this.next();
    return true;
  }
  sym(): Token & { t: "sym" } {
    const t = this.peek();
    if (t.t !== "sym") this.unexpected(t, "symbol");
    this.next();
    return t as Token & { t: "sym" };
  }
  str(): Token & { t: "str" } {
    const t = this.peek();
    if (t.t !== "str") this.unexpected(t, "string");
    this.next();
    return t as Token & { t: "str" };
  }
  unsupported(t: Token, what: string): never {
    return fail(t, `${what}: not supported by the game`, "unsupported");
  }
  /** Skips an option up to and including its `;` (or a `{…}` block with optional `;`). */
  skipOption(): void {
    let depth = 0;
    for (;;) {
      const t = this.next();
      if (t.t === "eof") this.unexpected(t);
      if (t.t !== "punct") continue;
      if (t.v === "{") depth++;
      else if (t.v === "}") {
        depth--;
        if (depth === 0) {
          this.optP(";");
          return;
        }
        if (depth < 0) this.unexpected(t);
      } else if (t.v === ";" && depth === 0) return;
    }
  }
  yesNo(): boolean {
    if (this.optW("yes") || this.optW("on")) return true;
    if (this.optW("no") || this.optW("off")) return false;
    return true;
  }
  /**
   * `merge paths [switch] [limit N]` (`merge`: BIRD checks 1–255) or `ecmp [switch] [limit N]`, after the keyword(s),
   * up to `;` (not consumed).
   */
  switchLimit(merge: boolean): { on: boolean; limit: number | null } {
    const on = this.yesNo();
    let limit: number | null = null;
    if (this.optW("limit")) {
      const t = this.peek();
      limit = this.rawNum();
      if (merge && (limit < 1 || limit > 255)) fail(t, "Merge paths limit must be in range 1-255");
    }
    return { on, limit };
  }
  /** `weight N` of an ECMP next hop (BIRD: 1–256). */
  weight(what: string): number {
    const t = this.peek();
    const v = this.rawNum();
    if (v < 1 || v > 256) fail(t, `${what} must be in range 1-256`);
    return v;
  }

  num(): NumExpr {
    const t = this.peek();
    if (t.t === "num") {
      this.next();
      return { k: "num", v: t.v, pos: t };
    }
    if (t.t === "sym") {
      this.next();
      return { k: "sym", name: t.v, pos: t };
    }
    return this.unexpected(t, "number");
  }
  rawNum(): number {
    const t = this.peek();
    if (t.t !== "num") this.unexpected(t, "number");
    this.next();
    return (t as Token & { t: "num" }).v;
  }
  ip(): IpExpr {
    const t = this.peek();
    if (t.t === "ip") {
      this.next();
      return { k: "ip", v: t.v, pos: t };
    }
    if (t.t === "sym") {
      this.next();
      return { k: "sym", name: t.v, pos: t };
    }
    return this.unexpected(t, "IP address");
  }

  // ------------------------------------------------ top level

  config(): Stmt[] {
    const out: Stmt[] = [];
    while (this.peek().t !== "eof") {
      // An empty statement is valid BIRD, e.g. `filter f { … };`.
      if (this.optP(";")) continue;
      const s = this.top();
      if (s) out.push(s);
    }
    return out;
  }

  top(): Stmt | null {
    const t = this.peek();
    if (t.t !== "sym") return this.unexpected(t);
    switch (t.v) {
      case "router": {
        this.next();
        this.word("id");
        if (this.isW("from")) this.unsupported(this.peek(), "router id from");
        const value = this.ip();
        this.punct(";");
        return { k: "routerId", pos: t, value };
      }
      case "define": {
        this.next();
        const name = this.sym();
        this.punct("=");
        const value = this.value();
        this.punct(";");
        return { k: "define", pos: name, name: name.v, value };
      }
      case "protocol":
      case "template":
        return this.protocol();
      case "filter": {
        this.next();
        const name = this.sym();
        const decls = this.headerDecls();
        return { k: "filter", pos: name, name: name.v, body: [...decls, ...this.block()] };
      }
      case "function": {
        this.next();
        const name = this.sym();
        this.punct("(");
        const params: Param[] = [];
        if (!this.isP(")")) {
          do {
            const t = this.peek();
            if (t.t !== "sym" || !LOCAL_TYPES.has(t.v)) this.unexpected(t, "type");
            this.next();
            const n = this.sym();
            params.push({ type: t.text, name: n.v, pos: n });
          } while (this.optP(",") || this.optP(";"));
        }
        this.punct(")");
        let ret: { type: string; pos: Pos } | null = null;
        if (this.optP("->")) {
          const t = this.sym();
          ret = { type: t.v, pos: t };
        }
        const decls = this.headerDecls();
        return { k: "function", pos: name, name: name.v, params, ret, body: [...decls, ...this.block()] };
      }
      case "roa4":
      case "roa6": {
        this.next();
        this.word("table");
        const name = this.sym();
        this.optW("sorted");
        if (this.isP("{")) this.skipOption();
        return { k: "table", pos: name, af: t.v === "roa4" ? 4 : 6, name: name.v };
      }
      case "log":
      case "debug":
      case "timeformat":
      case "watchdog":
        this.next();
        this.skipOption();
        return null;
      default: {
        // The lexer takes `include "FILE";` at the start of a line; anything else is a syntax error, as in BIRD.
        if (t.v === "include") fail(t, `syntax error, unexpected 'include'; write include "FILE"; on a line of its own`, "syntax");
        const what = lookup(UNSUPPORTED_TOP, t.v);
        if (what) this.unsupported(t, what);
        return this.unexpected(t);
      }
    }
  }

  value(): Value {
    const t = this.peek();
    let v: Value;
    if (t.t === "num") v = { k: "num", v: this.rawNum(), pos: t };
    else if (t.t === "ip") {
      this.next();
      v = { k: "ip", v: t.v, pos: t };
    } else if (this.isP("[=")) v = { k: "path", pattern: this.pathPattern(), pos: t };
    else if (this.isP("[")) {
      this.next();
      const items: SetItem[] = [];
      do items.push(this.setItem());
      while (this.optP(","));
      this.punct("]");
      if (items.every((i) => i.k === "prefix")) v = { k: "prefixSet", items: items.map((i) => (i as SetItem & { k: "prefix" }).item), pos: t };
      else if (items.every((i) => i.k === "tuple")) v = { k: "pairSet", tuples: items.map((i) => ({ parts: (i as SetItem & { k: "tuple" }).parts, pos: i.pos })), pos: t };
      else return this.unsupported(t, "constant sets of this kind");
    } else if (this.isP("(")) v = { k: "pairSet", tuples: [{ parts: this.tupleParts(), pos: t }], pos: t };
    else if (t.t === "prefix" && !["+", "-", "{"].some((op) => this.isP(op, 1))) {
      this.next();
      v = { k: "prefix", addr: t.addr, len: t.len, pos: t };
    } else if (t.t === "prefix") v = { k: "prefixSet", items: [this.prefixItem()], pos: t };
    else if (t.t === "str") return this.unsupported(t, "string constants");
    else return this.unexpected(t);
    if (["+", "-", "*", "/"].some((op) => this.isP(op))) this.unsupported(this.peek(), "constant expressions");
    return v;
  }

  protocol(): Stmt {
    const kw = this.next();
    const template = kw.text === "template";
    const typeTok = this.sym();
    if (UNSUPPORTED_PROTOCOLS.has(typeTok.v)) this.unsupported(typeTok, `protocol ${typeTok.v}`);
    if (!PROTO_TYPES.has(typeTok.v)) this.unexpected(typeTok);
    const proto = typeTok.v as ProtoType;
    let version: 2 | 3 = 2;
    if (proto === "ospf" && (this.isW("v2") || this.isW("v3"))) version = this.next().text === "v3" ? 3 : 2;
    let name: string | null = null;
    let namePos: Pos = typeTok;
    if (this.peek().t === "sym" && !this.isW("from")) {
      const n = this.sym();
      name = n.v;
      namePos = n;
    }
    if (template && name === null) this.unexpected(this.peek(), "template name");
    let from: { name: string; pos: Pos } | null = null;
    if (this.optW("from")) {
      const f = this.sym();
      from = { name: f.v, pos: f };
    }
    this.punct("{");
    const items: ProtoItem[] = [];
    while (!this.isP("}")) {
      const item = this.protoItem(proto, version);
      if (item) items.push(item);
    }
    this.punct("}");
    this.optP(";");
    return { k: "protocol", pos: typeTok, template, proto, version, name, namePos, from, items };
  }

  protoItem(proto: ProtoType, version: 2 | 3): ProtoItem | null {
    const t = this.peek();
    if (t.t !== "sym") return this.unexpected(t);
    if (PROTOCOL_IGNORED.has(t.v)) {
      this.skipOption();
      return null;
    }
    if (t.v === "roa4" || t.v === "roa6") {
      if (proto !== "rpki") fail(t, "Unsupported channel type");
      return this.roaChannel();
    }
    if (t.v === "ipv4" || t.v === "ipv6") {
      if (proto === "device") this.unexpected(t);
      if (proto === "rpki") fail(t, "Unsupported channel type");
      return this.channel(proto);
    }
    if (["vpn4", "vpn6", "flow4", "flow6", "mpls"].includes(t.v) || t.v.startsWith("ipv4_") || t.v.startsWith("ipv6_")) {
      this.unsupported(t, `${t.v} channels`);
    }
    if (t.v === "vrf" || t.v === "disabled") this.unsupported(t, t.v === "vrf" ? "VRFs" : "disabled protocols");
    switch (proto) {
      case "device":
        if (t.v === "scan" || t.v === "interface") {
          this.skipOption();
          return null;
        }
        return this.unexpected(t);
      case "kernel":
        if (t.v === "merge" && this.isW("paths", 1)) {
          this.next();
          this.next();
          const m = this.switchLimit(true);
          this.punct(";");
          return { k: "merge", pos: t, ...m };
        }
        if (["persist", "scan", "learn", "device", "kernel", "graceful", "metric"].includes(t.v)) {
          this.skipOption();
          return null;
        }
        return this.unexpected(t);
      case "direct":
        if (t.v === "interface") {
          this.next();
          const patterns = this.patterns();
          this.punct(";");
          return { k: "interfaces", pos: t, patterns };
        }
        if (t.v === "check") {
          this.skipOption();
          return null;
        }
        return this.unexpected(t);
      case "static":
        if (t.v === "route") return this.staticRoute();
        if (t.v === "check") {
          this.skipOption();
          return null;
        }
        if (t.v === "igp") this.unsupported(t, "igp table");
        return this.unexpected(t);
      case "ospf":
        if (t.v === "area") return this.area();
        if (t.v === "ecmp") {
          this.next();
          const m = this.switchLimit(false);
          this.punct(";");
          return { k: "ecmp", pos: t, ...m };
        }
        if (OSPF_IGNORED.has(t.v)) {
          this.skipOption();
          return null;
        }
        return this.unexpected(t);
      case "bgp":
        return this.bgpItem();
      case "rpki":
        return this.rpkiItem();
    }
  }

  u16(): number {
    const t = this.peek();
    const v = this.rawNum();
    if (v > 0xffff) fail(t, `Value ${v} out of range (0-65535)`);
    return v;
  }

  /** `protocol rpki` options (BIRD 2.15 proto/rpki/config.Y). */
  rpkiItem(): ProtoItem | null {
    const t = this.peek();
    switch (t.text) {
      case "remote": {
        this.next();
        if (this.peek().t === "str") this.unsupported(this.peek(), "RPKI cache host names");
        const addr = this.ip();
        const port = this.optW("port") ? this.u16() : null;
        this.punct(";");
        return { k: "remote", pos: t, addr, port };
      }
      case "port": {
        this.next();
        const port = this.u16();
        this.punct(";");
        return { k: "port", pos: t, port };
      }
      case "retry":
      case "refresh":
      case "expire": {
        this.next();
        const keep = this.optW("keep");
        const vt = this.peek();
        const value = this.rawNum();
        const [min, max, unit] = t.text === "retry" ? [1, 7200, "second"] : t.text === "refresh" ? [1, 86400, "second"] : [600, 172800, "seconds"];
        if (value < min) fail(vt, `Minimum allowed ${t.text} interval is ${min} ${unit}`);
        if (value > max) fail(vt, `Maximum allowed ${t.text} interval is ${max} seconds`);
        this.punct(";");
        return { k: "timer", pos: t, which: t.text as "retry" | "refresh" | "expire", keep, value };
      }
      case "transport": {
        this.next();
        if (this.isW("ssh")) this.unsupported(this.peek(), "RPKI over SSH");
        this.word("tcp");
        if (this.optP("{")) {
          if (!this.isP("}")) this.unsupported(this.peek(), "TCP-MD5 authentication of RPKI sessions");
          this.next();
        }
        this.punct(";");
        return null;
      }
      case "local": {
        this.next();
        this.word("address");
        const addr = this.ip();
        this.punct(";");
        return { k: "localAddress", pos: t, addr };
      }
      case "min":
      case "max":
        this.skipOption();
        return null;
      case "ignore":
        return this.unsupported(t, "ignore max length");
    }
    return this.unexpected(t);
  }

  /** `roa4 [{ table T; … }]` in a protocol rpki. */
  roaChannel(): ProtoItem {
    const t = this.next();
    const af = t.text === "roa4" ? 4 : 6;
    let table: { name: string; pos: Pos } | null = null;
    if (this.optP(";")) return { k: "roaChannel", af, pos: t, table };
    this.punct("{");
    while (!this.isP("}")) {
      const o = this.peek();
      if (o.t !== "sym") this.unexpected(o);
      if (o.text === "table") {
        this.next();
        const n = this.sym();
        table = { name: n.v, pos: n };
        this.punct(";");
      } else if ((o.text === "import" || o.text === "export") && !this.isW("keep", 1) && !this.isW("limit", 1)) {
        this.next();
        const pt = this.peek();
        const p = this.policy();
        if (p.k !== "all" && !(o.text === "export" && p.k === "none")) this.unsupported(pt, "filters on ROA channels");
        this.punct(";");
      } else if (o.text === "debug") this.skipOption();
      else this.unexpected(o);
    }
    this.punct("}");
    this.optP(";");
    return { k: "roaChannel", af, pos: t, table };
  }

  patterns(): { v: string; pos: Pos }[] {
    const out: { v: string; pos: Pos }[] = [];
    do {
      if (this.isP("-")) this.unsupported(this.peek(), "negative interface patterns");
      if (this.peek().t === "prefix") this.unsupported(this.peek(), "interface patterns by prefix");
      const s = this.str();
      out.push({ v: s.v, pos: s });
    } while (this.optP(","));
    return out;
  }

  channel(proto: ProtoType): ProtoItem {
    const t = this.next();
    const af = t.text === "ipv4" ? 4 : 6;
    const opts: ChannelOpt[] = [];
    if (this.optP(";")) return { k: "channel", af, pos: t, opts };
    this.punct("{");
    while (!this.isP("}")) {
      const o = this.peek();
      if (o.t !== "sym") this.unexpected(o);
      if ((o.text === "import" || o.text === "export") && !this.isW("keep", 1) && !this.isW("table", 1) && !this.isW("limit", 1)) {
        this.next();
        opts.push({ k: o.text as "import" | "export", policy: this.policy(), pos: o });
        this.punct(";");
      } else if (o.text === "next" && this.isW("hop", 1)) {
        this.next();
        this.next();
        if (proto !== "bgp") this.unexpected(o);
        if (!this.isW("self")) this.unsupported(this.peek(), `next hop ${this.peek().text}`);
        this.next();
        if (this.isW("ebgp") || this.isW("ibgp")) this.unsupported(this.peek(), `next hop self ${this.peek().text}`);
        this.punct(";");
        opts.push({ k: "nextHopSelf", pos: o });
      } else if (o.text === "table") {
        this.next();
        const name = this.sym();
        if (name.v !== `master${af}`) this.unsupported(name, "custom routing tables");
        this.punct(";");
      } else if (["import", "export", "receive"].includes(o.text) && this.isW("limit", 1)) {
        if (proto !== "bgp") this.unsupported(o, "route limits on non-BGP channels");
        this.next();
        this.next();
        let max: NumExpr | null = null;
        let action: LimitAction = "disable";
        if (!this.optW("off")) {
          max = this.num();
          if (this.optW("action")) {
            const a = this.peek();
            if (a.t !== "sym" || !LIMIT_ACTIONS.includes(a.v as LimitAction)) this.unexpected(a);
            this.next();
            action = a.v as LimitAction;
          }
        }
        this.punct(";");
        opts.push({ k: "limit", dir: o.text as LimitDir, max, action, pos: o });
      } else if (o.text === "import" && this.isW("table", 1)) {
        this.skipOption();
      } else if (o.text === "merge" && this.isW("paths", 1)) {
        this.next();
        this.next();
        if (proto !== "kernel") this.unsupported(o, "merge paths outside a kernel protocol");
        const m = this.switchLimit(true);
        this.punct(";");
        opts.push({ k: "merge", pos: o, ...m });
      } else if (o.text === "add" && this.isW("paths", 1) && proto === "bgp") {
        this.next();
        this.next();
        let mode: "rx" | "tx" | "both" | null;
        if (this.optW("rx")) mode = "rx";
        else if (this.optW("tx")) mode = "tx";
        else mode = this.yesNo() ? "both" : null;
        this.punct(";");
        opts.push({ k: "addPaths", mode, pos: o });
      } else if (["preference", "add", "igp", "next"].includes(o.text)) {
        this.unsupported(o, o.text === "add" ? "add paths" : o.text === "igp" ? "igp table" : o.text === "preference" ? "channel preference" : `next ${this.peek(1).text}`);
      } else if (o.text === "import" && this.isW("keep", 1)) {
        this.next();
        this.next();
        this.word("filtered");
        const on = this.yesNo();
        this.punct(";");
        opts.push({ k: "keepFiltered", on, pos: o });
      } else if (CHANNEL_IGNORED.has(o.text)) {
        this.skipOption();
      } else this.unexpected(o);
    }
    this.punct("}");
    this.optP(";");
    return { k: "channel", af, pos: t, opts };
  }

  policy(): PolicyExpr {
    const t = this.peek();
    if (this.optW("all")) return { k: "all", pos: t };
    if (this.optW("none")) return { k: "none", pos: t };
    if (this.optW("where")) return { k: "where", cond: this.expr(), pos: t };
    if (this.optW("filter")) {
      if (this.isP("{")) return { k: "inline", body: this.block(), pos: t };
      const n = this.sym();
      return { k: "filter", name: n.v, pos: n };
    }
    return this.unexpected(t, "ALL, NONE, FILTER or WHERE");
  }

  staticRoute(): ProtoItem {
    const t = this.next();
    const n = this.peek();
    if (n.t !== "prefix") return this.unexpected(n, "prefix");
    this.next();
    const net = { addr: n.addr, len: n.len, pos: n as Pos };
    const k = this.peek();
    let item: ProtoItem;
    if (this.isW("via") || this.isW("multipath")) {
      // BIRD 2: `via A [weight N] via B …`; BIRD 1's `multipath via A via B` is still accepted.
      this.optW("multipath");
      const vias: { via: IpExpr; weight: number | null }[] = [];
      while (this.optW("via")) {
        if (this.peek().t === "str") this.unsupported(this.peek(), "interface routes (via \"iface\")");
        const via = this.ip();
        vias.push({ via, weight: this.optW("weight") ? this.weight("Weight") : null });
      }
      if (vias.length === 0) this.unexpected(this.peek(), "VIA");
      item = { k: "route", pos: t, net, kind: "via", vias };
    } else if (this.optW("blackhole")) item = { k: "route", pos: t, net, kind: "blackhole", vias: [] };
    else if (this.optW("unreachable") || this.optW("prohibit")) item = { k: "route", pos: t, net, kind: "unreachable", vias: [] };
    else if (this.isW("recursive")) return this.unsupported(k, "recursive static routes");
    else return this.unexpected(k, "VIA, BLACKHOLE, UNREACHABLE or PROHIBIT");
    if (this.isP("{")) this.unsupported(this.peek(), "per-route attributes");
    this.punct(";");
    return item;
  }

  area(): ProtoItem {
    const t = this.next();
    const idTok = this.peek();
    let id: number;
    if (idTok.t === "num") id = this.rawNum();
    else if (idTok.t === "ip" && typeof idTok.v === "number") {
      this.next();
      id = idTok.v;
    } else return this.unexpected(idTok, "area id");
    this.punct("{");
    const ifaces: OspfIfaceAst[] = [];
    let type: "stub" | "nssa" | null = null;
    let summary = false;
    let defaultCost: number | null = null;
    let translator = false;
    const vlinks: { id: number; pos: Pos }[] = [];
    while (!this.isP("}")) {
      const o = this.peek();
      if (o.t !== "sym") this.unexpected(o);
      if (o.text === "interface") {
        this.next();
        const iface: OspfIfaceAst = { pos: o, patterns: this.patterns(), cost: null, stub: null, priority: null, weight: null, auth: null, passwords: [] };
        if (this.optP("{")) {
          while (!this.isP("}")) {
            const x = this.peek();
            if (x.t !== "sym") this.unexpected(x);
            if (x.text === "cost") {
              this.next();
              iface.cost = this.rawNum();
              this.punct(";");
            } else if (x.text === "priority") {
              this.next();
              iface.priority = this.rawNum();
              this.punct(";");
            } else if (x.text === "stub") {
              this.next();
              iface.stub = this.yesNo();
              this.punct(";");
            } else if (x.text === "authentication") {
              this.next();
              const a = this.peek();
              if (!this.isW("none") && !this.isW("simple") && !this.isW("cryptographic")) this.unexpected(a, "NONE, SIMPLE or CRYPTOGRAPHIC");
              this.next();
              iface.auth = { type: a.text as "none" | "simple" | "cryptographic", pos: a };
              this.punct(";");
            } else if (x.text === "password") {
              this.next();
              const v = this.str().v;
              let id: number | null = null;
              // nest/config.Y password_item_params: only `id` matters to the game; times and algorithms are skipped.
              if (this.optP("{")) {
                while (!this.isP("}")) {
                  if (this.optW("id")) {
                    id = this.rawNum();
                    this.punct(";");
                  } else this.skipOption();
                }
                this.punct("}");
              }
              this.punct(";");
              iface.passwords.push({ v, id });
            } else if (x.text === "ecmp" && this.isW("weight", 1)) {
              this.next();
              this.next();
              iface.weight = this.weight("ECMP weight");
              this.punct(";");
            } else if (lookup(OSPF_IFACE_UNSUPPORTED, x.text)) this.unsupported(x, OSPF_IFACE_UNSUPPORTED[x.text]!);
            else if (OSPF_IFACE_IGNORED.has(x.text)) this.skipOption();
            else this.unexpected(x);
          }
          this.punct("}");
          this.optP(";");
        } else this.punct(";");
        ifaces.push(iface);
      } else if (o.text === "stub" || o.text === "nssa") {
        this.next();
        const on = this.yesNo();
        this.punct(";");
        if (on && id === 0) fail(o, "Backbone area cannot be stub/NSSA");
        if (on) type = o.text;
        else if (type === o.text) type = null;
      } else if (o.text === "summary" || o.text === "translator") {
        this.next();
        if (o.text === "translator" && this.isW("stability")) {
          this.skipOption();
          continue;
        }
        const on = this.yesNo();
        this.punct(";");
        if (o.text === "summary") summary = on;
        else translator = on;
      } else if (o.text === "default") {
        this.next();
        const w = this.peek();
        if (this.isW("cost")) {
          this.next();
          defaultCost = this.rawNum();
          this.punct(";");
        } else if (this.isW("cost2") || this.isW("nssa")) this.unsupported(w, `default ${w.text}`);
        else this.unexpected(w, "COST, COST2 or NSSA");
      } else if (o.text === "virtual" && this.isW("link", 1)) {
        this.next();
        this.next();
        if (id === 0) fail(o, "Virtual link cannot be in backbone");
        const r = this.peek();
        let rid: number;
        if (r.t === "ip" && typeof r.v === "number") {
          this.next();
          rid = r.v;
        } else rid = this.rawNum();
        if (this.optW("instance")) this.rawNum();
        // The block holds timers and authentication of the virtual link; the game does not model them.
        if (this.isP("{")) this.skipOption();
        else this.punct(";");
        vlinks.push({ id: rid, pos: o });
      } else if (["stubnet", "networks", "external"].includes(o.text)) {
        this.unsupported(o, o.text === "stubnet" ? "OSPF stubnets" : `OSPF area option '${o.text}'`);
      } else this.unexpected(o);
    }
    this.punct("}");
    this.optP(";");
    return { k: "area", pos: t, id, ifaces, type, summary, defaultCost, translator, vlinks };
  }

  bgpItem(): ProtoItem | null {
    const t = this.peek();
    switch (t.text) {
      case "local": {
        this.next();
        const addr = this.peek().t === "ip" ? this.ip() : null;
        let as: NumExpr | null = null;
        if (this.optW("as")) as = this.num();
        if (this.isW("port")) this.unsupported(this.peek(), "BGP ports");
        this.punct(";");
        return { k: "local", pos: t, addr, as };
      }
      case "neighbor": {
        this.next();
        let range: { addr: IpAddr; len: number; pos: Pos } | null = null;
        let addr: IpExpr;
        if (this.optW("range")) {
          const p = this.peek();
          if (p.t !== "prefix") return this.unexpected(p, "prefix");
          this.next();
          range = { addr: p.addr, len: p.len, pos: p };
          addr = { k: "ip", v: p.addr, pos: p };
        } else addr = this.ip();
        let iface: string | null = null;
        if (this.optP("%")) {
          const n = this.peek();
          if (n.t !== "sym" && n.t !== "str") this.unexpected(n, "interface name");
          this.next();
          iface = n.t === "str" ? n.v : n.text;
        }
        if (this.isW("port")) this.unsupported(this.peek(), "BGP ports");
        let as: NumExpr | null = null;
        let kind: "as" | "internal" | "external" | null = null;
        if (this.optW("as")) {
          as = this.num();
          kind = "as";
        } else if (this.isW("internal") || this.isW("external")) kind = this.next().text as "internal" | "external";
        this.punct(";");
        return { k: "neighbor", pos: t, addr, as, kind, range, iface };
      }
      case "source": {
        this.next();
        this.word("address");
        const addr = this.ip();
        this.punct(";");
        return { k: "source", pos: t, addr };
      }
      case "multihop": {
        this.next();
        if (this.peek().t === "num") this.next();
        this.punct(";");
        return { k: "multihop", pos: t, on: true };
      }
      case "direct":
        this.next();
        this.punct(";");
        return { k: "multihop", pos: t, on: false };
      case "passive": {
        this.next();
        const on = this.yesNo();
        this.punct(";");
        return { k: "passive", pos: t, on };
      }
      case "allow":
        if (this.isW("local", 1) && this.isW("as", 2)) {
          this.next();
          this.next();
          this.next();
          const n = this.peek().t === "num" ? this.rawNum() : null;
          this.punct(";");
          return { k: "allowLocalAs", pos: t, n };
        }
        this.skipOption();
        return null;
      case "disable":
        if (this.isW("after", 1) && this.isW("error", 2)) {
          this.next();
          this.next();
          this.next();
          const on = this.yesNo();
          this.punct(";");
          return { k: "disableAfterError", pos: t, on };
        }
        this.skipOption();
        return null;
      case "interface": {
        this.next();
        const name = this.str().v;
        this.punct(";");
        return { k: "iface", pos: t, name };
      }
      case "dynamic": {
        this.next();
        this.word("name");
        if (this.optW("digits")) {
          this.rawNum();
          this.punct(";");
          return null;
        }
        const name = this.str().v;
        this.punct(";");
        return { k: "dynamicName", pos: t, name };
      }
      case "default": {
        this.next();
        const w = this.peek();
        if (this.optW("bgp_local_pref")) {
          const value = this.rawNum();
          this.punct(";");
          return { k: "defaultLocalPref", pos: t, value };
        }
        if (this.isW("bgp_med")) this.unsupported(w, "default bgp_med");
        return this.unexpected(w, "BGP_LOCAL_PREF or BGP_MED");
      }
      case "confederation": {
        this.next();
        if (this.optW("member")) {
          const on = this.yesNo();
          this.punct(";");
          return { k: "confedMember", pos: t, on };
        }
        const as = this.num();
        this.punct(";");
        return { k: "confederation", pos: t, as };
      }
      case "rs":
        if (this.isW("client", 1)) {
          this.next();
          this.next();
          const on = this.yesNo();
          this.punct(";");
          return { k: "rsClient", pos: t, on };
        }
        break;
      case "rr":
        if (this.isW("client", 1)) {
          this.next();
          this.next();
          const on = this.yesNo();
          this.punct(";");
          return { k: "rrClient", pos: t, on };
        }
        return this.unsupported(t, "route reflector cluster options");
    }
    if (t.text === "next") {
      return fail(t, "'next hop self' is a channel option in BIRD 2; put it inside ipv4 { … } or ipv6 { … }", "semantic");
    }
    if (t.text === "add" && this.isW("paths", 1)) {
      return fail(t, "'add paths' is a channel option in BIRD 2; put it inside ipv4 { … } or ipv6 { … }", "semantic");
    }
    if (BGP_IGNORED.has(t.text)) {
      this.skipOption();
      return null;
    }
    const what = lookup(BGP_UNSUPPORTED, t.text);
    if (what) this.unsupported(t, what);
    return this.unexpected(t);
  }

  // ------------------------------------------------ filters

  /** `type name;` declarations between a filter or function header and its `{` (BIRD's older syntax). */
  headerDecls(): FStmt[] {
    const out: FStmt[] = [];
    while (this.peek().t === "sym" && LOCAL_TYPES.has(this.peek().text)) {
      const t = this.next();
      const name = this.sym();
      this.punct(";");
      out.push({ k: "decl", pos: t, type: t.text, name: name.v, init: null });
    }
    return out;
  }

  block(): FStmt[] {
    this.punct("{");
    const out: FStmt[] = [];
    while (!this.isP("}")) {
      const s = this.stmt();
      if (s) out.push(s);
    }
    this.punct("}");
    return out;
  }

  body(): FStmt[] {
    if (this.isP("{")) {
      const b = this.block();
      if (this.isP(";") && this.isW("else", 1)) this.next();
      return b;
    }
    const s = this.stmt();
    return s ? [s] : [];
  }

  /** Arguments after `(`, up to and including `)`. */
  args(): Expr[] {
    const out: Expr[] = [];
    if (this.optP(")")) return out;
    do out.push(this.expr());
    while (this.optP(","));
    this.punct(")");
    return out;
  }

  stmt(): FStmt | null {
    const t = this.peek();
    if (t.t !== "sym") {
      if (this.isP(";")) {
        this.next();
        return null;
      }
      return this.unexpected(t);
    }
    switch (t.v) {
      case "if": {
        this.next();
        const cond = this.expr();
        this.word("then");
        const then = this.body();
        const els = this.optW("else") ? this.body() : null;
        return { k: "if", pos: t, cond, then, else: els };
      }
      case "case":
        return this.caseStmt();
      case "accept":
      case "reject":
        this.next();
        if (this.peek().t === "str") this.next();
        this.punct(";");
        return { k: "term", pos: t, v: t.v };
      case "return": {
        this.next();
        const e = this.isP(";") ? null : this.expr();
        this.punct(";");
        return { k: "return", pos: t, e };
      }
      case "print":
      case "printn": {
        this.next();
        const args: Expr[] = [];
        if (!this.isP(";")) {
          do args.push(this.expr());
          while (this.optP(","));
        }
        this.punct(";");
        return { k: "print", pos: t, args, newline: t.v === "print" };
      }
      case "for":
        return this.unsupported(t, "for loops");
    }
    if (LOCAL_TYPES.has(t.v) && this.peek(1).t === "sym") {
      this.next();
      const name = this.sym();
      const init = this.optP("=") ? this.expr() : null;
      this.punct(";");
      return { k: "decl", pos: t, type: t.v, name: name.v, init };
    }
    if (UNSUPPORTED_ATTRS.has(t.v)) this.unsupported(t, t.v);
    if (this.isP("=", 1)) {
      this.next();
      this.next();
      const e = this.expr();
      this.punct(";");
      return { k: "assign", pos: t, name: t.v, e };
    }
    if (this.isP(".", 1) && this.peek(2).t === "sym") {
      this.next();
      this.next();
      const m = this.sym();
      this.punct("(");
      const args = this.args();
      this.punct(";");
      return { k: "method", pos: t, target: t.v, m: m.v, mpos: m, args };
    }
    if (this.isP("(", 1)) {
      this.next();
      this.next();
      const args = this.args();
      this.punct(";");
      return { k: "call", pos: t, name: t.v, args };
    }
    return this.unexpected(t);
  }

  caseStmt(): FStmt {
    const t = this.next();
    const e = this.expr();
    this.punct("{");
    const arms: CaseArm[] = [];
    let els: FStmt[] | null = null;
    while (!this.isP("}")) {
      if (this.isW("else") && this.isP(":", 1)) {
        this.next();
        this.next();
        els = this.armBody();
        continue;
      }
      const at = this.peek();
      const labels: SetItem[] = [];
      do labels.push(this.setItem());
      while (this.optP(","));
      this.punct(":");
      arms.push({ pos: at, labels, body: this.armBody() });
    }
    this.punct("}");
    return { k: "case", pos: t, e, arms, else: els };
  }

  /** The statements of a case arm: up to the next label, `else:` or `}`. */
  armBody(): FStmt[] {
    const out: FStmt[] = [];
    while (!this.isP("}") && !this.atLabel()) {
      if (this.isP("{")) {
        out.push(...this.block());
        continue;
      }
      const s = this.stmt();
      if (s) out.push(s);
    }
    return out;
  }

  /** A case label starts here: a literal, a tuple, `else:`, or a constant followed by `:`, `,` or `..`. */
  atLabel(): boolean {
    const t = this.peek();
    if (this.isW("else") && this.isP(":", 1)) return true;
    if (t.t === "num" || t.t === "ip" || t.t === "prefix" || this.isP("(")) return true;
    return t.t === "sym" && (this.isP(":", 1) || this.isP(",", 1) || (this.isP(".", 1) && this.isP(".", 2)));
  }

  /** One entry of `[ … ]` or a case label. */
  setItem(): SetItem {
    const t = this.peek();
    if (t.t === "prefix") return { k: "prefix", item: this.prefixItem(), pos: t };
    if (this.isP("(")) return { k: "tuple", parts: this.tupleParts(), pos: t };
    const e = this.term();
    if (this.isP(".") && this.isP(".", 1)) {
      this.next();
      this.next();
      return { k: "range", lo: e, hi: this.term(), pos: t };
    }
    return { k: "value", e, pos: t };
  }

  /** `(a, b)` or `(a, b, c)`; each part `*`, a value or `lo..hi`. */
  tupleParts(): SetPart[] {
    this.punct("(");
    const part = (): SetPart => {
      if (this.optP("*")) return { k: "any" };
      const e = this.expr();
      if (this.isP(".") && this.isP(".", 1)) {
        this.next();
        this.next();
        return { k: "range", lo: e, hi: this.expr() };
      }
      return { k: "expr", e };
    };
    const parts = [part()];
    this.punct(",");
    parts.push(part());
    if (this.optP(",")) parts.push(part());
    this.punct(")");
    return parts;
  }

  expr(): Expr {
    let a = this.exprAnd();
    while (this.isP("||")) {
      const t = this.next();
      a = { k: "bin", op: "||", a, b: this.exprAnd(), pos: t };
    }
    return a;
  }

  exprAnd(): Expr {
    let a = this.exprNot();
    while (this.isP("&&")) {
      const t = this.next();
      a = { k: "bin", op: "&&", a, b: this.exprNot(), pos: t };
    }
    return a;
  }

  /** `!` negates a whole comparison: `! net ~ [ … ]` is `!(net ~ [ … ])`. */
  exprNot(): Expr {
    const t = this.peek();
    if (this.optP("!")) return { k: "not", a: this.exprNot(), pos: t };
    return this.exprCmp();
  }

  exprCmp(): Expr {
    const a = this.term();
    this.noArithmetic();
    const t = this.peek();
    if (t.t !== "punct" || !CMP_OPS.has(t.v)) return a;
    this.next();
    const b = this.term();
    this.noArithmetic();
    return { k: "bin", op: (t.v === "==" ? "=" : t.v) as CmpOp | "~" | "!~", a, b, pos: t };
  }

  noArithmetic(): void {
    if (this.isP("+") || this.isP("-") || this.isP("*") || this.isP("/")) this.unsupported(this.peek(), "arithmetic");
  }

  term(): Expr {
    const t = this.peek();
    let e: Expr;
    if (t.t === "num") {
      this.next();
      e = { k: "num", v: t.v, pos: t };
    } else if (t.t === "ip") {
      this.next();
      e = { k: "ip", v: t.v, pos: t };
    } else if (t.t === "prefix") {
      this.next();
      e = { k: "prefix", addr: t.addr, len: t.len, pos: t };
    } else if (t.t === "str") {
      this.next();
      e = { k: "str", v: t.v, pos: t };
    } else if ((this.isP("-") || this.isP("+")) && this.isW("empty", 1) && this.isP(t.text, 2)) {
      this.next();
      this.next();
      this.next();
      e = { k: "empty", list: t.text === "+" ? "path" : "clist", pos: t };
    } else if (this.isP("[=")) e = { k: "mask", toks: this.pathPattern(), pos: t };
    else if (this.isP("[")) {
      this.next();
      const items: SetItem[] = [];
      if (!this.isP("]")) {
        do items.push(this.setItem());
        while (this.optP(","));
      }
      this.punct("]");
      e = { k: "set", items, pos: t };
    } else if (this.isP("(")) {
      // A parenthesised expression, or a pair / large community (with `*` and `a..b` when matching).
      if (this.isP("*", 1)) e = { k: "tuple", parts: this.tupleParts(), pos: t };
      else {
        const save = this.i;
        this.next();
        const inner = this.expr();
        if (this.optP(")")) e = inner;
        else {
          this.i = save;
          e = { k: "tuple", parts: this.tupleParts(), pos: t };
        }
      }
    } else if (t.t === "sym") {
      this.next();
      if (UNSUPPORTED_ATTRS.has(t.v)) this.unsupported(t, t.v);
      e = this.isP("(") ? (this.next(), { k: "call", name: t.v, args: this.args(), pos: t }) : { k: "sym", name: t.v, pos: t };
    } else return this.unexpected(t);
    while (this.isP(".") && this.peek(1).t === "sym") {
      this.next();
      const m = this.sym();
      e = { k: "dot", e, name: m.v, pos: m };
    }
    return e;
  }

  pathPattern(): PathTok[] {
    this.punct("[=");
    const out: PathTok[] = [];
    while (!this.isP("=]")) {
      const t = this.peek();
      if (this.optP("*")) out.push({ k: "any" });
      else if (this.optP("?")) out.push({ k: "one" });
      else if (t.t === "num" || t.t === "sym") {
        const e = this.num();
        if (this.isP(".")) this.unsupported(t, "AS path ranges");
        out.push({ k: "asn", e });
      } else if (this.isP("[") || this.isP("+")) this.unsupported(t, this.isP("[") ? "AS path sets" : "AS path '+'");
      else this.unexpected(t, "'=]'");
    }
    this.punct("=]");
    return out;
  }

  prefixItem(): PrefixItem {
    const t = this.peek();
    if (t.t !== "prefix") return this.unexpected(t, "prefix");
    this.next();
    const max = typeof t.addr === "number" ? 32 : 128;
    let low = t.len;
    let high = t.len;
    if (this.optP("+")) high = max;
    else if (this.optP("-")) low = 0;
    else if (this.optP("{")) {
      low = this.rawNum();
      this.punct(",");
      high = this.rawNum();
      this.punct("}");
      if (low > high || high > max) fail(t, `Invalid prefix pattern range: {${low}, ${high}}`);
    }
    return { addr: t.addr, len: t.len, low, high, pos: t };
  }
}

/** Parses a BIRD configuration into statements; throws `BirdError` on the first problem. */
export function parseBird(src: string, source?: IncludeSource): { stmts: Stmt[]; included: string[] } {
  const { tokens, included } = lex(src, source);
  return { stmts: new Parser(tokens).config(), included };
}

/** Parses a filter condition on its own, as `birdc show route where …` does; throws `BirdError`. */
export function parseBirdCond(src: string): Expr {
  const p = new Parser(lex(src).tokens);
  const e = p.expr();
  if (p.peek().t !== "eof") p.unexpected();
  return e;
}
