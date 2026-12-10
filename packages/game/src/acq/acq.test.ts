import { describe, expect, test } from "bun:test";
import { TextError } from "@bgp-tycoon/i18n";
import { formatPrefix, parsePrefix, prefixCovers, type NetState, type Prefix } from "@bgp-tycoon/net";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState, type GameEngine } from "../engine.ts";
import { worldNet } from "../faults/index.ts";
import { newCity } from "../city/names.ts";
import { isExcludedAsn } from "../world/exclusions.ts";
import { CUSTOMER_BLOCKS, isExcludedPrefix, IX_MEMBER_BLOCKS, PLAYER_V4, PLAYER_V6, UPSTREAM_BLOCKS } from "../world/names.ts";
import { RIR_POOLS } from "../registry/index.ts";
import type { GameState } from "../state.ts";
import { customerAddrs } from "./generate.ts";
import { ACQ_V4, ACQ_V6, acqCustomerUp, acqFlows, acqTarget, CORE_PORT, dataRoomView, FINDING_KINDS, newAcquisition, returnAsn, rirAsns, transferOwnership, unlockAcquisition, UPSTREAM_PORT, type AcqState } from "./index.ts";

const pfx = (s: string): Prefix => parsePrefix(s)!;
const overlaps = (a: string, b: string) => {
  const x = pfx(a);
  const y = pfx(b);
  return typeof x.addr === typeof y.addr && (prefixCovers(x, y) || prefixCovers(y, x));
};
/** Every address block the rest of the world draws from. */
const WORLD_POOLS = [...PLAYER_V4, ...PLAYER_V6, RIR_POOLS[4], RIR_POOLS[6], ...[...UPSTREAM_BLOCKS, ...CUSTOMER_BLOCKS, ...IX_MEMBER_BLOCKS].flatMap(([v4, v6]) => [`${v4}.0.0/16`, `${v6}::/32`])];

/** Unlocks the target in a running game, as chapter 7 does. */
function unlock(g: GameEngine): AcqState {
  const s = decodeState(g.save());
  const a = unlockAcquisition(s);
  g.load(encodeState(s));
  return a;
}

/** The message key `f` throws with, or null when it does not throw. */
function refusal(f: () => void): string | null {
  try {
    f();
  } catch (e) {
    if (e instanceof TextError) return e.text.key;
    throw e;
  }
  return null;
}

