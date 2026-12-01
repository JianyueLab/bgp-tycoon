import { describe, expect, test } from "bun:test";
import { formatIp, formatPrefix, parseIp, parsePrefix } from "@bgp-tycoon/core";
import type { Decl, Expr, FilterDecl, FunctionDecl, ProtocolDecl, Stmt, TemplateDecl } from "./ast.ts";
import { lex } from "./lexer.ts";
import { parse } from "./parser.ts";

const run = (src: string) => {
  const l = lex(src, "bird.conf");
  const p = parse(l.tokens, "bird.conf");
  return { ast: p.ast, diags: [...l.diagnostics, ...p.diagnostics].map((d) => `${d.line}:${d.col} ${d.severity} ${d.kind} ${d.message}`) };
};
const decls = (src: string): Decl[] => {
  const r = run(src);
  expect(r.diags).toEqual([]);
  return r.ast.decls;
};
const one = <T extends Decl>(src: string): T => decls(src)[0] as T;
const proto = (src: string) => one<ProtocolDecl>(src);
const body = (stmts: string): Stmt[] => one<FilterDecl>(`filter f { ${stmts} }`).body;
const stmt = (s: string): Stmt => body(s)[0]!;
const expr = (e: string): Expr => (stmt(`x = ${e};`) as Extract<Stmt, { k: "assign" }>).e;
const diags = (src: string) => run(src).diags;

/** Drops positions so expected ASTs stay readable. */
const s = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(s);
  if (v === null || typeof v !== "object") return v;
  const o = v as Record<string, unknown>;
  if ("af" in o && "v" in o) return "len" in o ? formatPrefix(o as never) : formatIp(o as never);
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(o)) if (k !== "pos" && k !== "namePos" && k !== "fromPos" && k !== "tablePos") out[k] = s(x);
  return out;
};

describe("top level", () => {
  test("router id as IPv4 and number", () => {
    expect(s(one("router id 192.0.2.1;"))).toEqual({ k: "routerId", v: 0xc0000201 });
    expect(s(one("router id 42;"))).toEqual({ k: "routerId", v: 42 });
  });
  test("define", () => {
    expect(s(one("define MYAS = 64512;"))).toEqual({ k: "define", name: "MYAS", e: { k: "num", v: 64512 } });
  });
  test("roa tables", () => {
    expect(s(decls("roa4 table r4; roa6 table r6;"))).toEqual([
      { k: "roaTable", af: 4, name: "r4" },
      { k: "roaTable", af: 6, name: "r6" },
    ]);
  });
  test("template bgp with from", () => {
    const t = one<TemplateDecl>("template bgp ibgp from base { local as 65000; }");
    expect(s(t)).toEqual({ k: "template", kind: "bgp", name: "ibgp", from: "base", opts: [{ k: "local", ip: null, asn: 65000 }] });
  });
  test("protocol with name, without name, with from", () => {
    expect(s(proto("protocol device {}"))).toMatchObject({ kind: "device", name: null, from: null, opts: [] });
    expect(s(proto("protocol bgp up1 from tpl { }"))).toMatchObject({ kind: "bgp", name: "up1", from: "tpl" });
    expect(s(proto("protocol bgp from tpl { }"))).toMatchObject({ kind: "bgp", name: null, from: "tpl" });
  });
  test("protocol positions", () => {
    const p = proto("\n  protocol bgp up1 { }");
    expect(p.pos).toEqual({ line: 2, col: 3 });
    expect(p.namePos).toEqual({ line: 2, col: 16 });
  });
  test("filter", () => {
    expect(s(one("filter f { accept; }"))).toEqual({ k: "filter", name: "f", body: [{ k: "accept", msg: null }] });
  });
  test("filter with deprecated local declarations before the body", () => {
    expect(s(one<FilterDecl>("filter f int a; { accept; }").body)).toEqual([{ k: "decl", type: "int", name: "a", init: null }, { k: "accept", msg: null }]);
  });
  test("function with params and return type", () => {
    const f = one<FunctionDecl>("function f(int a, prefix set b) -> bool { return true; }");
    expect(s(f)).toEqual({
      k: "function", name: "f", ret: "bool",
      params: [{ type: "int", name: "a" }, { type: "prefix set", name: "b" }],
      body: [{ k: "return", e: { k: "bool", v: true } }],
    });
  });
  test("function params separated by semicolons (BIRD 2.0 syntax), no return type", () => {
    const f = one<FunctionDecl>("function f(int a; int b) { return a; }");
    expect(f.params.map((p) => p.name)).toEqual(["a", "b"]);
    expect(f.ret).toBeNull();
  });
});

