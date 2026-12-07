import { describe, expect, test } from "bun:test";
import { newFilterLog, parseIp, parsePrefix, runPolicy, type BgpAttrs, type Policy, type PolicyRoute } from "@bgp-tycoon/net";
import { compileBird, type BirdContext } from "./compile.ts";

const CTX: BirdContext = { ifaces: ["eth1"], interfaces: [] };
const conf = (defs: string, use = "filter f") => `router id 192.0.2.1;\n${defs}\nprotocol bgp p { local as 64512; neighbor 198.51.100.0 as 64600; ipv4 { import ${use}; export none; }; }\n`;

/** The import policy of a session using filter `f` defined in `defs` (which starts on line 2). */
function importOf(defs: string): Policy {
  const res = compileBird(conf(defs), CTX);
  if (!res.ok) throw new Error(`${res.error.line}:${res.error.col} ${res.error.message}`);
  return res.config.bgp!.sessions[0]!.families[0]!.import;
}

/** `line:col message` of the error `defs` gives, or "compiled". */
function errorOf(defs: string): string {
  const res = compileBird(conf(defs), CTX);
  return res.ok ? "compiled" : `${res.error.line}:${res.error.col} ${res.error.message}`;
}

const route = (prefix: string, asPath: number[], over: Partial<BgpAttrs> = {}): PolicyRoute => ({
  prefix: parsePrefix(prefix)!,
  source: "bgp",
  attrs: { asPath, origin: "igp", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [], ...over },
  nexthop: { kind: "iface", iface: "eth1", via: parseIp("198.51.100.0")! },
});

