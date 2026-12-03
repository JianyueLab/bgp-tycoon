import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { addWorkingDays } from "./calendar.ts";
import { decodeState, encodeState } from "./codec.ts";
import type { DcAction, End } from "./dc/index.ts";
import { createGame, type GameEngine } from "./engine.ts";
import type { GameState } from "./state.ts";
import type { WorldNames } from "./world/names.ts";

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
const topoLinks = (g: GameEngine) => state(g).world.topology.links.filter((l) => state(g).world.devices.some((d) => d.id === l.a.dev)).map((l) => `${l.a.dev}:${l.a.iface}-${l.b.dev}:${l.b.iface}:${l.up ? "up" : "down"}`);
/** A player device's hostname. */
const host = (n: WorldNames, k: number) => `${n.routers[k]!}.${n.domain}`;
const ORDER = [
  { item: { kind: "device" as const, model: "r-small" as const }, qty: 1 },
  { item: { kind: "optic" as const, optic: "SFP+-10G-LR" as const }, qty: 2 },
  { item: { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 }, qty: 3 },
];

function withR2(): GameEngine {
  const g = createGame();
  g.newGame(5);
  const n = state(g).names;
  g.order(n.site, ORDER);
  for (let i = 0; i < 3; i++) g.endDay();
  for (const a of [
    { kind: "install", dev: n.routers[1]!, model: "r-small", rack: n.racks[1]!, u: 20 },
    { kind: "power", dev: n.routers[1]!, psu: 0, feed: "A" },
    { kind: "power", dev: n.routers[1]!, psu: 1, feed: "B" },
    { kind: "insertOptic", dev: n.routers[0]!, port: "eth3", optic: "SFP+-10G-LR" },
    { kind: "insertOptic", dev: n.routers[1]!, port: "eth3", optic: "SFP+-10G-LR" },
    cable("c1", port(n.routers[0]!, "eth3"), panel(n.panels[0]!, 12)),
    cable("c2", panel(n.panels[0]!, 12), panel(n.panels[1]!, 12)),
    cable("c3", panel(n.panels[1]!, 12), port(n.routers[1]!, "eth3")),
  ] as DcAction[])
    expect(g.dcAct(a)).toEqual({ kind: "done" });
  return g;
}

