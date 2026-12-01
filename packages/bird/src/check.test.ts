import { describe, expect, test } from "bun:test";
import type { CompileOptions } from "@bgp-tycoon/core";
import { check } from "./check.ts";
import { lex } from "./lexer.ts";
import { parse } from "./parser.ts";

const UNLOCKED: CompileOptions = { locked: { rpki: false, communities: false } };
const run = (src: string, opts: CompileOptions = UNLOCKED) => {
  const l = lex(src, "bird.conf");
  const p = parse(l.tokens, "bird.conf");
  const c = check(p.ast, opts);
  const all = [...l.diagnostics, ...p.diagnostics, ...c.diagnostics].sort((a, b) => a.line - b.line || a.col - b.col);
  const diags = all.map((d) => `${d.line}:${d.col} ${d.severity} ${d.kind} ${d.message}`);
  return { diags, symbols: c.symbols };
};
/** Diagnostics other than the missing-router-id warning. */
const diags = (src: string, opts?: CompileOptions) => run(`router id 1;\n${src}`, opts).diags;
const BGP = "local as 65000; neighbor 10.0.0.2 as 65000;";

describe("names", () => {
  test("unknown filter, function, template and table", () => {
    expect(diags([
      `protocol bgp { ${BGP} ipv4 { import filter nope; }; }`,
      "filter f { g(); accept; }",
      "protocol bgp from tpl { neighbor 10.0.0.3 as 65000; local as 65000; ipv4; }",
      "protocol rpki { roa4 { table r4; }; }",
      "protocol static { ipv4 { table t4; }; }",
    ].join("\n"))).toEqual([
      "2:81 error semantic Unknown filter nope",
      "3:12 error semantic Unknown function g",
      "4:19 error semantic Unknown template tpl",
      "5:24 error semantic Unknown table r4",
      "6:26 error semantic Unknown table t4",
    ]);
  });
  test("duplicate protocol, filter and function names", () => {
    expect(diags([
      "protocol device d { }",
      "protocol device d { }",
      "filter f { accept; }",
      "filter f { accept; }",
      "function g() { return; }",
      "function g() { return; }",
    ].join("\n"))).toEqual([
      "3:17 error semantic Duplicate protocol name d",
      "5:8 error semantic Duplicate filter name f",
      "7:10 error semantic Duplicate function name g",
    ]);
  });
  test("protocols without a name get BIRD's generated names, numbered per kind", () => {
    const { symbols, diags: d } = run([
      "router id 1;",
      "protocol device { }",
      "protocol direct { ipv4; }",
      "protocol static { ipv4; }",
      "protocol static { ipv6; }",
      "protocol ospf v2 { ipv4; }",
      `protocol bgp { ${BGP} ipv4; }`,
      `protocol bgp { ${BGP} ipv4; }`,
      "protocol rpki { }",
    ].join("\n"));
    expect(d).toEqual([]);
    expect(symbols.protocols.map((p) => p.name)).toEqual(["device1", "direct1", "static1", "static2", "ospf1", "bgp1", "bgp2", "rpki1"]);
  });
  test("generated names skip names already taken", () => {
    const { symbols } = run("router id 1; protocol device device1 { } protocol device { }");
    expect(symbols.protocols.map((p) => p.name)).toEqual(["device1", "device2"]);
  });
  test("templates: options are copied, the protocol overrides, channels merge per family", () => {
    const { symbols, diags: d } = run([
      "router id 1;",
      "template bgp base { local as 65000; multihop; ipv4 { import all; export none; }; }",
      "template bgp ibgp from base { ipv4 { export all; }; ipv6 { import all; export all; }; }",
      "protocol bgp r1 from ibgp { neighbor 10.0.0.2 as 65000; multihop 2; }",
    ].join("\n"));
    expect(d).toEqual([]);
    const p = symbols.protocols[0]!;
    expect(p.opts.filter((o) => o.k !== "channel").map((o) => o.k)).toEqual(["local", "multihop", "neighbor", "multihop"]);
    const channels = p.opts.filter((o) => o.k === "channel");
    expect(channels.map((c) => [c.af, c.opts.map((o) => (o.k === "import" || o.k === "export" ? `${o.k} ${o.spec.k}` : o.k))])).toEqual([
      [4, ["import all", "export none", "export all"]],
      [6, ["import all", "export all"]],
    ]);
  });
  test("constants", () => {
    expect(diags("define A = 1; define B = A + 1; define S = [1, A..B]; filter f { if B ~ S then accept; reject; }")).toEqual([]);
    expect(diags("define A = B;")).toEqual(["2:12 error semantic Unknown symbol B"]);
  });
});

