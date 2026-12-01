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

export const AS_SUFFIX: Record<string, readonly string[]> = {
  tier1: ["Global", "Backbone", "Carrier"],
  tier2: ["Networks", "Transit", "Telecom"],
  eyeball: ["Broadband", "Fiber", "Cable"],
  content: ["Cloud", "Media", "CDN"],
  bad: ["Hosting", "Bulletproof", "Solutions"],
};
