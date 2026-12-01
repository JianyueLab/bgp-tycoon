import type { Diagnostic, DiagnosticKind, IpAddr } from "@bgp-tycoon/core";
import type {
  Ast, BinaryOp, CaseArm, ChannelOpt, Decl, Expr, FilterSpec, MaskItem, OspfIfaceDecl, OspfIfaceOpt, Param, PatPart, Pos,
  PrefixMod, ProtoKind, ProtoOpt, SetItem, Stmt, TypeName,
} from "./ast.ts";
import type { Token } from "./lexer.ts";

export interface ParseResult { ast: Ast; diagnostics: Diagnostic[] }

class ParseError extends Error {
  constructor(readonly tok: Token) {
    super("parse error");
  }
}
/** An item already reported (as unsupported) that the caller skips without a syntax error. */
class SkipItem extends ParseError {}

const TYPE_WORDS = new Set(["int", "bool", "ip", "prefix", "string", "pair", "quad", "lc", "ec", "rd", "enum", "bytestring", "bgppath", "bgpmask", "clist", "eclist", "lclist"]);
const SET_TYPES = new Set(["int", "pair", "prefix", "lc", "quad", "ip", "ec", "rd", "enum", "string"]);
/** Words that can never be a variable, attribute or constant name. */
const RESERVED = new Set([
  ...TYPE_WORDS, "accept", "reject", "if", "then", "else", "case", "return", "print", "printn", "for", "in", "do",
  "filter", "function", "define", "where", "all", "none", "table", "import", "export", "protocol", "template",
]);
const SUPPORTED_KINDS = new Set<string>(["device", "direct", "static", "ospf", "bgp", "rpki"]);
/** Valid BIRD 2 protocol kinds the game does not implement. */
const OTHER_KINDS = new Set(["kernel", "babel", "bfd", "pipe", "radv", "rip", "mrt", "perf", "aggregator", "l3vpn", "bmp"]);

const phrases = (...list: string[]) => list.map((p) => p.split(" "));
/** Valid BIRD 2 statements the game does not implement, by context. Longest match wins. */
const UNSUPPORTED = {
  top: phrases(
    "log", "debug", "timeformat", "include", "mrtdump", "watchdog warning", "watchdog timeout", "graceful restart wait", "attribute",
    "hostname", "ipv4 table", "ipv6 table", "vpn4 table", "vpn6 table", "flow4 table", "flow6 table", "mpls table", "aspa table",
    "mpls domain", "eval", "cli", "threads", "router id from",
  ),
  proto: phrases("disabled", "debug", "mrtdump", "router id", "description", "vrf", "vpn4", "vpn6", "flow4", "flow6", "mpls", "aspa", "ipv4 multicast", "ipv4 mpls", "ipv6 multicast", "ipv6 mpls", "ipv6 sadr"),
  device: phrases("scan time", "interface"),
  direct: phrases("check link"),
  static: phrases("check link", "igp table"),
  ospf: phrases("rfc1583compat", "rfc5838", "instance id", "stub router", "tick", "ecmp", "merge external", "graceful restart"),
  area: phrases("stub", "nssa", "summary", "default nssa", "default cost", "default cost2", "translator", "networks", "external", "stubnet", "virtual link"),
  iface: phrases(
    "poll", "retransmit", "transmit delay", "priority", "wait", "dead count", "rx buffer", "tx length", "authentication", "password",
    "bfd", "ecmp weight", "check link", "neighbors", "real broadcast", "ptp netmask", "ptp address", "link lsa suppression",
    "strict nonbroadcast", "ttl security", "tx class", "tx dscp", "tx priority",
  ),
  bgp: phrases(
    "interface", "dynamic name", "strict bind", "free bind", "check link", "bfd", "ttl security", "setkey", "passive", "confederation",
    "rs client", "allow bgp_local_pref", "allow bgp_med", "allow local as", "allow as sets", "enforce first as", "enable route refresh",
    "require route refresh", "enable enhanced route refresh", "require enhanced route refresh", "graceful restart", "require graceful restart",
    "long lived graceful restart", "long lived stale time", "require long lived graceful restart", "interpret communities", "enable as4",
    "require as4", "enable extended messages", "require extended messages", "capabilities", "advertise hostname", "require hostname",
    "disable after error", "disable after cease", "hold time", "min hold time", "startup hold time", "keepalive time", "min keepalive time",
    "send hold time", "connect delay time", "connect retry time", "error wait time", "error forget time", "path metric", "med metric",
    "deterministic med", "igp metric", "prefer older", "default bgp_med", "local role", "require roles", "neighbor range",
  ),
  channel: phrases(
    "debug", "preference", "import keep filtered", "import table", "export table", "receive limit", "export limit", "rpki reload",
    "igp table", "gateway", "secondary", "add paths", "require add paths", "extended next hop", "require extended next hop", "mandatory",
    "graceful restart", "long lived graceful restart", "long lived stale time", "aigp", "cost", "validate", "base table", "next hop keep",
    "next hop address", "next hop prefer", "missing lladdr",
  ),
};
/** RPKI cache options: accepted and ignored, ROA data comes from the game. */
const RPKI_IGNORED = phrases("remote", "port", "local address", "refresh", "retry", "expire", "transport", "ignore max length", "min version", "max version");
const CMP_OPS = new Set(["=", "==", "!=", "<", ">", "<=", ">=", "~", "!~"]);

