import { describe, expect, test } from "bun:test";
import { describeLink, formatMoney } from "./format.ts";
import { createGame } from "./game/state.ts";
import type { Link } from "./types.ts";

describe("formatMoney", () => {
  test("whole dollars with thousands separators", () => {
    expect(formatMoney(0)).toBe("$0");
    expect(formatMoney(100)).toBe("$1");
    expect(formatMoney(99_900)).toBe("$999");
    expect(formatMoney(100_000)).toBe("$1,000");
    expect(formatMoney(1_200_000)).toBe("$12,000");
    expect(formatMoney(12_345_678_900)).toBe("$123,456,789");
  });

  test("negative amounts put the sign before the dollar", () => {
    expect(formatMoney(-325_000)).toBe("-$3,250");
    expect(formatMoney(-100)).toBe("-$1");
  });

  test("cents are truncated toward zero", () => {
    expect(formatMoney(199)).toBe("$1");
    expect(formatMoney(-199)).toBe("-$1");
    expect(formatMoney(-99)).toBe("$0");
  });

  test("rejects non-integers", () => {
    expect(() => formatMoney(Number.NaN)).toThrow(RangeError);
  });
});

describe("describeLink", () => {
  const s = createGame("format");
  const w = s.world;
  const P = w.playerAsn;
  const [x, y] = w.ases.filter((a) => a.asn !== P);
  const ix = w.ixes[0];
  const city = w.cities[0];
  if (!x || !y || !ix || !city) throw new Error("world too small");
  const ixCity = w.cities[ix.city]?.name;
  const add = (l: Omit<Link, "id" | "capacityMbps">): number => {
    const id = w.links.length;
    w.links.push({ id, capacityMbps: 1000, ...l });
    return id;
  };

  test("player links read from the player's side", () => {
    expect(describeLink(s, add({ a: x.asn, b: P, rel: "p2c", city: city.id, ix: null }))).toBe(`transit from ${x.name} in ${city.name}`);
    expect(describeLink(s, add({ a: P, b: x.asn, rel: "p2c", city: city.id, ix: null }))).toBe(`customer ${x.name} in ${city.name}`);
    expect(describeLink(s, add({ a: P, b: x.asn, rel: "p2p", city: ix.city, ix: ix.id }))).toBe(`peering with ${x.name} at ${ix.name}`);
    expect(describeLink(s, add({ a: x.asn, b: P, rel: "p2p", city: ix.city, ix: null }))).toBe(`peering with ${x.name} in ${ixCity}`);
  });

  test("other links name both ends", () => {
    expect(describeLink(s, add({ a: x.asn, b: y.asn, rel: "p2c", city: city.id, ix: null }))).toBe(
      `transit from ${x.name} to ${y.name} in ${city.name}`,
    );
    expect(describeLink(s, add({ a: x.asn, b: y.asn, rel: "p2p", city: ix.city, ix: ix.id }))).toBe(
      `peering between ${x.name} and ${y.name} at ${ix.name}`,
    );
  });

  test("unknown link falls back to its id", () => {
    expect(describeLink(s, -1)).toBe("link -1");
  });
});
