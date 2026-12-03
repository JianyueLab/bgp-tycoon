import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { addWorkingDays } from "./calendar.ts";
import { decodeState, encodeState } from "./codec.ts";
import type { DcAction, End } from "./dc/index.ts";
import { createGame, type GameEngine } from "./engine.ts";
import type { GameState } from "./state.ts";

const port = (dev: string, p: string) => ({ kind: "port" as const, dev, port: p });
const panel = (id: string, p: number) => ({ kind: "panel" as const, panel: id, port: p });
const cable = (id: string, a: End, b: End): DcAction => ({ kind: "cable", id, a, b, fibre: "SMF", lengthM: 3 });
const state = (g: GameEngine): GameState => decodeState(g.save());
/** Loads the current game after editing its state. */
const edit = (g: GameEngine, f: (s: GameState) => void) => {
  const s = state(g);
  f(s);
  g.load(encodeState(s));
};
const topoLinks = (g: GameEngine) => state(g).world.topology.links.filter((l) => l.a.dev.startsWith("r")).map((l) => `${l.a.dev}:${l.a.iface}-${l.b.dev}:${l.b.iface}:${l.up ? "up" : "down"}`);
const ORDER = [
  { item: { kind: "device" as const, model: "r-small" as const }, qty: 1 },
  { item: { kind: "optic" as const, optic: "SFP+-10G-LR" as const }, qty: 2 },
  { item: { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 }, qty: 3 },
];

function withR2(): GameEngine {
  const g = createGame();
  g.newGame(5);
  g.order("city1", ORDER);
  for (let i = 0; i < 3; i++) g.endDay();
  for (const a of [
    { kind: "install", dev: "r2", model: "r-small", rack: "rack2", u: 20 },
    { kind: "power", dev: "r2", psu: 0, feed: "A" },
    { kind: "power", dev: "r2", psu: 1, feed: "B" },
    { kind: "insertOptic", dev: "r1", port: "eth3", optic: "SFP+-10G-LR" },
    { kind: "insertOptic", dev: "r2", port: "eth3", optic: "SFP+-10G-LR" },
    cable("c1", port("r1", "eth3"), panel("p1", 12)),
    cable("c2", panel("p1", 12), panel("p2", 12)),
    cable("c3", panel("p2", 12), port("r2", "eth3")),
  ] as DcAction[])
    expect(g.dcAct(a)).toEqual({ kind: "done" });
  return g;
}