const posOf = (t: Token): Pos => ({ line: t.line, col: t.col });

export function parse(tokens: Token[], file = "bird.conf"): ParseResult {
  return new Parser(tokens, file).run();
}

class Parser {
  private i = 0;
  private readonly diagnostics: Diagnostic[] = [];
  private eofReported = false;

  constructor(private readonly tokens: Token[], private readonly file: string) {}

  run(): ParseResult {
    const decls: Decl[] = [];
    while (this.peek().kind !== "eof") {
      try {
        const d = this.decl();
        if (d !== null) decls.push(d);
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        if (!(e instanceof SkipItem)) this.syntax(e.tok);
        this.recover(true);
      }
    }
    return { ast: { file: this.file, decls }, diagnostics: this.diagnostics };
  }

  // ---- token helpers ----

  private peek(o = 0): Token {
    return this.tokens[Math.min(this.i + o, this.tokens.length - 1)]!;
  }
  private next(): Token {
    const t = this.peek();
    if (t.kind !== "eof") this.i++;
    return t;
  }
  private isP(s: string, o = 0): boolean {
    const t = this.peek(o);
    return t.kind === "punct" && t.text === s;
  }
  private isId(s: string, o = 0): boolean {
    const t = this.peek(o);
    return t.kind === "ident" && t.text === s;
  }
  private eatP(s: string): boolean {
    if (!this.isP(s)) return false;
    this.i++;
    return true;
  }
  private eatId(s: string): boolean {
    if (!this.isId(s)) return false;
    this.i++;
    return true;
  }
  private fail(t: Token = this.peek()): never {
    throw new ParseError(t);
  }
  private expectP(s: string): Token {
    if (!this.isP(s)) this.fail();
    return this.next();
  }
  private expectKw(s: string): Token {
    if (!this.isId(s)) this.fail();
    return this.next();
  }
  private expectName(): Token {
    const t = this.peek();
    if (t.kind !== "ident" || RESERVED.has(t.text)) this.fail();
    return this.next();
  }
  private expectNumber(): number {
    const t = this.peek();
    if (t.kind !== "number") this.fail();
    this.i++;
    return t.value;
  }
  /**
   * A number in a protocol option. BIRD also accepts constant expressions there (`local as MYAS`);
   * the game does not, and says so instead of reporting a syntax error.
   */
  private optNumber(): number {
    const t = this.peek();
    if (t.kind === "ident" && !RESERVED.has(t.text)) {
      this.report(posOf(t), "unsupported", "constants in protocol options are not supported by the game");
      throw new SkipItem(t);
    }
    return this.expectNumber();
  }
  private expectString(): string {
    const t = this.peek();
    if (t.kind !== "string") this.fail();
    this.i++;
    return t.value;
  }
  private expectIp(): IpAddr {
    const t = this.peek();
    if (t.kind !== "ip") this.fail();
    this.i++;
    return t.value;
  }
  /** A number or a dotted-quad IPv4 address as an unsigned 32-bit value. */
  private expectQuad(): number {
    const t = this.peek();
    if (t.kind !== "ip") return this.optNumber();
    this.i++;
    if (t.value.af !== 4) {
      this.report(posOf(t), "semantic", "IPv4 address expected");
      return 0;
    }
    return t.value.v;
  }
  /** BIRD switch: `on|off|yes|no|true|false`, a number, or nothing (= on). */
  private switchValue(): boolean {
    const t = this.peek();
    if (t.kind === "number") return this.expectNumber() !== 0;
    if (t.kind === "ident") {
      if (["on", "yes", "true"].includes(t.text)) { this.i++; return true; }
      if (["off", "no", "false"].includes(t.text)) { this.i++; return false; }
    }
    return true;
  }
  private semi(): void {
    this.expectP(";");
  }
  /** After a `}`-terminated item the `;` is optional. */
  private optSemi(): void {
    this.eatP(";");
  }

