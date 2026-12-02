import { describe, expect, test } from "bun:test";
import { containsPrefix, formatPrefix, type World } from "@bgp-tycoon/core";
import type { NetState } from "../net/types.ts";
import { applyAction } from "./actions.ts";
import { step } from "./day.ts";
import { createEngine, netOf, type Engine } from "./engine.ts";
import { DDOS_FACTOR, dailyChance, ddosFlows, endEvent, EVENT_KINDS, eventsPhase, hijackPrefix, startDdos, startFibreCut, startHijack, startIxOutage, startRandomEvent, startRouteLeak } from "./events.ts";
import { serialize } from "./serialize.ts";
import { addOffer, cityOf, kindOf, playerRouters, routerIn } from "./testkit.ts";

const SEED = "events-1";
const conf = (w: World, id: number) => w.routers[id]!.configs["bird.conf"]!;

/** Player FIB routes (v4) whose origin AS does not own the prefix: the security deduction of decision 12. */
function foreignOrigins(e: Engine, net: NetState): string[] {
  const w = e.state.world;
  const out: string[] = [];
  for (const r of playerRouters(w)) {
    for (const [p, entries] of net.routers[r.id]!.tables[4]) {
      const best = entries[0]!;
      const origin = best.route.bgp?.path.at(-1);
      if (origin === undefined) continue;
      const owner = w.ases.find((a) => a.blocks4.some((b) => containsPrefix(b, best.route.net)));
      if (owner && owner.asn !== origin) out.push(`${r.hostname} ${p} from AS${origin}`);
    }
  }
  return out;
}

/**
 * Easy game with a player router buying transit from a tier 2 that peers with a bad AS, and an eyeball customer on
 * the same router. Returns the bad AS router and the customer AS.
 */
function hijackFixture(): { e: Engine; bad: number; victim: number; router: number } {
  const e = createEngine(SEED, "easy");
  const w = e.state.world;
  for (const rel of w.relations) {
    if (rel.rel !== "p2p") continue;
    const [b, t2] = kindOf(w, rel.a) === "bad" ? [rel.a, rel.b] : [rel.b, rel.a];
    if (kindOf(w, b) !== "bad" || kindOf(w, t2) !== "tier2") continue;
    for (const pr of w.routers.filter((r) => r.asn === t2)) {
      const eb = w.routers.find((r) => kindOf(w, r.asn) === "eyeball" && cityOf(w, r) === cityOf(w, pr));
      if (!eb) continue;
      const r = routerIn(e, pr.datacenter);
      applyAction(e, { type: "orderTransit", provider: t2, router: r.id, portMbps: 10_000, commitMbps: 3000 });
      const o = addOffer(e, eb.asn, cityOf(w, eb), 2000, "full");
      applyAction(e, { type: "acceptOffer", offer: o.id, router: r.id });
      const bad = e.state.world.routers.find((x) => x.asn === b)!.id;
      return { e, bad, victim: eb.asn, router: e.state.world.routers.find((x) => x.hostname === r.hostname)!.id };
    }
  }
  throw new Error("no hijack fixture in this world");
}

describe("each event applies and its expiry restores exactly", () => {
  test("fibre cut", () => {
    const e = createEngine(SEED, "easy");
    const s = e.state;
    const before = structuredClone(s.world);
    const ev = startFibreCut(s, 3, 2);
    expect(s.world.links[3]!.up).toBe(false);
    expect(ev).toMatchObject({ kind: "fibreCut", link: 3, start: 0, end: 2 });
    const v = s.netVersion;
    endEvent(s, ev);
    expect(s.world).toEqual(before);
    expect(s.events).toEqual([]);
    expect(s.netVersion).toBe(v + 1);
  });

  test("IX outage takes the LAN out of computeNetwork", () => {
    const e = createEngine(SEED, "easy");
    const s = e.state;
    const ix = s.world.ixMembers[0]!.ix;
    const upBefore = netOf(e).sessions.filter((x) => x.state === "Established").length;
    const ev = startIxOutage(s, ix, 1);
    expect(s.ixDown).toEqual([ix]);
    expect(netOf(e).sessions.filter((x) => x.state === "Established").length).toBeLessThan(upBefore);
    endEvent(s, ev);
    expect(s.ixDown).toEqual([]);
    expect(netOf(e).sessions.filter((x) => x.state === "Established").length).toBe(upBefore);
  });

  test("route leak: the leaker's peers and providers learn routes it got from its other providers and peers", () => {
    const e = createEngine(SEED, "easy");
    const s = e.state;
    const w = s.world;
    const upstreamsOf = (asn: number) => w.relations.filter((r) => (r.rel === "p2c" && r.b === asn) || (r.rel === "p2p" && (r.a === asn || r.b === asn))).map((r) => (r.a === asn ? r.b : r.a));
    const leaker = w.routers.find((r) => kindOf(w, r.asn) !== "bad" && kindOf(w, r.asn) !== "player" && conf(w, r.id).includes("protocol bgp up_") && conf(w, r.id).includes("protocol bgp peer_"))!;
    const ups = new Set(upstreamsOf(leaker.asn));
    const leaked = (net: NetState) =>
      w.routers.filter((r) => ups.has(r.asn)).flatMap((r) =>
        [...net.routers[r.id]!.tables[4]].flatMap(([p, xs]) => xs.filter((x) => x.route.bgp?.path[0] === leaker.asn && ups.has(x.route.bgp.path[1] ?? -1)).map(() => `${r.hostname} ${p}`)));
    expect(leaked(netOf(e))).toEqual([]);
    const original = conf(w, leaker.id);
    const ev = startRouteLeak(s, leaker.id, 3);
    expect(conf(w, leaker.id)).not.toContain("export filter export_to_peer_4;");
    expect(ev.edits).toEqual([{ router: leaker.id, original, edited: conf(w, leaker.id) }]);
    expect(leaked(netOf(e)).length).toBeGreaterThan(0);
    endEvent(s, ev);
    expect(conf(w, leaker.id)).toBe(original);
    expect(leaked(netOf(e))).toEqual([]);
  });

  test("DDoS adds 5x flows toward the customer while active", () => {
    const { e } = hijackFixture();
    const s = e.state;
    const c = s.customers[0]!;
    expect(ddosFlows(s)).toEqual([]);
    const ev = startDdos(s, c.id, 2);
    expect(ddosFlows(s)).toEqual([{ customer: c.id, mbps: c.mbps * DDOS_FACTOR }]);
    endEvent(s, ev);
    expect(ddosFlows(s)).toEqual([]);
  });

  test("the day phase expires an event on its end day", () => {
    const e = createEngine(SEED, "easy");
    const s = e.state;
    startFibreCut(s, 0, 2);
    s.day = 1;
    eventsPhase.run(e);
    expect(s.world.links[0]!.up).toBe(false);
    s.day = 2;
    eventsPhase.run(e);
    expect(s.world.links[0]!.up).toBe(true);
    expect(s.events.some((x) => x.link === 0 && x.kind === "fibreCut" && x.start === 0)).toBe(false);
  });
});

