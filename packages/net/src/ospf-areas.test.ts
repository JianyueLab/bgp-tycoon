import { describe, expect, test } from "bun:test";
import type { OspfArea } from "./config.ts";
import { formatIp, formatPrefix } from "./ip.ts";
import { computeL2 } from "./l2.ts";
import { computeOspf } from "./ospf.ts";
import type { Route } from "./route.ts";
import { Lab } from "./scenarios/lab.ts";

/**
 * r1 —(area 0)— r2 —(area 1)— r3, loopbacks 10.255.0.N/32 passive in each router's area; r1 redistributes the static
 * 198.51.100.0/24. `abr2`: a second ABR r4 between r1 (area 0) and r3 (area 1), router id above r2's.
 */
function chain(area1: Partial<OspfArea> = {}, abr2 = false): Lab {
  const lab = new Lab();
  const ids = { r1: "10.255.0.1", r2: "10.255.0.2", r3: "10.255.0.3", r4: "10.255.0.4" };
  for (const d of abr2 ? (["r1", "r2", "r3", "r4"] as const) : (["r1", "r2", "r3"] as const)) lab.device(d, 65000, ids[d]);
  lab.iface("r1:lo", "10.255.0.1/32");
  lab.ospf("r1:lo", 2, 0, { passive: true });
  lab.iface("r3:lo", "10.255.0.3/32");
  lab.ospf("r3:lo", 2, 0, { passive: true, area: 1 });
  lab.p2p("r1:e12", "r2:e21", "10.0.0.0/31");
  lab.p2p("r2:e23", "r3:e32", "10.0.1.0/31");
  lab.ospf("r1:e12", 2);
  lab.ospf("r2:e21", 2);
  lab.ospf("r2:e23", 2, 10, { area: 1 });
  lab.ospf("r3:e32", 2, 10, { area: 1 });
  if (abr2) {
    lab.p2p("r1:e14", "r4:e41", "10.0.2.0/31");
    lab.p2p("r4:e43", "r3:e34", "10.0.3.0/31");
    lab.ospf("r1:e14", 2);
    lab.ospf("r4:e41", 2);
    lab.ospf("r4:e43", 2, 10, { area: 1 });
    lab.ospf("r3:e34", 2, 10, { area: 1 });
  }
  lab.static("r1", "198.51.100.0/24", null, true);
  lab.cfg("r1").ospf[0]!.export = { kind: "all" };
  for (const d of abr2 ? ["r2", "r3", "r4"] : ["r2", "r3"]) Object.assign(lab.cfg(d).ospf[0]!.areas.find((a) => a.id === 1)!, area1);
  return lab;
}

const run = (lab: Lab) => computeOspf(computeL2(lab.topology, lab.configs));
const show = (routes: Route[]): string[] =>
  routes.map((r) => `${formatPrefix(r.prefix)} ${r.ospf!.type} ${r.metric}${r.ospf!.metric2 === undefined ? "" : `/${r.ospf!.metric2}`} [${formatIp(r.ospf!.router)}]`).sort();

describe("OSPF externals (spec §2)", () => {
  test("a redistributed static is a type-2 external everywhere, metric 10000", () => {
    const res = run(chain());
    expect(show(res.routes.get("r3")!)).toContain("198.51.100.0/24 ext2 20/10000 [10.255.0.1]");
    expect(show(res.routes.get("r2")!)).toContain("198.51.100.0/24 ext2 10/10000 [10.255.0.1]");
    expect(show(res.routes.get("r1")!).some((r) => r.startsWith("198.51.100.0/24"))).toBe(false);
    const db = res.lsdb.find((d) => d.dev === "r2" && d.area === 0)!;
    expect(db.routers.find((r) => r.id === 0x0aff0001)!.links).toContainEqual({ kind: "external", prefix: { addr: 0xc6336400, len: 24 }, metric2: 10000 });
  });
});