  // ---- diagnostics and recovery ----

  private report(pos: Pos, kind: DiagnosticKind, message: string, severity: "error" | "warning" = "error"): void {
    this.diagnostics.push({ file: this.file, line: pos.line, col: pos.col, severity, kind, message });
  }
  private syntax(t: Token): void {
    if (t.kind === "eof") {
      if (this.eofReported) return;
      this.eofReported = true;
      this.report(posOf(t), "syntax", "syntax error, unexpected end of file");
      return;
    }
    this.report(posOf(t), "syntax", `syntax error, unexpected '${t.text}'`);
  }
  /** Skips to the next `;` or closing `}` at the current depth; a `}` of the enclosing block is left in place (consumed at top level). */
  private recover(top: boolean): void {
    let depth = 0;
    for (;;) {
      const t = this.peek();
      if (t.kind === "eof") return;
      if (t.kind === "punct") {
        if (t.text === "{") depth++;
        else if (t.text === "}") {
          if (depth === 0) {
            if (top) this.i++;
            return;
          }
          depth--;
          if (depth === 0) {
            this.i++;
            this.optSemi();
            return;
          }
        } else if (t.text === ";" && depth === 0) {
          this.i++;
          return;
        }
      }
      this.i++;
    }
  }
  /** Length of the longest phrase matching the next identifiers, 0 if none. */
  private phrase(list: string[][]): number {
    let best = 0;
    for (const p of list) {
      if (p.length > best && p.every((w, k) => this.isId(w, k))) best = p.length;
    }
    return best;
  }
  /** Reports a valid-but-unsupported (or ignored) item and skips it. */
  private skipItem(words: number, ignored = false): void {
    const t = this.peek();
    const text = this.tokens.slice(this.i, this.i + words).map((w) => w.text).join(" ");
    if (ignored) this.report(posOf(t), "unsupported", `${text} is ignored by the game`, "warning");
    else this.report(posOf(t), "unsupported", `${text} is not supported by the game`);
    this.recover(false);
  }
  /** Tries the unsupported phrase lists; true when an item was skipped. */
  private unsupported(...lists: string[][][]): boolean {
    const n = Math.max(...lists.map((l) => this.phrase(l)));
    if (n === 0) return false;
    this.skipItem(n);
    return true;
  }
  /** Parses `item` until the closing `}` (the `{` is already consumed), recovering per item. */
  private items(item: () => void): void {
    for (;;) {
      const t = this.peek();
      if (t.kind === "punct" && t.text === "}") {
        this.i++;
        return;
      }
      if (t.kind === "eof") this.fail(t);
      try {
        item();
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        if (!(e instanceof SkipItem)) this.syntax(e.tok);
        this.recover(false);
      }
    }
  }

  // ---- declarations ----

  private decl(): Decl | null {
    const t = this.peek();
    if (t.kind !== "ident") this.fail();
    const pos = posOf(t);
    if (this.unsupported(UNSUPPORTED.top)) return null;
    switch (t.text) {
      case "router": {
        this.i++;
        this.expectKw("id");
        const v = this.expectQuad();
        this.semi();
        return { k: "routerId", pos, v };
      }
      case "define": {
        this.i++;
        const name = this.expectName();
        this.expectP("=");
        const e = this.expr();
        this.semi();
        return { k: "define", pos, name: name.text, namePos: posOf(name), e };
      }
      case "roa4":
      case "roa6": {
        this.i++;
        this.expectKw("table");
        const name = this.expectName();
        this.semi();
        return { k: "roaTable", pos, af: t.text === "roa4" ? 4 : 6, name: name.text, namePos: posOf(name) };
      }
      case "template":
      case "protocol":
        return this.protocol();
      case "filter": {
        this.i++;
        const name = this.expectName();
        const body = this.localDecls();
        this.expectP("{");
        body.push(...this.stmtList());
        return { k: "filter", pos, name: name.text, namePos: posOf(name), body };
      }
      case "function":
        return this.func();
      default:
        this.fail();
    }
  }

