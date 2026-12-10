import { describe, expect, test } from "bun:test";
import type { Policy } from "./config.ts";
import { computeNet } from "./compute.ts";
import { newFilterLog, type Attr, type CmpOp, type FExpr, type FilterProgram, type FStmt, type FValue, type PolicyRoute } from "./filter.ts";
import { policyRoaTables, runPolicy } from "./policy.ts";
import type { BgpAttrs } from "./route.ts";
import { Lab, pfx } from "./scenarios/lab.ts";

const c = (v: FValue): FExpr => ({ k: "const", v });
const int = (v: number): FExpr => c({ t: "int", v });
const str = (v: string): FExpr => c({ t: "string", v });
const attr = (a: Attr): FExpr => ({ k: "attr", a });
const v0: FExpr = { k: "var", slot: 0 };
const prog = (body: FStmt[], functions: FilterProgram["functions"] = {}, frame = 0): Policy => ({ kind: "program", program: { frame, body, functions } });
const route = (asPath: number[], over: Partial<BgpAttrs> = {}): PolicyRoute => ({
  prefix: pfx("192.0.2.0/24"),
  source: "bgp",
  attrs: { asPath, origin: "igp", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [], ...over },
});

describe("filter programs", () => {
  test("if/else on a comparison; writes stick", () => {
    const p = prog([
      { k: "if", cond: { k: "cmp", op: ">", a: { k: "method", m: "len", e: attr("bgp_path"), line: 2 }, b: int(2), line: 2 }, then: [{ k: "reject" }], else: [{ k: "set", a: "bgp_local_pref", e: int(200), line: 3 }, { k: "accept" }] },
    ]);
    expect(runPolicy(p, route([1, 2, 3]))).toBe(false);
    const r = route([1]);
    expect(runPolicy(p, r)).toBe(true);
    expect(r.attrs.localPref).toBe(200);
  });

  test("case takes the first arm whose set holds the value, else otherwise", () => {
    const p = prog([
      {
        k: "case",
        e: { k: "method", m: "first", e: attr("bgp_path"), line: 1 },
        arms: [
          { set: { k: "ints", items: [{ lo: 64500, hi: 64510 }] }, body: [{ k: "set", a: "bgp_med", e: int(1), line: 2 }, { k: "accept" }] },
          { set: { k: "ints", items: [{ lo: 64505, hi: 64600 }] }, body: [{ k: "set", a: "bgp_med", e: int(2), line: 3 }, { k: "accept" }] },
        ],
        else: [{ k: "reject" }],
      },
    ]);
    const a = route([64505]);
    expect([runPolicy(p, a), a.attrs.med]).toEqual([true, 1]);
    const b = route([64600]);
    expect([runPolicy(p, b), b.attrs.med]).toEqual([true, 2]);
    expect(runPolicy(p, route([1]))).toBe(false);
  });

  test("locals and functions: arguments and return values; accept inside a function ends the filter", () => {
    const big: FilterProgram["functions"][string] = { params: 1, frame: 1, body: [{ k: "return", e: { k: "cmp", op: ">", a: v0, b: int(10), line: 1 } }] };
    const yes: FilterProgram["functions"][string] = { params: 0, frame: 0, body: [{ k: "accept" }] };
    const p = prog(
      [
        { k: "let", slot: 0, e: { k: "method", m: "last", e: attr("bgp_path"), line: 4 } },
        { k: "if", cond: { k: "call", fn: "big", args: [v0] }, then: [{ k: "call", fn: "yes", args: [] }, { k: "set", a: "bgp_med", e: int(9), line: 5 }], else: [] },
        { k: "reject" },
      ],
      { big, yes },
      1,
    );
    const r = route([1, 20]);
    expect([runPolicy(p, r), r.attrs.med]).toEqual([true, null]);
    expect(runPolicy(p, route([1, 5]))).toBe(false);
  });

  test("print ends a log entry, printn does not; what is left is one entry when the run ends", () => {
    const log = newFilterLog();
    const p = prog([{ k: "print", args: [str("net "), attr("net")], flush: false }, { k: "print", args: [str(" path "), attr("bgp_path")], flush: true }, { k: "print", args: [attr("bgp_origin")], flush: false }, { k: "accept" }]);
    expect(runPolicy(p, route([64500, 64501]), undefined, log)).toBe(true);
    expect(log.prints).toEqual(["net 192.0.2.0/24 path (path 64500 64501)", "ORIGIN_IGP"]);
  });

  test("runtime errors reject and are logged; = across types is false, not an error", () => {
    const log = newFilterLog();
    const lt = prog([{ k: "if", cond: { k: "cmp", op: "<", a: attr("net"), b: int(10), line: 7 }, then: [{ k: "accept" }], else: [] }]);
    expect(runPolicy(lt, route([1]), undefined, log)).toBe(false);
    expect(log.errors).toEqual(["filters, line 7: Can't compare values of incompatible types"]);
    const eq = prog([{ k: "if", cond: { k: "cmp", op: "=", a: attr("net"), b: int(10), line: 8 }, then: [{ k: "reject" }], else: [{ k: "accept" }] }]);
    expect(runPolicy(eq, route([1]), undefined, log)).toBe(true);
    expect(log.errors).toHaveLength(1);
  });

  test("comparisons follow BIRD's val_compare: void sorts first, paths walk AS by AS, quads meet IPv4 addresses", () => {
    const holds = (op: CmpOp, a: FExpr, b: FExpr, r = route([1])): boolean => {
      const log = newFilterLog();
      const ok = runPolicy(prog([{ k: "if", cond: { k: "cmp", op, a, b, line: 1 }, then: [{ k: "accept" }], else: [] }, { k: "reject" }]), r, undefined, log);
      expect(log.errors).toEqual([]);
      return ok;
    };
    const path = (v: number[]): FExpr => c({ t: "path", v });
    const ip = (v: number | bigint): FExpr => c({ t: "ip", v });
    // An undefined attribute is void: below every value, equal to void.
    expect(holds("<", attr("bgp_med"), int(10))).toBe(true);
    expect(holds(">", attr("bgp_med"), int(10))).toBe(false);
    expect(holds(">=", int(0), attr("bgp_med"))).toBe(true);
    expect(holds("=", attr("bgp_med"), attr("bgp_next_hop"))).toBe(true);
    // as_path_compare: a path that ends keeps its last AS in the comparison.
    expect(holds("<", attr("bgp_path"), path([1, 2]))).toBe(true);
    expect(holds(">", path([2]), path([2, 1]))).toBe(true);
    expect(holds("=", attr("bgp_path"), path([1, 1]))).toBe(true);
    expect(holds("!=", attr("bgp_path"), path([1, 2]))).toBe(true);
    expect(holds("=", c({ t: "quad", v: 0x0a000001 }), ip(0x0a000001))).toBe(true);
    expect(holds("<", ip(0x0a000001), c({ t: "quad", v: 0x0a000002 }))).toBe(true);
    // IPv4 addresses are IPv4-mapped IPv6 addresses: above ::1, below 2001:db8::.
    expect(holds("<", ip(1n), ip(0x0a000001))).toBe(true);
    expect(holds("<", ip(0x0a000001), ip(0x20010db8n << 96n))).toBe(true);
  });

  test("defined: void and empty lists are undefined", () => {
    const def = (e: FExpr) => prog([{ k: "if", cond: { k: "defined", e }, then: [{ k: "accept" }], else: [] }]);
    expect(runPolicy(def(attr("bgp_med")), route([1]))).toBe(false);
    expect(runPolicy(def(attr("bgp_med")), route([1], { med: 5 }))).toBe(true);
    expect(runPolicy(def(attr("bgp_community")), route([1]))).toBe(false);
    expect(runPolicy(def(attr("bgp_local_pref")), { ...route([]), source: "static" })).toBe(false);
  });

  test("delete and filter take community sets with wildcards and ranges", () => {
    const comms: [number, number][] = [
      [65000, 1],
      [65000, 2],
      [65001, 1],
    ];
    const del = route([1], { communities: comms.map(([a, b]) => [a, b]) });
    runPolicy(prog([{ k: "modify", target: { attr: "bgp_community" }, op: "delete", arg: null, set: { k: "pairs", items: [[{ lo: 65000, hi: 65000 }, { lo: 0, hi: 65535 }]] }, line: 1 }, { k: "accept" }]), del);
    expect(del.attrs.communities).toEqual([[65001, 1]]);
    const keep = route([1], { communities: comms.map(([a, b]) => [a, b]) });
    runPolicy(prog([{ k: "modify", target: { attr: "bgp_community" }, op: "filter", arg: null, set: { k: "pairs", items: [[{ lo: 65000, hi: 65001 }, { lo: 2, hi: 9 }]] }, line: 1 }, { k: "accept" }]), keep);
    expect(keep.attrs.communities).toEqual([[65000, 2]]);
  });

  test("policyRoaTables finds roa_check in programs and rules", () => {
    const p = prog([{ k: "if", cond: { k: "cmp", op: "=", a: { k: "roa", tables: ["r4"], origin: null, needsPath: false, badTable: false, line: 3 }, b: c({ t: "roa", v: "invalid" }), line: 3 }, then: [{ k: "reject" }], else: [{ k: "accept" }] }]);
    expect(policyRoaTables(p)).toEqual(["r4"]);
    expect(policyRoaTables({ kind: "rules", rules: [{ match: [{ kind: "roa", tables: ["t6"], origin: null, states: ["invalid"], negate: false }], actions: [], terminal: "reject" }], default: "accept" })).toEqual(["t6"]);
  });

  test("the network runs each program filter once more over the converged routes for its log", () => {
    const lab = new Lab();
    lab.device("r1", 64512);
    lab.device("a", 64600);
    const [, r1Side] = lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31");
    lab.announce("a", "192.0.2.0/24");
    r1Side.families[0]!.import = prog([{ k: "print", args: [str("in "), attr("net")], flush: true }, { k: "accept" }]);
    const n = computeNet(lab.topology, lab.configs);
    expect(n.filterLog.get("r1")?.prints).toEqual(["in 192.0.2.0/24"]);
    expect(n.filterLog.get("a")).toBeUndefined();
  });

  test("routes a blocking receive limit forgets never reach the import filter's log", () => {
    const lab = new Lab();
    lab.device("r1", 64512);
    lab.device("a", 64600);
    const [, r1Side] = lab.peer("a:eth1", "r1:eth1", "198.51.100.0/31");
    lab.announce("a", "192.0.2.0/24", "198.18.0.0/24");
    r1Side.families[0]!.import = prog([{ k: "print", args: [attr("net")], flush: true }, { k: "accept" }]);
    r1Side.families[0]!.limits = { receive: { max: 1, action: "block" } };
    expect(computeNet(lab.topology, lab.configs).filterLog.get("r1")?.prints).toHaveLength(1);
  });
});
