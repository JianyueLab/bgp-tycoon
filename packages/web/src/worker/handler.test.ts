import { describe, expect, test } from "bun:test";
import {
  applyAction,
  bgpInputFor,
  compareRoutes,
  computeRoutes,
  createEngine,
  engineFromState,
  LOG_LIMIT,
  replay,
  routesOf,
  sessionKey,
  SIM_VERSION,
  stateHash,
  step,
  type Action,
  type ActionLogEntry,
  type GameState,
  type LogEntry,
  type Route,
  type TraceHop,
} from "@bgp-tycoon/sim";
import type { FromWorker, View } from "../protocol.ts";
import { SNAPSHOT_EVERY } from "../protocol.ts";
import { createHandler, type Handler } from "./handler.ts";

const SEED = "worker-seed";

function setup(seed = SEED): { h: Handler; out: FromWorker[] } {
  const out: FromWorker[] = [];
  const h = createHandler((m) => out.push(m));
  h.onMessage({ type: "new", seed });
  return { h, out };
}

/** A tier-1 city without a player PoP, and its tier-1. */
function tier1Target(seed = SEED): { city: number; provider: number } {
  const s = createEngine(seed).state;
  const me = s.world.ases.find((a) => a.asn === s.world.playerAsn)!;
  const t1 = s.world.ases.find((a) => a.kind === "tier1" && a.cities.some((c) => !me.cities.includes(c)))!;
  return { city: t1.cities.find((c) => !me.cities.includes(c))!, provider: t1.asn };
}

/** Tick `n` times at speed 3, resuming after auto-pauses. Stops early when the run ends. */
function run(h: Handler, n: number): void {
  for (let i = 0; i < n && !h.engine!.state.ended; i++) {
    if (h.speed === 0) h.onMessage({ type: "speed", speed: 3 });
    h.tick();
  }
}

const lastView = (out: FromWorker[]): View => (out.filter((m) => m.type === "view").at(-1) as { view: View }).view;

