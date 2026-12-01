import { describe, expect, test } from "bun:test";
import { POP_CAPEX } from "@bgp-tycoon/sim";
import { newGame, playedGame } from "./fixture.ts";
import { cityModel } from "./city.ts";

const ORDER = ["tier1", "tier2", "eyeball", "content", "bad"];

describe("cityModel", () => {
  test("lists ASes present by kind then ASN, without the player", () => {
    const g = newGame();
    const w = g.world;
    for (const city of w.cities) {
      const m = cityModel(w, g.view, city.id);
      const expected = w.ases
        .filter((a) => a.kind !== "player" && a.cities.includes(city.id))
        .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.asn - b.asn)
        .map((a) => a.asn);
      expect(m.ases.map((a) => a.asn)).toEqual(expected);
      expect(m.name).toBe(city.name);
      expect(m.population).toBe(city.population);
    }
  });

  test("home: has a PoP, cannot build or close", () => {
    const g = newGame();
    const home = g.world.ases.find((a) => a.asn === g.world.playerAsn)!.home;
    const m = cityModel(g.world, g.view, home);
    expect(m).toMatchObject({ isHome: true, hasPop: true, canBuildPop: false, canClosePop: false, popCost: POP_CAPEX });
  });

  test("build PoP needs cash and no PoP; a built PoP can be closed", () => {
    const g = newGame();
    const w = g.world;
    const target = w.ixes[0]!.city;
    const fresh = cityModel(w, g.view, target);
    expect(fresh).toMatchObject({ hasPop: false, canBuildPop: true, canClosePop: false, canJoinIx: false, canLeaveIx: false });
    expect(fresh.ix).toEqual({ id: 0, name: w.ixes[0]!.name, member: false });

    expect(cityModel(w, { ...g.view, cash: POP_CAPEX - 1 }, target).canBuildPop).toBe(false);
    expect(cityModel(w, { ...g.view, cash: POP_CAPEX }, target).canBuildPop).toBe(true);

    g.act({ type: "buildPop", city: target });
    const built = cityModel(w, g.view, target);
    expect(built).toMatchObject({ hasPop: true, isHome: false, canBuildPop: false, canClosePop: true, canJoinIx: true });
  });

  test("IX membership flips join/leave", () => {
    const g = playedGame();
    const m = cityModel(g.world, g.view, g.city);
    expect(m.ix?.member).toBe(true);
    expect(m.canJoinIx).toBe(false);
    expect(m.canLeaveIx).toBe(true);
  });

  test("a city without an IX has ix null", () => {
    const g = newGame();
    const w = g.world;
    const city = w.cities.find((c) => !w.ixes.some((x) => x.city === c.id))!;
    expect(cityModel(w, g.view, city.id).ix).toBeNull();
  });
});
