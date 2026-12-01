import { UNLOCK_BLACKHOLE_TICK, UNLOCK_ROV_TICK, type World } from "@bgp-tycoon/sim";
import { calendar } from "../../calendar.ts";
import type { View } from "../../protocol.ts";
import { asMap, cityName } from "./common.ts";

export interface CustomerRow {
  asn: number;
  name: string;
  link: number;
  city: number;
  cityName: string;
  commit: number;
  load: number;
  /** ‰ of capacity. */
  util: number;
  /** 0..1000. */
  satisfaction: number;
  /** Tick signed. */
  since: number;
  /** Prefix filter on (the session accepts only the customer's prefix). */
  filtered: boolean;
  blackholed: boolean;
}

/** Customers tab table (decision 3), ascending ASN. */
export function customerRows(world: World, view: View): CustomerRow[] {
  const ases = asMap(world);
  return view.customers
    .map((c) => {
      const lv = view.links[c.link];
      const city = world.links[c.link]?.city ?? -1;
      return {
        asn: c.asn,
        name: ases.get(c.asn)?.name ?? `AS${c.asn}`,
        link: c.link,
        city,
        cityName: cityName(world, city),
        commit: lv?.commit ?? 0,
        load: lv?.load ?? 0,
        util: lv?.util ?? 0,
        satisfaction: c.satisfaction,
        since: c.since,
        filtered: view.sessions[c.link]?.allowPrefixes !== undefined,
        blackholed: view.blackholed.includes(c.asn),
      };
    })
    .sort((a, b) => a.asn - b.asn);
}

/** Why a locked feature is disabled: the unlock year and the event that unlocks it early. */
export function lockText(feature: keyof View["unlocked"]): string {
  if (feature === "blackhole") return `Unlocks in year ${calendar(UNLOCK_BLACKHOLE_TICK).year} or after the first DDoS`;
  return `Unlocks in year ${calendar(UNLOCK_ROV_TICK).year} or after the first hijack`;
}
