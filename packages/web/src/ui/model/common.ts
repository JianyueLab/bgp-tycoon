import type { As, Link, World } from "@bgp-tycoon/sim";
import type { View } from "../../protocol.ts";

/** asn -> AS. */
export function asMap(world: World): Map<number, As> {
  return new Map(world.ases.map((a) => [a.asn, a]));
}

export function cityName(world: World, id: number): string {
  return world.cities[id]?.name ?? `city ${id}`;
}

/** The player's links that are not removed, by id. A link the view has not caught up with counts as live. */
export function livePlayerLinks(world: World, view: View): Link[] {
  const P = world.playerAsn;
  return world.links.filter((l) => (l.a === P || l.b === P) && view.links[l.id]?.status !== "removed");
}