  private protocol(): Decl | null {
    const kw = this.next();
    const pos = posOf(kw);
    const kindTok = this.peek();
    if (kindTok.kind !== "ident") this.fail();
    const isTemplate = kw.text === "template";
    if (!SUPPORTED_KINDS.has(kindTok.text) || (isTemplate && kindTok.text !== "bgp")) {
      if (!OTHER_KINDS.has(kindTok.text) && !SUPPORTED_KINDS.has(kindTok.text)) this.fail();
      this.report(posOf(kindTok), "unsupported", `${kw.text} ${kindTok.text} is not supported by the game`);
      this.recover(false);
      return null;
    }
    this.i++;
    const kind = kindTok.text as ProtoKind;
    let version: 2 | 3 = 2;
    if (kind === "ospf") {
      if (this.eatId("v3")) version = 3;
      else this.eatId("v2");
    }
    let nameTok: Token | null = null;
    if (this.peek().kind === "ident" && !this.isId("from")) nameTok = this.expectName();
    else if (isTemplate) this.fail();
    let from: string | null = null;
    let fromPos: Pos | null = null;
    if (this.eatId("from")) {
      const f = this.expectName();
      from = f.text;
      fromPos = posOf(f);
    }
    this.expectP("{");
    const opts = this.protoBody(kind);
    if (isTemplate) return { k: "template", pos, kind: "bgp", name: nameTok!.text, namePos: posOf(nameTok!), from, fromPos, opts };
    return { k: "protocol", pos, kind, version, name: nameTok?.text ?? null, namePos: nameTok === null ? pos : posOf(nameTok), from, fromPos, opts };
  }

  private func(): Decl {
    const pos = posOf(this.next());
    const name = this.expectName();
    this.expectP("(");
    const params: Param[] = [];
    if (!this.isP(")")) {
      do {
        const p = this.peek();
        const type = this.type();
        params.push({ pos: posOf(p), type, name: this.expectName().text });
      } while (this.eatP(",") || this.eatP(";"));
    }
    this.expectP(")");
    let ret: TypeName | null = null;
    if (this.eatP("->")) ret = this.type();
    const body = this.localDecls();
    this.expectP("{");
    body.push(...this.stmtList());
    return { k: "function", pos, name: name.text, namePos: posOf(name), params, ret, body };
  }

  /** Deprecated BIRD syntax: local variables between the header and `{`. */
  private localDecls(): Stmt[] {
    const out: Stmt[] = [];
    while (this.peek().kind === "ident" && TYPE_WORDS.has(this.peek().text)) out.push(this.declStmt());
    return out;
  }

  private type(): TypeName {
    const t = this.peek();
    if (t.kind !== "ident" || !TYPE_WORDS.has(t.text)) this.fail();
    this.i++;
    if (SET_TYPES.has(t.text) && this.eatId("set")) return `${t.text} set` as TypeName;
    return t.text as TypeName;
  }

  // ---- protocol bodies ----

  private protoBody(kind: ProtoKind): ProtoOpt[] {
    const opts: ProtoOpt[] = [];
    this.items(() => {
      const o = this.protoOpt(kind);
      if (o !== null) opts.push(o);
    });
    return opts;
  }

  private protoOpt(kind: ProtoKind): ProtoOpt | null {
    const t = this.peek();
    if (t.kind !== "ident") this.fail();
    const pos = posOf(t);
    const specific = kind === "rpki" ? [] : UNSUPPORTED[kind];
    if (this.unsupported(UNSUPPORTED.proto, specific)) return null;
    if (kind === "rpki") {
      const n = this.phrase(RPKI_IGNORED);
      if (n > 0) {
        this.skipItem(n, true);
        return null;
      }
    }
    const w = t.text;
    if ((w === "ipv4" || w === "ipv6") && kind !== "device" && kind !== "rpki") {
      this.i++;
      const opts: ChannelOpt[] = [];
      if (this.eatP("{")) {
        this.items(() => {
          const o = this.channelOpt();
          if (o !== null) opts.push(o);
        });
        this.optSemi();
      } else this.semi();
      return { k: "channel", pos, af: w === "ipv4" ? 4 : 6, opts };
    }
    if ((w === "roa4" || w === "roa6") && kind === "rpki") {
      this.i++;
      let table: string | null = null;
      let tablePos = pos;
      this.expectP("{");
      this.items(() => {
        tablePos = posOf(this.expectKw("table"));
        table = this.expectName().text;
        this.semi();
      });
      this.optSemi();
      return { k: "roaChannel", pos, af: w === "roa4" ? 4 : 6, table, tablePos };
    }
    switch (kind) {
      case "bgp": return this.bgpOpt(pos);
      case "direct":
        if (w === "interface") return { k: "interface", pos, patterns: this.patterns() };
        break;
      case "static":
        if (w === "route") return this.staticRoute(pos);
        break;
      case "ospf":
        if (w === "area") return this.area(pos);
        break;
    }
    this.fail();
  }

