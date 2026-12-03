import { describe, expect, test } from "bun:test";
import { computeNet } from "./compute.ts";
import type { Policy, Roa } from "./config.ts";
import { formatPrefix } from "./ip.ts";
import { roaCheck, roaState, type RpkiCarry } from "./rpki.ts";
import { ip, Lab, pfx } from "./scenarios/lab.ts";

const roa = (prefix: string, maxLen: number, asn: number): Roa => ({ prefix: pfx(prefix), maxLen, asn });

describe("roaCheck (RFC 6811)", () => {
  const roas = [roa("10.0.0.0/16", 24, 64500), roa("10.0.0.0/16", 16, 64501), roa("2001:db8::/32", 48, 64500)];
  test("a covering ROA of the origin within its max length is valid", () => {
    expect(roaCheck(roas, pfx("10.0.1.0/24"), 64500)).toBe("valid");
    expect(roaCheck(roas, pfx("10.0.0.0/16"), 64501)).toBe("valid");
    expect(roaCheck(roas, pfx("2001:db8:1::/48"), 64500)).toBe("valid");
  });
  test("covered but by another AS, or longer than max length, is invalid", () => {
    expect(roaCheck(roas, pfx("10.0.1.0/24"), 64666)).toBe("invalid");
    expect(roaCheck(roas, pfx("10.0.1.0/24"), 64501)).toBe("invalid");
    expect(roaCheck(roas, pfx("10.0.1.0/25"), 64500)).toBe("invalid");
  });
  test("uncovered is unknown, families are kept apart, AS 0 never validates", () => {
    expect(roaCheck(roas, pfx("10.1.0.0/24"), 64500)).toBe("unknown");
    expect(roaCheck(roas, pfx("10.0.0.0/8"), 64500)).toBe("unknown");
    expect(roaCheck(roas, pfx("2001:db9::/32"), 64500)).toBe("unknown");
    expect(roaCheck([roa("10.0.0.0/16", 24, 0)], pfx("10.0.1.0/24"), 0)).toBe("invalid");
  });
  test("roaState reads only tables of the prefix's family", () => {
    const db = new Map([
      ["r4", { af: 4 as const, roas: roas.slice(0, 2).map((r) => ({ ...r, caches: ["c"] })) }],
      ["r6", { af: 6 as const, roas: roas.slice(2).map((r) => ({ ...r, caches: ["c"] })) }],
    ]);
    expect(roaState(db, ["r6"], pfx("10.0.1.0/24"), 64666)).toBe("unknown");
    expect(roaState(db, ["r4", "r6"], pfx("10.0.1.0/24"), 64666)).toBe("invalid");
    expect(roaState(db, ["r4", "r6"], pfx("2001:db8::/48"), 64500)).toBe("valid");
    expect(roaState(undefined, ["r4"], pfx("10.0.1.0/24"), 64500)).toBe("unknown");
  });
});

const dropInvalid: Policy = { kind: "rules", rules: [{ match: [{ kind: "roa", tables: ["r4"], origin: null, states: ["invalid"], negate: false }], actions: [], terminal: "reject" }], default: "accept" };

/**
 * r1 (AS64512) buys transit from up (AS64600). up is also an RPKI validator on its loopback 192.0.2.10, which r1 reaches
 * only over the BGP route to 192.0.2.0/24. up passes on 10.2.0.0/24 as if from AS64666, against a ROA for AS64700.
 */
function world(port = 3323) {
  const lab = new Lab();
  lab.device("r1", 64512, "203.0.113.1");
  lab.device("up", 64600, "192.0.2.10");
  const [toUp, toR1] = lab.peer("r1:eth1", "up:eth1", "198.51.100.0/31");
  toUp.families[0]!.import = dropInvalid;
  toR1.families[0]!.export = {
    kind: "rules",
    rules: [{ match: [{ kind: "prefix", set: [{ prefix: pfx("10.2.0.0/24"), ge: 24, le: 24 }], negate: false }], actions: [{ kind: "prepend", asn: 64666, count: 1 }], terminal: "accept" }],
    default: "accept",
  };
  lab.iface("up:lo", "192.0.2.10/32");
  lab.announce("up", "192.0.2.0/24", "10.1.0.0/16", "10.2.0.0/24");
  lab.cfg("up").rtrServer = { port: 3323, sessionId: 4711, serial: 3, roas: [roa("10.1.0.0/16", 24, 64600), roa("10.2.0.0/16", 16, 64700), roa("2001:db8::/32", 32, 64600)] };
  const r1 = lab.cfg("r1");
  r1.roaTables = [{ name: "r4", af: 4 }];
  r1.rpki = [{ name: "rpki1", remote: ip("192.0.2.10"), port, tables: [{ af: 4, table: "r4" }] }];
  return lab;
}