describe("types", () => {
  test("assigning an ip to bgp_local_pref", () => {
    expect(diags("filter f { bgp_local_pref = 1.2.3.4; accept; }")).toEqual(["2:29 error semantic Type mismatch: bgp_local_pref is int, got ip"]);
  });
  test("net ~ 5", () => {
    expect(diags("filter f { if net ~ 5 then accept; reject; }")).toEqual(["2:19 error semantic Incompatible types for ~: prefix and int"]);
  });
  test("conditions must be bool", () => {
    expect(diags("filter f { if 1 then accept; reject; }")).toEqual(["2:15 error semantic Type mismatch: condition is bool, got int"]);
  });
  test("return type mismatch and return in a filter", () => {
    expect(diags("function f() -> int { return true; }\nfilter g { return 1; }")).toEqual([
      "2:23 error semantic Type mismatch: f returns int, got bool",
      "3:12 error semantic return is not allowed in filters",
    ]);
  });
  test("function arguments", () => {
    expect(diags("function f(int a) -> int { return a + 1; }\nfilter g { if f(net) = 2 then accept; if f() = 1 then accept; reject; }")).toEqual([
      "3:17 error semantic Type mismatch: argument 1 of f is int, got prefix",
      "3:42 error semantic Function f takes 1 argument, 0 given",
    ]);
  });
  test("read-only and unsupported attributes", () => {
    expect(diags("filter f { net = 10.0.0.0/8; gw = 1.2.3.4; if bgp_ext_community.len > 0 then reject; accept; }")).toEqual([
      "2:12 error semantic Attribute net is read-only",
      "2:30 error unsupported modifying gw is not supported by the game",
      "2:47 error unsupported attribute bgp_ext_community is not supported by the game",
    ]);
  });
  test("locals: declarations, scopes and constants", () => {
    expect(diags("filter f { int a = 1; { int b = a; } a = b; accept; }")).toEqual(["2:42 error semantic Unknown symbol b"]);
    expect(diags("define C = 1; filter f { C = 2; accept; }")).toEqual(["2:26 error semantic Cannot assign to constant C"]);
    expect(diags("filter f { quad q; accept; }")).toEqual(["2:12 error unsupported type quad is not supported by the game"]);
  });
  test("methods and properties", () => {
    expect(diags("filter f { bgp_path.prepend(1); bgp_community.add((1,2)); bgp_community.delete([(1,*)]); if net.len > 24 || net.type = NET_IP6 then reject; accept; }")).toEqual([]);
    expect(diags("filter f { bgp_path.prepend((1,2)); accept; }")).toEqual(["2:29 error semantic Type mismatch: argument 1 of bgppath.prepend is int, got pair"]);
  });
  test("case labels must match the expression", () => {
    expect(diags("filter f { case bgp_path.len { 1, 2..4: accept; else: reject; } }")).toEqual([]);
    expect(diags("filter f { case roa_check(r4) { ROA_INVALID: reject; } accept; }\nroa4 table r4;")).toEqual([]);
    expect(diags("filter f { case net.len { RTS_BGP: reject; } accept; }")).toEqual(["2:27 error semantic Type mismatch: case labels are enum set, expression is int"]);
  });
  test("set literal errors", () => {
    expect(diags("filter f { if net ~ [10.0.0.0/8, 2001:db8::/32] then accept; reject; }")).toEqual(["2:21 error semantic It is not possible to mix IPv4 and IPv6 prefixes in a prefix set"]);
    expect(diags("filter f { if (1,2) ~ [(70000, 1)] then accept; reject; }")).toEqual(["2:23 error semantic Value 70000 out of range for a pair"]);
  });
});

