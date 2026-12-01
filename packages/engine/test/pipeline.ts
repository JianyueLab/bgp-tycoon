import type { World } from "@bgp-tycoon/core";
import { stepStream } from "../src/rng.ts";
import { makeAses, PLAYER_ASN, type AsPlan } from "../src/world/ases.ts";
import { makeGeo } from "../src/world/geo.ts";
import { assignAddresses } from "../src/world/addressing.ts";
import { makeLinks } from "../src/world/links.ts";
import { makeRouters } from "../src/world/routers.ts";

/** World after the links step: addresses are still placeholders. */
export function throughLinks(seed: string): { world: World; plans: AsPlan[] } {
  const geo = makeGeo(stepStream(seed, "geo"));
  const { plans, relations } = makeAses(stepStream(seed, "ases"), geo);
  const routers = makeRouters(stepStream(seed, "routers"), geo, plans);
  const topo = makeLinks(stepStream(seed, "links"), geo, plans, relations, routers);
  const world: World = { seed, ...geo, ases: plans.map((p) => p.as), relations, ...topo, playerAsn: PLAYER_ASN };
  return { world, plans };
}

/** World after the addressing step: everything except AI configs. */
export function throughAddressing(seed: string): { world: World; plans: AsPlan[] } {
  const { world, plans } = throughLinks(seed);
  return { world: { ...world, routers: assignAddresses(world) }, plans };
}