describe("protocols", () => {
  test("ospf versions", () => {
    expect(proto("protocol ospf v2 o { }")).toMatchObject({ kind: "ospf", version: 2, name: "o" });
    expect(proto("protocol ospf v3 { }")).toMatchObject({ kind: "ospf", version: 3, name: null });
    expect(proto("protocol ospf { }")).toMatchObject({ kind: "ospf", version: 2 });
  });
  test("channel without block", () => {
    expect(s(proto("protocol direct { ipv4; ipv6; }").opts)).toEqual([
      { k: "channel", af: 4, opts: [] },
      { k: "channel", af: 6, opts: [] },
    ]);
  });
  test("channel table, import all, export none", () => {
    expect(s(proto("protocol static { ipv4 { table master4; import all; export none; }; }").opts[0])).toEqual({
      k: "channel", af: 4, opts: [{ k: "table", name: "master4" }, { k: "import", spec: { k: "all" } }, { k: "export", spec: { k: "none" } }],
    });
  });
  test("channel import filter NAME and inline filter", () => {
    const c = s(proto("protocol bgp { ipv4 { import filter f; export filter { reject; }; }; }").opts[0]);
    expect(c).toEqual({ k: "channel", af: 4, opts: [
      { k: "import", spec: { k: "named", name: "f" } },
      { k: "export", spec: { k: "inline", body: [{ k: "reject", msg: null }] } },
    ] });
  });
  test("channel where", () => {
    const c = s(proto("protocol bgp { ipv6 { export where source = RTS_STATIC; }; }").opts[0]);
    expect(c).toMatchObject({ opts: [{ k: "export", spec: { k: "where", e: { k: "binary", op: "=", l: { k: "name", name: "source" }, r: { k: "name", name: "RTS_STATIC" } } } }] });
  });
  test("next hop self and import limit", () => {
    const r = run("protocol bgp { ipv4 { next hop self; import limit 100 action block; import limit off; next hop self off; }; }");
    expect(s((r.ast.decls[0] as ProtocolDecl).opts[0])).toEqual({ k: "channel", af: 4, opts: [
      { k: "nextHopSelf", on: true },
      { k: "importLimit", limit: 100 },
      { k: "importLimit", limit: null },
      { k: "nextHopSelf", on: false },
    ] });
    expect(r.diags).toEqual(["1:38 warning unsupported import limit action is ignored by the game"]);
  });
  test("bgp options", () => {
    const p = proto(`protocol bgp {
      local 10.0.0.1 as 65000; neighbor 10.0.0.2 as 65001; source address 10.0.0.1;
      multihop; multihop 3; direct; rr client; rr cluster id 1.2.3.4; rr cluster id 7;
      default bgp_local_pref 200; password "s3cret";
    }`);
    expect(s(p.opts)).toEqual([
      { k: "local", ip: "10.0.0.1", asn: 65000 },
      { k: "neighbor", ip: "10.0.0.2", asn: 65001 },
      { k: "sourceAddress", ip: "10.0.0.1" },
      { k: "multihop", n: 64 },
      { k: "multihop", n: 3 },
      { k: "multihop", n: null },
      { k: "rrClient", on: true },
      { k: "rrClusterId", v: 0x01020304 },
      { k: "rrClusterId", v: 7 },
      { k: "defaultLocalPref", v: 200 },
      { k: "password", v: "s3cret" },
    ]);
  });
  test("local without address, local address without as", () => {
    expect(s(proto("protocol bgp { local as 1; local 2001:db8::1; }").opts)).toEqual([
      { k: "local", ip: null, asn: 1 },
      { k: "local", ip: "2001:db8::1", asn: null },
    ]);
  });
  test("direct interfaces", () => {
    expect(s(proto('protocol direct { interface "eth*", "lo"; }').opts)).toEqual([{ k: "interface", patterns: ["eth*", "lo"] }]);
  });
  test("static routes", () => {
    expect(s(proto("protocol static { ipv4; route 10.0.0.0/8 via 192.0.2.1; route 10.1.0.0/16 blackhole; }").opts.slice(1))).toEqual([
      { k: "route", net: "10.0.0.0/8", via: "192.0.2.1" },
      { k: "route", net: "10.1.0.0/16", via: null },
    ]);
  });
  test("ospf area with interfaces and options", () => {
    const p = proto(`protocol ospf v2 {
      ipv4 { import all; };
      area 0 { interface "eth0", "eth1" { cost 5; type ptp; stub yes; hello 5; dead 20; }; interface "lo" { stub; }; interface "eth2"; };
      area 0.0.0.1 { interface "eth3" { type pointopoint; type bcast; }; };
    }`);
    expect(s(p.opts.slice(1))).toEqual([
      { k: "area", id: 0, ifaces: [
        { patterns: ["eth0", "eth1"], opts: [{ k: "cost", v: 5 }, { k: "type", v: "ptp" }, { k: "stub", v: true }, { k: "hello", v: 5 }, { k: "dead", v: 20 }] },
        { patterns: ["lo"], opts: [{ k: "stub", v: true }] },
        { patterns: ["eth2"], opts: [] },
      ] },
      { k: "area", id: 1, ifaces: [{ patterns: ["eth3"], opts: [{ k: "type", v: "ptp" }, { k: "type", v: "broadcast" }] }] },
    ]);
  });
  test("rpki roa channels; remote options are ignored with a warning", () => {
    const r = run('protocol rpki { roa4 { table r4; }; roa6 { table r6; }; remote "validator" port 323; transport tcp { authentication none; }; }');
    expect(s((r.ast.decls[0] as ProtocolDecl).opts)).toEqual([
      { k: "roaChannel", af: 4, table: "r4" },
      { k: "roaChannel", af: 6, table: "r6" },
    ]);
    expect(r.diags).toEqual([
      "1:57 warning unsupported remote is ignored by the game",
      "1:86 warning unsupported transport is ignored by the game",
    ]);
  });
  test("unsupported protocol kinds and options", () => {
    expect(diags("protocol kernel { ipv4 { export all; }; }\nprotocol device { scan time 10; }\nprotocol bgp { hold time 90; }")).toEqual([
      "1:10 error unsupported protocol kernel is not supported by the game",
      "2:19 error unsupported scan time is not supported by the game",
      "3:16 error unsupported hold time is not supported by the game",
    ]);
  });
  test("unsupported top-level statements", () => {
    expect(diags('log syslog all;\nipv4 table t4;\ntemplate static s { }')).toEqual([
      "1:1 error unsupported log is not supported by the game",
      "2:1 error unsupported ipv4 table is not supported by the game",
      "3:10 error unsupported template static is not supported by the game",
    ]);
  });
});