describe("stub areas (spec §2)", () => {
  test("no externals inside; the ABR's default route at default cost; summaries only with summary yes", () => {
    const res = run(chain({ type: "stub" }));
    expect(show(res.routes.get("r3")!)).toEqual(["0.0.0.0/0 inter 1010 [10.255.0.2]"]);
    const sum = run(chain({ type: "stub", summary: true, defaultCost: 50 }));
    expect(show(sum.routes.get("r3")!)).toEqual(["0.0.0.0/0 inter 60 [10.255.0.2]", "10.0.0.0/31 inter 20 [10.255.0.2]", "10.255.0.1/32 inter 20 [10.255.0.2]"]);
    // The backbone still has the external and r3's loopback.
    expect(show(res.routes.get("r1")!)).toContain("10.255.0.3/32 inter 20 [10.255.0.2]");
  });
});

describe("NSSA (spec §2)", () => {
  test("type-7 inside, translated to type 5 by the ABR; a default route into the NSSA", () => {
    const lab = chain({ type: "nssa" });
    lab.static("r3", "192.0.2.0/24", null, true);
    lab.cfg("r3").ospf[0]!.export = { kind: "all" };
    const res = run(lab);
    expect(show(res.routes.get("r2")!)).toContain("192.0.2.0/24 ext2 10/10000 [10.255.0.3]");
    expect(show(res.routes.get("r1")!)).toContain("192.0.2.0/24 ext2 10/10000 [10.255.0.2]");
    expect(show(res.routes.get("r3")!)).toEqual(["0.0.0.0/0 inter 1010 [10.255.0.2]"]);
    const db = res.lsdb.find((d) => d.dev === "r2" && d.area === 1)!;
    expect(db.routers.find((r) => r.id === 0x0aff0003)!.links).toContainEqual({ kind: "nssa-ext", prefix: { addr: 0xc0000200, len: 24 }, metric2: 10000 });
  });

  test("the highest router id translates, unless another ABR says translator yes", () => {
    const lab = chain({ type: "nssa" }, true);
    lab.static("r3", "192.0.2.0/24", null, true);
    lab.cfg("r3").ospf[0]!.export = { kind: "all" };
    expect(show(run(lab).routes.get("r1")!)).toContain("192.0.2.0/24 ext2 10/10000 [10.255.0.4]");
    lab.cfg("r2").ospf[0]!.areas.find((a) => a.id === 1)!.translator = true;
    expect(show(run(lab).routes.get("r1")!)).toContain("192.0.2.0/24 ext2 10/10000 [10.255.0.2]");
  });
});

describe("area type mismatch (spec §2)", () => {
  test("no neighbour; each side records the other's options", () => {
    const lab = chain();
    lab.cfg("r2").ospf[0]!.areas.find((a) => a.id === 1)!.type = "stub";
    const res = run(lab);
    expect(res.neighbors.filter((n) => n.iface === "e23" || n.iface === "e32")).toEqual([]);
    expect(res.problems).toEqual([
      { dev: "r2", version: 2, iface: "e23", nbr: 0x0aff0003, kind: "areaType", opts: 2 },
      { dev: "r3", version: 2, iface: "e32", nbr: 0x0aff0002, kind: "areaType", opts: 0 },
    ]);
  });
});

/** r1 —(0)— r2 —(1)— r3 —(2)— r4: area 2 hangs off area 1 with no backbone; `vlink` connects r2 and r3 through area 1. */
function detached(vlink: "both" | "one" | "none"): Lab {
  const lab = new Lab();
  for (const n of [1, 2, 3, 4]) lab.device(`r${n}`, 65000, `10.255.0.${n}`);
  lab.iface("r1:lo", "10.255.0.1/32");
  lab.ospf("r1:lo", 2, 0, { passive: true });
  lab.p2p("r1:e12", "r2:e21", "10.0.0.0/31");
  lab.p2p("r2:e23", "r3:e32", "10.0.1.0/31");
  lab.p2p("r3:e34", "r4:e43", "10.0.2.0/31");
  lab.ospf("r1:e12", 2);
  lab.ospf("r2:e21", 2);
  lab.ospf("r2:e23", 2, 10, { area: 1 });
  lab.ospf("r3:e32", 2, 10, { area: 1 });
  lab.ospf("r3:e34", 2, 10, { area: 2 });
  lab.ospf("r4:e43", 2, 10, { area: 2 });
  if (vlink !== "none") lab.cfg("r2").ospf[0]!.areas.find((a) => a.id === 1)!.vlinks = [0x0aff0003];
  if (vlink === "both") lab.cfg("r3").ospf[0]!.areas.find((a) => a.id === 1)!.vlinks = [0x0aff0002];
  return lab;
}