describe("DC in the game", () => {
  test("day 1: the first upstream reaches the first router's eth1 through the first panel and its cross-connect", () => {
    const g = createGame();
    g.newGame(1);
    const n = state(g).names;
    const v = g.dcView();
    expect(v.links).toEqual([{ key: `${n.routers[0]!}:eth1|upstream:A`, up: true, reason: null, rxDbm: -2 }]);
    expect(v.power.feeds.filter((f) => f.rack === n.racks[0]!).map((f) => f.w)).toEqual([90, 90]);
    expect(v.power.singleFed).toEqual([]);
    expect(topoLinks(g)).toEqual([`${n.routers[0]!}:eth1-${n.upstreams[0]!.id}:eth1:up`]);
  });

  test("orders are paid at once and delivered after 3 working days, with mail", () => {
    const g = createGame();
    g.newGame(1);
    const n = state(g).names;
    const cash = g.view().cash;
    const o = g.order(n.site, ORDER);
    expect(o).toMatchObject({ id: "o1", total: 6000 + 2 * 60 + 3 * 20, dueDay: 4, delivered: false });
    expect(g.view().cash).toBe(cash - o.total);
    expect(() => g.order(n.site, [{ item: { kind: "cable", fibre: "SMF", lengthM: 7 }, qty: 1 }])).toThrow("order lines are invalid");
    g.endDay();
    g.endDay();
    expect(g.dcView().dc.inventory).toEqual([]);
    g.endDay();
    expect(english(g.view().mail.at(-1)!.subject)).toBe("Order o1 delivered");
    expect(g.dcView().dc.inventory.map((l) => l.qty)).toEqual([1, 2, 3]);
    expect(addWorkingDays(5, 3)).toBe(10);
    expect(g.catalogue().find((c) => c.item.kind === "device" && c.item.model === "r-medium")?.priceUsd).toBe(22000);
  });

  test("racking the second router makes it a player device; a panel path becomes a topology link", () => {
    const g = withR2();
    const n = state(g).names;
    expect(g.view().devices.map((d) => d.hostname)).toEqual([host(n, 0), host(n, 1)]);
    expect(topoLinks(g)).toContain(`${n.routers[0]!}:eth3-${n.routers[1]!}:eth3:up`);
    expect(g.dcView().links.find((l) => l.key === `${n.routers[0]!}:eth3|${n.routers[1]!}:eth3`)).toMatchObject({ up: true, rxDbm: -2 });
    expect(() => g.dcAct({ kind: "insertOptic", dev: n.routers[1]!, port: "eth4", optic: "SFP+-10G-SR" })).toThrow("no SFP+-10G-SR in inventory");
    g.dcAct({ kind: "removeOptic", dev: n.routers[1]!, port: "eth3" });
    expect(topoLinks(g)).toContain(`${n.routers[0]!}:eth3-${n.routers[1]!}:eth3:down`);
  });

  test("feed maintenance takes single-fed devices down for the day only", () => {
    const g = withR2();
    const n = state(g).names;
    g.dcAct({ kind: "power", dev: n.routers[1]!, psu: 1, feed: "A" });
    const day = g.view().day;
    edit(g, (s) => s.maintenance.push({ rack: n.racks[1]!, feed: "A", day: day + 1 }, { rack: n.racks[0]!, feed: "A", day: day + 1 }));
    expect(g.dcView().power.singleFed).toEqual([n.routers[1]!]);
    g.endDay();
    expect(topoLinks(g)).toContain(`${n.routers[0]!}:eth3-${n.routers[1]!}:eth3:down`);
    expect(topoLinks(g)).toContain(`${n.routers[0]!}:eth1-${n.upstreams[0]!.id}:eth1:up`);
    g.endDay();
    expect(topoLinks(g)).toContain(`${n.routers[0]!}:eth3-${n.routers[1]!}:eth3:up`);
  });

  test("an overloaded feed trips and stays down until reset", () => {
    const g = withR2();
    const n = state(g).names;
    edit(g, (s) => (s.dc.racks[1]!.pdus.A.maxW = 100));
    g.dcAct({ kind: "power", dev: n.routers[1]!, psu: 1, feed: "A" });
    expect(g.dcView().dc.racks[1]!.pdus.A.tripped).toBe(true);
    expect(topoLinks(g)).toContain(`${n.routers[0]!}:eth3-${n.routers[1]!}:eth3:down`);
    g.dcAct({ kind: "power", dev: n.routers[1]!, psu: 1, feed: "B" });
    g.endDay();
    expect(g.dcView().dc.racks[1]!.pdus.A.tripped).toBe(true);
    g.dcAct({ kind: "resetFeed", rack: n.racks[1]!, feed: "A" });
    // 90 W per feed fits under 100 W.
    expect(g.dcView().dc.racks[1]!.pdus.A.tripped).toBe(false);
  });

  test("remote hands: fee, working-day lead, mail says done, outcome fixed by seed across save and load", () => {
    const run = (reload: boolean) => {
      const g = withR2();
      const n = state(g).names;
      edit(g, (s) => (s.dc.datacenters[0]!.remote = true));
      const cash = g.view().cash;
      const results = Array.from({ length: 12 }, (_, i) => {
        const r = g.dcAct({ kind: "power", dev: n.routers[1]!, psu: i % 2, feed: i % 2 ? "B" : "A" });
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
    const n = state(g).names;
    const r = g.dcAct({ kind: "crossConnect", xc: n.upstreams[0]!.xc, panelPort: { panel: n.panels[0]!, port: 5 } });
    expect(r.kind).toBe("ticket");
    for (let i = 0; i < 4; i++) g.endDay();
    expect(g.view().mail.some((m) => english(m.subject) === english(tx("mail.rh.doneSubject", { ticket: state(g).tickets.at(-1)!.id })))).toBe(true);
  });
});