describe("generation", () => {
  test("the target's pools are clear of the exclusion list and of every pool the world uses", () => {
    for (const p of [...ACQ_V4, ...ACQ_V6]) {
      expect(isExcludedPrefix(p)).toBe(false);
      for (const w of WORLD_POOLS) expect(overlaps(p, w)).toBe(false);
    }
  });

  test("100 seeds: resources clear of exclusions and of the world, 15–25 customers, the five flaws, a positive margin", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const s = newState(seed);
      const a = newAcquisition(seed, s.names);
      const city = newCity(seed, s.names);
      const world = [s.names.asn, s.names.ix.rsAsn, ...s.names.upstreams.map((u) => u.asn), ...s.names.ix.members.map((m) => m.asn), ...s.names.customers.map((c) => c.asn), city.upstream.asn];
      const asns = [a.names.asn, a.upstream.spec.asn, ...a.customers.map((c) => c.asn)];
      expect(new Set(asns).size).toBe(asns.length);
      for (const asn of asns) {
        expect(isExcludedAsn(asn)).toBe(false);
        expect(world).not.toContain(asn);
      }
      const theirs = [a.names.prefix4, a.names.prefix6, ...a.customers.flatMap((c) => [c.prefix4, c.prefix6, c.link4, c.link6]), a.upstream.spec.link4, a.upstream.spec.specific4];
      const ours = [s.names.prefix4, s.names.prefix6, ...s.names.customers.flatMap((c) => [c.prefix4, c.prefix6]), ...s.names.upstreams.flatMap((u) => [u.link4, u.link6, u.specific4, u.specific6]), ...s.names.ix.members.flatMap((m) => [m.prefix4, m.prefix6]), city.upstream.link4, city.upstream.specific4];
      for (const p of theirs) {
        expect(isExcludedPrefix(p)).toBe(false);
        for (const o of ours) expect(overlaps(p, o)).toBe(false);
      }
      expect(a.names.city).not.toBe(s.names.city);
      expect(a.names.city).not.toBe(city.names.city);
      expect(a.names.rack).not.toBeOneOf([...s.names.racks, ...city.names.racks]);
      expect(a.customers.length).toBeGreaterThanOrEqual(15);
      expect(a.customers.length).toBeLessThanOrEqual(25);
      expect(new Set(a.customers.map((c) => c.name)).size).toBe(a.customers.length);
      const kinds = new Set(a.flaws.map((f) => f.kind));
      for (const k of ["no-import-filter", "stale-static", "missing-roa", "single-upstream", "expiring-contract"] as const) expect(kinds.has(k)).toBe(true);
      expect(a.flaws.every((f) => FINDING_KINDS.includes(f.kind) && f.impact > 0)).toBe(true);
      expect(new Set(a.flaws.map((f) => f.id)).size).toBe(a.flaws.length);
      const last = a.months.at(-1)!;
      expect(last.revenue - (last.transit + last.colocation + last.staff + last.other)).toBeGreaterThan(0);
      expect(a.months).toHaveLength(12);
    }
  }, 30_000);

  test("the flaws are where the data room and the routers show them", () => {
    const s = newState(11);
    const a = newAcquisition(11, s.names);
    const conf = (id: string) => a.routers.find((r) => r.id === id)!.vx.committed;
    const all = a.routers.map((r) => r.vx.committed).join("");
    const subject = (k: string) => a.flaws.filter((f) => f.kind === k).map((f) => f.subject);
    // The unfiltered customer's sessions import everything; every other customer's are filtered by its prefix list.
    const loose = a.customers.find((c) => c.name === subject("no-import-filter")[0])!;
    expect(conf(loose.router)).toMatch(new RegExp(`neighbor \\S+ import accept-all`));
    expect(all.match(/import accept-all/g)).toHaveLength(2);
    for (const c of a.customers.filter((x) => x !== loose)) expect(conf(c.router)).toContain(`prefix-list ${c.id} ${c.prefix4}`);
    for (const p of subject("stale-static")) expect(all).toMatch(new RegExp(`static route ${p.replace(/\./g, "\\.")} next-hop`));
    for (const p of subject("missing-roa")) expect(a.registry.roas.map((r) => r.prefix)).not.toContain(p);
    expect(subject("missing-roa").length).toBeGreaterThan(0);
    expect(all.match(/group transit neighbor/g)).toHaveLength(2);
    expect(subject("single-upstream")).toEqual([a.upstream.spec.name]);
    expect(subject("expiring-contract")).toEqual([a.upstream.contract]);
    expect(a.upstream.monthsLeft).toBeLessThanOrEqual(2);
    expect(all.includes("prefix-limit")).toBe(!a.flaws.some((f) => f.kind === "no-prefix-limit"));
  });

  test("the same world always gets the same target", () => {
    const n = newState(5).names;
    expect(newAcquisition(5, n)).toEqual(newAcquisition(5, n));
    expect(newAcquisition(6, newState(6).names).names.name === newAcquisition(5, n).names.name && newAcquisition(6, newState(6).names).names.asn === newAcquisition(5, n).names.asn).toBe(false);
  });
});

/** Whether `dev` holds a route for `prefix`. */
const has = (net: NetState, dev: string, prefix: string) => (net.rib.get(dev) ?? []).some((r) => formatPrefix(r.prefix) === prefix);