describe("statements", () => {
  test("if/then/else", () => {
    expect(s(stmt("if true then accept; else reject;"))).toEqual({ k: "if", cond: { k: "bool", v: true }, then: { k: "accept", msg: null }, else: { k: "reject", msg: null } });
    expect(s(stmt("if true then accept;"))).toMatchObject({ k: "if", else: null });
  });
  test("block", () => {
    expect(s(stmt("{ accept; reject; }"))).toEqual({ k: "block", body: [{ k: "accept", msg: null }, { k: "reject", msg: null }] });
  });
  test("case with values, ranges, multiple statements and else", () => {
    expect(s(stmt("case bgp_path.len { 1, 2: accept; 3..5: print 1; reject; ROA_INVALID: reject; else: accept \"x\"; }"))).toEqual({
      k: "case", e: { k: "prop", e: { k: "name", name: "bgp_path" }, name: "len" },
      arms: [
        { labels: [{ k: "scalar", lo: { k: "num", v: 1 }, hi: null }, { k: "scalar", lo: { k: "num", v: 2 }, hi: null }], body: [{ k: "accept", msg: null }] },
        { labels: [{ k: "scalar", lo: { k: "num", v: 3 }, hi: { k: "num", v: 5 } }], body: [{ k: "print", args: [{ k: "num", v: 1 }] }, { k: "reject", msg: null }] },
        { labels: [{ k: "scalar", lo: { k: "name", name: "ROA_INVALID" }, hi: null }], body: [{ k: "reject", msg: null }] },
      ],
      else: [{ k: "accept", msg: { k: "str", v: "x" } }],
    });
  });
  test("case arm statements starting with an identifier", () => {
    const c = stmt("case 1 { 1: x = 2; f(); 2: accept; }") as Extract<Stmt, { k: "case" }>;
    expect(c.arms.map((a) => a.body.map((b) => b.k))).toEqual([["assign", "call"], ["accept"]]);
  });
  test("accept/reject with message", () => {
    expect(s(stmt('reject "bogon";'))).toEqual({ k: "reject", msg: { k: "str", v: "bogon" } });
  });
  test("return with and without value", () => {
    expect(s(body("return; return 1;"))).toEqual([{ k: "return", e: null }, { k: "return", e: { k: "num", v: 1 } }]);
  });
  test("print and printn", () => {
    expect(s(body('print "a", net; printn 1;'))).toEqual([
      { k: "print", args: [{ k: "str", v: "a" }, { k: "name", name: "net" }] },
      { k: "print", args: [{ k: "num", v: 1 }] },
    ]);
  });
  test("attribute assignment", () => {
    expect(s(stmt("bgp_local_pref = 200;"))).toEqual({ k: "assign", name: "bgp_local_pref", e: { k: "num", v: 200 } });
  });
  test("method statements", () => {
    expect(s(body("bgp_path.prepend(65000); bgp_community.add((1,2)); bgp_community.delete([(1,*)]); bgp_large_community.filter([(1,2,*)]); bgp_community.empty;"))).toEqual([
      { k: "methodStmt", target: "bgp_path", name: "prepend", args: [{ k: "num", v: 65000 }] },
      { k: "methodStmt", target: "bgp_community", name: "add", args: [{ k: "pair", a: { k: "num", v: 1 }, b: { k: "num", v: 2 } }] },
      { k: "methodStmt", target: "bgp_community", name: "delete", args: [{ k: "set", items: [{ k: "pair", a: { k: "val", e: { k: "num", v: 1 } }, b: { k: "any" } }] }] },
      { k: "methodStmt", target: "bgp_large_community", name: "filter", args: [{ k: "set", items: [{ k: "lc", a: { k: "val", e: { k: "num", v: 1 } }, b: { k: "val", e: { k: "num", v: 2 } }, c: { k: "any" } }] }] },
      { k: "methodStmt", target: "bgp_community", name: "empty", args: [] },
    ]);
  });
  test("function call statement", () => {
    expect(s(stmt("f(1, net);"))).toEqual({ k: "call", name: "f", args: [{ k: "num", v: 1 }, { k: "name", name: "net" }] });
  });
  test("local declarations", () => {
    expect(s(body("int a; prefix set p = [10.0.0.0/8]; bool b = true;"))).toEqual([
      { k: "decl", type: "int", name: "a", init: null },
      { k: "decl", type: "prefix set", name: "p", init: { k: "set", items: [{ k: "prefix", p: "10.0.0.0/8", mod: { k: "exact" } }] } },
      { k: "decl", type: "bool", name: "b", init: { k: "bool", v: true } },
    ]);
  });
  test("for loop is parsed for the checker", () => {
    expect(s(body("for int asn in bgp_path do { print asn; } accept;"))).toEqual([{ k: "for" }, { k: "accept", msg: null }]);
  });
});

