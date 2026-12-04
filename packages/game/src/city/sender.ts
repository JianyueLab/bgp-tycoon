import type { Text } from "@bgp-tycoon/i18n";
import { byCast, byTeam } from "../cast.ts";
import type { GameState } from "../state.ts";

/** Sender and signed body of a mail from datacenter `site`'s staff: the home duty manager, or a remote site's NOC. */
export function dcSender(s: GameState, site: string | null | undefined, body: Text): { from: Text; body: Text } {
  const city = s.city2;
  if (city && site === city.names.site) return byTeam({ name: city.names.dc.operator, domain: city.names.dc.domain }, "noc", body);
  // M7: the acquired company's site, once it is the player's.
  const acq = s.acq?.owned !== null ? s.acq?.names : undefined;
  if (acq && site === acq.site) return byTeam({ name: acq.dc.operator, domain: acq.dc.domain }, "noc", body);
  return byCast(s, "dcDuty", body);
}

/** Display name of datacenter `site`; the home datacenter when `site` is absent. */
export const dcNameOf = (s: GameState, site: string | undefined): string => s.dc.datacenters.find((d) => d.id === (site ?? s.names.site))?.name ?? s.names.dc.name;