  /** `interface "a", "b"` up to and including `;` or the `{` of an option block. */
  private patterns(): string[] {
    this.expectKw("interface");
    const out = [this.expectString()];
    while (this.eatP(",")) out.push(this.expectString());
    if (!this.isP("{")) this.semi();
    return out;
  }

  private bgpOpt(pos: Pos): ProtoOpt {
    const w = this.next().text;
    switch (w) {
      case "local":
      case "neighbor": {
        const ip = this.peek().kind === "ip" ? this.expectIp() : null;
        let asn: number | null = null;
        if (this.isId("port") || this.isId("internal") || this.isId("external")) {
          const t = this.peek();
          this.report(posOf(t), "unsupported", `${w} ${t.text} is not supported by the game`);
          this.recover(false);
          return { k: w, pos, ip, asn: null };
        }
        if (this.eatId("as")) asn = this.optNumber();
        if (ip === null && asn === null) this.fail();
        this.semi();
        return { k: w, pos, ip, asn };
      }
      case "source": {
        this.expectKw("address");
        const ip = this.expectIp();
        this.semi();
        return { k: "sourceAddress", pos, ip };
      }
      case "multihop": {
        const n = this.isP(";") ? 64 : this.optNumber();
        this.semi();
        return { k: "multihop", pos, n };
      }
      case "direct":
        this.semi();
        return { k: "multihop", pos, n: null };
      case "rr":
        if (this.eatId("client")) {
          const on = this.switchValue();
          this.semi();
          return { k: "rrClient", pos, on };
        }
        this.expectKw("cluster");
        this.expectKw("id");
        {
          const v = this.expectQuad();
          this.semi();
          return { k: "rrClusterId", pos, v };
        }
      case "default": {
        this.expectKw("bgp_local_pref");
        const v = this.optNumber();
        this.semi();
        return { k: "defaultLocalPref", pos, v };
      }
      case "password": {
        const v = this.expectString();
        this.semi();
        return { k: "password", pos, v };
      }
    }
    this.i--;
    this.fail();
  }

  private staticRoute(pos: Pos): ProtoOpt | null {
    this.i++;
    const t = this.peek();
    if (t.kind !== "prefix") this.fail();
    this.i++;
    const net = t.value;
    if (this.eatId("blackhole")) {
      this.semi();
      return { k: "route", pos, net, via: null };
    }
    const target = this.peek();
    if (target.kind === "ident" && ["unreachable", "prohibit", "drop", "reject", "recursive", "mpls"].includes(target.text)) {
      this.report(posOf(target), "unsupported", `route ${target.text} is not supported by the game`);
      this.recover(false);
      return null;
    }
    this.expectKw("via");
    const hop = this.peek();
    if (hop.kind === "string") {
      this.report(posOf(hop), "unsupported", "route via an interface is not supported by the game");
      this.recover(false);
      return null;
    }
    const via = this.expectIp();
    if (!this.isP(";")) {
      const extra = this.peek();
      if (extra.kind !== "ident") this.fail();
      this.report(posOf(extra), "unsupported", `route ${extra.text} is not supported by the game`);
      this.recover(false);
      return null;
    }
    this.semi();
    return { k: "route", pos, net, via };
  }

  private area(pos: Pos): ProtoOpt {
    this.i++;
    const id = this.expectQuad();
    const ifaces: OspfIfaceDecl[] = [];
    this.expectP("{");
    this.items(() => {
      if (this.unsupported(UNSUPPORTED.area)) return;
      const ipos = posOf(this.peek());
      if (!this.isId("interface")) this.fail();
      const patterns = this.patterns();
      const opts: OspfIfaceOpt[] = [];
      if (this.eatP("{")) {
        this.items(() => {
          const o = this.ifaceOpt();
          if (o !== null) opts.push(o);
        });
        this.optSemi();
      }
      ifaces.push({ pos: ipos, patterns, opts });
    });
    this.optSemi();
    return { k: "area", pos, id, ifaces };
  }

