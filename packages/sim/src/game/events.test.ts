import { describe, expect, test } from "bun:test";
import { PRICE_WAR_FACTOR } from "../balance.ts";
import { stateHash } from "../canon.ts";
import { createEngine, type Engine } from "./engine.ts";
import { drawMonthlyEvents, expireEvents, startEvent } from "./events.ts";
import type { ActiveEvent, EventKind, GameState } from "./state.ts";

const SEED = "events";

function core(s: GameState): string {
  const c = structuredClone(s) as Partial<GameState>;
  delete c.log;
  delete c.events;
  delete c.nextEventId;
  delete c.routingVersion;
  delete c.demandVersion;
  delete c.unlocked;
  return stateHash(c as GameState);
}

function withCustomer(e: Engine): number {
  const s = e.state;
  const P = s.world.playerAsn;
  const c = s.world.ases.find((a) => a.kind === "eyeball");
  if (!c) throw new Error("no eyeball");
  const id = s.world.links.length;
  s.world.links.push({ id, a: P, b: c.asn, rel: "p2c", city: c.home, ix: null, capacityMbps: 1000 });
  s.links.push({ id, status: "up", downUntil: -1, pricePerMbps: 400, commitMbps: 1000, loadSum: 0, downDays: 0 });
  s.customers.push({ asn: c.asn, link: id, satisfaction: 700, since: 0 });
  return c.asn;
}

function kindOf(s: GameState, asn: number): string {
  return s.world.ases.find((a) => a.asn === asn)?.kind ?? "";
}

function eventFor(e: Engine, kind: EventKind): Omit<ActiveEvent, "id"> {
  const s = e.state;
  const base = { kind, start: s.tick, end: s.tick + 5, links: [] as number[], asn: -1, prefix: -1, ix: -1 };
  switch (kind) {
    case "fiberCut":
      return { ...base, links: [0] };
    case "ixOutage": {
      const ixLinks = s.world.links.filter((l) => l.ix !== null);
      const ix = ixLinks[0]?.ix;
      if (ix === undefined || ix === null) throw new Error("no ix link");
      return { ...base, ix, links: ixLinks.filter((l) => l.ix === ix).map((l) => l.id) };
    }
    case "routeLeak": {
      const a = s.world.ases.find((x) => x.kind === "tier2");
      if (!a) throw new Error("no tier2");
      return { ...base, asn: a.asn };
    }
    case "hijack": {
      const bad = s.world.ases.find((x) => x.kind === "bad");
      if (!bad) throw new Error("no bad AS");
      const p = s.world.prefixes.find((x) => x.owner === s.world.playerAsn);
      if (!p) throw new Error("no player prefix");
      return { ...base, asn: bad.asn, prefix: p.id };
    }
    case "ddos":
      return { ...base, asn: s.customers[0]?.asn ?? -1 };
    case "depeer": {
      const l = s.world.links.find((x) => kindOf(s, x.a) === "tier1" && kindOf(s, x.b) === "tier1");
      if (!l) throw new Error("no tier1 link");
      return { ...base, links: [l.id] };
    }
    case "priceWar":
      return { ...base, end: s.tick + 1 };
  }
}

const UNDOABLE: EventKind[] = ["fiberCut", "ixOutage", "routeLeak", "hijack", "ddos", "depeer"];

describe("startEvent / expireEvents", () => {
  for (const kind of UNDOABLE) {
    test(`${kind} applies and undoes`, () => {
      const e = createEngine(SEED);
      withCustomer(e);
      const s = e.state;
      const before = core(s);
      const rv = s.routingVersion;
      const dv = s.demandVersion;
      const ev = eventFor(e, kind);
      startEvent(e, ev);
      expect(s.events).toHaveLength(1);
      const last = s.log[s.log.length - 1];
      expect(last?.kind).toBe("event");
      expect((last?.explain ?? "").length).toBeGreaterThan(40);
      if (kind === "ddos") expect(s.demandVersion).toBeGreaterThan(dv);
      else expect(s.routingVersion).toBeGreaterThan(rv);
      if (kind === "ddos") expect(s.events[0]?.asn).toBe(s.customers[0]?.asn ?? -2);
      else expect(core(s)).not.toBe(before);
      if (kind === "fiberCut" || kind === "ixOutage" || kind === "depeer") {
        expect(ev.links.length).toBeGreaterThan(0);
        for (const id of ev.links) expect(s.links[id]?.status).toBe("down");
      }
      if (kind === "hijack") expect(s.unlocked.rov && s.unlocked.roa).toBe(true);
      if (kind === "ddos") expect(s.unlocked.blackhole).toBe(true);
      s.tick = ev.end - 1;
      expireEvents(e);
      expect(s.events).toHaveLength(1);
      s.tick = ev.end;
      expireEvents(e);
      expect(s.events).toHaveLength(0);
      s.tick = 0;
      expect(core(s)).toBe(before);
    });
  }

  test("priceWar is permanent and ends next tick", () => {
    const e = createEngine(SEED);
    const s = e.state;
    const m = s.marketPrice;
    startEvent(e, eventFor(e, "priceWar"));
    expect(s.marketPrice).toBe((m * PRICE_WAR_FACTOR) / 1000);
    expect(s.transitPriceFactor).toBe(PRICE_WAR_FACTOR);
    s.tick = 1;
    expireEvents(e);
    expect(s.events).toHaveLength(0);
    expect(s.marketPrice).toBe((m * PRICE_WAR_FACTOR) / 1000);
  });

  test("undo skips links removed or already restored", () => {
    const e = createEngine(SEED);
    const s = e.state;
    const ev = { ...eventFor(e, "fiberCut"), links: [0, 1] };
    startEvent(e, ev);
    const l0 = s.links[0];
    const l1 = s.links[1];
    if (!l0 || !l1) throw new Error("missing links");
    l0.status = "removed";
    l1.status = "up";
    l1.downUntil = -1;
    s.tick = ev.end;
    expireEvents(e);
    expect(s.links[0]?.status).toBe("removed");
    expect(s.links[1]?.status).toBe("up");
  });
});

describe("drawMonthlyEvents", () => {
  function run(months: number, customer: boolean): { kinds: Set<EventKind>; hash: string } {
    const e = createEngine("events-2");
    if (customer) withCustomer(e);
    const kinds = new Set<EventKind>();
    for (let m = 0; m < months; m++) {
      for (let d = 0; d < 30; d++) {
        e.state.tick++;
        expireEvents(e);
      }
      const n = e.state.nextEventId;
      drawMonthlyEvents(e);
      for (const ev of e.state.events) if (ev.id >= n) kinds.add(ev.kind);
    }
    return { kinds, hash: stateHash(e.state) };
  }

  test("deterministic for a seed", () => {
    expect(run(24, true).hash).toBe(run(24, true).hash);
  });

  test("120 months hits every kind with a customer", () => {
    const { kinds } = run(120, true);
    for (const k of ["fiberCut", "ixOutage", "routeLeak", "hijack", "ddos", "depeer", "priceWar"] as EventKind[]) expect(kinds.has(k)).toBe(true);
  });

  test("ddos never fires without customers; others still occur", () => {
    const { kinds } = run(120, false);
    expect(kinds.has("ddos")).toBe(false);
    for (const k of ["fiberCut", "ixOutage", "routeLeak", "hijack", "depeer", "priceWar"] as EventKind[]) expect(kinds.has(k)).toBe(true);
  });
});
