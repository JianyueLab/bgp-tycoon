import { describe, expect, test } from "bun:test";
import { createGame, deserialize, serialize } from "@bgp-tycoon/engine";
import type { FromWorker, View } from "../protocol.ts";
import { SNAPSHOT_EVERY } from "../protocol.ts";
import { billsOf, createHandler, monthTotals, type Handler } from "./handler.ts";

const SEED = "v2-worker";

function setup(difficulty: "easy" | "normal" | "hard" = "easy"): { h: Handler; out: FromWorker[] } {
  const out: FromWorker[] = [];
  const h = createHandler((m) => out.push(m));
  h.onMessage({ type: "new", seed: SEED, difficulty });
  return { h, out };
}

const ofType = <T extends FromWorker["type"]>(out: FromWorker[], t: T) => out.filter((m): m is Extract<FromWorker, { type: T }> => m.type === t);
const lastView = (out: FromWorker[]): View => ofType(out, "view").at(-1)!.view;

function homeRouter(h: Handler) {
  const w = h.engine!.state.world;
  return w.routers.find((r) => r.asn === w.playerAsn)!;
}

describe("v2 handler", () => {
  test("new posts world, view and snapshot of a fresh game", () => {
    const { h, out } = setup();
    expect(out.map((m) => m.type)).toEqual(["world", "view", "snapshot"]);
    const v = lastView(out);
    expect(v.day).toBe(0);
    expect(v.speed).toBe(0);
    expect(v.difficulty).toBe("easy");
    expect(v.score).toBe(1000);
    expect(v.components).toBeNull();
    expect(v.assets.routers).toHaveLength(1);
    expect(v.assets.routers[0]!.portsTotal).toBe(28);
    expect(v.assets.racks).toHaveLength(1);
    expect(v.links).toEqual([]);
    expect(v.sessions.every((s) => s.router === v.assets.routers[0]!.id)).toBe(true);
    // Building the view draws traffic demand lazily (its own RNG stream), so compare with the engine's state.
    expect(ofType(out, "snapshot")[0]!.save).toBe(serialize(h.engine!.state));
    expect(h.engine!.state.day).toBe(createGame(SEED, "easy").day);
  });

  test("speed and tick advance days and post views", () => {
    const { h, out } = setup();
    h.tick();
    expect(lastView(out).day).toBe(0);
    h.onMessage({ type: "speed", speed: 2 });
    expect(lastView(out).speed).toBe(2);
    h.tick();
    const v = lastView(out);
    expect(v.day).toBe(1);
    expect(v.components).not.toBeNull();
    expect(v.scoreTrend).toHaveLength(1);
  });

  test("snapshots every SNAPSHOT_EVERY days", () => {
    const { h, out } = setup();
    h.onMessage({ type: "speed", speed: 3 });
    out.length = 0;
    for (let i = 0; i < SNAPSHOT_EVERY; i++) h.tick();
    const snaps = ofType(out, "snapshot");
    expect(snaps).toHaveLength(1);
    expect(deserialize(snaps[0]!.save).day).toBe(SNAPSHOT_EVERY);
    const before = lastView(out).bills;
    expect(before).toMatchObject({ month: 1, complete: false });
    h.tick(); // day 30 is a bill day
    const bills = lastView(out).bills;
    expect(bills).toMatchObject({ month: 1, complete: true });
    expect(bills.entries.length).toBeGreaterThan(before.entries.length);
    expect(bills.entries.every((l) => l.day <= SNAPSHOT_EVERY)).toBe(true);
  });

  test("action: result, view and snapshot; world only on structural change", () => {
    const { h, out } = setup();
    const s = h.engine!.state;
    const dc = s.world.datacenters.find((d) => d.id !== homeRouter(h).datacenter)!;
    out.length = 0;
    h.onMessage({ type: "action", reqId: 7, action: { type: "rentRack", datacenter: dc.id } });
    expect(out.map((m) => m.type)).toEqual(["actionResult", "view", "snapshot"]);
    expect(out[0]).toEqual({ type: "actionResult", reqId: 7, ok: true });
    expect(lastView(out).assets.racks).toHaveLength(2);
    expect(deserialize(ofType(out, "snapshot")[0]!.save).racks).toHaveLength(2);

    out.length = 0;
    h.onMessage({ type: "action", reqId: 8, action: { type: "buyRouter", datacenter: dc.id, model: "small" } });
    expect(out.map((m) => m.type)).toEqual(["actionResult", "world", "view", "snapshot"]);
    expect(lastView(out).assets.routers).toHaveLength(2);
  });

  test("rejected action reports error and diagnostics, state unchanged", () => {
    const { h, out } = setup();
    const before = serialize(h.engine!.state);
    out.length = 0;
    h.onMessage({ type: "action", reqId: 1, action: { type: "applyConfig", router: homeRouter(h).id, text: "protocol bgp {" } });
    expect(out).toHaveLength(1);
    const r = out[0]!;
    if (r.type !== "actionResult" || r.ok) throw new Error("expected a failed actionResult");
    expect(r.reqId).toBe(1);
    expect(r.error.length).toBeGreaterThan(0);
    expect(r.diagnostics.length).toBeGreaterThan(0);
    expect(r.diagnostics[0]!.line).toBeGreaterThan(0);
    expect(serialize(h.engine!.state)).toBe(before);
  });

  test("action before a game is rejected", () => {
    const out: FromWorker[] = [];
    createHandler((m) => out.push(m)).onMessage({ type: "action", reqId: 3, action: { type: "declineOffer", offer: 1 } });
    expect(out).toEqual([{ type: "actionResult", reqId: 3, ok: false, error: "No game running", diagnostics: [] }]);
  });

  test("load resumes a snapshot", () => {
    const { h, out } = setup("normal");
    h.onMessage({ type: "speed", speed: 1 });
    h.tick();
    h.tick();
    const save = serialize(h.engine!.state);
    const out2: FromWorker[] = [];
    const h2 = createHandler((m) => out2.push(m));
    h2.onMessage({ type: "load", save });
    expect(out2.map((m) => m.type)).toEqual(["world", "view", "snapshot"]);
    expect(lastView(out2).day).toBe(2);
    expect(lastView(out2).speed).toBe(0);
    expect(lastView(out2).difficulty).toBe("normal");
    expect(ofType(out2, "snapshot")[0]!.save).toBe(save);
    expect(out.length).toBeGreaterThan(0);
  });

  test("queries: config, diff, check, terminal", () => {
    const { h, out } = setup();
    const r = homeRouter(h);
    out.length = 0;
    h.onMessage({ type: "query", reqId: 1, query: { kind: "config", router: r.id } });
    const cfg = ofType(out, "queryResult")[0]!.result as { applied: string; draft: string; history: unknown[] };
    expect(cfg.applied).toBe(r.configs["bird.conf"]!);
    expect(cfg.applied.length).toBeGreaterThan(0);
    expect(cfg.draft).toBe(cfg.applied);

    h.onMessage({ type: "query", reqId: 2, query: { kind: "diff", router: r.id, a: { kind: "applied" }, b: { kind: "text", text: cfg.applied } } });
    const diff = ofType(out, "queryResult")[1]!.result as { op: string }[];
    expect(diff.every((d) => d.op === " ")).toBe(true);

    h.onMessage({ type: "query", reqId: 3, query: { kind: "check", router: r.id, text: cfg.applied } });
    expect(ofType(out, "queryResult")[2]!.result).toEqual([]);
    h.onMessage({ type: "query", reqId: 4, query: { kind: "check", router: r.id, text: "router id ;" } });
    expect((ofType(out, "queryResult")[3]!.result as unknown[]).length).toBeGreaterThan(0);

    h.onMessage({ type: "query", reqId: 5, query: { kind: "terminal", router: r.id, command: "show protocols" } });
    const text = ofType(out, "queryResult")[4]!;
    expect(text.reqId).toBe(5);
    expect(typeof text.result).toBe("string");

    const ai = h.engine!.state.world.routers.find((x) => x.asn !== h.engine!.state.world.playerAsn)!;
    h.onMessage({ type: "query", reqId: 6, query: { kind: "config", router: ai.id } });
    expect(ofType(out, "queryResult")[5]).toEqual({ type: "queryResult", reqId: 6, result: null });
    // Queries never change the state or post views.
    expect(ofType(out, "view")).toHaveLength(0);
  });

  test("a save that cannot be loaded pauses and says so; the running game stays", () => {
    const { h, out } = setup();
    const before = h.engine;
    h.onMessage({ type: "speed", speed: 1 });
    h.onMessage({ type: "load", save: "{" });
    const m = out.at(-1)!;
    expect(m.type === "error" && m.message).toStartWith("Save could not be loaded: ");
    expect(h.speed).toBe(0);
    expect(h.engine).toBe(before);
  });

  test("an unexpected failure pauses and posts a simulation error", () => {
    const { h, out } = setup();
    h.onMessage({ type: "speed", speed: 1 });
    Object.assign(h.engine!.state, { world: null });
    h.tick();
    const m = out.at(-1)!;
    expect(m.type === "error" && m.message).toStartWith("Simulation error: ");
    expect(h.speed).toBe(0);
  });

  test("views list only open offers; snapshot requests are answered", () => {
    const { h, out } = setup();
    const s = h.engine!.state;
    const asn = s.world.ases.find((a) => a.kind === "eyeball")!.asn;
    const offer = { asn, city: 0, mbps: 100, sessionType: "default" as const, centsPerMbps: 200, created: 0 };
    s.offers.push({ ...offer, id: 1, expires: -1 }, { ...offer, id: 2, expires: 30 });
    h.onMessage({ type: "speed", speed: 0 });
    expect(lastView(out).offers.map((o) => o.id)).toEqual([2]);
    out.length = 0;
    h.onMessage({ type: "snapshot" });
    expect(out).toEqual([{ type: "snapshot", save: serialize(s) }]);
  });
});

describe("bills", () => {
  const entry = (day: number, cents: number) => ({ day, category: "rack" as const, text: `d${day}`, cents });

  test("the last billed month, itemised", () => {
    const ledger = [entry(0, -100), entry(30, -50), entry(31, -7), entry(60, 900)];
    expect(billsOf(ledger, 0)).toEqual({ month: 1, complete: false, entries: [entry(0, -100), entry(30, -50)] });
    expect(billsOf(ledger, 31).complete).toBe(true);
    expect(billsOf(ledger, 61)).toEqual({ month: 2, complete: true, entries: [entry(31, -7), entry(60, 900)] });
  });

  test("income and expenses of the last 12 months, oldest first", () => {
    const ledger = [entry(0, -100), entry(5, 300), entry(30, -50), entry(400, -1)];
    expect(monthTotals(ledger, 0)).toEqual([{ month: 1, income: 300, expense: -150 }]);
    const year = monthTotals(ledger, 401);
    expect(year.map((m) => m.month)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(year.at(-1)).toEqual({ month: 14, income: 0, expense: -1 });
  });
});
