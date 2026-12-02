import { describe, expect, test } from "bun:test";
import { bird2 } from "@bgp-tycoon/bird";
import { containsIp } from "@bgp-tycoon/core";
import { generateWorld } from "../world/generate.ts";
import { infra4, infra6 } from "../world/ases.ts";
import { RACK_MONTHLY, routerPowerMonthly, START_CASH } from "./balance.ts";
import { createGame, engineFromState, netOf } from "./engine.ts";
import { deserialize, serialize } from "./serialize.ts";
import { GAME_VERSION, type GameState } from "./state.ts";

const SEED = "state-0";
const conf = (s: GameState, id: number) => s.world.routers[id]!.configs["bird.conf"]!;
const homeOf = (s: GameState) => s.world.routers.find((r) => r.asn === s.world.playerAsn)!;
const LOCKED = { locked: { rpki: true, communities: false } };

/** Paths to values JSON would not keep: undefined, functions, non-plain objects, non-finite numbers, bigints outside addresses. */
function jsonUnsafe(v: unknown, path = "state"): string[] {
  if (v === null || typeof v === "string" || typeof v === "boolean") return [];
  if (typeof v === "number") return Number.isFinite(v) ? [] : [path];
  if (Array.isArray(v)) return v.flatMap((x, i) => jsonUnsafe(x, `${path}[${i}]`));
  if (typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
    const o = v as Record<string, unknown>;
    if (o.af === 6 && typeof o.v === "bigint") return [];
    return Object.entries(o).flatMap(([k, x]) => jsonUnsafe(x, `${path}.${k}`));
  }
  return [path];
}

describe("createGame", () => {
  test("is deterministic", () => {
    for (const d of ["easy", "normal", "hard"] as const) expect(serialize(createGame(SEED, d))).toBe(serialize(createGame(SEED, d)));
  });

  test("starts with one rack and the generated router at home, start cash and an empty ledger", () => {
    const s = createGame(SEED, "hard");
    const world = generateWorld(SEED);
    const home = homeOf(s);
    expect(s.version).toBe(GAME_VERSION);
    expect(s.day).toBe(0);
    expect(s.cash).toBe(START_CASH);
    expect(s.world).toStrictEqual(world);
    expect(s.racks).toEqual([{ datacenter: home.datacenter, since: 0, monthlyCents: RACK_MONTHLY }]);
    expect(s.routers).toEqual([{ router: home.id, since: 0, purchaseCents: 0, monthlyCents: routerPowerMonthly("medium") }]);
    expect(routerPowerMonthly("medium")).toBe(7290);
    expect([s.circuits, s.contracts, s.ixPorts, s.peerings, s.customers, s.offers, s.events, s.ledger]).toEqual([[], [], [], [], [], [], [], []]);
    expect(home.model).toBe("medium");
  });

  test("Easy: a generated config that compiles cleanly; the router has no sessions yet", () => {
    const s = createGame(SEED, "easy");
    const home = homeOf(s);
    const text = conf(s, home.id);
    expect(text).toContain("generated for you");
    const res = bird2.compile({ "bird.conf": text }, LOCKED);
    expect(res.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(res.config).not.toBeNull();
    expect(s.history[home.id]).toEqual([{ day: 0, text, note: "Generated (Easy)" }]);
    const net = netOf(engineFromState(s));
    expect(net.sessions.filter((x) => x.router === home.id)).toEqual([]);
    expect(net.routers[home.id]!.logs).toEqual([]);
  });

  test("Normal: nothing applied, a commented minimal config in the draft that compiles", () => {
    const s = createGame(SEED, "normal");
    const home = homeOf(s);
    expect(conf(s, home.id)).toBe("");
    const draft = s.drafts[home.id]!;
    expect(draft).toContain("# ");
    expect(draft).toContain("protocol static originate4");
    expect(draft).not.toContain("protocol bgp");
    const res = bird2.compile({ "bird.conf": draft }, LOCKED);
    expect(res.diagnostics).toEqual([]);
  });

  test("Hard: empty config, no drafts", () => {
    const s = createGame(SEED, "hard");
    expect(conf(s, homeOf(s).id)).toBe("");
    expect(s.drafts).toEqual({});
    expect(s.history).toEqual({});
  });

  test("the home router's loopbacks are in the player's infrastructure range", () => {
    const s = createGame(SEED, "hard");
    const player = s.world.ases.find((a) => a.asn === s.world.playerAsn)!;
    expect(containsIp(infra4(player), homeOf(s).loopback4)).toBe(true);
    expect(containsIp(infra6(player), homeOf(s).loopback6)).toBe(true);
  });
});

describe("Engine", () => {
  test("recomputes the network only when netVersion changes", () => {
    const e = engineFromState(createGame(SEED, "easy"));
    const first = netOf(e);
    expect(netOf(e)).toBe(first);
    expect(e.stats.netComputes).toBe(1);
    e.state.netVersion++;
    const second = netOf(e);
    expect(second).not.toBe(first);
    expect(netOf(e)).toBe(second);
    expect(e.stats.netComputes).toBe(2);
  });

  test("every AI session is Established in a new game", () => {
    const e = engineFromState(createGame(SEED, "easy"));
    const down = netOf(e).sessions.filter((x) => x.state !== "Established");
    expect(down).toEqual([]);
  });
});

describe("serialize", () => {
  for (const d of ["easy", "normal"] as const) {
    test(`${d}: round trip deep-equals and the text is plain JSON`, () => {
      const s = createGame(SEED, d);
      const text = serialize(s);
      expect(deserialize(text)).toStrictEqual(s);
      expect(JSON.stringify(JSON.parse(text))).toBe(text);
      expect(serialize(deserialize(JSON.parse(JSON.stringify(text)) as string))).toBe(text);
    });
  }

  test("the state holds only JSON-safe values besides IPv6 addresses", () => {
    expect(jsonUnsafe(createGame(SEED, "normal"))).toEqual([]);
  });

  test("rejects another save version", () => {
    const text = serialize(createGame(SEED, "hard")).replace(`"version":${GAME_VERSION}`, `"version":${GAME_VERSION + 1}`);
    expect(() => deserialize(text)).toThrow(/version/);
  });

  test("rejects saves from before full-duplex links and 95th-percentile transit (version 1)", () => {
    expect(GAME_VERSION).toBe(2);
    const text = serialize(createGame(SEED, "hard")).replace(`"version":${GAME_VERSION}`, `"version":1`);
    expect(() => deserialize(text)).toThrow("save version 1 is not supported (expected 2)");
  });
});
