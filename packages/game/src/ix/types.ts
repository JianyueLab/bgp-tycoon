/** M5 Task 3 (IX): the player's port and peering requests, stored in `GameState.ix`. */

export type IxSpeed = "10G" | "100G";

/** The player's IX port: applied for in the portal, live once its cross-connect is patched to the router. */
export interface IxPort {
  speed: IxSpeed;
  /** Player router and interface the port is for. */
  dev: string;
  iface: string;
  /** Host number of the player's addresses on the peering LAN. */
  host: number;
  /** Cross-connect the datacenter delivers for the port. */
  xc: string;
  /** Supplier contract for the port fee. */
  contract: string;
  /** Day of the application and day the port went live (null until then). */
  applied: number;
  live: number | null;
}

/** Why a member declined: the player's network is too small for it, or it does not peer openly at all. */
export type IxDecline = "small" | "restrictive";

/** A bilateral peering request the player sent to a member. */
export interface IxRequest {
  asn: number;
  day: number;
  /** Working day the member answers. */
  answerDay: number;
  status: "pending" | "accepted" | "declined";
  reason: IxDecline | null;
}

/**
 * Chapter 4 (join the IX): 0 not started, 1 apply for a port, 2 patch its cross-connect, 3 route-server sessions with
 * import filters, 4 two bilateral sessions, 5 peering preferred over transit by local-pref, 6 peering share held for
 * `SHARE_DAYS` days, 7 done (the savings mail is out).
 */
export type ChapterStep = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface IxState {
  port: IxPort | null;
  requests: IxRequest[];
  story: ChapterStep;
}

export const emptyIx = (): IxState => ({ port: null, requests: [], story: 0 });
