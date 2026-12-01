import { describe, expect, test } from "bun:test";
import type { CompileOptions, Filter, FilterContext, Prefix, RoaResult, RouteAttrs } from "@bgp-tycoon/core";
import { formatIp, parseIp, parsePrefix } from "@bgp-tycoon/core";
import { compileText } from "./index.ts";

const OPTS: CompileOptions = { locked: { rpki: false, communities: false } };

/** Compiles `src` with a static protocol importing filter `f` and returns that filter. */
const load = (src: string): Filter => {
  const r = compileText(`router id 1;\n${src}\nprotocol static { ipv4 { import filter f; }; }`, OPTS);
  expect(r.diagnostics).toEqual([]);
  const p = r.config!.protocols[0]!;
  if (p.kind !== "static" || p.channel.import.kind !== "filter") throw new Error("unexpected config");
  return p.channel.import.filter;
};

const bgpRoute = (over: Partial<NonNullable<RouteAttrs["bgp"]>> = {}, net = "203.0.113.0/24"): RouteAttrs => ({
  net: parsePrefix(net), source: "bgp", proto: "up1", nextHop: parseIp("192.0.2.1"), iface: "eth0", igpMetric: 0, blackhole: false,
  bgp: {
    path: [64500, 64501, 64502], localPref: 100, med: null, origin: 0, nextHop: parseIp("192.0.2.1"), communities: [[64500, 1]],
    largeCommunities: [], fromAsn: 64500, fromAddr: parseIp("192.0.2.1"), ibgp: false, originatorId: null, clusterList: [], ...over,
  },
});
const staticRoute = (net = "10.0.0.0/8"): RouteAttrs => ({
  net: parsePrefix(net), source: "static", proto: "static1", nextHop: parseIp("192.0.2.9"), iface: "eth1", igpMetric: 0, blackhole: false, bgp: null,
});

const ctxWith = (over: Partial<FilterContext> = {}) => {
  const log: string[] = [];
  const ctx: FilterContext = { protoName: "p", roaCheck: () => "unknown", log: (m) => log.push(m), maxSteps: 10_000, ...over };
  return { ctx, log };
};
const run = (src: string, route: RouteAttrs, over: Partial<FilterContext> = {}) => {
  const { ctx, log } = ctxWith(over);
  return { ...load(src).run(route, ctx), log };
};

describe("control flow", () => {
  test("accept and reject", () => {
    expect(run("filter f { accept; }", staticRoute()).action).toBe("accept");
    expect(run("filter f { reject; }", staticRoute()).action).toBe("reject");
  });
  test("accept and reject messages go to the log", () => {
    expect(run('filter f { reject "bogon"; }', staticRoute()).log).toEqual(["bogon"]);
  });
  test("falling off the end rejects with BIRD's message", () => {
    const r = run("filter f { if false then accept; }", staticRoute());
    expect(r.action).toBe("reject");
    expect(r.error).toBe("Filter f did not return accept nor reject. Make up your mind");
  });
  test("if/else", () => {
    const src = "filter f { if net.len > 16 then reject; else accept; }";
    expect(run(src, staticRoute("10.0.0.0/8")).action).toBe("accept");
    expect(run(src, staticRoute("10.1.2.0/24")).action).toBe("reject");
  });
  test("case with ranges and else", () => {
    const src = 'filter f { case bgp_path.len { 1: print "one"; 2..3: print "few"; accept; else: print "many"; } reject; }';
    expect(run(src, bgpRoute({ path: [1] }))).toMatchObject({ action: "reject", log: ["one"] });
    expect(run(src, bgpRoute({ path: [1, 2, 3] }))).toMatchObject({ action: "accept", log: ["few"] });
    expect(run(src, bgpRoute({ path: [1, 2, 3, 4] }))).toMatchObject({ action: "reject", log: ["many"] });
  });
  test("case on enums", () => {
    const src = "filter f { case source { RTS_STATIC, RTS_DEVICE: accept; RTS_BGP: reject; } }";
    expect(run(src, staticRoute()).action).toBe("accept");
    expect(run(src, bgpRoute()).action).toBe("reject");
  });
  test("functions with arguments and return values", () => {
    const src = "function longer(prefix p; int n) -> bool { return p.len > n; }\nfilter f { if longer(net, 20) then reject; accept; }";
    expect(run(src, staticRoute("10.0.0.0/8")).action).toBe("accept");
    expect(run(src, staticRoute("10.1.1.0/24")).action).toBe("reject");
  });
  test("accept inside a function ends the filter", () => {
    expect(run("function g() { accept; }\nfilter f { g(); reject; }", staticRoute()).action).toBe("accept");
  });
  test("recursion counts steps and hits the cap", () => {
    const src = "function r(int n) -> int { return r(n + 1); }\nfilter f { if r(0) > 0 then accept; reject; }";
    const r = run(src, staticRoute(), { maxSteps: 500 });
    expect(r).toMatchObject({ action: "reject", error: "step limit exceeded", steps: 500 });
  });
  test("steps are counted per evaluated node", () => {
    const a = run("filter f { accept; }", staticRoute());
    const b = run("filter f { if 1 + 2 = 3 then accept; }", staticRoute());
    expect(a.steps).toBe(1);
    expect(b.steps).toBeGreaterThan(a.steps);
  });
  test("integer arithmetic wraps as unsigned 32-bit, like BIRD (user guide §5.2: int is unsigned 32-bit, overflows unchecked)", () => {
    const src = 'filter f { print 0 - 1, " ", 4294967295 + 1, " ", 65536 * 65536, " ", 4294967295 * 2, " ", -1, " ", 7 / 2, " ", 0 - 1 > 0; accept; }';
    expect(run(src, staticRoute()).log).toEqual(["4294967295 0 0 4294967294 4294967295 3 TRUE"]);
  });
  test("run-time errors reject with the error", () => {
    expect(run("filter f { if 1 / (net.len - 8) > 0 then accept; reject; }", staticRoute())).toMatchObject({ action: "reject", error: "Division by zero" });
  });
});