  private ifaceOpt(): OspfIfaceOpt | null {
    if (this.unsupported(UNSUPPORTED.iface)) return null;
    const t = this.next();
    const pos = posOf(t);
    let o: OspfIfaceOpt;
    switch (t.text) {
      case "cost":
      case "hello":
      case "dead":
        o = { k: t.text, pos, v: this.optNumber() };
        break;
      case "stub":
        o = { k: "stub", pos, v: this.switchValue() };
        break;
      case "type": {
        const v = this.peek();
        if (v.kind === "ident" && ["nonbroadcast", "nbma", "pointomultipoint", "ptmp"].includes(v.text)) {
          this.report(posOf(v), "unsupported", `type ${v.text} is not supported by the game`);
          this.recover(false);
          return null;
        }
        if (this.eatId("ptp") || this.eatId("pointopoint")) o = { k: "type", pos, v: "ptp" };
        else if (this.eatId("broadcast") || this.eatId("bcast")) o = { k: "type", pos, v: "broadcast" };
        else this.fail();
        break;
      }
      default:
        this.fail(t);
    }
    this.semi();
    return o;
  }

  private channelOpt(): ChannelOpt | null {
    if (this.unsupported(UNSUPPORTED.channel)) return null;
    const t = this.next();
    const pos = posOf(t);
    switch (t.text) {
      case "table": {
        const name = this.expectName().text;
        this.semi();
        return { k: "table", pos, name };
      }
      case "import":
      case "export": {
        if (t.text === "import" && this.eatId("limit")) {
          let limit: number | null = null;
          if (!this.eatId("off")) limit = this.optNumber();
          if (this.eatId("action")) {
            this.next();
            this.report(pos, "unsupported", "import limit action is ignored by the game", "warning");
          }
          this.semi();
          return { k: "importLimit", pos, limit };
        }
        const spec = this.filterSpec();
        if (spec.k === "inline") this.optSemi();
        else this.semi();
        return { k: t.text, pos, spec };
      }
      case "next":
        this.expectKw("hop");
        this.expectKw("self");
        {
          const on = this.switchValue();
          this.semi();
          return { k: "nextHopSelf", pos, on };
        }
    }
    this.fail(t);
  }

  private filterSpec(): FilterSpec {
    const t = this.peek();
    const pos = posOf(t);
    if (this.eatId("all")) return { k: "all", pos };
    if (this.eatId("none")) return { k: "none", pos };
    if (this.eatId("where")) return { k: "where", pos, e: this.expr() };
    this.expectKw("filter");
    if (this.eatP("{")) return { k: "inline", pos, body: this.stmtList() };
    return { k: "named", pos: posOf(this.peek()), name: this.expectName().text };
  }

  // ---- statements ----

  /** Statements up to and including `}` (the `{` is already consumed). */
  private stmtList(): Stmt[] {
    const out: Stmt[] = [];
    this.items(() => {
      const s = this.stmt();
      if (s !== null) out.push(s);
    });
    return out;
  }

  private stmt(): Stmt | null {
    const t = this.peek();
    const pos = posOf(t);
    if (t.kind === "punct") {
      if (t.text === ";") {
        this.i++;
        return null;
      }
      if (t.text === "{") {
        this.i++;
        return { k: "block", pos, body: this.stmtList() };
      }
      this.fail();
    }
    if (t.kind !== "ident") this.fail();
    if (TYPE_WORDS.has(t.text)) return this.declStmt();
    switch (t.text) {
      case "if": {
        this.i++;
        const cond = this.expr();
        this.expectKw("then");
        const then = this.requireStmt();
        const els = this.eatId("else") ? this.requireStmt() : null;
        return { k: "if", pos, cond, then, else: els };
      }
      case "case":
        return this.caseStmt();
      case "accept":
      case "reject": {
        this.i++;
        const msg = this.isP(";") ? null : this.expr();
        this.semi();
        return { k: t.text, pos, msg };
      }
      case "return": {
        this.i++;
        const e = this.isP(";") ? null : this.expr();
        this.semi();
        return { k: "return", pos, e };
      }
      case "print":
      case "printn": {
        this.i++;
        const args = [this.expr()];
        while (this.eatP(",")) args.push(this.expr());
        this.semi();
        return { k: "print", pos, args };
      }
      case "for": {
        this.i++;
        if (TYPE_WORDS.has(this.peek().text)) this.type();
        this.expectName();
        this.expectKw("in");
        this.expr();
        this.expectKw("do");
        this.requireStmt();
        return { k: "for", pos };
      }
    }
    const name = this.expectName().text;
    if (this.eatP("=")) {
      const e = this.expr();
      this.semi();
      return { k: "assign", pos, name, e };
    }
    if (this.eatP(".")) {
      const mt = this.peek();
      if (mt.kind !== "ident") this.fail();
      this.i++;
      const m = mt.text;
      const args = m === "empty" && !this.isP("(") ? [] : this.args();
      this.semi();
      return { k: "methodStmt", pos, target: name, name: m, args };
    }
    if (this.isP("(")) {
      const args = this.args();
      this.semi();
      return { k: "call", pos, name, args };
    }
    this.fail();
  }