describe("on the network", () => {
  test("unlocking is idempotent, leaves the home world alone and mails the data room access", () => {
    const s = newState(3);
    const before = encodeState(newState(3));
    const mails = s.mail.length;
    const a = unlockAcquisition(s);
    expect(unlockAcquisition(s)).toBe(a);
    expect(s.mail).toHaveLength(mails + 1);
    expect(s.world.devices.map((d) => d.id)).toEqual(newState(3).world.devices.map((d) => d.id));
    expect(s.registry).toEqual(newState(3).registry);
    expect(encodeState(newState(3))).toBe(before);
    expect(decodeState(encodeState(s)).acq).toEqual(a);
  });

  test("the target's sessions are up and every customer reaches the Internet; stale statics stay inactive", () => {
    const s = newState(21);
    const a = unlockAcquisition(s);
    const net = worldNet(s);
    for (const r of a.routers) {
      const mine = net.sessions.filter((x) => x.dev === r.id);
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.filter((x) => x.state !== "Established").map((x) => x.name)).toEqual([]);
    }
    for (const c of a.customers) expect(acqCustomerUp(s, net, c.id)).toBe(true);
    const u = a.upstream.spec;
    expect(has(net, u.id, a.names.prefix4)).toBe(true);
    expect(has(net, u.id, a.customers[0]!.prefix4)).toBe(true);
    for (const f of a.flaws.filter((x) => x.kind === "stale-static")) {
      const router = f.id.split(":")[1]!;
      expect((net.fib.get(router)?.get(pfx(f.subject))?.source ?? null)).not.toBe("static");
    }
  });

  test("a customer with its sessions up is down when nobody announces its prefix; its traffic leaves the target's upstream", () => {
    const s = newState(21);
    const a = unlockAcquisition(s);
    const up = s.world.ai.find((d) => d.id === a.upstream.spec.id)!.config;
    for (const x of up.bgp!.sessions.filter((x) => x.name.startsWith("customer"))) for (const f of x.families) f.import = { kind: "rules", rules: [], default: "reject" };
    const net = worldNet(s);
    const c = a.customers[0]!;
    expect(net.sessions.filter((x) => x.dev === c.device).map((x) => x.state)).toEqual(["Established", "Established"]);
    expect(acqCustomerUp(s, net, c.id)).toBe(false);
    // The target's upstream link is still up, but it carries none of the customer's traffic now.
    const home = s.names.upstreams[0]!;
    expect(acqFlows(s, net).filter((f) => f.dst === customerAddrs(c).host4).map((f) => f.src)).toEqual([home.remote]);
    const intact = newState(21);
    unlockAcquisition(intact);
    expect(acqFlows(intact, worldNet(intact))[0]!.src).toBe(a.upstream.spec.remote);
  });

  test("the target's routers log in read-only until ownership transfers", () => {
    const g = createGame();
    g.newGame(9);
    const a = unlock(g);
    const host = a.routers[0]!.hostname;
    expect(g.view().devices.map((d) => d.hostname)).toContain(host);
    const id = a.routers[0]!.id;
    expect(g.shell(id, "t", "").prompt).toBe(`dd-audit@${id.split(".")[0]}> `);
    const refused = g.shell(id, "t", "configure");
    expect(refused.output).toBe("error: permission denied");
    expect(refused.prompt.endsWith("> ")).toBe(true);
    expect(g.shell(id, "t", "clear bgp neighbor").output).toBe("error: permission denied");
    expect(g.shell(id, "t", "show bgp summary").output).toContain("Down peers: 0");
    expect(g.shell(id, "t", "show configuration protocols bgp group transit").output).toContain(`peer-as ${a.upstream.spec.asn};`);

    const s = decodeState(g.save());
    transferOwnership(s);
    transferOwnership(s);
    g.load(encodeState(s));
    expect(g.shell(id, "u", "").prompt).toBe(`noc@${id.split(".")[0]}> `);
    expect(g.shell(id, "u", "configure").output).toContain("Entering configuration mode");
    expect(g.shell(id, "u", "set protocols bgp group customers description acquired").output).not.toContain("error");
    expect(g.shell(id, "u", "commit").output).toContain("commit complete");
  });

  test("the transfer racks the routers in the target's site and keeps every link up over cross-connects", () => {
    const s = newState(4);
    const a = unlockAcquisition(s);
    transferOwnership(s);
    expect(s.world.devices.filter((d) => a.routers.some((r) => r.id === d.id)).map((d) => d.persona)).toEqual(["vendor-x", "vendor-x"]);
    expect(s.world.ai.some((d) => a.routers.some((r) => r.id === d.id))).toBe(false);
    expect(s.dc.datacenters.at(-1)).toEqual({ id: a.names.site, name: a.names.dc.name, remote: true });
    expect(s.dc.devices.filter((d) => d.rack === a.names.rack)).toHaveLength(2);
    expect(s.dc.crossConnects.filter((x) => x.dc === a.names.site)).toHaveLength(a.customers.length + 1);
    const ends = (dev: string, iface: string) => s.world.topology.links.filter((l) => l.up && ((l.a.dev === dev && l.a.iface === iface) || (l.b.dev === dev && l.b.iface === iface)));
    expect(ends(a.routers[0]!.id, CORE_PORT)).toHaveLength(1);
    expect(ends(a.routers[0]!.id, UPSTREAM_PORT)).toHaveLength(1);
    for (const c of a.customers) expect(ends(c.router, c.port)).toHaveLength(1);
    const net = worldNet(s);
    for (const c of a.customers) expect(acqCustomerUp(s, net, c.id)).toBe(true);
    expect(s.registry.allocations.map((x) => x.prefix)).toContain(a.names.prefix4);
    expect(s.registry.routes.filter((r) => r.origin === a.names.asn).length).toBeGreaterThanOrEqual(2);
    expect(decodeState(encodeState(s)).acq?.owned).toBe(s.day);
  });
});

