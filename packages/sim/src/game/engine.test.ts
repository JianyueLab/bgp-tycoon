import { describe, expect, test } from "bun:test";
import { BILLING_PERIOD, UNLOCK_BLACKHOLE_TICK, UNLOCK_ROV_TICK } from "../balance.ts";
import { sessionKey } from "../bgp/policy.ts";
import { stateHash } from "../canon.ts";
import { applyAction } from "./actions.ts";
import { createEngine, engineFromState, invalidate, routesOf, step, type Engine } from "./engine.ts";

/**
 * BAD GADGET on the player prefix: three tier1s (a peer ring) each provide transit to the player,
 * and each prefers the route from the next tier1 in the ring. Routing never settles.
 */
function withDisputeWheel(e: Engine): void {
  const s = e.state;
  const P = s.world.playerAsn;
  const t1 = s.world.ases.filter((a) => a.kind === "tier1").slice(0, 3);
  if (t1.length < 3) throw new Error("need 3 tier1s");
  for (const t of t1) {
    const id = s.world.links.length;
    s.world.links.push({ id, a: t.asn, b: P, rel: "p2c", city: t.home, ix: null, capacityMbps: 1000 });
    s.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 0, commitMbps: 0, loadSum: 0, downDays: 0 });
  }
  const ring = t1.map((a) => a.asn);
  ring.forEach((x, i) => {
    const y = ring[(i + 1) % ring.length];
    const peer = s.world.links.find((l) => l.rel === "p2p" && ((l.a === x && l.b === y) || (l.a === y && l.b === x)));
    if (!peer) throw new Error("tier1s not peered");
    s.policies.sessions[sessionKey(x, peer.id)] = { localPref: 300 };
  });
  s.routingVersion++;
}

describe("routesOf", () => {
  test("logs an unsettled routing version once, regardless of cache rebuilds", () => {
    const a = createEngine("wheel");
    withDisputeWheel(a);
    expect(routesOf(a).converged).toBe(false);
    for (let i = 0; i < 20; i++) step(a, []);

    const b = createEngine("wheel");
    withDisputeWheel(b);
    for (let i = 0; i < 10; i++) step(b, []);
    const c = engineFromState(structuredClone(b.state));
    const before = c.state.log.filter((l) => l.text === "Routing did not settle").length;
    expect(before).toBeGreaterThan(0);
    invalidate(c);
    routesOf(c);
    routesOf(c);
    expect(c.state.log.filter((l) => l.text === "Routing did not settle").length).toBe(before);
    for (let i = 0; i < 10; i++) step(c, []);
    expect(stateHash(c.state)).toBe(stateHash(a.state));
  });

  test("a whole run with routing that never settles keeps its pinned hash", () => {
    // Re-recorded for SIM_VERSION 3 (log text only). Customers sign up, so billing ticks log "Routing did not settle" while resizing, judging
    // and signing customers: the log position of that entry is part of the hash.
    const e = createEngine("wheel");
    const s = e.state;
    withDisputeWheel(e);
    const me = s.world.ases.find((a) => a.asn === s.world.playerAsn);
    if (!me) throw new Error("no player");
    const homes = [...new Set(s.world.ases.filter((a) => a.kind === "eyeball" || a.kind === "content").map((a) => a.home))];
    for (const city of homes.filter((c) => !me.cities.includes(c)).slice(0, 4)) applyAction(e, { type: "buildPop", city });
    applyAction(e, { type: "setPrice", pricePerMbps: 100 });
    let unsettledOnBillingWithCustomers = 0;
    while (!s.ended) {
      const t = s.tick;
      const hadCustomers = s.customers.length > 0;
      step(e, []);
      if (t % BILLING_PERIOD === 0 && hadCustomers && s.log.some((l) => l.tick === t && l.text === "Routing did not settle"))
        unsettledOnBillingWithCustomers++;
    }
    expect(unsettledOnBillingWithCustomers).toBeGreaterThan(0);
    expect([stateHash(s), s.tick]).toEqual(["8201d816", 3650]);
  }, 60_000);
});

describe("step", () => {
  test("advances the tick and accumulates load on up links", () => {
    const e = createEngine("step-seed");
    step(e, []);
    expect(e.state.tick).toBe(1);
    expect(e.state.links.some((l) => l.loadSum > 0)).toBe(true);
  });

  test("bills and grows demand on billing ticks", () => {
    const e = createEngine("step-seed");
    while (e.state.tick <= BILLING_PERIOD) step(e, []);
    expect(e.state.lastReport?.tick).toBe(BILLING_PERIOD);
    expect(e.state.demandMul).toBe(1025);
  });

  test("restores down links whose downUntil passed", () => {
    const e = createEngine("step-seed");
    const ls = e.state.links[0];
    if (!ls) throw new Error("no link");
    ls.status = "down";
    ls.downUntil = 0;
    const v = e.state.routingVersion;
    step(e, []);
    expect(ls.status as string).toBe("up");
    expect(ls.downUntil).toBe(-1);
    expect(e.state.routingVersion).toBeGreaterThan(v);
  });

  test("tick-based unlocks log once with an explanation", () => {
    const e = createEngine("step-seed");
    e.state.events = [];
    e.state.tick = UNLOCK_ROV_TICK - 1;
    step(e, []);
    expect(e.state.unlocked.rov).toBe(false);
    step(e, []);
    expect(e.state.unlocked.rov && e.state.unlocked.roa).toBe(true);
    expect(e.state.unlocked.blackhole).toBe(false);
    step(e, []);
    expect(e.state.log.filter((l) => l.text === "ROV and ROAs unlocked." && l.explain).length).toBe(1);
    e.state.tick = UNLOCK_BLACKHOLE_TICK;
    step(e, []);
    step(e, []);
    expect(e.state.unlocked.blackhole).toBe(true);
    expect(e.state.log.filter((l) => l.text === "Blackhole communities unlocked." && l.explain).length).toBe(1);
  });
});
