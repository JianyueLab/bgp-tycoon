import type { IpAddr, LimitAction, LimitDir } from "@bgp-tycoon/net";
import { fail, lex, type IncludeSource, type Pos, type Token } from "./lexer.ts";

// ---------------------------------------------------------------- AST

export type NumExpr = { k: "num"; v: number; pos: Pos } | { k: "sym"; name: string; pos: Pos };
export type IpExpr = { k: "ip"; v: IpAddr; pos: Pos } | { k: "sym"; name: string; pos: Pos };
/** `(a, b)` community or `(a, b, c)` large community; `null` is a `*` wildcard. */
export interface PairExpr {
  nums: (NumExpr | null)[];
  pos: Pos;
}
/** One prefix-set entry: prefixes sharing the first `len` bits of `addr`, of length `low..high` (BIRD semantics). */
export interface PrefixItem {
  addr: IpAddr;
  len: number;
  low: number;
  high: number;
  pos: Pos;
}
export type PathTok = { k: "asn"; e: NumExpr } | { k: "any" } | { k: "one" };

/** Right-hand side of `define`. */
export type Value =
  | { k: "num"; v: number; pos: Pos }
  | { k: "ip"; v: IpAddr; pos: Pos }
  /** A single prefix: `net ~ P` means "net is a subnet of P". */
  | { k: "prefix"; addr: IpAddr; len: number; pos: Pos }
  | { k: "prefixSet"; items: PrefixItem[]; pos: Pos }
  | { k: "pairSet"; pairs: PairExpr[]; pos: Pos }
  | { k: "path"; pattern: PathTok[]; pos: Pos };

export type NetSet = { k: "items"; items: PrefixItem[]; pos: Pos } | { k: "sym"; name: string; pos: Pos };
export type PairSet = { k: "pairs"; pairs: PairExpr[]; pos: Pos } | { k: "sym"; name: string; pos: Pos };

export type Cond =
  | { k: "and" | "or"; a: Cond; b: Cond }
  | { k: "not"; a: Cond }
  | { k: "const"; v: boolean }
  | { k: "net"; pos: Pos; set: NetSet; negate: boolean }
  | { k: "path"; pos: Pos; pattern: PathTok[] | { name: string; pos: Pos }; negate: boolean }
  | { k: "comm"; pos: Pos; large: boolean; set: PairSet; negate: boolean }
  | { k: "source"; pos: Pos; sources: { name: string; pos: Pos }[]; negate: boolean }
  | { k: "proto"; pos: Pos; name: string; negate: boolean }
  | { k: "call"; pos: Pos; name: string }
  /**
   * `roa_check(table)` (`origin` null) or `roa_check(table, net, ORIGIN)` (`"last"`: `bgp_path.last`) compared with
   * ROA_* constants: `= ROA_X`, `!= ROA_X`, `~ [ROA_X, …]`, `!~ […]`.
   */
  | { k: "roa"; pos: Pos; table: { name: string; pos: Pos }; origin: NumExpr | "last" | null; states: { name: string; pos: Pos }[]; negate: boolean };

export type FStmt =
  | { k: "if"; pos: Pos; cond: Cond; then: FStmt[]; else: FStmt[] | null }
  | { k: "term"; pos: Pos; v: "accept" | "reject" }
  | { k: "set"; pos: Pos; attr: "localPref" | "med"; value: NumExpr }
  | { k: "prepend"; pos: Pos; asn: NumExpr }
  | { k: "comm"; pos: Pos; large: boolean; op: "add" | "delete"; set: PairSet }
  | { k: "call"; pos: Pos; name: string }
  | { k: "return"; pos: Pos; value: Cond | null };

export type PolicyExpr =
  | { k: "all" | "none"; pos: Pos }
  | { k: "filter"; name: string; pos: Pos }
  | { k: "inline"; body: FStmt[]; pos: Pos }
  | { k: "where"; cond: Cond; pos: Pos };

export type ChannelOpt =
  | { k: "import" | "export"; policy: PolicyExpr; pos: Pos }
  | { k: "nextHopSelf"; pos: Pos }
  | { k: "keepFiltered"; on: boolean; pos: Pos }
  /** `receive|import|export limit (N [action A] | off)`; `max` null for off. BIRD's default action is disable. */
  | { k: "limit"; dir: LimitDir; max: NumExpr | null; action: LimitAction; pos: Pos };