describe("DC in the game", () => {
  test("day 1: upstream A reaches r1 eth1 through panel p1 and its cross-connect", () => {
    const g = createGame();
    g.newGame(1);
    const v = g.dcView();
    expect(v.links).toEqual([{ key: "r1:eth1|upstream:A", up: true, reason: null, rxDbm: -2 }]);
    expect(v.power.feeds.filter((f) => f.rack === "rack1").map((f) => f.w)).toEqual([90, 90]);
    expect(v.power.singleFed).toEqual([]);
    expect(topoLinks(g)).toEqual(["r1:eth1-upa:eth1:up"]);
  });

  test("orders are paid at once and delivered after 3 working days, with mail", () => {
    const g = createGame();
    g.newGame(1);
    const cash = g.view().cash;
    const o = g.order("city1", ORDER);
    expect(o).toMatchObject({ id: "o1", total: 6000 + 2 * 60 + 3 * 20, dueDay: 4, delivered: false });
    expect(g.view().cash).toBe(cash - o.total);
    expect(() => g.order("city1", [{ item: { kind: "cable", fibre: "SMF", lengthM: 7 }, qty: 1 }])).toThrow("order lines are invalid");
    g.endDay();
    g.endDay();
    expect(g.dcView().dc.inventory).toEqual([]);
    g.endDay();
    expect(english(g.view().mail.at(-1)!.subject)).toBe("Order o1 delivered");
    expect(g.dcView().dc.inventory.map((l) => l.qty)).toEqual([1, 2, 3]);
    expect(addWorkingDays(5, 3)).toBe(10);
    expect(g.catalogue().find((c) => c.item.kind === "device" && c.item.model === "r-medium")?.priceUsd).toBe(22000);
  });

  test("racking r2 makes it a player device; a panel path becomes a topology link", () => {
    const g = withR2();
    expect(g.view().devices.map((d) => d.hostname)).toEqual(["r1.city1", "r2.city1"]);
    expect(topoLinks(g)).toContain("r1:eth3-r2:eth3:up");
    expect(g.dcView().links.find((l) => l.key === "r1:eth3|r2:eth3")).toMatchObject({ up: true, rxDbm: -2 });
    expect(() => g.dcAct({ kind: "insertOptic", dev: "r2", port: "eth4", optic: "SFP+-10G-SR" })).toThrow("no SFP+-10G-SR in inventory");
    g.dcAct({ kind: "removeOptic", dev: "r2", port: "eth3" });
    expect(topoLinks(g)).toContain("r1:eth3-r2:eth3:down");
  });

  test("feed maintenance takes single-fed devices down for the day only", () => {
    const g = withR2();
    g.dcAct({ kind: "power", dev: "r2", psu: 1, feed: "A" });
    const day = g.view().day;
    edit(g, (s) => s.maintenance.push({ rack: "rack2", feed: "A", day: day + 1 }, { rack: "rack1", feed: "A", day: day + 1 }));
    expect(g.dcView().power.singleFed).toEqual(["r2"]);
    g.endDay();
    expect(topoLinks(g)).toContain("r1:eth3-r2:eth3:down");
    expect(topoLinks(g)).toContain("r1:eth1-upa:eth1:up");
    g.endDay();
    expect(topoLinks(g)).toContain("r1:eth3-r2:eth3:up");
  });

  test("an overloaded feed trips and stays down until reset", () => {
    const g = withR2();
    edit(g, (s) => (s.dc.racks[1]!.pdus.A.maxW = 100));
    g.dcAct({ kind: "power", dev: "r2", psu: 1, feed: "A" });
    expect(g.dcView().dc.racks[1]!.pdus.A.tripped).toBe(true);
    expect(topoLinks(g)).toContain("r1:eth3-r2:eth3:down");
    g.dcAct({ kind: "power", dev: "r2", psu: 1, feed: "B" });
    g.endDay();
    expect(g.dcView().dc.racks[1]!.pdus.A.tripped).toBe(true);
    g.dcAct({ kind: "resetFeed", rack: "rack2", feed: "A" });
    // 90 W per feed fits under 100 W.
    expect(g.dcView().dc.racks[1]!.pdus.A.tripped).toBe(false);
  });

  test("remote hands: fee, working-day lead, mail says done, outcome fixed by seed across save and load", () => {
    const run = (reload: boolean) => {
      const g = withR2();
      edit(g, (s) => (s.dc.datacenters[0]!.remote = true));
      const cash = g.view().cash;
      const results = Array.from({ length: 12 }, (_, i) => {
        const r = g.dcAct({ kind: "power", dev: "r2", psu: i % 2, feed: i % 2 ? "B" : "A" });
        if (reload) g.load(g.save());
        return r;
      });
      expect(g.view().cash).toBe(cash - 12 * 150);
      expect(g.dcView().tickets[0]).not.toHaveProperty("wrong");
      return { results, wrong: state(g).tickets.map((t) => t.wrong !== null) };
    };
    const a = run(false);
    expect(run(true)).toEqual(a);
    const g = withR2();
    const r = g.dcAct({ kind: "crossConnect", xc: "xc-upa", panelPort: { panel: "p1", port: 5 } });
    expect(r.kind).toBe("ticket");
    for (let i = 0; i < 4; i++) g.endDay();
    expect(g.view().mail.some((m) => english(m.subject) === "Remote hands rh1: done")).toBe(true);
  });
});