describe("expressions", () => {
  test("precedence: || < && < comparison < + - < * / < unary", () => {
    const e = expr("!a || b && c = 1 + 2 * 3");
    expect(s(e)).toEqual({
      k: "binary", op: "||",
      l: { k: "unary", op: "!", e: { k: "name", name: "a" } },
      r: { k: "binary", op: "&&", l: { k: "name", name: "b" }, r: {
        k: "binary", op: "=", l: { k: "name", name: "c" },
        r: { k: "binary", op: "+", l: { k: "num", v: 1 }, r: { k: "binary", op: "*", l: { k: "num", v: 2 }, r: { k: "num", v: 3 } } },
      } },
    });
  });
  test("== is equality, all comparison and match operators", () => {
    for (const op of ["!=", "<", ">", "<=", ">=", "~", "!~"]) expect(expr(`a ${op} b`)).toMatchObject({ k: "binary", op });
    expect(expr("a == b")).toMatchObject({ k: "binary", op: "=" });
  });
  test("left associativity and parentheses", () => {
    expect(s(expr("10 - 2 - 3"))).toMatchObject({ op: "-", l: { op: "-" } });
    expect(s(expr("2 * (3 + 4)"))).toMatchObject({ op: "*", r: { op: "+" } });
  });
  test("literals", () => {
    expect(s(expr("1.2.3.4"))).toEqual({ k: "ip", v: "1.2.3.4" });
    expect(s(expr("2001:db8::/32"))).toEqual({ k: "prefix", v: "2001:db8::/32" });
    expect(s(expr('"str"'))).toEqual({ k: "str", v: "str" });
    expect(s(expr("false"))).toEqual({ k: "bool", v: false });
    expect(s(expr("0x10"))).toEqual({ k: "num", v: 16 });
  });
  test("pairs and large communities", () => {
    expect(s(expr("(64512, 1+1)"))).toEqual({ k: "pair", a: { k: "num", v: 64512 }, b: { k: "binary", op: "+", l: { k: "num", v: 1 }, r: { k: "num", v: 1 } } });
    expect(s(expr("(1, 2, 3)"))).toEqual({ k: "lc", a: { k: "num", v: 1 }, b: { k: "num", v: 2 }, c: { k: "num", v: 3 } });
  });
  test("empty lists", () => {
    expect(s(expr("+empty+"))).toEqual({ k: "empty", t: "bgppath" });
    expect(s(expr("-empty-"))).toEqual({ k: "empty", t: "clist" });
    expect(s(expr("---empty---"))).toEqual({ k: "empty", t: "lclist" });
  });
  test("prefix sets with modifiers", () => {
    expect(s(expr("[ 10.0.0.0/8, 10.0.0.0/8+, 10.0.0.0/8-, 10.0.0.0/8{16,24}, 2001:db8::/32+ ]"))).toEqual({ k: "set", items: [
      { k: "prefix", p: "10.0.0.0/8", mod: { k: "exact" } },
      { k: "prefix", p: "10.0.0.0/8", mod: { k: "plus" } },
      { k: "prefix", p: "10.0.0.0/8", mod: { k: "minus" } },
      { k: "prefix", p: "10.0.0.0/8", mod: { k: "range", lo: 16, hi: 24 } },
      { k: "prefix", p: "2001:db8::/32", mod: { k: "plus" } },
    ] });
  });
  test("number sets with ranges, constants and parenthesised expressions", () => {
    expect(s(expr("[1, 5..10, ONE, (2+1)]"))).toEqual({ k: "set", items: [
      { k: "scalar", lo: { k: "num", v: 1 }, hi: null },
      { k: "scalar", lo: { k: "num", v: 5 }, hi: { k: "num", v: 10 } },
      { k: "scalar", lo: { k: "name", name: "ONE" }, hi: null },
      { k: "scalar", lo: { k: "binary", op: "+", l: { k: "num", v: 2 }, r: { k: "num", v: 1 } }, hi: null },
    ] });
  });
  test("pair sets", () => {
    expect(s(expr("[(64512,*), (64512, 100..200), (*, 5)]"))).toEqual({ k: "set", items: [
      { k: "pair", a: { k: "val", e: { k: "num", v: 64512 } }, b: { k: "any" } },
      { k: "pair", a: { k: "val", e: { k: "num", v: 64512 } }, b: { k: "range", lo: { k: "num", v: 100 }, hi: { k: "num", v: 200 } } },
      { k: "pair", a: { k: "any" }, b: { k: "val", e: { k: "num", v: 5 } } },
    ] });
  });
  test("path masks", () => {
    expect(s(expr("[= * 64600 ? 3..5 (1+2) a [1, 2] 7+ =]"))).toEqual({ k: "mask", items: [
      { k: "any" },
      { k: "asn", e: { k: "num", v: 64600 }, plus: false },
      { k: "one" },
      { k: "range", lo: { k: "num", v: 3 }, hi: { k: "num", v: 5 }, plus: false },
      { k: "asn", e: { k: "binary", op: "+", l: { k: "num", v: 1 }, r: { k: "num", v: 2 } }, plus: false },
      { k: "asn", e: { k: "name", name: "a" }, plus: false },
      { k: "set", set: { k: "set", items: [{ k: "scalar", lo: { k: "num", v: 1 }, hi: null }, { k: "scalar", lo: { k: "num", v: 2 }, hi: null }] }, plus: false },
      { k: "asn", e: { k: "num", v: 7 }, plus: true },
    ] });
    expect(s(expr("[= =]"))).toEqual({ k: "mask", items: [] });
  });
  test("postfix properties, methods and calls", () => {
    expect(s(expr("bgp_path.len"))).toEqual({ k: "prop", e: { k: "name", name: "bgp_path" }, name: "len" });
    expect(s(expr("1.2.3.4.mask(8)"))).toEqual({ k: "method", e: { k: "ip", v: "1.2.3.4" }, name: "mask", args: [{ k: "num", v: 8 }] });
    expect(s(expr("net.ip.mask(16)"))).toMatchObject({ k: "method", e: { k: "prop", name: "ip" } });
    expect(s(expr("roa_check(r4, net, bgp_path.last)"))).toEqual({ k: "call", name: "roa_check", args: [
      { k: "name", name: "r4" }, { k: "name", name: "net" }, { k: "prop", e: { k: "name", name: "bgp_path" }, name: "last" },
    ] });
    expect(s(expr("defined(bgp_med)"))).toEqual({ k: "call", name: "defined", args: [{ k: "name", name: "bgp_med" }] });
    expect(s(expr("-x"))).toEqual({ k: "unary", op: "-", e: { k: "name", name: "x" } });
  });
  test("expression positions", () => {
    const e = expr("a + b") as Extract<Expr, { k: "binary" }>;
    expect(e.l.pos).toEqual({ line: 1, col: 16 });
    expect(e.r.pos).toEqual({ line: 1, col: 20 });
    expect(e.pos).toEqual({ line: 1, col: 18 });
  });
});