describe("hijack of a player customer prefix", () => {
  const { e, bad, victim, router } = hijackFixture();
  const s = e.state;
  const w = s.world;

  test("shows up as a foreign-origin FIB route for a player that accepts it, and unlocks RPKI", () => {
    expect(foreignOrigins(e, netOf(e))).toEqual([]);
    expect(s.unlocked.rpki).toBe(false);
    const original = conf(w, bad);
    const ev = startHijack(s, bad, victim, 3);
    const p = formatPrefix(hijackPrefix(s, victim));
    expect(conf(w, bad)).toContain(`route ${p} blackhole;`);
    expect(s.unlocked.rpki).toBe(true);
    expect(foreignOrigins(e, netOf(e))).toContain(`${w.routers[router]!.hostname} ${p} from AS${w.routers[bad]!.asn}`);
    endEvent(s, ev);
    expect(conf(w, bad)).toBe(original);
    expect(foreignOrigins(e, netOf(e))).toEqual([]);
  });

  test("does not show up for a player that filters with roa_check", () => {
    const text = conf(w, router).replace("filter import_from_provider_4 {\n", "filter import_from_provider_4 {\n  if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;\n");
    expect(text).not.toBe(conf(w, router));
    applyAction(e, { type: "applyConfig", router, text: `roa4 table r4;\n${text}` });
    startHijack(s, bad, victim, 3);
    expect(foreignOrigins(e, netOf(e))).toEqual([]);
  });
});

describe("chances", () => {
  test("Hard multiplies every chance by 1.5", () => {
    for (const k of EVENT_KINDS) expect(dailyChance(k, "hard")).toBeCloseTo(dailyChance(k, "easy") * 1.5, 12);
    expect(dailyChance("fibreCut", "normal")).toBeCloseTo(0.35 / 30, 12);
  });

  function started(seed: string, difficulty: "easy" | "hard", days: number): number {
    const e = createEngine(seed, difficulty);
    for (let d = 0; d < days; d++) {
      eventsPhase.run(e);
      e.state.day++;
    }
    return e.state.nextId;
  }

  test("Hard starts more events than Easy over a long run", () => {
    const easy = started(SEED, "easy", 3000);
    const hard = started(SEED, "hard", 3000);
    // Expected starts ≈ 63 (Easy) and 95 (Hard): no customers, so no DDoS.
    expect(easy).toBeGreaterThan(40);
    expect(hard).toBeGreaterThan(easy * 1.2);
  });

  test("deterministic per seed", () => {
    const run = (seed: string) => {
      const e = createEngine(seed, "hard");
      for (let d = 0; d < 200; d++) {
        eventsPhase.run(e);
        e.state.day++;
      }
      return serialize(e.state);
    };
    expect(run(SEED)).toBe(run(SEED));
    expect(run(SEED)).not.toBe(run("events-2"));
  });

  test("every kind finds a target in a game with a customer; no target is picked twice", () => {
    const { e } = hijackFixture();
    const s = e.state;
    for (const k of EVENT_KINDS) expect(startRandomEvent(s, k)?.kind).toBe(k);
    expect(startRandomEvent(s, "ddos")).toBeNull();
    const routers = s.events.flatMap((x) => x.edits.map((d) => d.router));
    expect(new Set(routers).size).toBe(routers.length);
  });

  test("step runs the events phase", () => {
    const e = createEngine(SEED, "hard");
    while (e.state.events.length === 0) step(e);
    expect(e.state.log.some((l) => l.kind === "alert")).toBe(true);
  });
});
