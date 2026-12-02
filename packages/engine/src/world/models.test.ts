import { expect, test } from "bun:test";
import { ROUTER_MODELS } from "./models.ts";

test("router models match the spec", () => {
  expect(ROUTER_MODELS).toEqual({
    small: { id: "small", ports10g: 8, ports100g: 0, fastPortMbps: 100_000, maxRoutes: 50_000, powerW: 150, priceCents: 800_000 },
    medium: { id: "medium", ports10g: 24, ports100g: 4, fastPortMbps: 100_000, maxRoutes: 500_000, powerW: 450, priceCents: 4_000_000 },
    large: { id: "large", ports10g: 0, ports100g: 48, fastPortMbps: 400_000, maxRoutes: 2_000_000, powerW: 1500, priceCents: 18_000_000 },
  });
});