describe("route attributes", () => {
  test("reads on a BGP route", () => {
    const src = 'filter f { print net, " ", source, " ", proto, " ", bgp_path, " ", bgp_local_pref, " ", bgp_origin, " ", bgp_next_hop, " ", from, " ", gw, " ", ifname; accept; }';
    expect(run(src, bgpRoute()).log).toEqual(["203.0.113.0/24 RTS_BGP up1 (path 64500 64501 64502) 100 ORIGIN_IGP 192.0.2.1 192.0.2.1 192.0.2.1 eth0"]);
  });
  test("writes on a BGP route", () => {
    const src = "filter f { bgp_local_pref = 200; bgp_med = 5; bgp_origin = ORIGIN_INCOMPLETE; bgp_next_hop = 198.51.100.1; accept; }";
    const r = run(src, bgpRoute());
    expect(r.route.bgp).toMatchObject({ localPref: 200, med: 5, origin: 2 });
    expect(formatIp(r.route.bgp!.nextHop)).toBe("198.51.100.1");
  });
  test("bgp_med is undefined until set", () => {
    expect(run("filter f { if defined(bgp_med) then reject; bgp_med = 1; if defined(bgp_med) then accept; reject; }", bgpRoute()).action).toBe("accept");
    expect(run("filter f { if bgp_med > 0 then accept; reject; }", bgpRoute())).toMatchObject({ action: "reject", error: "Attribute bgp_med is not defined" });
  });
  test("non-BGP routes: bgp_path and communities read as empty, other bgp_* fail, writes fail", () => {
    expect(run("filter f { if bgp_path.len = 0 && bgp_community.len = 0 then accept; reject; }", staticRoute()).action).toBe("accept");
    expect(run("filter f { if bgp_local_pref > 1 then accept; reject; }", staticRoute())).toMatchObject({ action: "reject", error: "Attribute bgp_local_pref is not defined" });
    expect(run("filter f { bgp_local_pref = 200; accept; }", staticRoute())).toMatchObject({ action: "reject", error: "Cannot set bgp_local_pref on a non-BGP route" });
  });
  test("bgp_path prepend, len, first, last, delete, filter", () => {
    const src = "filter f { bgp_path.prepend(65000); bgp_path.prepend(65000); print bgp_path.len, \" \", bgp_path.first, \" \", bgp_path.last; accept; }";
    const r = run(src, bgpRoute());
    expect(r.log).toEqual(["5 65000 64502"]);
    expect(r.route.bgp!.path).toEqual([65000, 65000, 64500, 64501, 64502]);
    expect(run("filter f { bgp_path.delete(64501); bgp_path = bgp_path.filter([64500..64501]); accept; }", bgpRoute()).route.bgp!.path).toEqual([64500]);
    expect(run("filter f { print bgp_path.first, bgp_path.last; accept; }", bgpRoute({ path: [] })).log).toEqual(["00"]);
  });
  test("net.len and net.type", () => {
    const src = "filter f { if net.type = NET_IP6 && net.len <= 48 then accept; reject; }";
    expect(run(src, staticRoute("2001:db8::/32")).action).toBe("accept");
    expect(run(src, staticRoute("2001:db8::/64")).action).toBe("reject");
    expect(run(src, staticRoute("10.0.0.0/8")).action).toBe("reject");
  });
  test("prefix sets and path masks", () => {
    const src = "define BOGONS = [10.0.0.0/8+, 192.168.0.0/16+];\nfilter f { if net ~ BOGONS then reject; if bgp_path ~ [= * 64501 * =] then accept; reject; }";
    expect(run(src, bgpRoute()).action).toBe("accept");
    expect(run(src, bgpRoute({}, "10.1.0.0/16")).action).toBe("reject");
    expect(run(src, bgpRoute({ path: [1, 2] })).action).toBe("reject");
  });
  test("path masks with variables", () => {
    expect(run("filter f { int a = 64501; if bgp_path ~ [= ? a ? =] then accept; reject; }", bgpRoute()).action).toBe("accept");
  });
  test("communities add, delete, filter and match", () => {
    const src = "filter f { bgp_community.add((64500, 3)); bgp_community.add((1, 1)); bgp_community.delete([(64500, 1)]); bgp_large_community.add((1, 2, 3)); if (64500, 3) ~ bgp_community then accept; reject; }";
    const r = run(src, bgpRoute());
    expect(r.action).toBe("accept");
    expect(r.route.bgp!.communities).toEqual([[1, 1], [64500, 3]]);
    expect(r.route.bgp!.largeCommunities).toEqual([[1, 2, 3]]);
    expect(run("filter f { bgp_community = bgp_community.filter([(1, *)]); accept; }", bgpRoute({ communities: [[1, 5], [2, 5]] })).route.bgp!.communities).toEqual([[1, 5]]);
    expect(run("filter f { bgp_community.empty; accept; }", bgpRoute()).route.bgp!.communities).toEqual([]);
  });
  test("pair constructor bounds", () => {
    expect(run("filter f { int a = 70000; bgp_community.add((a, 1)); accept; }", bgpRoute())).toMatchObject({
      action: "reject", error: "Can't operate with value out of bounds in pair constructor",
    });
  });
});