  /** The body of `if`/`else`/`for`: a statement, an empty `;` becomes an empty block. */
  private requireStmt(): Stmt {
    const pos = posOf(this.peek());
    return this.stmt() ?? { k: "block", pos, body: [] };
  }

  private declStmt(): Stmt {
    const pos = posOf(this.peek());
    const type = this.type();
    const name = this.expectName().text;
    const init = this.eatP("=") ? this.expr() : null;
    this.semi();
    return { k: "decl", pos, type, name, init };
  }

  private caseStmt(): Stmt {
    const pos = posOf(this.next());
    const e = this.expr();
    this.expectP("{");
    const arms: CaseArm[] = [];
    let els: Stmt[] | null = null;
    let cur: Stmt[] | null = null;
    this.items(() => {
      if (this.isId("else") && this.isP(":", 1)) {
        this.i += 2;
        cur = els = [];
        return;
      }
      if (els === null) {
        const apos = posOf(this.peek());
        const labels = this.tryLabels();
        if (labels !== null) {
          const arm: CaseArm = { pos: apos, labels, body: [] };
          arms.push(arm);
          cur = arm.body;
          return;
        }
      }
      const body: Stmt[] | null = cur;
      if (body === null) this.fail();
      const s = this.stmt();
      if (s !== null) body.push(s);
    });
    return { k: "case", pos, e, arms, else: els };
  }

  /** `item, item:` when the next tokens form case labels; otherwise rewinds and returns null. */
  private tryLabels(): SetItem[] | null {
    const save = this.i;
    const saveDiags = this.diagnostics.length;
    try {
      const items = [this.setItem()];
      while (this.eatP(",")) items.push(this.setItem());
      if (this.eatP(":")) return items;
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
    }
    this.i = save;
    this.diagnostics.length = saveDiags;
    return null;
  }

  private args(): Expr[] {
    this.expectP("(");
    const out: Expr[] = [];
    if (!this.isP(")")) {
      out.push(this.expr());
      while (this.eatP(",")) out.push(this.expr());
    }
    this.expectP(")");
    return out;
  }

  // ---- expressions ----

  expr(): Expr {
    return this.orExpr();
  }

  private binary(ops: (s: string) => boolean, sub: () => Expr): Expr {
    let l = sub();
    for (;;) {
      const t = this.peek();
      if (t.kind !== "punct" || !ops(t.text)) return l;
      this.i++;
      const op = (t.text === "==" ? "=" : t.text) as BinaryOp;
      l = { k: "binary", pos: posOf(t), op, l, r: sub() };
    }
  }
  private orExpr(): Expr {
    return this.binary((s) => s === "||", () => this.andExpr());
  }
  private andExpr(): Expr {
    return this.binary((s) => s === "&&", () => this.cmpExpr());
  }
  private cmpExpr(): Expr {
    return this.binary((s) => CMP_OPS.has(s), () => this.addExpr());
  }
  private addExpr(): Expr {
    return this.binary((s) => s === "+" || s === "-", () => this.mulExpr());
  }
  private mulExpr(): Expr {
    return this.binary((s) => s === "*" || s === "/", () => this.unary());
  }

  private unary(): Expr {
    const t = this.peek();
    const pos = posOf(t);
    if (this.isP("-") && this.isP("-", 1) && this.isP("-", 2) && this.isId("empty", 3) && this.isP("-", 4) && this.isP("-", 5) && this.isP("-", 6)) {
      this.i += 7;
      return { k: "empty", pos, t: "lclist" };
    }
    if (this.isP("-") && this.isId("empty", 1) && this.isP("-", 2)) {
      this.i += 3;
      return { k: "empty", pos, t: "clist" };
    }
    if (this.isP("+") && this.isId("empty", 1) && this.isP("+", 2)) {
      this.i += 3;
      return { k: "empty", pos, t: "bgppath" };
    }
    if (this.eatP("!")) return { k: "unary", pos, op: "!", e: this.unary() };
    if (this.eatP("-")) return { k: "unary", pos, op: "-", e: this.unary() };
    return this.postfix(this.primary());
  }