describe("errors and recovery", () => {
  test("unexpected token message", () => {
    expect(diags("filter f { accept }")).toEqual(["1:19 error syntax syntax error, unexpected '}'"]);
  });
  test("unexpected end of file", () => {
    expect(diags("filter f { accept;")).toEqual(["1:19 error syntax syntax error, unexpected end of file"]);
  });
  test("two independent errors are both reported", () => {
    const src = [
      "protocol bgp a {",
      "  local as ;",
      "  neighbor 10.0.0.1 as 1;",
      "}",
      "filter f {",
      "  if net then accept",
      "  reject;",
      "}",
    ].join("\n");
    const r = run(src);
    expect(r.diags).toEqual([
      "2:12 error syntax syntax error, unexpected ';'",
      "7:3 error syntax syntax error, unexpected 'reject'",
    ]);
    expect(r.ast.decls.map((d) => d.k)).toEqual(["protocol", "filter"]);
    expect(s((r.ast.decls[0] as ProtocolDecl).opts)).toEqual([{ k: "neighbor", ip: "10.0.0.1", asn: 1 }]);
  });
  test("a stray closing brace at top level is reported once and skipped", () => {
    expect(diags("}\nrouter id 1;")).toEqual(["1:1 error syntax syntax error, unexpected '}'"]);
  });
  test("a broken declaration header skips its block", () => {
    const r = run("protocol bgp a b { local as 1; }\nfilter f { accept; }");
    expect(r.diags).toEqual(["1:16 error syntax syntax error, unexpected 'b'"]);
    expect(r.ast.decls.map((d) => d.k)).toEqual(["filter"]);
  });
  test("router id must be IPv4", () => {
    expect(diags("router id 2001:db8::1;")).toEqual(["1:11 error semantic IPv4 address expected"]);
  });
  test("unknown top-level keyword is a syntax error", () => {
    expect(diags("bogus 1;")).toEqual(["1:1 error syntax syntax error, unexpected 'bogus'"]);
  });
  test("sanity: helpers parse addresses", () => {
    expect(formatIp(parseIp("10.0.0.1"))).toBe("10.0.0.1");
    expect(formatPrefix(parsePrefix("10.0.0.0/8"))).toBe("10.0.0.0/8");
  });
});
