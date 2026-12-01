import { describe, expect, test } from "bun:test";
import type { CompileOptions, FilterRef } from "@bgp-tycoon/core";
import { formatIp, formatPrefix } from "@bgp-tycoon/core";
import { bird2, compileText, formatDiagnostic } from "./index.ts";

const OPTS: CompileOptions = { locked: { rpki: false, communities: false } };

/** JSON-friendly view: addresses as text, filters by name. */
const view = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(view);
  if (v === null || typeof v !== "object") return v;
  if ("af" in v && "v" in v) {
    const addr = v as Parameters<typeof formatIp>[0];
    return "len" in v ? formatPrefix(addr as Parameters<typeof formatPrefix>[0]) : formatIp(addr);
  }
  if ("kind" in v && v.kind === "filter" && "filter" in v && typeof v.filter === "object" && v.filter !== null && "name" in v.filter) {
    return { filter: v.filter.name };
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, view(x)]));
};

const FULL = `
router id 192.0.2.1;
define MYAS = 65000;
roa4 table r4;
roa6 table r6;

filter ebgp_in {
  if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;
  if net ~ [ 10.0.0.0/8+, 192.168.0.0/16+ ] then reject;
  bgp_local_pref = 90;
  accept;
}
filter ebgp_out { if source = RTS_STATIC then accept; reject; }

protocol device { }
protocol direct { ipv4; ipv6; interface "lo", "eth*"; }
protocol static static4 { ipv4; route 198.51.100.0/24 blackhole; route 203.0.113.0/24 via 192.0.2.254; }
protocol static static6 { ipv6 { export none; }; route 2001:db8::/32 blackhole; }
protocol ospf v2 o4 {
  ipv4 { import all; export none; };
  area 0 { interface "eth0" { cost 5; type ptp; hello 5; }; interface "lo" { stub; }; };
}
protocol ospf v3 o6 { ipv6; area 0.0.0.0 { interface "eth0" { dead 30; }; }; }

template bgp ibgp {
  local 192.0.2.1 as MYAS;
  ipv4 { next hop self; };
  ipv6 { next hop self; import limit 1000 action warn; };
}
protocol bgp rr1 from ibgp { neighbor 192.0.2.2 as 65000; }
protocol bgp rr2 from ibgp { neighbor 192.0.2.3 as 65000; ipv6 { export none; }; rr client; rr cluster id 192.0.2.1; }
protocol bgp transit {
  local as 65000;
  neighbor 198.51.100.1 as 64500;
  source address 198.51.100.2;
  password "s3cret";
  default bgp_local_pref 150;
  ipv4 { import filter ebgp_in; export filter ebgp_out; };
}
protocol rpki { roa4 { table r4; }; roa6 { table r6; }; }
`;

