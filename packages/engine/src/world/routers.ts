import type { AsKind, Router, RouterModelId } from "@bgp-tycoon/core";
import { shuffled, type RngState } from "../rng.ts";
import type { AsPlan } from "./ases.ts";
import { byPopulation, type Geo } from "./geo.ts";
import { asSlug, city3 } from "./names.ts";

export const ROUTER_MODEL_OF: Record<AsKind, RouterModelId> = { tier1: "large", tier2: "medium", eyeball: "small", content: "small", hosting: "small", bad: "small", player: "medium" };

/** Core routers for transit networks, border routers for everyone else. */
export function routerRole(kind: AsKind): "cr" | "br" {
  return kind === "tier1" || kind === "tier2" ? "cr" : "br";
}

/** Routers per present city: one each, plus a second in a tier 1's two most populous cities. */
export function routersPerCity(plan: AsPlan, geo: Geo): Map<number, number> {
  const out = new Map<number, number>(plan.cities.map((c) => [c, 1]));
  if (plan.as.kind === "tier1") {
    for (const c of byPopulation(geo.cities.filter((c) => plan.cities.includes(c.id))).slice(0, 2)) out.set(c.id, 2);
  }
  return out;
}

/**
 * Routers in AS order, then city id, then index within the city. Addresses are placeholders until
 * addressing; interfaces and configs are filled by later steps.
 */
export function makeRouters(r: RngState, geo: Geo, plans: readonly AsPlan[]): Router[] {
  const routers: Router[] = [];
  for (const plan of plans) {
    const slug = asSlug(plan.as.name);
    for (const [cityId, count] of routersPerCity(plan, geo)) {
      const city = geo.cities[cityId];
      if (!city) throw new Error(`no city ${cityId}`);
      const dcs = shuffled(r, geo.datacenters.filter((d) => d.city === cityId));
      for (let k = 0; k < count; k++) {
        routers.push({
          id: routers.length,
          hostname: `${routerRole(plan.as.kind)}${k + 1}.${city3(city.name)}.${slug}`,
          asn: plan.as.asn,
          datacenter: (dcs[k % dcs.length] as (typeof dcs)[number]).id,
          model: ROUTER_MODEL_OF[plan.as.kind],
          loopback4: { af: 4, v: 0 },
          loopback6: { af: 6, v: 0n },
          interfaces: [],
          configs: { "bird.conf": "" },
        });
      }
    }
  }
  return routers;
}
