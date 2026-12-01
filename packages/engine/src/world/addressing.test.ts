import { expect, test } from "bun:test";
import { formatIp } from "@bgp-tycoon/core";
import { checkAddressing } from "../../test/invariants.ts";
import { throughAddressing } from "../../test/pipeline.ts";

const SEEDS = Array.from({ length: 10 }, (_, i) => `addr-${i}`);

test("same seed gives the same addresses", () => {
  expect(throughAddressing("a")).toEqual(throughAddressing("a"));
});

test("addresses are unique, sourced per decision 8, and every non-lo interface has a link-local", () => {
  for (const seed of SEEDS) checkAddressing(throughAddressing(seed).world);
});

test("loopbacks skip the all-zeros address of the infrastructure range", () => {
  const { world } = throughAddressing("lo");
  const first = world.routers.find((r) => r.asn === 64600)!;
  expect(formatIp(first.loopback4)).toMatch(/\.0\.1$/);
  expect(formatIp(first.loopback6)).toEndWith("::1");
});