const prefixes = (routes: { prefix: { addr: number | bigint; len: number } }[] | undefined) => (routes ?? []).map((r) => formatPrefix(r.prefix));

describe("RPKI in the network", () => {
  test("a cache reached over BGP fills the ROA table and the import filter drops the invalid route", () => {
    const net = computeNet(world().topology, world().configs);
    expect(net.rpki).toEqual([{ dev: "r1", name: "rpki1", remote: ip("192.0.2.10"), port: 3323, info: "established", server: "up", sessionId: 4711, serial: 3, records: { 4: 2, 6: 1 }, stale: null }]);
    expect(prefixes(net.roa.get("r1")?.get("r4")?.roas.map((r) => ({ prefix: r.prefix })))).toEqual(["10.1.0.0/16", "10.2.0.0/16"]);
    expect(prefixes(net.rib.get("r1")!.filter((r) => r.source === "bgp"))).toEqual(["10.1.0.0/16", "192.0.2.0/24"]);
    expect(prefixes(net.filtered.get("r1"))).toEqual(["10.2.0.0/24"]);
    expect(net.filtered.get("r1")![0]!.bgp!.asPath).toEqual([64600, 64666]);
    expect(net.sessions.find((s) => s.dev === "r1")!.families[0]).toMatchObject({ imported: 2, filtered: 1 });
  });

  test("a wrong port is refused: empty tables, so every route is unknown and accepted", () => {
    const lab = world(323);
    const net = computeNet(lab.topology, lab.configs);
    expect(net.rpki[0]).toMatchObject({ info: "refused", server: null, records: { 4: 0, 6: 0 } });
    expect(net.roa.get("r1")?.get("r4")?.roas).toEqual([]);
    expect(prefixes(net.rib.get("r1")!.filter((r) => r.source === "bgp"))).toContain("10.2.0.0/24");
    expect(net.filtered.get("r1")).toBeUndefined();
  });

  test("no route to the cache, and a cache that does not answer", () => {
    const lab = world();
    lab.cfg("r1").rpki![0]!.remote = ip("198.18.0.1");
    expect(computeNet(lab.topology, lab.configs).rpki[0]!.info).toBe("noRoute");
    // Through mid, whose link net up does not know: the reply never comes back.
    const chain = new Lab();
    chain.device("r1", 64512, "203.0.113.1");
    chain.device("mid", 64512, "203.0.113.2");
    chain.device("up", 64600, "192.0.2.10");
    chain.p2p("r1:eth1", "mid:eth1", "10.9.0.0/31");
    chain.p2p("mid:eth2", "up:eth1", "198.51.100.0/31");
    chain.iface("up:lo", "192.0.2.10/32");
    chain.static("r1", "192.0.2.10/32", "10.9.0.1");
    chain.static("mid", "192.0.2.10/32", "198.51.100.1");
    chain.cfg("up").rtrServer = { port: 3323, sessionId: 1, serial: 1, roas: [] };
    chain.cfg("r1").rpki = [{ name: "rpki1", remote: ip("192.0.2.10"), port: 3323, tables: [] }];
    expect(computeNet(chain.topology, chain.configs).rpki[0]!.info).toBe("timeout");
    chain.static("up", "10.9.0.0/31", "198.51.100.0");
    expect(computeNet(chain.topology, chain.configs).rpki[0]).toMatchObject({ info: "established", server: "up", records: { 4: 0, 6: 0 } });
  });

  test("roa_check(table) on a route without an AS path rejects it (BIRD filter runtime error)", () => {
    const lab = world();
    lab.static("r1", "203.0.113.0/24", null, true);
    lab.originate("r1", "203.0.113.0/24");
    const exp: Policy = { kind: "rules", rules: [{ match: [{ kind: "roa", tables: ["r4"], origin: null, states: ["invalid"], negate: false, needsPath: true }], actions: [], terminal: "reject" }], default: "accept" };
    lab.cfg("r1").bgp!.sessions[0]!.families[0]!.export = exp;
    expect(computeNet(lab.topology, lab.configs).sessions.find((s) => s.dev === "r1")!.families[0]!.exported).toEqual([]);
    exp.rules[0]!.match[0] = { kind: "roa", tables: ["r4"], origin: null, states: ["invalid"], negate: false };
    expect(prefixes(computeNet(lab.topology, lab.configs).sessions.find((s) => s.dev === "r1")!.families[0]!.exported.map((prefix) => ({ prefix })))).toEqual(["203.0.113.0/24"]);
  });

  test("roa_check against a table that is not a ROA table rejects every route (runtime error)", () => {
    const lab = world();
    lab.cfg("r1").bgp!.sessions[0]!.families[0]!.import = { kind: "rules", rules: [{ match: [{ kind: "roa", tables: ["master4"], origin: null, states: ["invalid"], negate: false, needsPath: true, badTable: true }], actions: [], terminal: "reject" }], default: "accept" };
    const net = computeNet(lab.topology, lab.configs);
    expect(net.rib.get("r1")!.filter((r) => r.source === "bgp")).toEqual([]);
    expect(prefixes(net.filtered.get("r1"))).toEqual(["192.0.2.0/24", "10.1.0.0/16", "10.2.0.0/24"]);
  });

  test("each ROA is credited to every cache that supplied it, in configuration order", () => {
    const lab = world();
    lab.iface("up:lo", "192.0.2.11/32");
    const r1 = lab.cfg("r1");
    r1.rpki!.unshift({ name: "rpki0", remote: ip("192.0.2.11"), port: 3323, tables: [{ af: 4, table: "r4" }] });
    const net = computeNet(lab.topology, lab.configs);
    expect(net.roa.get("r1")!.get("r4")!.roas.map((r) => r.caches)).toEqual([
      ["rpki0", "rpki1"],
      ["rpki0", "rpki1"],
    ]);
  });

  test("a cache reachable only over a route another cache's ROAs validate is retried until it is established", () => {
    // r1 accepts only valid routes. Cache a (static route) has the ROA for 198.18.0.0/24, where b's cache sits;
    // b announces that prefix over BGP, so cache b is reachable only after a's ROAs arrive.
    const lab = new Lab();
    lab.device("r1", 64512, "203.0.113.1");
    lab.device("a", 64600, "192.0.2.10");
    lab.device("b", 64700, "198.18.0.10");
    lab.p2p("r1:eth1", "a:eth1", "10.9.0.0/31");
    lab.iface("a:lo", "192.0.2.10/32");
    lab.static("r1", "192.0.2.10/32", "10.9.0.1");
    lab.cfg("a").rtrServer = { port: 3323, sessionId: 1, serial: 1, roas: [roa("198.18.0.0/24", 24, 64700)] };
    const [toB] = lab.peer("r1:eth2", "b:eth1", "198.51.100.0/31");
    toB.families[0]!.import = { kind: "rules", rules: [{ match: [{ kind: "roa", tables: ["r4"], origin: null, states: ["valid"], negate: false }], actions: [], terminal: "accept" }], default: "reject" };
    lab.iface("b:lo", "198.18.0.10/32");
    lab.announce("b", "198.18.0.0/24", "10.3.0.0/24");
    lab.cfg("b").rtrServer = { port: 3323, sessionId: 2, serial: 7, roas: [roa("10.3.0.0/16", 24, 64700)] };
    const r1 = lab.cfg("r1");
    r1.roaTables = [{ name: "r4", af: 4 }];
    r1.rpki = [
      { name: "rpki_a", remote: ip("192.0.2.10"), port: 3323, tables: [{ af: 4, table: "r4" }] },
      { name: "rpki_b", remote: ip("198.18.0.10"), port: 3323, tables: [{ af: 4, table: "r4" }] },
    ];
    const net = computeNet(lab.topology, lab.configs);
    expect(net.rpki.map((s) => [s.name, s.info, s.server])).toEqual([
      ["rpki_a", "established", "a"],
      ["rpki_b", "established", "b"],
    ]);
    expect(prefixes(net.roa.get("r1")!.get("r4")!.roas.map((r) => ({ prefix: r.prefix })))).toEqual(["10.3.0.0/16", "198.18.0.0/24"]);
    expect(prefixes(net.rib.get("r1")!.filter((r) => r.source === "bgp"))).toEqual(["10.3.0.0/24", "198.18.0.0/24"]);
  });

  test("a lost cache's ROAs stay until they expire", () => {
    const lab = world();
    lab.cfg("r1").rpki![0]!.remote = ip("192.0.2.99");
    const carry = (age: number): RpkiCarry[] => [{ dev: "r1", name: "rpki1", remote: ip("192.0.2.99"), port: 3323, sessionId: 4711, serial: 2, roas: [roa("10.2.0.0/16", 16, 64700)], age }];
    const kept = computeNet(lab.topology, lab.configs, { rpkiCarry: carry(3600) });
    expect(kept.rpki[0]).toMatchObject({ info: "timeout", sessionId: 4711, serial: 2, records: { 4: 1, 6: 0 }, stale: 3600 });
    expect(prefixes(kept.filtered.get("r1"))).toEqual(["10.2.0.0/24"]);
    const gone = computeNet(lab.topology, lab.configs, { rpkiCarry: carry(7200) });
    expect(gone.rpki[0]).toMatchObject({ sessionId: null, records: { 4: 0, 6: 0 }, stale: null });
    expect(gone.filtered.get("r1")).toBeUndefined();
    lab.cfg("r1").rpki![0]!.expire = 86400;
    expect(computeNet(lab.topology, lab.configs, { rpkiCarry: carry(7200) }).rpki[0]!.stale).toBe(7200);
  });
});