describe("full router config", () => {
  const r = compileText(FULL.replace("MYAS;", "65000;"), OPTS);
  test("compiles without diagnostics", () => {
    expect(r.diagnostics.map(formatDiagnostic)).toEqual(["bird.conf:28:25 import limit action is ignored by the game"]);
  });
  test("router id, ROA tables and protocol order", () => {
    expect(r.config!.routerId).toBe(0xc0000201);
    expect(r.config!.roaTables).toEqual([{ name: "r4", af: 4 }, { name: "r6", af: 6 }]);
    expect(r.config!.protocols.map((p) => `${p.kind}:${p.name}`)).toEqual([
      "device:device1", "direct:direct1", "static:static4", "static:static6", "ospf:o4", "ospf:o6", "bgp:rr1", "bgp:rr2", "bgp:transit", "rpki:rpki1",
    ]);
  });
  const ch = (af: number, imp: unknown = { kind: "all" }, exp: unknown = { kind: "none" }, extra: object = {}) => ({
    af, table: null, import: imp, export: exp, nextHopSelf: false, importLimit: null, ...extra,
  });
  test("direct, static and OSPF with channel defaults", () => {
    const [, direct, s4, s6, o4, o6] = view(r.config!.protocols) as unknown[];
    expect(direct).toEqual({ kind: "direct", name: "direct1", channels: [ch(4), ch(6)], interfaces: ["lo", "eth*"] });
    expect(s4).toEqual({
      kind: "static", name: "static4", channel: ch(4),
      routes: [{ net: "198.51.100.0/24", via: null, blackhole: true }, { net: "203.0.113.0/24", via: "192.0.2.254", blackhole: false }],
    });
    expect(s6).toEqual({ kind: "static", name: "static6", channel: ch(6), routes: [{ net: "2001:db8::/32", via: null, blackhole: true }] });
    expect(o4).toEqual({
      kind: "ospf", name: "o4", version: 2, channel: ch(4),
      areas: [{ id: 0, interfaces: [
        { patterns: ["eth0"], cost: 5, type: "ptp", stub: false, hello: 5, dead: 20 },
        { patterns: ["lo"], cost: 10, type: "broadcast", stub: true, hello: 10, dead: 40 },
      ] }],
    });
    expect(o6).toEqual({
      kind: "ospf", name: "o6", version: 3, channel: ch(6),
      areas: [{ id: 0, interfaces: [{ patterns: ["eth0"], cost: 10, type: "broadcast", stub: false, hello: 10, dead: 30 }] }],
    });
  });
  test("iBGP from a template: options copied, channels merged, defaults import all / export none, multihop on", () => {
    const [, , , , , , rr1, rr2] = view(r.config!.protocols) as unknown[];
    const all = { kind: "all" };
    const none = { kind: "none" };
    expect(rr1).toEqual({
      kind: "bgp", name: "rr1", localAs: 65000, neighbor: { addr: "192.0.2.2", asn: 65000 }, sourceAddress: "192.0.2.1", multihop: 64,
      rrClient: false, rrClusterId: null, defaultLocalPref: 100, password: null,
      channels: [ch(4, all, none, { nextHopSelf: true }), ch(6, all, none, { nextHopSelf: true, importLimit: 1000 })],
    });
    expect(rr2).toMatchObject({
      name: "rr2", rrClient: true, rrClusterId: 0xc0000201,
      channels: [ch(4, all, none, { nextHopSelf: true }), ch(6, all, none, { nextHopSelf: true, importLimit: 1000 })],
    });
  });
  test("eBGP with filters", () => {
    const transit = view(r.config!.protocols[8]);
    expect(transit).toEqual({
      kind: "bgp", name: "transit", localAs: 65000, neighbor: { addr: "198.51.100.1", asn: 64500 }, sourceAddress: "198.51.100.2", multihop: null,
      rrClient: false, rrClusterId: null, defaultLocalPref: 150, password: "s3cret",
      channels: [ch(4, { filter: "ebgp_in" }, { filter: "ebgp_out" })],
    });
  });
  test("rpki", () => {
    expect(r.config!.protocols[9]).toEqual({ kind: "rpki", name: "rpki1", roaTables: ["r4", "r6"] });
  });
  test("constants in protocol options are valid BIRD but unsupported", () => {
    const r = compileText(FULL, OPTS);
    expect(r.config).toBeNull();
    expect(r.diagnostics.filter((d) => d.kind === "unsupported" && d.severity === "error").map(formatDiagnostic)).toEqual([
      "bird.conf:26:22 constants in protocol options are not supported by the game",
    ]);
  });
});

describe("results", () => {
  test("any error gives config null", () => {
    const r = compileText("router id 1; protocol bgp { local as 1; }", OPTS);
    expect(r.config).toBeNull();
    expect(r.diagnostics.map(formatDiagnostic)).toEqual(["bird.conf:1:14 Neighbor must be configured"]);
  });
  test("warnings keep the config; eBGP channels without filters default to none", () => {
    const r = compileText("protocol bgp { local as 1; neighbor 10.0.0.1 as 2; ipv4; }", OPTS);
    expect(r.diagnostics.map((d) => `${d.severity} ${formatDiagnostic(d)}`)).toEqual([
      "warning bird.conf:1:1 router id is not set, the game uses the loopback IPv4 address",
      "warning bird.conf:1:52 RFC 8212: no filter on eBGP channel, defaulting to none",
    ]);
    expect(r.config!.routerId).toBe(0);
    const p = r.config!.protocols[0]!;
    if (p.kind !== "bgp") throw new Error("unexpected");
    const none: FilterRef = { kind: "none" };
    expect(p.channels[0]).toMatchObject({ import: none, export: none });
  });
  test("after lexer or parser errors the checker does not run", () => {
    const r = compileText("filter f { x = 1; accept }\nrouter id 1;\n$", OPTS);
    expect(r.diagnostics.map(formatDiagnostic)).toEqual([
      "bird.conf:1:26 syntax error, unexpected '}'",
      "bird.conf:3:1 unexpected character '$'",
    ]);
  });
  test("diagnostics of all stages are ordered by position", () => {
    const r = compileText("protocol bgp { local as 1; neighbor 10.0.0.1 as 2; ipv4 { import limit 5 action warn; }; }\nfilter f { x = 1; accept; }", OPTS);
    expect(r.diagnostics.map(formatDiagnostic)).toEqual([
      "bird.conf:1:1 router id is not set, the game uses the loopback IPv4 address",
      "bird.conf:1:52 RFC 8212: no filter on eBGP channel, defaulting to none",
      "bird.conf:1:59 import limit action is ignored by the game",
      "bird.conf:2:12 Unknown symbol x",
    ]);
  });
  test("the dialect reads bird.conf", () => {
    expect(bird2.id).toBe("bird2");
    expect(bird2.files).toEqual(["bird.conf"]);
    expect(bird2.compile({ "bird.conf": "router id 7; protocol device { }" }, OPTS).config?.routerId).toBe(7);
    expect(bird2.compile({}, OPTS).config).toEqual({ routerId: 0, protocols: [], roaTables: [] });
  });
});
