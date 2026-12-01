import { expect, test } from "bun:test";
import { checkAddressing, checkLinks } from "../../test/invariants.ts";
import { throughAddressing } from "../../test/pipeline.ts";
import { withConfigs } from "./configs/ai.ts";
import { generateWorld } from "./generate.ts";

const SEEDS = ["2026-12-01", "alpha", "beta", "gamma", "delta"];

test("generateWorld is deterministic", () => {
  for (const seed of SEEDS) expect(generateWorld(seed)).toEqual(generateWorld(seed));
  expect(generateWorld("alpha")).not.toEqual(generateWorld("beta"));
});

test("generateWorld is the staged pipeline plus configs and passes every invariant", () => {
  for (const seed of SEEDS) {
    const world = generateWorld(seed);
    const { world: staged, plans } = throughAddressing(seed);
    expect(world).toEqual({ ...staged, routers: withConfigs(staged) });
    checkLinks(world, plans);
    checkAddressing(world);
    expect(world.seed).toBe(seed);
    expect(world.playerAsn).toBe(64512);
    expect(world.routers.length).toBeGreaterThanOrEqual(150);
    expect(world.routers.length).toBeLessThanOrEqual(250);
  }
});
