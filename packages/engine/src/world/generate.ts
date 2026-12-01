import type { World } from "@bgp-tycoon/core";
import { stepStream } from "../rng.ts";
import { assignAddresses } from "./addressing.ts";
import { makeAses, PLAYER_ASN } from "./ases.ts";
import { withConfigs } from "./configs/ai.ts";
import { makeGeo } from "./geo.ts";
import { makeLinks } from "./links.ts";
import { makeRouters } from "./routers.ts";

/** Seeded router-level world: geo → ases → routers → links → addressing → AI configs. */
export function generateWorld(seed: string): World {
  const geo = makeGeo(stepStream(seed, "geo"));
  const { plans, relations } = makeAses(stepStream(seed, "ases"), geo);
  const routers = makeRouters(stepStream(seed, "routers"), geo, plans);
  const topo = makeLinks(stepStream(seed, "links"), geo, plans, relations, routers);
  const world: World = { seed, ...geo, ases: plans.map((p) => p.as), relations, ...topo, playerAsn: PLAYER_ASN };
  const addressed: World = { ...world, routers: assignAddresses(world) };
  return { ...addressed, routers: withConfigs(addressed) };
}