describe("ASN return", () => {
  const owned = (): { s: GameState; a: AcqState } => {
    const s = newState(8);
    const a = unlockAcquisition(s);
    transferOwnership(s);
    return { s, a };
  };

  test("refused before the transfer and while route objects, sessions or announcements use it", () => {
    const s = newState(8);
    const a = unlockAcquisition(s);
    expect(() => returnAsn(s, worldNet(s), a.names.asn)).toThrow();
    transferOwnership(s);
    expect(rirAsns(s).map((x) => x.asn)).toEqual([s.registry.asn, a.names.asn]);
    expect(refusal(() => returnAsn(s, worldNet(s), a.names.asn))).toBe("error.rir.asnObjects");
    s.registry.routes = s.registry.routes.filter((r) => r.origin !== a.names.asn);
    s.registry.roas = s.registry.roas.filter((r) => r.asn !== a.names.asn);
    expect(refusal(() => returnAsn(s, worldNet(s), a.names.asn))).toBe("error.rir.asnSessions");
    expect(s.acq!.asnReturned).toBeNull();
  });

  test("allowed once nothing runs as it or originates in it; the RIR confirms by mail", () => {
    const { s, a } = owned();
    s.registry.routes = s.registry.routes.filter((r) => r.origin !== a.names.asn);
    s.registry.roas = s.registry.roas.filter((r) => r.asn !== a.names.asn);
    // The routers are retired: nothing on the network runs as the old AS.
    for (const d of s.world.devices.filter((x) => a.routers.some((r) => r.id === x.id))) d.applied = null;
    const mails = s.mail.length;
    returnAsn(s, worldNet(s), a.names.asn);
    expect(s.acq!.asnReturned).toBe(s.day);
    expect(rirAsns(s).map((x) => x.asn)).toEqual([s.registry.asn]);
    expect(s.mail).toHaveLength(mails + 1);
    expect(() => returnAsn(s, worldNet(s), a.names.asn)).toThrow();
  });
});

describe("data room and the deal's view", () => {
  test("financials, customers, contracts, diagram and registry objects; the target the deal prices", () => {
    const s = newState(2);
    expect(dataRoomView(s)).toBeNull();
    expect(acqTarget(s)).toBeNull();
    const a = unlockAcquisition(s);
    const v = dataRoomView(s)!;
    expect(v.site).toBe(`dataroom.${a.names.domain}`);
    expect(v.months).toHaveLength(12);
    expect(v.customers).toHaveLength(a.customers.length);
    expect(v.upstream.contract).toBe(a.upstream.contract);
    expect(v.diagram.join("\n")).toContain(a.upstream.spec.name);
    for (const c of a.customers) expect(v.diagram.join("\n")).toContain(c.name);
    expect(v.routers.map((r) => r.user)).toEqual(["dd-audit", "dd-audit"]);
    const t = acqTarget(s)!;
    expect(t.revenue).toBe(v.months.at(-1)!.revenue);
    expect(t.revenue).toBeGreaterThan(t.costs);
    expect(t.customers.map((c) => c.device)).toEqual(a.customers.map((c) => c.id));
    expect(t.suppliers).toEqual([{ name: a.upstream.spec.name, device: a.upstream.spec.id, quote: a.upstream.quote, monthsLeft: a.upstream.monthsLeft }]);
    expect(t.flaws).toEqual(a.flaws);
  });
});