export interface OspfIfaceAst {
  pos: Pos;
  patterns: { v: string; pos: Pos }[];
  cost: number | null;
  stub: boolean | null;
}

export type ProtoItem =
  | { k: "channel"; af: 4 | 6; pos: Pos; opts: ChannelOpt[] }
  | { k: "interfaces"; pos: Pos; patterns: { v: string; pos: Pos }[] }
  | { k: "route"; pos: Pos; net: { addr: IpAddr; len: number; pos: Pos }; kind: "via" | "blackhole" | "unreachable"; via: IpExpr | null }
  | { k: "area"; pos: Pos; id: number; ifaces: OspfIfaceAst[] }
  | { k: "local"; pos: Pos; addr: IpExpr | null; as: NumExpr | null }
  | { k: "neighbor"; pos: Pos; addr: IpExpr; as: NumExpr | null; kind: "as" | "internal" | "external" | null }
  | { k: "source"; pos: Pos; addr: IpExpr }
  | { k: "multihop"; pos: Pos; on: boolean }
  | { k: "rrClient"; pos: Pos; on: boolean }
  | { k: "rsClient"; pos: Pos; on: boolean }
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
  | { k: "function"; pos: Pos; name: string; body: FStmt[] }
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
  "bgp_next_hop",
  "bgp_origin",
  "bgp_atomic_aggr",
  "bgp_aggregator",
  "bgp_originator_id",
  "bgp_cluster_list",
  "bgp_otc",
  "preference",
  "gw",
  "dest",
  "ifname",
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
  "defined",
  "aspa_check",
  "unset",
  "mpls_label",
]);
const LOCAL_TYPES = new Set(["int", "bool", "ip", "prefix", "pair", "quad", "string", "bgppath", "bgpmask", "clist", "eclist", "lclist", "enum", "rd"]);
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
  "passive",
  "advertise",
  "capabilities",
  "error",
  "disable",
  "allow",
  "strict",
  "ttl",
  "check",
  "min",
]);
const BGP_UNSUPPORTED: Record<string, string> = {
  password: "BGP passwords",
  bfd: "BFD",
  igp: "igp table",
  confederation: "BGP confederations",
  dynamic: "dynamic BGP neighbors",
  vrf: "VRFs",
  disabled: "disabled protocols",
  router: "per-protocol router id",
  default: "default bgp_med / bgp_local_pref options",
  route: "route limits",
  add: "add paths",
  gateway: "gateway selection",
};
const CHANNEL_IGNORED = new Set(["gateway", "extended", "missing", "secondary", "merge", "rpki", "aigp", "mandatory", "require"]);
const OSPF_IFACE_IGNORED = new Set(["type", "hello", "dead", "retransmit", "wait", "priority", "poll", "transmit", "ecmp", "rx", "tx", "link", "real", "check", "strict"]);
const OSPF_IFACE_UNSUPPORTED: Record<string, string> = { authentication: "OSPF authentication", password: "OSPF authentication", bfd: "BFD", neighbors: "OSPF neighbor lists" };
const OSPF_IGNORED = new Set(["rfc1583compat", "rfc5838", "tick", "ecmp", "merge", "instance", "stub", "graceful"]);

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
        if (LOCAL_TYPES.has(this.peek().text)) this.unsupported(this.peek(), "local variables");
        return { k: "filter", pos: name, name: name.v, body: this.block() };
      }
      case "function": {
        this.next();
        const name = this.sym();
        this.punct("(");
        if (!this.isP(")")) this.unsupported(this.peek(), "function arguments");
        this.punct(")");
        if (this.optP("->")) this.sym();
        if (LOCAL_TYPES.has(this.peek().text)) this.unsupported(this.peek(), "local variables");
        return { k: "function", pos: name, name: name.v, body: this.block() };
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
      if (this.isP("(", 1)) v = { k: "pairSet", pairs: this.pairList(), pos: t };
      else v = { k: "prefixSet", items: this.prefixSet(), pos: t };
    } else if (this.isP("(")) v = { k: "pairSet", pairs: [this.pair()], pos: t };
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
        if (["persist", "scan", "learn", "device", "kernel", "graceful", "merge", "metric"].includes(t.v)) {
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
    if (this.optW("where")) return { k: "where", cond: this.cond(), pos: t };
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
    if (this.optW("via")) {
      if (this.peek().t === "str") this.unsupported(this.peek(), "interface routes (via \"iface\")");
      item = { k: "route", pos: t, net, kind: "via", via: this.ip() };
      if (this.isW("via")) this.unsupported(this.peek(), "multipath static routes");
    } else if (this.optW("blackhole")) item = { k: "route", pos: t, net, kind: "blackhole", via: null };
    else if (this.optW("unreachable") || this.optW("prohibit")) item = { k: "route", pos: t, net, kind: "unreachable", via: null };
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
    while (!this.isP("}")) {
      const o = this.peek();
      if (o.t !== "sym") this.unexpected(o);
      if (o.text === "interface") {
        this.next();
        const iface: OspfIfaceAst = { pos: o, patterns: this.patterns(), cost: null, stub: null };
        if (this.optP("{")) {
          while (!this.isP("}")) {
            const x = this.peek();
            if (x.t !== "sym") this.unexpected(x);
            if (x.text === "cost") {
              this.next();
              iface.cost = this.rawNum();
              this.punct(";");
            } else if (x.text === "stub") {
              this.next();
              iface.stub = this.yesNo();
              this.punct(";");
            } else if (lookup(OSPF_IFACE_UNSUPPORTED, x.text)) this.unsupported(x, OSPF_IFACE_UNSUPPORTED[x.text]!);
            else if (OSPF_IFACE_IGNORED.has(x.text)) this.skipOption();
            else this.unexpected(x);
          }
          this.punct("}");
          this.optP(";");
        } else this.punct(";");
        ifaces.push(iface);
      } else if (["stub", "nssa", "stubnet", "networks", "external", "virtual", "summary", "default"].includes(o.text)) {
        this.unsupported(o, o.text === "virtual" ? "OSPF virtual links" : o.text === "stubnet" ? "OSPF stubnets" : `OSPF area option '${o.text}'`);
      } else this.unexpected(o);
    }
    this.punct("}");
    this.optP(";");
    return { k: "area", pos: t, id, ifaces };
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
        if (this.isW("range")) this.unsupported(this.peek(), "dynamic BGP neighbors");
        const addr = this.ip();
        if (this.isP("%")) this.unsupported(this.peek(), "link-local neighbors");
        if (this.isW("port")) this.unsupported(this.peek(), "BGP ports");
        let as: NumExpr | null = null;
        let kind: "as" | "internal" | "external" | null = null;
        if (this.optW("as")) {
          as = this.num();
          kind = "as";
        } else if (this.isW("internal") || this.isW("external")) kind = this.next().text as "internal" | "external";
        this.punct(";");
        return { k: "neighbor", pos: t, addr, as, kind };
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
    if (BGP_IGNORED.has(t.text)) {
      this.skipOption();
      return null;
    }
    const what = lookup(BGP_UNSUPPORTED, t.text);
    if (what) this.unsupported(t, what);
    return this.unexpected(t);
  }

  // ------------------------------------------------ filters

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
        const cond = this.cond();
        this.word("then");
        const then = this.body();
        const els = this.optW("else") ? this.body() : null;
        return { k: "if", pos: t, cond, then, else: els };
      }
      case "accept":
      case "reject":
        this.next();
        if (this.peek().t === "str") this.next();
        this.punct(";");
        return { k: "term", pos: t, v: t.v };
      case "return": {
        this.next();
        const value = this.isP(";") ? null : this.cond();
        this.punct(";");
        return { k: "return", pos: t, value };
      }
      case "print":
      case "printn":
        this.next();
        this.skipOption();
        return null;
      case "bgp_local_pref":
      case "bgp_med": {
        this.next();
        if (!this.isP("=")) this.unsupported(t, `conditions on ${t.v}`);
        this.next();
        const value = this.num();
        this.punct(";");
        return { k: "set", pos: t, attr: t.v === "bgp_med" ? "med" : "localPref", value };
      }
      case "bgp_path": {
        this.next();
        this.punct(".");
        const m = this.sym();
        if (m.v !== "prepend") this.unsupported(m, `bgp_path.${m.v}`);
        this.punct("(");
        const asn = this.num();
        this.punct(")");
        this.punct(";");
        return { k: "prepend", pos: t, asn };
      }
      case "bgp_community":
      case "bgp_large_community": {
        this.next();
        const attr = t.v;
        let op: string;
        let set: PairSet;
        if (this.optP(".")) {
          const m = this.sym();
          op = m.v;
          if (op !== "add" && op !== "delete") this.unsupported(m, `${attr}.${op}`);
          this.punct("(");
          set = this.pairSetArg();
          this.punct(")");
        } else {
          this.punct("=");
          if (this.isP("-")) this.unsupported(this.peek(), "-empty-");
          const m = this.sym();
          op = m.v;
          if (op !== "add" && op !== "delete") this.unsupported(m, `${attr} = ${op}(…)`);
          this.punct("(");
          this.word(attr);
          this.punct(",");
          set = this.pairSetArg();
          this.punct(")");
        }
        this.punct(";");
        return { k: "comm", pos: t, large: attr === "bgp_large_community", op: op as "add" | "delete", set };
      }
      case "case":
        return this.unsupported(t, "case statements");
      case "for":
        return this.unsupported(t, "for loops");
    }
    if (LOCAL_TYPES.has(t.v)) this.unsupported(t, "local variables");
    if (UNSUPPORTED_ATTRS.has(t.v)) this.unsupported(t, t.v);
    if (this.isP("(", 1)) {
      this.next();
      this.next();
      if (!this.isP(")")) this.unsupported(this.peek(), "function arguments");
      this.punct(")");
      this.punct(";");
      return { k: "call", pos: t, name: t.v };
    }
    return this.unexpected(t);
  }

  cond(): Cond {
    let a = this.condAnd();
    while (this.optP("||")) a = { k: "or", a, b: this.condAnd() };
    return a;
  }
  condAnd(): Cond {
    let a = this.condUnary();
    while (this.optP("&&")) a = { k: "and", a, b: this.condUnary() };
    return a;
  }
  condUnary(): Cond {
    if (this.optP("!")) return { k: "not", a: this.condUnary() };
    return this.condPrimary();
  }

  /** `~` or `!~` (also `=`/`!=` when `eq`), returning whether it negates. */
  matchOp(eq: boolean): { negate: boolean; eq: boolean } {
    const t = this.peek();
    if (this.optP("~")) return { negate: false, eq: false };
    if (this.optP("!~")) return { negate: true, eq: false };
    if (eq && (this.optP("=") || this.optP("=="))) return { negate: false, eq: true };
    if (eq && this.optP("!=")) return { negate: true, eq: true };
    return this.unexpected(t, eq ? "'~' or '='" : "'~'");
  }

  condPrimary(): Cond {
    const t = this.peek();
    if (this.isP("(")) {
      if (this.isP(",", 2) || this.isP("*", 1)) {
        const pair = this.pair();
        const { negate } = this.matchOp(false);
        const large = pair.nums.length === 3;
        this.word(large ? "bgp_large_community" : "bgp_community");
        return { k: "comm", pos: t, large, set: { k: "pairs", pairs: [pair], pos: pair.pos }, negate };
      }
      this.next();
      const c = this.cond();
      this.punct(")");
      return c;
    }
    if (t.t !== "sym") return this.unexpected(t);
    switch (t.v) {
      case "true":
      case "false":
        this.next();
        return { k: "const", v: t.v === "true" };
      case "net": {
        this.next();
        if (this.isP(".")) this.unsupported(t, `net.${this.peek(1).text}`);
        const op = this.matchOp(true);
        const s = this.peek();
        if (op.eq) {
          if (s.t !== "prefix") this.unexpected(s, "prefix");
          this.next();
          const p = s as Token & { t: "prefix" };
          return { k: "net", pos: t, negate: op.negate, set: { k: "items", items: [{ addr: p.addr, len: p.len, low: p.len, high: p.len, pos: s }], pos: s } };
        }
        if (s.t === "sym") {
          this.next();
          return { k: "net", pos: t, negate: op.negate, set: { k: "sym", name: s.v, pos: s } };
        }
        if (s.t === "prefix") {
          // `net ~ P`: net is a subnet of P.
          this.next();
          const max = typeof s.addr === "number" ? 32 : 128;
          return { k: "net", pos: t, negate: op.negate, set: { k: "items", items: [{ addr: s.addr, len: s.len, low: s.len, high: max, pos: s }], pos: s } };
        }
        return { k: "net", pos: t, negate: op.negate, set: { k: "items", items: this.prefixSet(), pos: s } };
      }
      case "bgp_path": {
        this.next();
        if (this.isP(".")) this.unsupported(t, `bgp_path.${this.peek(1).text}`);
        const { negate } = this.matchOp(false);
        if (this.peek().t === "sym") {
          const s = this.sym();
          return { k: "path", pos: t, pattern: { name: s.v, pos: s }, negate };
        }
        if (this.isP("/")) this.unsupported(this.peek(), "BIRD 1 AS path masks (/ … /)");
        return { k: "path", pos: t, pattern: this.pathPattern(), negate };
      }
      case "bgp_community":
      case "bgp_large_community": {
        this.next();
        if (this.isP(".")) this.unsupported(t, `${t.v}.${this.peek(1).text}`);
        const { negate } = this.matchOp(false);
        return { k: "comm", pos: t, large: t.v === "bgp_large_community", set: this.pairSetArg(), negate };
      }
      case "source": {
        this.next();
        const op = this.matchOp(true);
        const sources: { name: string; pos: Pos }[] = [];
        if (op.eq) {
          const s = this.sym();
          sources.push({ name: s.v, pos: s });
        } else {
          this.punct("[");
          do {
            const s = this.sym();
            sources.push({ name: s.v, pos: s });
          } while (this.optP(","));
          this.punct("]");
        }
        return { k: "source", pos: t, sources, negate: op.negate };
      }
      case "proto": {
        this.next();
        const op = this.matchOp(true);
        if (!op.eq) this.unsupported(t, "proto ~ patterns");
        const s = this.str();
        return { k: "proto", pos: t, name: s.v, negate: op.negate };
      }
      case "roa_check": {
        this.next();
        this.punct("(");
        const tt = this.sym();
        let origin: NumExpr | "last" | null = null;
        if (this.optP(",")) {
          if (!this.isW("net")) this.unsupported(this.peek(), "roa_check with a prefix other than net");
          this.next();
          this.punct(",");
          if (this.isW("bgp_path")) {
            this.next();
            this.punct(".");
            const m = this.sym();
            if (m.v !== "last" && m.v !== "last_nonaggregated") this.unsupported(m, `bgp_path.${m.v}`);
            origin = "last";
          } else origin = this.num();
        }
        this.punct(")");
        const op = this.matchOp(true);
        const states: { name: string; pos: Pos }[] = [];
        if (op.eq) {
          const s = this.sym();
          states.push({ name: s.v, pos: s });
        } else {
          this.punct("[");
          do {
            const s = this.sym();
            states.push({ name: s.v, pos: s });
          } while (this.optP(","));
          this.punct("]");
        }
        return { k: "roa", pos: t, table: { name: tt.v, pos: tt }, origin, states, negate: op.negate };
      }
      case "bgp_local_pref":
      case "bgp_med":
        return this.unsupported(t, `conditions on ${t.v}`);
    }
    if (UNSUPPORTED_ATTRS.has(t.v)) this.unsupported(t, t.v);
    if (this.isP("(", 1)) {
      this.next();
      this.next();
      if (!this.isP(")")) this.unsupported(this.peek(), "function arguments");
      this.punct(")");
      return { k: "call", pos: t, name: t.v };
    }
    return this.unexpected(t);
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

  pair(): PairExpr {
    const t = this.punct("(");
    const comp = (): NumExpr | null => {
      if (this.optP("*")) return null;
      const e = this.num();
      if (this.isP(".")) this.unsupported(this.peek(), "community ranges");
      return e;
    };
    const nums = [comp()];
    this.punct(",");
    nums.push(comp());
    if (this.optP(",")) nums.push(comp());
    this.punct(")");
    return { nums, pos: t };
  }

  pairList(): PairExpr[] {
    this.punct("[");
    const out: PairExpr[] = [];
    do out.push(this.pair());
    while (this.optP(","));
    this.punct("]");
    return out;
  }

  pairSetArg(): PairSet {
    const t = this.peek();
    if (t.t === "sym") {
      this.next();
      return { k: "sym", name: t.v, pos: t };
    }
    if (this.isP("[")) return { k: "pairs", pairs: this.pairList(), pos: t };
    return { k: "pairs", pairs: [this.pair()], pos: t };
  }

  prefixSet(): PrefixItem[] {
    this.punct("[");
    const out: PrefixItem[] = [];
    do out.push(this.prefixItem());
    while (this.optP(","));
    this.punct("]");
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
export function parseBirdCond(src: string): Cond {
  const p = new Parser(lex(src).tokens);
  const c = p.cond();
  if (p.peek().t !== "eof") p.unexpected();
  return c;
}