describe("environment", () => {
  test("roa_check asks the context", () => {
    const seen: [string, Prefix, number][] = [];
    const roaCheck = (table: string, net: Prefix, asn: number): RoaResult => {
      seen.push([table, net, asn]);
      return asn === 64502 ? "valid" : "invalid";
    };
    const src = "roa4 table r4;\nfilter f { if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject; if roa_check(r4) = ROA_VALID then accept; reject; }";
    expect(run(src, bgpRoute(), { roaCheck }).action).toBe("accept");
    expect(seen.map(([t, , a]) => `${t} ${a}`)).toEqual(["r4 64502", "r4 64502"]);
    expect(run(src, bgpRoute({ path: [1] }), { roaCheck }).action).toBe("reject");
  });
  test("print writes to the log, concatenating its arguments", () => {
    expect(run('filter f { print "net ", net, " len ", net.len; accept; }', staticRoute()).log).toEqual(["net 10.0.0.0/8 len 8"]);
  });
  test("defined constants", () => {
    expect(run("define LIMIT = 16; define LP = LIMIT * 10;\nfilter f { if net.len > LIMIT then reject; print LP; accept; }", staticRoute()).log).toEqual(["160"]);
  });
  test("local variables and block scopes", () => {
    const src = "filter f { int n = 1; { int m = n + 1; n = m * 3; } if n = 6 then accept; reject; }";
    expect(run(src, staticRoute()).action).toBe("accept");
  });
  test("the input route is not mutated", () => {
    const route = bgpRoute();
    const before = structuredClone(route);
    run("filter f { bgp_path.prepend(1); bgp_community.add((9, 9)); bgp_local_pref = 1; bgp_med = 1; accept; }", route);
    expect(route).toEqual(before);
  });
  test("where and inline filters", () => {
    const r = compileText(
      "router id 1;\nprotocol static { ipv4 { import where net.len < 24; export filter { if net.len = 8 then accept; reject; }; }; }",
      OPTS,
    );
    expect(r.diagnostics).toEqual([]);
    const p = r.config!.protocols[0]!;
    if (p.kind !== "static" || p.channel.import.kind !== "filter" || p.channel.export.kind !== "filter") throw new Error("unexpected");
    const { ctx } = ctxWith();
    expect(p.channel.import.filter.run(staticRoute("10.0.0.0/8"), ctx).action).toBe("accept");
    expect(p.channel.import.filter.run(staticRoute("10.0.0.0/24"), ctx).action).toBe("reject");
    expect(p.channel.export.filter.run(staticRoute("10.0.0.0/8"), ctx).action).toBe("accept");
    expect(p.channel.export.filter.name).toBe("(unnamed)");
  });
  test("a named filter used twice is one Filter object", () => {
    const r = compileText("router id 1;\nfilter f { accept; }\nprotocol static { ipv4 { import filter f; export filter f; }; }", OPTS);
    const p = r.config!.protocols[0]!;
    if (p.kind !== "static" || p.channel.import.kind !== "filter" || p.channel.export.kind !== "filter") throw new Error("unexpected");
    expect(p.channel.import.filter).toBe(p.channel.export.filter);
  });
});
