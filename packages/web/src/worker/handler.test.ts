import { describe, expect, test } from "bun:test";
import { compareRoutes, createEngine, replay, routesOf, SIM_VERSION, stateHash, type Action, type ActionLogEntry, type Route, type TraceHop } from "@bgp-tycoon/sim";
import type { FromWorker, View } from "../protocol.ts";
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
  test("new posts world then view at tick 0", () => {
    const { out } = setup();
    expect(out.map((m) => m.type)).toEqual(["world", "view"]);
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

  test("save then load continues identically", async () => {
    const { h, out } = setup();
    const { city, provider } = tier1Target();
    h.onMessage({ type: "action", reqId: 1, action: { type: "buildPop", city } });
    h.onMessage({ type: "action", reqId: 2, action: { type: "buyTransit", provider, city, mbps: 1000 } });
    run(h, 40);
    h.onMessage({ type: "query", reqId: 9, query: { kind: "save" } });
    const saved = out.find((m) => m.type === "queryResult" && m.reqId === 9);
    if (saved?.type !== "queryResult") throw new Error("no save");
    const { state, log } = saved.result as { state: never; log: ActionLogEntry[] };
    expect(log.length).toBe(2);

    const out2: FromWorker[] = [];
    const h2 = createHandler((m) => out2.push(m));
    h2.onMessage({ type: "load", state: structuredClone(state), log: structuredClone(log) });
    expect(out2.map((m) => m.type)).toEqual(["world", "view"]);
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
});
