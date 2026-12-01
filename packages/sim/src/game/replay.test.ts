import { describe, expect, test } from "bun:test";
import { RUN_TICKS, SIM_VERSION } from "../balance.ts";
import { stateHash } from "../canon.ts";
import { ActionError, applyAction, type Action } from "./actions.ts";
import { netWorth } from "./economy.ts";
import { createEngine, engineFromState, step, type Engine } from "./engine.ts";
import { replay, score, type ActionLogEntry } from "./replay.ts";

const SEED = "replay-seed";

/** Build a PoP where a tier1 lives, buy 1000 Mbps from it, join the IX there if any, set price 300. */
export function scriptedLog(seed: string): ActionLogEntry[] {
  const s = createEngine(seed).state;
  const me = s.world.ases.find((a) => a.asn === s.world.playerAsn);
  if (!me) throw new Error("no player");
  const t1 = s.world.ases.find((a) => a.kind === "tier1" && a.cities.some((c) => !me.cities.includes(c)));
  if (!t1) throw new Error("no tier1");
  const city = t1.cities.find((c) => !me.cities.includes(c)) as number;
  const log: ActionLogEntry[] = [
    { tick: 0, action: { type: "buildPop", city } },
    { tick: 0, action: { type: "buyTransit", provider: t1.asn, city, mbps: 1000 } },
  ];
  const ix = s.world.ixes.find((x) => x.city === city);
  if (ix) log.push({ tick: 0, action: { type: "joinIx", ix: ix.id } });
  log.push({ tick: 1, action: { type: "setPrice", pricePerMbps: 300 } });
  return log;
}

/**
 * Plays a busy game through the engine and records the actions that were accepted: two transits, every IX,
 * peering requests, session policy, customer filters, ROV, a ROA, blackholing, a cancel and an upgrade.
 */
function richLog(seed: string): ActionLogEntry[] {
  const e = createEngine(seed);
  const s = e.state;
  const P = s.world.playerAsn;
  const me = s.world.ases.find((a) => a.asn === P);
  if (!me) throw new Error("no player");
  const log: ActionLogEntry[] = [];
  const attempt = (action: Action): void => {
    try {
      applyAction(e, action);
    } catch (err) {
      if (err instanceof ActionError) return;
      throw err;
    }
    log.push({ tick: s.tick, action });
  };
  const transit = (): number[] =>
    s.world.links.filter((l) => l.b === P && l.rel === "p2c" && s.links[l.id]?.status !== "removed").map((l) => l.id);
  while (!s.ended) {
    const t = s.tick;
    if (t === 0) {
      for (const t1 of s.world.ases.filter((a) => a.kind === "tier1").slice(0, 2)) {
        const city = t1.cities.find((c) => !me.cities.includes(c)) ?? t1.cities[0] ?? -1;
        attempt({ type: "buildPop", city });
        attempt({ type: "buyTransit", provider: t1.asn, city, mbps: 1000 });
      }
      for (const ix of s.world.ixes) attempt({ type: "joinIx", ix: ix.id });
    }
    if (t === 1) attempt({ type: "setPrice", pricePerMbps: 300 });
    if (t === 5) {
      for (const ix of s.ixMemberships) {
        const city = s.world.ixes[ix]?.city ?? -1;
        for (const a of s.world.ases.filter((x) => x.asn !== P && x.cities.includes(city)).slice(0, 6))
          attempt({ type: "requestPeering", asn: a.asn, ix });
      }
    }
    if (t === 60) {
      const id = transit()[0];
      if (id !== undefined) attempt({ type: "setSessionPolicy", link: id, localPref: 120, prepend: 1, med: 20 });
    }
    if (t % 90 === 45) for (const c of s.customers) attempt({ type: "setCustomerFilter", link: c.link, enabled: true });
    if (t === 731) {
      attempt({ type: "setRov", enabled: true });
      attempt({ type: "createRoa" });
    }
    const first = s.customers[0];
    if (t === 1100 && first) attempt({ type: "setBlackhole", customer: first.asn, enabled: true });
    if (t === 1110 && first) attempt({ type: "setBlackhole", customer: first.asn, enabled: false });
    if (t === 1500) {
      const id = transit()[1];
      if (id !== undefined) attempt({ type: "cancelLink", link: id });
    }
    if (t === 2000) {
      const id = transit()[0];
      if (id !== undefined) attempt({ type: "upgradeLink", link: id, mbps: 2000 });
    }
    step(e, []);
  }
  return log;
}

function runEngine(e: Engine, log: readonly ActionLogEntry[], untilTick = RUN_TICKS): void {
  while (!e.state.ended && e.state.tick < untilTick) {
    step(e, log.filter((l) => l.tick === e.state.tick).map((l) => l.action));
  }
}