describe("virtual links (spec §2)", () => {
  test("without a virtual link the detached area has no route to the backbone", () => {
    expect(show(run(detached("none")).routes.get("r4")!).some((r) => r.startsWith("10.255.0.1/32"))).toBe(false);
    expect(show(run(detached("one")).routes.get("r4")!).some((r) => r.startsWith("10.255.0.1/32"))).toBe(false);
  });

  test("with one both ways, the far router is an ABR: the backbone's routes reach area 2", () => {
    const res = run(detached("both"));
    expect(show(res.routes.get("r4")!)).toContain("10.255.0.1/32 inter 30 [10.255.0.3]");
    expect(show(res.routes.get("r3")!)).toContain("10.255.0.1/32 intra 20 [10.255.0.1]");
    expect(res.neighbors.filter((n) => n.iface === "vlink1").map((n) => `${n.dev} ${formatIp(n.routerId)} ${n.state} ${formatIp(n.addr!)}`)).toEqual(["r2 10.255.0.3 Full 10.0.1.1", "r3 10.255.0.2 Full 10.0.1.0"]);
    expect(res.ifaces.find((i) => i.dev === "r3" && i.iface === "vlink1")).toMatchObject({ type: "vlink", area: 0, cost: 10, vlink: { peer: 0x0aff0002, transit: 1 } });
    expect(res.lsdb.find((d) => d.dev === "r3" && d.area === 0)!.routers.find((r) => r.id === 0x0aff0003)!.links).toContainEqual({ kind: "vlink", id: 0x0aff0002, metric: 10 });
    // Traffic over the virtual link takes the transit area's links.
    expect(res.routes.get("r3")!.find((r) => formatPrefix(r.prefix) === "10.255.0.1/32")!.nexthop).toEqual({ kind: "iface", iface: "e32", via: 0x0a000100 });
  });
});

describe("OSPF authentication (spec §2)", () => {
  const auth = (lab: Lab, dev: string, iface: string, a: { type: "simple" | "cryptographic"; password: string; id?: number } | null) => {
    const i = lab.cfg(dev).ospf[0]!.areas.flatMap((x) => x.ifaces).find((x) => x.name === iface)!;
    if (a) i.auth = { id: 1, ...a };
    else delete i.auth;
  };

  test("matching passwords: Full; different ones: both Init, no routes, wrong password", () => {
    const lab = detached("none");
    auth(lab, "r2", "e23", { type: "simple", password: "s3cret" });
    auth(lab, "r3", "e32", { type: "simple", password: "s3cret" });
    expect(run(lab).neighbors.find((n) => n.dev === "r2" && n.iface === "e23")!.state).toBe("Full");
    auth(lab, "r3", "e32", { type: "simple", password: "other", id: 7 });
    const res = run(lab);
    expect(res.neighbors.filter((n) => n.iface === "e23" || n.iface === "e32").map((n) => n.state)).toEqual(["Init", "Init"]);
    expect(show(res.routes.get("r3")!).some((r) => r.startsWith("10.255.0.1/32"))).toBe(false);
    expect(res.problems).toEqual([
      { dev: "r2", version: 2, iface: "e23", nbr: 0x0aff0003, kind: "auth", desc: "wrong password", val: 1 },
      { dev: "r3", version: 2, iface: "e32", nbr: 0x0aff0002, kind: "auth", desc: "wrong password", val: 7 },
    ]);
  });

  test("a type mismatch names the type each side received; cryptographic passwords: wrong authentication code", () => {
    const lab = detached("none");
    auth(lab, "r2", "e23", { type: "simple", password: "x" });
    expect(run(lab).problems.map((p) => (p.kind === "auth" ? `${p.dev} ${p.desc} (${p.val})` : ""))).toEqual(["r2 authentication method mismatch (0)", "r3 authentication method mismatch (1)"]);
    auth(lab, "r2", "e23", { type: "cryptographic", password: "a" });
    auth(lab, "r3", "e32", { type: "cryptographic", password: "b" });
    expect(run(lab).problems.map((p) => (p.kind === "auth" ? p.desc : ""))).toEqual(["wrong authentication code", "wrong authentication code"]);
  });
});