describe("worker handler", () => {
  test("new posts world, view at tick 0, then a snapshot", () => {
    const { out } = setup();
    expect(out.map((m) => m.type)).toEqual(["world", "view", "snapshot"]);
    const view = lastView(out);
    expect(view.tick).toBe(0);
    expect(view.speed).toBe(0);
    expect(view.worldLinkCount).toBe((out[0] as { world: { links: unknown[] } }).world.links.length);
    expect(view.links.every((l, i) => l.id === i)).toBe(true);
    expect(view.log.length).toBeLessThanOrEqual(50);
  });

  test("valid actions are logged at the current tick; invalid ones change nothing", () => {
    const { h, out } = setup();
    const { city } = tier1Target();
    h.onMessage({ type: "action", reqId: 1, action: { type: "buildPop", city } });
    expect(out).toContainEqual({ type: "actionResult", reqId: 1, ok: true });
    expect(h.log).toEqual([{ tick: 0, action: { type: "buildPop", city } }]);
    expect(lastView(out).pops).toContain(city);

    const before = stateHash(h.engine!.state);
    h.onMessage({ type: "action", reqId: 2, action: { type: "buildPop", city } });
    const res = out.find((m) => m.type === "actionResult" && m.reqId === 2);
    expect(res).toEqual({ type: "actionResult", reqId: 2, ok: false, error: expect.stringContaining("already have a PoP") });
    expect(stateHash(h.engine!.state)).toBe(before);
    expect(h.log.length).toBe(1);
  });

  test("tick does nothing while paused and advances one tick at speed 1", () => {
    const { h, out } = setup();
    out.length = 0;
    h.tick();
    expect(out).toEqual([]);
    expect(h.engine!.state.tick).toBe(0);
    h.onMessage({ type: "speed", speed: 1 });
    expect(lastView(out).speed).toBe(1);
    out.length = 0;
    h.tick();
    expect(h.engine!.state.tick).toBe(1);
    expect(out.map((m) => m.type)).toEqual(["view"]);
    expect(lastView(out).tick).toBe(1);
  });

  test("buyTransit re-sends the world because links grew", () => {
    const { h, out } = setup();
    const { city, provider } = tier1Target();
    h.onMessage({ type: "action", reqId: 1, action: { type: "buildPop", city } });
    const worlds = () => out.filter((m) => m.type === "world").length;
    expect(worlds()).toBe(1);
    h.onMessage({ type: "action", reqId: 2, action: { type: "buyTransit", provider, city, mbps: 1000 } });
    expect(worlds()).toBe(2);
    const world = (out.filter((m) => m.type === "world").at(-1) as { world: { links: { b: number }[] } }).world;
    expect(lastView(out).worldLinkCount).toBe(world.links.length);
    expect(world.links.at(-1)?.b).toBe(h.engine!.state.world.playerAsn);
  });

  test("a log entry with an explanation pauses the game", () => {
    const { h, out } = setup();
    h.onMessage({ type: "speed", speed: 1 });
    let pause: FromWorker | undefined;
    for (let i = 0; i < 800 && pause === undefined; i++) {
      h.tick();
      pause = out.find((m) => m.type === "pause");
    }
    expect(pause).toBeDefined();
    if (pause?.type !== "pause") throw new Error("no pause");
    expect(pause.reason.explain).toBeString();
    expect(h.speed).toBe(0);
    expect(lastView(out).speed).toBe(0);
    const t = h.engine!.state.tick;
    h.tick();
    expect(h.engine!.state.tick).toBe(t);
  });

  test("snapshots follow actions and every SNAPSHOT_EVERY ticks, and load continues identically", async () => {
    const { h, out } = setup();
    const { city, provider } = tier1Target();
    const snaps = () => out.filter((m): m is Extract<FromWorker, { type: "snapshot" }> => m.type === "snapshot");
    h.onMessage({ type: "action", reqId: 1, action: { type: "buildPop", city } });
    h.onMessage({ type: "action", reqId: 2, action: { type: "buyTransit", provider, city, mbps: 1000 } });
    expect(snaps().map((s) => s.log.length)).toEqual([0, 1, 2]);
    run(h, SNAPSHOT_EVERY - 1);
    expect(snaps()).toHaveLength(3);
    run(h, 1);
    expect(snaps()).toHaveLength(4);
    const { state, log } = snaps().at(-1)!;
    expect(state.tick).toBe(SNAPSHOT_EVERY);
    expect(stateHash(state)).toBe(stateHash(h.engine!.state));
    expect(log.length).toBe(2);
    // A copy: the engine moving on leaves it alone.
    run(h, 1);
    expect(state.tick).toBe(SNAPSHOT_EVERY);

    const out2: FromWorker[] = [];
    const h2 = createHandler((m) => out2.push(m));
    h2.onMessage({ type: "load", state: structuredClone(state), log: structuredClone(log) });
    expect(out2.map((m) => m.type)).toEqual(["world", "view", "snapshot"]);
    run(h2, 1);
    run(h, 100);
    run(h2, 100);
    expect(h2.engine!.state.tick).toBe(h.engine!.state.tick);
    expect(stateHash(h2.engine!.state)).toBe(stateHash(h.engine!.state));
    expect(h2.log).toEqual(h.log);
  });

  test("the action log replays to the same hash", () => {
    const { h } = setup();
    const { city, provider } = tier1Target();
    const script: [number, Action][] = [
      [5, { type: "buildPop", city }],
      [50, { type: "buyTransit", provider, city, mbps: 2000 }],
      [200, { type: "setPrice", pricePerMbps: 300 }],
    ];
    let req = 0;
    for (const [tick, action] of script) {
      run(h, tick - h.engine!.state.tick);
      expect(h.engine!.state.tick).toBe(tick);
      h.onMessage({ type: "action", reqId: ++req, action });
    }
    run(h, 400 - h.engine!.state.tick);
    expect(h.log.map((l) => l.tick)).toEqual([5, 50, 200]);
    run(h, 10_000);
    expect(h.engine!.state.ended).toBe(true);
    expect(h.speed).toBe(0);
    const r = replay(SEED, h.log, SIM_VERSION);
    expect(r.hash).toBe(stateHash(h.engine!.state));
  }, 60_000);

  test("lookingGlass returns candidates most preferred first; traceroute returns hops", () => {
    const { h, out } = setup();
    const { city, provider } = tier1Target();
    h.onMessage({ type: "action", reqId: 1, action: { type: "buildPop", city } });
    h.onMessage({ type: "action", reqId: 2, action: { type: "buyTransit", provider, city, mbps: 1000 } });
    const s = h.engine!.state;
    const P = s.world.playerAsn;
    const prefix = s.world.prefixes.find((p) => p.owner !== P && p.owner !== provider)!.id;

    h.onMessage({ type: "query", reqId: 3, query: { kind: "lookingGlass", asn: P, prefix } });
    const lg = out.find((m) => m.type === "queryResult" && m.reqId === 3);
    if (lg?.type !== "queryResult") throw new Error("no lg");
    const routes = lg.result as Route[];
    expect(routes.length).toBeGreaterThan(0);
    for (let i = 1; i < routes.length; i++) expect(compareRoutes(routes[i - 1]!, routes[i]!)).toBeLessThan(0);
    const r = routesOf(h.engine!);
    expect(routes).toEqual(r.candidates[r.asns.indexOf(P)]![prefix]!);

    h.onMessage({ type: "query", reqId: 4, query: { kind: "traceroute", fromAsn: P, prefix } });
    const tr = out.find((m) => m.type === "queryResult" && m.reqId === 4);
    if (tr?.type !== "queryResult") throw new Error("no traceroute");
    const { outcome, hops } = tr.result as { outcome: string; hops: TraceHop[] };
    expect(outcome).toBe("delivered");
    expect(hops.length).toBeGreaterThan(0);
    expect(hops[0]!.asn).toBe(provider);
  });

  test("the view carries the player's session policies, ROV, transit price factor and link billing", () => {
    const { h, out } = setup();
    const { city, provider } = tier1Target();
    h.onMessage({ type: "action", reqId: 1, action: { type: "buildPop", city } });
    h.onMessage({ type: "action", reqId: 2, action: { type: "buyTransit", provider, city, mbps: 1000 } });
    const link = h.engine!.state.world.links.length - 1;
    expect(lastView(out).sessions).toEqual({});
    h.onMessage({ type: "action", reqId: 3, action: { type: "setSessionPolicy", link, localPref: 150, med: 7 } });
    const view = lastView(out);
    expect(view.sessions).toEqual({ [link]: { localPref: 150, med: 7 } });
    expect(view.rov).toBe(false);
    expect(view.transitPriceFactor).toBe(1000);
    const lv = view.links[link]!;
    expect(lv.capacity).toBe(1000);
    expect(lv.commit).toBe(1000);
    expect(lv.price).toBe(h.engine!.state.links[link]!.pricePerMbps);
    expect(lv.price).toBeGreaterThan(0);

    // The view is a copy: editing it does not touch the engine.
    view.sessions[link]!.localPref = 999;
    expect(h.engine!.state.policies.sessions[`${h.engine!.state.world.playerAsn}:${link}`]!.localPref).toBe(150);

    h.onMessage({ type: "action", reqId: 4, action: { type: "upgradeLink", link, mbps: 2000 } });
    expect(lastView(out).links[link]!.capacity).toBe(2000);
  });

  test("a lookingGlass query between ticks uses the engine's own route cache and leaves the state unchanged", () => {
    const { h, out } = setup();
    const { city, provider } = tier1Target();
    h.onMessage({ type: "action", reqId: 1, action: { type: "buildPop", city } });
    h.onMessage({ type: "action", reqId: 2, action: { type: "buyTransit", provider, city, mbps: 1000 } });
    const e = h.engine!;
    expect(e.routesVersion).toBe(e.state.routingVersion);
    const before = stateHash(e.state);
    const P = e.state.world.playerAsn;
    for (const prefix of e.state.world.prefixes.map((p) => p.id))
      h.onMessage({ type: "query", reqId: 100 + prefix, query: { kind: "lookingGlass", asn: P, prefix } });
    expect(stateHash(e.state)).toBe(before);
    expect(out.filter((m) => m.type === "queryResult").length).toBe(e.state.world.prefixes.length);
  });

  test("unsettled routing after an action: view and queries do not log, and the run matches a replay", () => {
    const s0 = withDisputeWheel(createEngine(SEED).state);
    const out: FromWorker[] = [];
    const h = createHandler((m) => out.push(m));
    h.onMessage({ type: "load", state: structuredClone(s0), log: [] });
    run(h, 30);
    const e = h.engine!;
    expect(e.state.tick).toBe(30); // a billing tick: step logs the bill before it computes routes
    const P = e.state.world.playerAsn;
    const link = e.state.world.links.findLast((l) => l.b === P && l.rel === "p2c")!.id;
    const action: Action = { type: "setSessionPolicy", link, med: 5 };

    const unsettled = () => e.state.log.filter((l) => l.text === "Routing did not settle").length;
    const logged = unsettled();
    h.onMessage({ type: "action", reqId: 1, action });
    expect(computeRoutes(bgpInputFor(e.state)).converged).toBe(false);
    expect(lastView(out).tick).toBe(30);
    h.onMessage({ type: "query", reqId: 2, query: { kind: "lookingGlass", asn: P, prefix: 0 } });
    h.onMessage({ type: "query", reqId: 3, query: { kind: "traceroute", fromAsn: P, prefix: 0 } });
    expect(unsettled()).toBe(logged);

    // Replay of the same run: the action applied inside step 30.
    const replayed = engineFromState(structuredClone(s0));
    for (let t = 0; t < 30; t++) step(replayed, []);
    // Between ticks the state is exactly "action applied", whatever the view and queries computed.
    const actionOnly = engineFromState(structuredClone(replayed.state));
    applyAction(actionOnly, action);
    expect(stateHash(e.state)).toBe(stateHash(actionOnly.state));

    step(replayed, [action]);
    for (let t = 31; t < 60; t++) step(replayed, []);
    run(h, 30);
    expect(h.log).toEqual([{ tick: 30, action }]);
    expect(e.state.tick).toBe(60);
    expect(stateHash(e.state)).toBe(stateHash(replayed.state));
  });

  test("explained log entries pause once; older ones from a loaded save never re-post", () => {
    const s = createEngine(SEED).state;
    // A full log of explained entries stamped with the current tick: the worst case for telling old from new.
    s.log = Array.from({ length: LOG_LIMIT }, (_, i) => ({ tick: 0, kind: "info" as const, text: `old ${i}`, explain: "old" }));
    const out: FromWorker[] = [];
    const h = createHandler((m) => out.push(m));
    h.onMessage({ type: "load", state: s, log: [] });
    const pauses: LogEntry[] = [];
    for (let i = 0; i < 800 && pauses.length < 3; i++) {
      if (h.speed === 0) h.onMessage({ type: "speed", speed: 1 });
      const at = h.engine!.state.tick;
      out.length = 0;
      h.tick();
      const posted = out.flatMap((m) => (m.type === "pause" ? [m.reason] : []));
      const fresh = h.engine!.state.log.filter((l) => l.tick === at && l.explain !== undefined && !l.text.startsWith("old "));
      expect(posted).toEqual(fresh);
      pauses.push(...posted);
    }
    expect(pauses.length).toBeGreaterThan(0);
  });

  test("an unexpected failure pauses and posts an error instead of throwing", () => {
    const { h, out } = setup();
    h.onMessage({ type: "speed", speed: 3 });
    // Break the engine the way a bug would: the next tick throws a TypeError, not an ActionError.
    Object.assign(h.engine!.state, { world: null });
    expect(() => h.tick()).not.toThrow();
    expect(h.speed).toBe(0);
    expect(out.at(-1)).toEqual({ type: "error", message: expect.any(String) });

    // Messages are guarded too: a corrupt save fails inside `load`.
    const n = out.length;
    expect(() => h.onMessage({ type: "load", state: {} as never, log: [] })).not.toThrow();
    expect(out.slice(n).map((m) => m.type)).toEqual(["error"]);
  });
});

/**
 * BAD GADGET on the player prefix (as in the sim engine tests): three tier-1s in a peer ring each sell the player
 * transit, and each prefers the route from the next tier-1. Routing never settles.
 */
function withDisputeWheel(s: GameState): GameState {
  const P = s.world.playerAsn;
  const ring = s.world.ases.filter((a) => a.kind === "tier1").slice(0, 3);
  for (const t of ring) {
    const id = s.world.links.length;
    s.world.links.push({ id, a: t.asn, b: P, rel: "p2c", city: t.home, ix: null, capacityMbps: 1000 });
    s.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 0, commitMbps: 0, loadSum: 0, downDays: 0 });
  }
  ring.forEach((x, i) => {
    const y = ring[(i + 1) % ring.length]!;
    const peer = s.world.links.find((l) => l.rel === "p2p" && ((l.a === x.asn && l.b === y.asn) || (l.a === y.asn && l.b === x.asn)))!;
    s.policies.sessions[sessionKey(x.asn, peer.id)] = { localPref: 300 };
  });
  s.routingVersion++;
  const probe = engineFromState(structuredClone(s));
  if (routesOf(probe).converged) throw new Error("withDisputeWheel: routing settled");
  return s;
}
