import { describe, expect, test } from "bun:test";
import { LOCAL_PREF, TRANSIT_PRICE } from "@bgp-tycoon/sim";
import { newGame, playedGame } from "./fixture.ts";
import { buyCities, MBPS_STEPS, peeringCandidates, POLICY_ORDER, peeringRows, policyRows, transitOffers, transitRows, upgradeSteps } from "./peers.ts";

describe("transitOffers", () => {
  test("only tier-1/tier-2 present in a player PoP city, priced with transitPriceFactor", () => {
    const g = newGame();
    const w = g.world;
    const view = g.view;
    const offers = transitOffers(w, view);
    const expected = w.ases
      .filter((a) => (a.kind === "tier1" || a.kind === "tier2") && a.cities.some((c) => view.pops.includes(c)))
      .map((a) => a.asn);
    expect(offers.map((o) => o.asn)).toEqual(expected);
    for (const o of offers) expect(o.price).toBe(TRANSIT_PRICE[o.kind]);

    const war = transitOffers(w, { ...view, transitPriceFactor: 800 });
    for (const o of war) expect(o.price).toBe(Math.trunc((TRANSIT_PRICE[o.kind] * 800) / 1000));
  });

  test("a new PoP adds its providers; providers already linked are left out", () => {
    const g = playedGame();
    const offers = transitOffers(g.world, g.view);
    expect(offers.some((o) => o.asn === g.provider)).toBe(false);
    const linked = [g.provider, g.peer];
    const inCity = g.world.ases.filter((a) => (a.kind === "tier1" || a.kind === "tier2") && a.cities.includes(g.city) && !linked.includes(a.asn));
    expect(offers.some((o) => o.asn === g.peer)).toBe(false);
    for (const a of inCity) expect(offers.map((o) => o.asn)).toContain(a.asn);
  });

  test("buyCities is the provider's cities intersected with player PoPs", () => {
    const g = playedGame();
    const w = g.world;
    for (const o of transitOffers(w, g.view)) {
      const prov = w.ases.find((a) => a.asn === o.asn)!;
      const expected = g.view.pops.filter((c) => prov.cities.includes(c));
      expect(buyCities(w, g.view, o.asn)).toEqual(expected);
      expect(o.cities).toEqual(expected);
    }
    expect(buyCities(w, g.view, w.playerAsn)).toEqual([]);
  });
});

describe("transit and peering rows", () => {
  test("transitRows: player transit links with cost estimate and upgrade steps", () => {
    const g = playedGame();
    const rows = transitRows(g.world, g.view);
    expect(rows.map((r) => r.link)).toEqual([g.transitLink]);
    const r = rows[0]!;
    const lv = g.view.links[g.transitLink]!;
    expect(r).toMatchObject({ asn: g.provider, city: g.city, capacity: 1000, commit: 1000, load: lv.load, util: lv.util });
    expect(r.cityName).toBe(g.world.cities[g.city]!.name);
    expect(r.monthlyCost).toBe(Math.max(lv.commit, lv.load) * lv.price);
    expect(r.upgrades).toEqual([2000, 4000, 8000, 16000, 32000, 64000, 100000]);

    g.act({ type: "cancelLink", link: g.transitLink });
    expect(transitRows(g.world, g.view)).toEqual([]);
  });

  test("upgradeSteps doubles up to 100000", () => {
    expect(upgradeSteps(100)).toEqual([200, 400, 800, 1600, 3200, 6400, 12800, 25600, 51200, 100000]);
    expect(upgradeSteps(60000)).toEqual([100000]);
    expect(upgradeSteps(100000)).toEqual([]);
    expect(MBPS_STEPS).toEqual([100, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000]);
  });

  test("peeringRows: player p2p links with IX", () => {
    const g = playedGame();
    const rows = peeringRows(g.world, g.view);
    expect(rows.map((r) => r.link)).toEqual([g.peerLink]);
    expect(rows[0]).toMatchObject({ asn: g.peer, ix: g.ix, ixName: g.world.ixes[g.ix]!.name });
  });

  test("peeringCandidates: ASes at member IXes without a link, most willing first; tier-1s never peer", () => {
    const g = playedGame();
    const w = g.world;
    const cands = peeringCandidates(w, g.view);
    const ixCity = w.ixes[g.ix]!.city;
    const expected = w.ases
      .filter((a) => a.kind !== "player" && a.cities.includes(ixCity) && a.asn !== g.peer && a.asn !== g.provider)
      .map((a) => a.asn);
    expect(cands.map((c) => c.asn).sort((x, y) => x - y)).toEqual(expected);
    const ranks = cands.map((c) => POLICY_ORDER.indexOf(c.policyLabel));
    expect(ranks).toEqual([...ranks].sort((x, y) => x - y));
    expect(cands.at(-1)!.policyLabel).toBe("never peers");
    expect(cands.every((c) => c.ix === g.ix)).toBe(true);
    for (const c of cands) expect(c.policyLabel).toBe(c.kind === "tier1" ? "never peers" : c.policy);
    expect(cands.some((c) => c.kind === "tier1")).toBe(true);

    expect(peeringCandidates(w, { ...g.view, ixMemberships: [] })).toEqual([]);
  });
});

describe("policyRows", () => {
  test("effective local-pref, prepend and MED per live player link", () => {
    const g = playedGame();
    g.act({ type: "setSessionPolicy", link: g.transitLink, prepend: 2 });
    const rows = policyRows(g.world, g.view);
    expect(rows.map((r) => r.link)).toEqual([g.transitLink, g.peerLink]);
    expect(rows[0]).toMatchObject({ asn: g.provider, rel: "provider", localPref: LOCAL_PREF.provider, prepend: 2, med: 0 });
    expect(rows[1]).toMatchObject({ asn: g.peer, rel: "peer", localPref: LOCAL_PREF.peer, prepend: 0, med: 0 });
  });
});
