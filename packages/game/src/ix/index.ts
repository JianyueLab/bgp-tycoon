/** M5 Tasks 3–4: the IX (fabric, route servers and members on the network core, the member portal) and chapter 4. */
import type { GameState } from "../state.ts";
import { portMorning } from "./portal.ts";
import { chapterMorning } from "./story.ts";

export { addIx, fabricId, lanHost, memberId, PLAYER_FABRIC_PORT, playerHost, routeServerConf, rsAddrs, rsId } from "./model.ts";
export { applyPort, externalTraffic, IX_PORTS, IX_XC_TO, ixFlows, ixSite, ixView, peeringShare, requestPeering, type IxMember, type IxPortView, type IxRequestView, type IxView } from "./portal.ts";
export { BILATERAL_TARGET, chapterCheck, SHARE_DAYS, SHARE_TARGET } from "./story.ts";
export { emptyIx, type ChapterStep, type IxDecline, type IxPort, type IxRequest, type IxSpeed, type IxState } from "./types.ts";

/** Morning: chapter 4 may start; the port may go live; members answer peering requests. */
export function ixMorning(s: GameState): void {
  chapterMorning(s);
  portMorning(s);
}
