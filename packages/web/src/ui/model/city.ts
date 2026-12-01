import { POP_CAPEX, type AsKind, type PeeringPolicy, type World } from "@bgp-tycoon/sim";
import type { View } from "../../protocol.ts";

export type AiKind = Exclude<AsKind, "player">;

/** Display order of AS kinds (decision 1). */
export const KIND_ORDER: readonly AiKind[] = ["tier1", "tier2", "eyeball", "content", "bad"];

export interface CityAs {
  asn: number;
  name: string;
  kind: AiKind;
  policy: PeeringPolicy;
}

export interface CityModel {
  id: number;
  name: string;
  population: number;
  /** The city's IX, if any, and whether the player is a member. */
  ix: { id: number; name: string; member: boolean } | null;
  /** ASes with a PoP here, player excluded, ordered by KIND_ORDER then ASN. */
  ases: CityAs[];
  hasPop: boolean;
  isHome: boolean;
  /** Build cost in cents. */
  popCost: number;
  canBuildPop: boolean;
  canClosePop: boolean;
  canJoinIx: boolean;
  canLeaveIx: boolean;
}

/** City panel (decision 1). Player PoPs come from `view.pops`; `world` is not re-sent on buildPop/closePop. */
export function cityModel(world: World, view: View, cityId: number): CityModel {
  const city = world.cities[cityId];
  if (!city) throw new RangeError(`cityModel: unknown city ${cityId}`);
  const home = world.ases.find((a) => a.asn === world.playerAsn)?.home;
  const ixRec = world.ixes.find((x) => x.city === cityId);
  const member = ixRec !== undefined && view.ixMemberships.includes(ixRec.id);
  const ases: CityAs[] = [];
  for (const a of world.ases)
    if (a.kind !== "player" && a.cities.includes(cityId)) ases.push({ asn: a.asn, name: a.name, kind: a.kind, policy: a.policy });
  ases.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.asn - b.asn);
  const hasPop = view.pops.includes(cityId);
  const isHome = cityId === home;
  return {
    id: city.id,
    name: city.name,
    population: city.population,
    ix: ixRec ? { id: ixRec.id, name: ixRec.name, member } : null,
    ases,
    hasPop,
    isHome,
    popCost: POP_CAPEX,
    canBuildPop: !hasPop && view.cash >= POP_CAPEX,
    canClosePop: hasPop && !isHome,
    canJoinIx: ixRec !== undefined && hasPop && !member,
    canLeaveIx: member,
  };
}
