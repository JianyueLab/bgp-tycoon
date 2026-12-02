import { describe, expect, test } from "bun:test";
import type { Difficulty, OrientationFacts, OrientationSession } from "@bgp-tycoon/engine";
import {
  advance,
  currentStep,
  initialProgress,
  isRouteLookup,
  isShowProtocols,
  progressOf,
  recordEvent,
  skipAll,
  STEPS,
  type OrientationEvent,
  type OrientationProgress,
} from "./orientation.ts";

const NONE: OrientationFacts = { configured: [], transit: [], customers: [] };
const session = (s: Partial<OrientationSession> = {}): OrientationSession => ({ proto: "up_64600_eth0_4", established: false, importAll: false, ...s });
const done = (step: number, facts: Partial<OrientationFacts>, flags: string[] = [], difficulty: Difficulty = "normal") =>
  STEPS[step - 1]!.done({ facts: { ...NONE, ...facts }, flags, difficulty });
const flag = (step: number, ev: OrientationEvent) => STEPS[step - 1]!.flagFor?.(ev) ?? null;

const ROUTE = "Table master4:\n10.0.0.0/16          unicast [up_64600_eth0_4 2026-12-02] * (100) [AS64600i]";

describe("terminal classifiers", () => {
  test("show protocols, abbreviated or with options; not a syntax error", () => {
    expect(isShowProtocols("show protocols", "Name       Proto")).toBe(true);
    expect(isShowProtocols("sh p all", "Name       Proto")).toBe(true);
    expect(isShowProtocols("show protocols nope", "syntax error, unexpected nope")).toBe(false);
    expect(isShowProtocols("show route", "")).toBe(false);
    expect(isShowProtocols("bogus", "syntax error, unexpected bogus")).toBe(false);
  });

  test("show route for <ip> with a route in the answer", () => {
    expect(isRouteLookup("show route for 10.0.0.1", ROUTE)).toBe(true);
    expect(isRouteLookup("sh ro for 10.0.0.0/16 all", ROUTE)).toBe(true);
    expect(isRouteLookup("show route for 10.0.0.1", "Network not found")).toBe(false);
    expect(isRouteLookup("show route", ROUTE)).toBe(false);
    expect(isRouteLookup("show route for nope", "syntax error, unexpected nope")).toBe(false);
  });
});

