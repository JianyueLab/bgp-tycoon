import { describe, expect, test } from "bun:test";
import { BILLING_PERIOD, UNLOCK_BLACKHOLE_TICK, UNLOCK_ROV_TICK } from "../balance.ts";
import { createEngine, step } from "./engine.ts";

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
