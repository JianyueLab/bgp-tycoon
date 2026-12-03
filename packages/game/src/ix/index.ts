/** M5 Task 3: the IX: fabric, route servers and members on the network core, and the member portal. */
export { addIx, fabricId, lanHost, memberId, PLAYER_FABRIC_PORT, playerHost, routeServerConf, rsAddrs, rsId } from "./model.ts";
export { applyPort, externalTraffic, IX_PORTS, IX_XC_TO, ixFlows, ixMorning, ixSite, ixView, peeringShare, requestPeering, type IxMember, type IxPortView, type IxRequestView, type IxView } from "./portal.ts";
export { emptyIx, type IxDecline, type IxPort, type IxRequest, type IxSpeed, type IxState } from "./types.ts";