describe("unsupported features", () => {
  test("for loops", () => {
    expect(diags("filter f { for int a in bgp_path do print a; accept; }")).toEqual(["2:12 error unsupported loops are not supported by the game"]);
  });
  test("kernel protocol", () => {
    expect(diags("protocol kernel { ipv4 { export all; }; }")).toEqual(["2:10 error unsupported protocol kernel is not supported by the game"]);
  });
  test("unsupported built-in functions", () => {
    expect(diags("filter f { unset(bgp_med); accept; }")).toEqual(["2:12 error unsupported unset() is not supported by the game"]);
  });
});

describe("locked features", () => {
  const LOCK_RPKI: CompileOptions = { locked: { rpki: true, communities: false } };
  const LOCK_COMM: CompileOptions = { locked: { rpki: false, communities: true } };
  test("roa_check when RPKI is locked", () => {
    expect(diags("roa4 table r4;\nfilter f { if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject; accept; }", LOCK_RPKI)).toEqual([
      "3:15 error locked roa_check is locked: RPKI is not available yet",
    ]);
  });
  test("community literals and attributes when communities are locked", () => {
    expect(diags("filter f { bgp_community.add((1, 2)); if (1,2,3) ~ bgp_large_community then reject; accept; }", LOCK_COMM)).toEqual([
      "2:12 error locked bgp_community is locked: communities are not available yet",
      "2:30 error locked pair literals are locked: communities are not available yet",
      "2:42 error locked large community literals are locked: communities are not available yet",
      "2:52 error locked bgp_large_community is locked: communities are not available yet",
    ]);
  });
  test("nothing is locked by default", () => {
    expect(diags("roa4 table r4;\nfilter f { if roa_check(r4) = ROA_VALID then bgp_community.add((1,2)); accept; }")).toEqual([]);
  });
});

describe("protocol checks", () => {
  test("RFC 8212 warning on eBGP channels without filters; iBGP defaults to all", () => {
    expect(diags([
      "protocol bgp e { local as 65000; neighbor 10.0.0.2 as 65001; ipv4; ipv6 { import all; export none; }; }",
      `protocol bgp i { ${BGP} ipv4; }`,
    ].join("\n"))).toEqual(["2:62 warning semantic RFC 8212: no filter on eBGP channel, defaulting to none"]);
  });
  test("missing router id is a warning", () => {
    expect(run("protocol device { }").diags).toEqual(["1:1 warning semantic router id is not set, the game uses the loopback IPv4 address"]);
  });
  test("BGP requires local AS, neighbor and remote AS", () => {
    expect(diags("protocol bgp a { ipv4; }\nprotocol bgp b { local as 1; ipv4; }\nprotocol bgp c { local as 1; neighbor 10.0.0.1; ipv4; }")).toEqual([
      "2:14 error semantic Local AS number must be set",
      "3:14 error semantic Neighbor must be configured",
      "4:14 error semantic Remote AS number must be set",
    ]);
  });
  test("RR client only on internal sessions", () => {
    expect(diags("protocol bgp a { local as 1; neighbor 10.0.0.1 as 2; rr client; ipv4 { import all; export all; }; }")).toEqual([
      "2:14 error semantic Only internal neighbor can be RR client",
    ]);
  });
  test("static channel and route families", () => {
    expect(diags("protocol static s { route 10.0.0.0/8 blackhole; }\nprotocol static t { ipv6; route 10.0.0.0/8 blackhole; }")).toEqual([
      "2:17 error semantic Channel not specified",
      "3:27 error semantic Route 10.0.0.0/8 incompatible with channel type",
    ]);
  });
  test("OSPF channel family follows the version", () => {
    expect(diags("protocol ospf v2 { ipv6; }\nprotocol ospf v3 { ipv6; }")).toEqual(["2:20 error semantic Channel ipv6 not supported by OSPFv2"]);
  });
  test("next hop self only in BGP channels", () => {
    expect(diags("protocol static { ipv4 { next hop self; }; }")).toEqual(["2:26 error semantic next hop self is only valid in BGP channels"]);
  });
  test("duplicate channels in one block", () => {
    expect(diags("protocol direct { ipv4; ipv4; }")).toEqual(["2:25 error semantic Multiple ipv4 channels"]);
  });
  test("channel table must match its family", () => {
    expect(diags("protocol direct { ipv4 { table master6; }; }")).toEqual(["2:26 error semantic Incompatible table type"]);
  });
});