describe("step conditions", () => {
  test("1: a player router was selected", () => {
    expect(done(1, {})).toBe(false);
    expect(done(1, {}, ["select"])).toBe(true);
    expect(flag(1, { kind: "select" })).toBe("select");
    expect(flag(1, { kind: "tab", tab: "config" })).toBeNull();
  });

  test("2: an applied config; Easy also needs the Config tab opened", () => {
    expect(done(2, {})).toBe(false);
    expect(done(2, { configured: [3] })).toBe(true);
    expect(done(2, { configured: [3] }, [], "easy")).toBe(false);
    expect(done(2, { configured: [3] }, ["config-open"], "easy")).toBe(true);
    expect(flag(2, { kind: "tab", tab: "config" })).toBe("config-open");
    expect(flag(2, { kind: "tab", tab: "log" })).toBeNull();
  });

  test("3: a transit contract exists", () => {
    expect(done(3, {})).toBe(false);
    expect(done(3, { transit: [{ router: 0, provider: 64600, sessions: [] }] })).toBe(true);
  });

  test("4: the config holds the transit session; Easy also needs the Config tab opened", () => {
    const without = { transit: [{ router: 0, provider: 64600, sessions: [] }] };
    const withSession = { transit: [{ router: 0, provider: 64600, sessions: [session()] }] };
    expect(done(4, without)).toBe(false);
    expect(done(4, withSession)).toBe(true);
    expect(done(4, withSession, [], "easy")).toBe(false);
    expect(done(4, withSession, ["session-open"], "easy")).toBe(true);
    expect(flag(4, { kind: "tab", tab: "config" })).toBe("session-open");
  });

  test("5: a transit session is Established and show protocols ran", () => {
    const down = { transit: [{ router: 0, provider: 64600, sessions: [session()] }] };
    const up = { transit: [{ router: 0, provider: 64600, sessions: [session(), session({ established: true })] }] };
    expect(done(5, up)).toBe(false);
    expect(done(5, down, ["show-protocols"])).toBe(false);
    expect(done(5, up, ["show-protocols"])).toBe(true);
    expect(flag(5, { kind: "terminal", command: "sh pro", output: "Name" })).toBe("show-protocols");
    expect(flag(5, { kind: "terminal", command: "show route", output: "" })).toBeNull();
  });

  test("6: show route for <ip> found a route", () => {
    expect(done(6, {})).toBe(false);
    expect(done(6, {}, ["route-lookup"])).toBe(true);
    expect(flag(6, { kind: "terminal", command: "show route for 10.0.0.1", output: ROUTE })).toBe("route-lookup");
    expect(flag(6, { kind: "terminal", command: "show route for 10.0.0.1", output: "Network not found" })).toBeNull();
  });

  test("7: a customer exists", () => {
    expect(done(7, {})).toBe(false);
    expect(done(7, { customers: [{ router: 0, asn: 64700, sessions: [] }] })).toBe(true);
  });

  test("8: the customer's sessions exist and none imports all", () => {
    const of = (sessions: OrientationSession[]) => ({ customers: [{ router: 0, asn: 64700, sessions }] });
    expect(done(8, of([]))).toBe(false);
    expect(done(8, of([session({ importAll: true })]))).toBe(false);
    expect(done(8, of([session(), session({ importAll: true })]))).toBe(false);
    expect(done(8, of([session(), session()]))).toBe(true);
  });

  test("9: Bills and Score were opened", () => {
    expect(done(9, {}, ["bills"])).toBe(false);
    expect(done(9, {}, ["bills", "score"])).toBe(true);
    expect(flag(9, { kind: "tab", tab: "bills" })).toBe("bills");
    expect(flag(9, { kind: "tab", tab: "score" })).toBe("score");
    expect(flag(9, { kind: "tab", tab: "config" })).toBeNull();
  });

  test("every step has a title, a short why, a hint and Show me targets on every difficulty", () => {
    expect(STEPS).toHaveLength(9);
    for (const s of STEPS) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.why.split(/[.!?](\s|$)/).filter((x) => x.trim().length > 1).length).toBeLessThanOrEqual(2);
      for (const d of ["easy", "normal", "hard"] as const) {
        expect(s.hint(d).length).toBeGreaterThan(0);
        expect(s.show(d).targets.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("progress", () => {
  test("shown on Easy and Normal, hidden on Hard", () => {
    expect(initialProgress("easy").hidden).toBe(false);
    expect(initialProgress("normal").hidden).toBe(false);
    expect(initialProgress("hard")).toEqual({ done: [], flags: [], hidden: true });
  });

  test("events count only for the current step; advance completes steps in order and they stay complete", () => {
    let p: OrientationProgress = initialProgress("normal");
    // Bills opened during step 1 do not count toward step 9.
    p = recordEvent(p, { kind: "tab", tab: "bills" });
    expect(p.flags).toEqual([]);
    const same = recordEvent(p, { kind: "tab", tab: "log" });
    expect(same).toBe(p);
    p = recordEvent(p, { kind: "select" });
    expect(p.flags).toEqual(["select"]);
    const facts: OrientationFacts = { configured: [0], transit: [{ router: 0, provider: 64600, sessions: [session()] }], customers: [] };
    p = advance(p, facts, "normal");
    expect(p.done).toEqual([0, 1, 2, 3]);
    expect(currentStep(p)).toBe(4);
    // The contract is cancelled: completed steps stay complete.
    expect(advance(p, NONE, "normal")).toBe(p);
  });

  test("skip completes everything and hides the card", () => {
    const p = skipAll(initialProgress("normal"));
    expect(currentStep(p)).toBeNull();
    expect(p.hidden).toBe(true);
  });

  test("progressOf validates saved progress", () => {
    expect(progressOf({ done: [2, 0, 2, 12], flags: ["a", 1], hidden: true })).toEqual({ done: [2, 0], flags: ["a"], hidden: true });
    expect(progressOf({})).toEqual({ done: [], flags: [], hidden: false });
    expect(progressOf(null)).toBeUndefined();
    expect(progressOf([0])).toBeUndefined();
  });
});
