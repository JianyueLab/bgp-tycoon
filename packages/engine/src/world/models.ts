import type { RouterModel, RouterModelId } from "@bgp-tycoon/core";

/** Phase 1 router models (spec §2). Prices in cents. */
export const ROUTER_MODELS: Record<RouterModelId, RouterModel> = {
  small: { id: "small", ports10g: 8, ports100g: 0, fastPortMbps: 100_000, maxRoutes: 50_000, powerW: 150, priceCents: 800_000 },
  medium: { id: "medium", ports10g: 24, ports100g: 4, fastPortMbps: 100_000, maxRoutes: 500_000, powerW: 450, priceCents: 4_000_000 },
  large: { id: "large", ports10g: 0, ports100g: 48, fastPortMbps: 400_000, maxRoutes: 2_000_000, powerW: 1500, priceCents: 18_000_000 },
};
