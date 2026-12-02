import { describe, expect, test } from "bun:test";
import type { Router, World } from "@bgp-tycoon/core";
import { applyAction } from "./actions.ts";
import { createEngine, type Engine } from "./engine.ts";
import { orientationFacts } from "./orientation.ts";
import { serialize } from "./serialize.ts";
import { addOffer, cityOf, home, kindOf } from "./testkit.ts";

const SEED = "orientation-0";

function providerNear(w: World, r: Router): number {
  return w.ases.find((a) => a.kind === "tier1" && w.routers.some((x) => x.asn === a.asn && cityOf(w, x) === cityOf(w, r)))!.asn;
}

/** Normal: applies the minimal draft, orders transit and returns the draft with the transit snippet uncommented. */
function normalWithTransit(e: Engine): { h: Router; provider: number; text: string } {
  const h = home(e);
  const minimal = e.state.drafts[h.id]!;
  applyAction(e, { type: "applyConfig", router: h.id, text: minimal });
  const provider = providerNear(e.state.world, h);
  applyAction(e, { type: "orderTransit", provider, router: h.id, portMbps: 10_000, commitMbps: 1000 });
  return { h, provider, text: minimal + e.state.drafts[h.id]!.slice(minimal.length).replace(/^# ?/gm, "") };
}

describe("orientationFacts", () => {
  test("Easy: the home router is configured from the start; transit and customer sessions are generated, Established and filtered", () => {
    const e = createEngine(SEED, "easy");
    const h = home(e);
    expect(orientationFacts(e)).toEqual({ configured: [h.id], transit: [], customers: [] });
    const provider = providerNear(e.state.world, h);
    applyAction(e, { type: "orderTransit", provider, router: h.id, portMbps: 10_000, commitMbps: 1000 });
    const facts = orientationFacts(e);
    expect(facts.transit).toHaveLength(1);
    expect(facts.transit[0]!.provider).toBe(provider);
    expect(facts.transit[0]!.sessions.length).toBeGreaterThan(0);
    expect(facts.transit[0]!.sessions.some((x) => x.established)).toBe(true);

    const w = e.state.world;
    const eyeball = w.ases.find((a) => kindOf(w, a.asn) === "eyeball" && w.routers.some((r) => r.asn === a.asn && cityOf(w, r) === cityOf(w, h)))!;
    const offer = addOffer(e, eyeball.asn, cityOf(w, h));
    applyAction(e, { type: "acceptOffer", offer: offer.id, router: h.id });
    const cust = orientationFacts(e).customers;
    expect(cust).toHaveLength(1);
    expect(cust[0]!.asn).toBe(eyeball.asn);
    expect(cust[0]!.sessions.length).toBeGreaterThan(0);
    expect(cust[0]!.sessions.every((x) => !x.importAll)).toBe(true);
  });

  test("Normal: nothing is configured until the draft is applied; the transit session counts once it is in the applied config", () => {
    const e = createEngine(SEED, "normal");
    expect(orientationFacts(e).configured).toEqual([]);
    const { h, provider, text } = normalWithTransit(e);
    expect(orientationFacts(e).configured).toEqual([h.id]);
    expect(orientationFacts(e).transit).toEqual([{ router: h.id, provider, sessions: [] }]);
    applyAction(e, { type: "applyConfig", router: h.id, text });
    const sessions = orientationFacts(e).transit[0]!.sessions;
    expect(sessions.map((x) => x.proto).every((p) => p.startsWith(`up_${provider}_`))).toBe(true);
    expect(sessions).toHaveLength(2);
    expect(sessions.every((x) => x.established && !x.importAll)).toBe(true);
  });

  test("a session importing all is reported; the helper does not change the state", () => {
    const e = createEngine(SEED, "normal");
    const { h, text } = normalWithTransit(e);
    applyAction(e, { type: "applyConfig", router: h.id, text: text.replace(/import filter import_up_\d+_eth\d+_4;/, "import all;") });
    const before = serialize(e.state);
    const sessions = orientationFacts(e).transit[0]!.sessions;
    expect(sessions.filter((x) => x.importAll)).toHaveLength(1);
    expect(serialize(e.state)).toBe(before);
  });
});