describe("replay", () => {
  test("a scripted replay is fast", () => {
    // The server replays a submitted run under a 10 s timeout on a small CPU share. About 0.3 s on a laptop.
    const log = scriptedLog(SEED);
    const t0 = Bun.nanoseconds();
    replay(SEED, log, SIM_VERSION);
    const ms = Math.trunc((Bun.nanoseconds() - t0) / 1e6);
    console.log(`scripted replay: ${ms} ms`);
    expect(ms).toBeLessThan(2000);
  });

  test("final state hashes are pinned", () => {
    // Re-recorded for SIM_VERSION 3 (log text only; scores unchanged). Guards perf refactors: any change here means the
    // simulation changed (bump SIM_VERSION).
    const scripted = replay(SEED, scriptedLog(SEED), SIM_VERSION);
    expect([scripted.hash, scripted.score, scripted.state.tick]).toEqual(["514bf90d", 4609203250, RUN_TICKS]);
    const idle = replay(SEED, [], SIM_VERSION);
    expect([idle.hash, idle.state.tick]).toEqual(["d9336df1", 3120]);
    const pins: [string, number, string, number][] = [
      [SEED, 344, "50b02a20", 6108206000],
      ["rich-1", 367, "e0fa4111", 8175910400],
      ["rich-2", 283, "0a0dfb42", 9992682300],
    ];
    for (const [seed, actions, hash, points] of pins) {
      const log = richLog(seed);
      const r = replay(seed, log, SIM_VERSION);
      expect([seed, log.length, r.hash, r.score]).toEqual([seed, actions, hash, points]);
    }
  }, 60_000);

  test("empty log runs to the end", () => {
    // Idle play: rent alone (121 months × $5k) exceeds START_CASH, so an empty log ends bankrupt late in the run.
    const r = replay(SEED, [], SIM_VERSION);
    expect(r.state.ended).toBe(true);
    expect(r.state.endReason).toBe("bankrupt");
    expect(r.state.tick).toBeGreaterThan(3000);
    // With enough cash the same idle run ends on time at RUN_TICKS.
    const e = createEngine(SEED);
    e.state.cash = 1_000_000_000;
    runEngine(e, []);
    expect(e.state.endReason).toBe("time");
    expect(e.state.tick).toBe(RUN_TICKS);
    expect(r.score).toBe(netWorth(r.state));
    expect(score(r.state)).toBe(r.score);
    expect(r.hash).toMatch(/^[0-9a-f]{8}$/);
  });

  test("scripted run is deterministic and matches the engine-driven run", () => {
    const log = scriptedLog(SEED);
    expect(log.length).toBeGreaterThanOrEqual(3);
    const a = replay(SEED, log, SIM_VERSION);
    const b = replay(SEED, log, SIM_VERSION);
    expect(b.hash).toBe(a.hash);
    const e = createEngine(SEED);
    runEngine(e, log);
    expect(stateHash(e.state)).toBe(a.hash);
    // the script did something: transit was bought and the price changed
    expect(a.state.playerPrice).toBe(300);
    expect(a.hash).not.toBe(replay(SEED, [], SIM_VERSION).hash);
  }, 30_000);

  test("invalid input throws ActionError", () => {
    const s = createEngine(SEED).state;
    const t1 = s.world.ases.find((a) => a.kind === "tier1");
    if (!t1) throw new Error("no tier1");
    const notMine = t1.cities.find((c) => !s.world.ases.find((a) => a.asn === s.world.playerAsn)?.cities.includes(c));
    expect(notMine).toBeDefined();
    expect(() =>
      replay(SEED, [{ tick: 0, action: { type: "buyTransit", provider: t1.asn, city: notMine as number, mbps: 1000 } }], SIM_VERSION),
    ).toThrow(ActionError);
    const unsorted: ActionLogEntry[] = [
      { tick: 5, action: { type: "setPrice", pricePerMbps: 300 } },
      { tick: 2, action: { type: "setPrice", pricePerMbps: 350 } },
    ];
    expect(() => replay(SEED, unsorted, SIM_VERSION)).toThrow(ActionError);
    expect(() => replay(SEED, [{ tick: RUN_TICKS, action: { type: "setPrice", pricePerMbps: 300 } }], SIM_VERSION)).toThrow(
      ActionError,
    );
    expect(() => replay(SEED, [], "0")).toThrow(ActionError);
    const untrusted: unknown[] = [null, 7, { tick: "0", action: { type: "createRoa" } }, { tick: 0, action: { type: "bogus" } }, { tick: 0 }];
    for (const entry of untrusted) expect(() => replay(SEED, [entry as ActionLogEntry], SIM_VERSION)).toThrow(ActionError);
  });

  test("cloned state continued via engineFromState matches the uninterrupted run", () => {
    const log = scriptedLog(SEED);
    const full = replay(SEED, log, SIM_VERSION);
    const e = createEngine(SEED);
    runEngine(e, log, 1000);
    expect(e.state.tick).toBe(1000);
    const resumed = engineFromState(structuredClone(e.state));
    runEngine(resumed, log);
    expect(stateHash(resumed.state)).toBe(full.hash);
  }, 30_000);

  test("overspending goes bankrupt", () => {
    const e = createEngine(SEED);
    const s = e.state;
    const me = s.world.ases.find((a) => a.asn === s.world.playerAsn);
    if (!me) throw new Error("no player");
    const t1 = s.world.ases.find((a) => a.kind === "tier1" && a.cities.some((c) => !me.cities.includes(c)));
    if (!t1) throw new Error("no tier1");
    const first = t1.cities.find((c) => !me.cities.includes(c)) as number;
    const actions = [
      { type: "buildPop" as const, city: first },
      { type: "buyTransit" as const, provider: t1.asn, city: first, mbps: 100_000 },
    ];
    step(e, actions);
    for (const c of s.world.cities) {
      if (me.cities.includes(c.id) || s.cash < 5_000_000) continue;
      step(e, [{ type: "buildPop", city: c.id }]);
    }
    while (!s.ended) step(e, []);
    expect(s.endReason).toBe("bankrupt");
    expect(s.tick).toBeLessThan(RUN_TICKS);
    expect(() => step(e, [])).toThrow(ActionError);
  });
});
