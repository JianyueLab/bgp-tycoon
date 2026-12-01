import type { AsKind } from "@bgp-tycoon/core";

export const CITY_NAMES = [
  "Aldmere", "Brightwater", "Corvel", "Dunhollow", "Eastreach", "Fenwick",
  "Galeport", "Highmoor", "Ironvale", "Juniper", "Kestrel Bay", "Lowfield",
  "Marrow", "Northgate", "Oakshade", "Port Selm", "Quarry Hill", "Redcliff",
] as const;

export const AS_PREFIXES = [
  "Aster", "Basalt", "Cinder", "Delta", "Ember", "Flux", "Granite", "Helix", "Ion", "Jade",
  "Krypton", "Lumen", "Meridian", "Nimbus", "Onyx", "Pulse", "Quartz", "Radian", "Sable",
  "Tidal", "Umber", "Vector", "Wren", "Xenon", "Yonder", "Zephyr",
] as const;

export const AS_SUFFIX: Record<Exclude<AsKind, "player">, readonly string[]> = {
  tier1: ["Global", "Backbone", "Carrier"],
  tier2: ["Networks", "Transit", "Telecom"],
  eyeball: ["Broadband", "Fiber", "Cable"],
  content: ["Cloud", "Media", "CDN"],
  hosting: ["Hosting", "Servers", "Compute"],
  bad: ["Bulletproof", "Solutions", "Offshore"],
};

export const PLAYER_NAME = "Your Network";

/** First three letters of a city name, lowercased: the hostname city tag. */
export function city3(name: string): string {
  return name.slice(0, 3).toLowerCase();
}

/** AS name lowercased with spaces removed: the hostname AS tag. */
export function asSlug(name: string): string {
  return name.toLowerCase().replaceAll(" ", "");
}