  private postfix(base: Expr): Expr {
    let e = base;
    while (this.isP(".")) {
      this.i++;
      const t = this.peek();
      if (t.kind !== "ident") this.fail();
      this.i++;
      e = this.isP("(") ? { k: "method", pos: posOf(t), e, name: t.text, args: this.args() } : { k: "prop", pos: posOf(t), e, name: t.text };
    }
    return e;
  }

  private primary(): Expr {
    const t = this.peek();
    const pos = posOf(t);
    switch (t.kind) {
      case "number": this.i++; return { k: "num", pos, v: t.value };
      case "ip": this.i++; return { k: "ip", pos, v: t.value };
      case "prefix": this.i++; return { k: "prefix", pos, v: t.value };
      case "string": this.i++; return { k: "str", pos, v: t.value };
      case "ident": {
        if (t.text === "true" || t.text === "false") {
          this.i++;
          return { k: "bool", pos, v: t.text === "true" };
        }
        const name = this.expectName().text;
        if (this.isP("(")) return { k: "call", pos, name, args: this.args() };
        return { k: "name", pos, name };
      }
      case "punct":
        if (t.text === "(") {
          this.i++;
          const a = this.expr();
          if (this.eatP(")")) return a;
          this.expectP(",");
          const b = this.expr();
          if (this.eatP(")")) return { k: "pair", pos, a, b };
          this.expectP(",");
          const c = this.expr();
          this.expectP(")");
          return { k: "lc", pos, a, b, c };
        }
        if (t.text === "[") {
          this.i++;
          const items: SetItem[] = [];
          if (!this.isP("]")) {
            items.push(this.setItem());
            while (this.eatP(",")) items.push(this.setItem());
          }
          this.expectP("]");
          return { k: "set", pos, items };
        }
        if (t.text === "[=") return this.mask();
    }
    this.fail();
  }

  /** A set or case-label item. Non-prefix scalars must be simple terms or parenthesised, as in BIRD. */
  private setItem(): SetItem {
    const t = this.peek();
    const pos = posOf(t);
    if (t.kind === "prefix") {
      this.i++;
      let mod: PrefixMod = { k: "exact" };
      if (this.eatP("+")) mod = { k: "plus" };
      else if (this.eatP("-")) mod = { k: "minus" };
      else if (this.eatP("{")) {
        const lo = this.expectNumber();
        this.expectP(",");
        const hi = this.expectNumber();
        this.expectP("}");
        mod = { k: "range", lo, hi };
      }
      return { k: "prefix", pos, p: t.value, mod };
    }
    if (this.eatP("(")) {
      const parts = [this.patPart()];
      while (this.eatP(",")) parts.push(this.patPart());
      this.expectP(")");
      const [a, b, c] = parts;
      if (parts.length === 2) return { k: "pair", pos, a: a!, b: b! };
      if (parts.length === 3) return { k: "lc", pos, a: a!, b: b!, c: c! };
      if (parts.length !== 1 || a!.k !== "val") this.fail(t);
      return { k: "scalar", pos, lo: this.postfix(a!.e), hi: this.eatP("..") ? this.unary() : null };
    }
    const lo = this.unary();
    return { k: "scalar", pos, lo, hi: this.eatP("..") ? this.unary() : null };
  }

  private patPart(): PatPart {
    if (this.eatP("*")) return { k: "any" };
    const e = this.expr();
    if (this.eatP("..")) return { k: "range", lo: e, hi: this.expr() };
    return { k: "val", e };
  }

  private mask(): Expr {
    const pos = posOf(this.next());
    const items: MaskItem[] = [];
    while (!this.isP("=]")) {
      const t = this.peek();
      const ipos = posOf(t);
      if (this.eatP("*")) items.push({ k: "any", pos: ipos });
      else if (this.eatP("?")) items.push({ k: "one", pos: ipos });
      else if (this.isP("+")) {
        const prev = items.at(-1);
        if (prev === undefined || prev.k === "any" || prev.k === "one" || prev.plus) this.fail();
        this.i++;
        prev.plus = true;
      } else if (this.isP("[")) items.push({ k: "set", pos: ipos, set: this.primary(), plus: false });
      else if (t.kind === "number" || t.kind === "ident" || this.isP("(")) {
        const e = this.primary();
        if (this.eatP("..")) items.push({ k: "range", pos: ipos, lo: e, hi: this.primary(), plus: false });
        else items.push({ k: "asn", pos: ipos, e, plus: false });
      } else this.fail();
    }
    this.i++;
    return { k: "mask", pos, items };
  }
}