describe("BIRD filter language", () => {
  test("reads and comparisons", () => {
    const f = importOf(`filter f {
  if net.len > 24 || bgp_path.len >= 4 then reject;
  if bgp_path.first != 64600 || bgp_path.last = 64666 then reject;
  if bgp_origin = ORIGIN_INCOMPLETE || source != RTS_BGP then reject;
  if gw != 198.51.100.0 || ifname != "eth1" || net.ip = 10.0.0.0 then reject;
  if bgp_local_pref < 100 || (defined(bgp_med) && bgp_med > 50) then reject;
  accept;
}`);
    expect(runPolicy(f, route("192.0.2.0/24", [64600, 64700]))).toBe(true);
    expect(runPolicy(f, route("192.0.2.0/25", [64600]))).toBe(false);
    expect(runPolicy(f, route("192.0.2.0/24", [64600, 1, 2, 3]))).toBe(false);
    expect(runPolicy(f, route("192.0.2.0/24", [64601]))).toBe(false);
    expect(runPolicy(f, route("192.0.2.0/24", [64600, 64666]))).toBe(false);
    expect(runPolicy(f, route("192.0.2.0/24", [64600], { origin: "incomplete" }))).toBe(false);
    expect(runPolicy(f, route("192.0.2.0/24", [64600], { med: 60 }))).toBe(false);
    expect(runPolicy(f, route("192.0.2.0/24", [64600], { med: 40 }))).toBe(true);
    expect(runPolicy(f, route("192.0.2.0/24", [64600], { localPref: 50 }))).toBe(false);
  });

  test("writes, -empty- and add", () => {
    const f = importOf(`filter f {
  bgp_next_hop = 198.51.100.9;
  bgp_origin = ORIGIN_EGP;
  bgp_local_pref = 300;
  bgp_med = 7;
  bgp_community = -empty-;
  bgp_large_community = -empty-;
  bgp_community.add((64512, 1));
  accept;
}`);
    const r = route("192.0.2.0/24", [64600], { communities: [[1, 1]], largeCommunities: [[1, 2, 3]] });
    expect(runPolicy(f, r)).toBe(true);
    expect(r.attrs).toMatchObject({ nextHop: parseIp("198.51.100.9"), origin: "egp", localPref: 300, med: 7, communities: [[64512, 1]], largeCommunities: [] });
  });

  test("case with values, lists, ranges and else", () => {
    const f = importOf(`filter f {
  case bgp_path.len {
    1: bgp_local_pref = 300;
    2, 3: bgp_local_pref = 200;
    4..10: reject;
    else: bgp_local_pref = 50;
  }
  case source { RTS_BGP: accept; else: reject; }
}`);
    const pref = (path: number[]) => {
      const r = route("192.0.2.0/24", path);
      return runPolicy(f, r) ? r.attrs.localPref : null;
    };
    expect([pref([1]), pref([1, 2, 3]), pref([1, 2, 3, 4, 5]), pref(Array.from({ length: 11 }, (_, i) => i + 1))]).toEqual([300, 200, null, 50]);
  });

  test("local variables, typed function arguments, return values and procedures", () => {
    const f = importOf(`function long_path(bgppath p; int max) -> bool {
  return p.len > max;
}
function tag(int n) {
  bgp_community.add((64512, n));
}
filter f
int limit;
{
  limit = 3;
  prefix p = net;
  if long_path(bgp_path, limit) then reject;
  tag(p.len);
  if p ~ [ 192.0.2.0/24 ] then accept;
  reject;
}`);
    const r = route("192.0.2.0/24", [64600]);
    expect(runPolicy(f, r)).toBe(true);
    expect(r.attrs.communities).toEqual([[64512, 24]]);
    expect(runPolicy(f, route("192.0.2.0/24", [1, 2, 3, 4]))).toBe(false);
  });

  test("defined, print and printn", () => {
    const f = importOf(`filter f {
  printn "route ", net;
  if defined(bgp_med) then print " med ", bgp_med; else print " no med";
  accept;
}`);
    const log = newFilterLog();
    runPolicy(f, route("192.0.2.0/24", [64600]), undefined, log);
    runPolicy(f, route("192.0.2.0/24", [64600], { med: 5 }), undefined, log);
    expect(log.prints).toEqual(["route 192.0.2.0/24 no med", "route 192.0.2.0/24 med 5"]);
  });

  test("community wildcards and ranges in ~, delete and filter (spec 1.3)", () => {
    const f = importOf(`define OURS = [ (64512, 100..199) ];
filter f {
  if (64600, *) ~ bgp_community then reject;
  if bgp_community ~ OURS then bgp_local_pref = 200;
  bgp_community.delete([(65000, *)]);
  bgp_community.filter([(64512, *), (65535, 0..65535)]);
  bgp_large_community.delete([(64512, *, 7)]);
  accept;
}`);
    const r = route("192.0.2.0/24", [64600], {
      communities: [
        [65000, 1],
        [65000, 2],
        [64512, 150],
        [1, 1],
        [65535, 666],
      ],
      largeCommunities: [
        [64512, 1, 7],
        [64512, 1, 8],
      ],
    });
    expect(runPolicy(f, r)).toBe(true);
    expect(r.attrs.localPref).toBe(200);
    expect(r.attrs.communities).toEqual([
      [64512, 150],
      [65535, 666],
    ]);
    expect(r.attrs.largeCommunities).toEqual([[64512, 1, 8]]);
    expect(runPolicy(f, route("192.0.2.0/24", [64600], { communities: [[64600, 5]] }))).toBe(false);
  });

  test("a change before a nested if is seen only by later tests (formerly refused)", () => {
    const f = importOf(`filter f {
  if bgp_path ~ [= 64600 * =] then {
    bgp_path.prepend(64512);
    if net ~ [ 10.0.0.0/8+ ] then accept;
  }
  reject;
}`);
    const r = route("10.1.0.0/16", [64600]);
    expect(runPolicy(f, r)).toBe(true);
    expect(r.attrs.asPath).toEqual([64512, 64600]);
    expect(runPolicy(f, route("192.0.2.0/24", [64600]))).toBe(false);
  });

  test("runtime errors reject the route and are logged with the line", () => {
    const f = importOf("filter f { if net < 10 then accept; reject; }");
    const log = newFilterLog();
    expect(runPolicy(f, route("192.0.2.0/24", [64600]), undefined, log)).toBe(false);
    expect(log.errors).toEqual(["filters, line 2: Can't compare values of incompatible types"]);
  });

  test("a filter that ends without accept or reject rejects and logs BIRD's complaint", () => {
    const log = newFilterLog();
    expect(runPolicy(importOf("filter f { bgp_med = 1; }"), route("192.0.2.0/24", [64600]), undefined, log)).toBe(false);
    const inline = compileBird(conf("", "filter { bgp_med = 1; }"), CTX);
    if (!inline.ok) throw new Error(inline.error.message);
    expect(runPolicy(inline.config.bgp!.sessions[0]!.families[0]!.import, route("192.0.2.0/24", [64600]), undefined, log)).toBe(false);
    expect(log.errors).toEqual(["Filter f did not return accept nor reject. Make up your mind", "Filter (unnamed) did not return accept nor reject. Make up your mind"]);
  });

  test("an address ~ a prefix tests whether the prefix contains it", () => {
    const f = importOf("filter f { if gw ~ 198.51.100.0/24 then accept; reject; }");
    expect(runPolicy(f, route("192.0.2.0/24", [64600]))).toBe(true);
    expect(runPolicy(importOf("filter f { if gw ~ 10.0.0.0/8 then accept; reject; }"), route("192.0.2.0/24", [64600]))).toBe(false);
  });

  test("a function may end without returning a value; the call is then void", () => {
    const f = importOf("function g(int a) -> int { if a > 1 then return 5; }\nfilter f { if defined(g(1)) then reject; if g(2) = 5 then accept; reject; }");
    expect(runPolicy(f, route("192.0.2.0/24", [64600]))).toBe(true);
  });

  test("type errors and messages, as BIRD 2.15 words them", () => {
    expect(errorOf("filter f { bgp_local_pref = 1.2.3.4; accept; }")).toBe("2:29 Argument 1 of EA_SET must be of type int, got type ip");
    expect(errorOf("filter f { int x; x = net; accept; }")).toBe("2:23 Argument 1 of VAR_SET must be of type int, got type prefix");
    expect(errorOf("filter f { if bgp_med then accept; accept; }")).toBe("2:15 Argument 1 of CONDITION must be of type bool, got type int");
    expect(errorOf("function g(int a) -> bool { return a > 1; }\nfilter f { if g(1, 2) then accept; reject; }")).toBe("3:15 Function call 'g' got 2 arguments, need 1 arguments");
    expect(errorOf("function g(int a) -> bool { return a > 1; }\nfilter f { if g(net) then accept; reject; }")).toBe("3:17 Argument 1 of function g must be of type int, got type prefix");
    expect(errorOf("function g() -> int { return net; }\nfilter f { if g() > 1 then accept; reject; }")).toBe("2:30 Argument 1 of RETURN must be of type int, got type prefix");
    expect(errorOf("filter f { if net.first > 1 then accept; reject; }")).toBe("2:19 Method 'first' is not defined for type prefix");
    expect(errorOf("filter f { x = 1; accept; }")).toBe("2:12 Undefined symbol 'x'");
    expect(errorOf("filter f { if y > 1 then accept; int y; reject; }")).toBe("2:15 Undefined symbol 'y'");
    expect(errorOf("filter f { int x; int x; accept; }")).toBe("2:19 Symbol 'x' already defined (as a variable)");
    expect(errorOf("filter f { case bgp_path.len { RTS_BGP: accept; } reject; }")).toBe("2:32 Case label of type enum rts does not match the case expression of type int");
    expect(errorOf("filter f { bgp_med = bgp_med + 1; accept; }")).toBe("2:30 arithmetic: not supported by the game");
    expect(errorOf("filter f { eclist e; accept; }")).toBe("2:12 local variables of type eclist: not supported by the game");
    expect(errorOf("filter f { if proto ~ [ \"x\" ] then accept; reject; }")).toBe("2:15 proto outside a comparison with a string: not supported by the game");
  });
});
