import type { Text } from "@bgp-tycoon/i18n";
import type { IpAddr, LimitDir, Roa, RunningConfig, Topology } from "@bgp-tycoon/net";
import type { VxState } from "@bgp-tycoon/persona";
import type { DcState, Feed, InventoryItem, Ticket } from "./dc/index.ts";
import type { RegistryState } from "./registry/registry.ts";
import type { MonitorState } from "./monitor/monitor.ts";
import type { FinanceState } from "./finance/index.ts";
import type { BusinessState } from "./business/types.ts";
import type { OkrState } from "./okr/types.ts";
import type { GuidedState } from "./hints.ts";
import type { WorldNames } from "./world/names.ts";
import type { IxState } from "./ix/types.ts";
import type { FaultsState } from "./faults/types.ts";
import type { SideState } from "./side/types.ts";
import type { NotesState } from "./notes/index.ts";
import type { TodoState } from "./todo/index.ts";
import type { IpamState } from "./ipam/index.ts";
import type { AgendaState } from "./agenda/index.ts";
import type { Ch6State, CityState } from "./city/types.ts";
import type { DdosState } from "./ddos/types.ts";
import type { Ch5State } from "./ch5/types.ts";
import type { AcqState } from "./acq/types.ts";
import type { DealState, Loan } from "./deal/types.ts";
import type { BoardState } from "./board/types.ts";
import type { Ch7State } from "./ch7/types.ts";

/**
 * Bumped when the saved shape changes; `load` refuses other versions. 5: player-facing text is `Text` (`{key, params}`).
 * 6: seeded world names (`names`), real-style identifiers, the cast. 7: v27.2.0 (RPKI caches, route limits, chapters 5
 * and 6, the second city, scrubbing). 8: v27.3.0 (the acquisition target, the deal and loans, the board, chapter 7,
 * contract notice). 9: v27.6.0 (BIRD exports to the kernel only through `protocol kernel`; version 8 saves gain one on
 * load).
 */
export const STATE_VERSION = 9;

/** A device the player logs into. Files and the applied config are the whole device state. */
export interface PlayerDevice {
  id: string;
  hostname: string;
  persona: "linux-bird" | "vendor-x";
  fs: Record<string, string>;
  /** Running config from the last successful apply (`networkctl reload`, `birdc configure`, vendor-x `commit`). */
  applied: RunningConfig | null;
  /** M4 Task 3 (vendor-x): committed and candidate configuration, commit history; only on `vendor-x` devices. */
  vx?: VxState;
  /** Game day the device was first racked (`uptime`); absent in saves before v27.4.0, read as day 1. */
  installedDay?: number;
}

/** A device the game configures and the player never sees: an upstream, its remote Internet, an IX route server, member or fabric. */
export interface AiDevice {
  id: string;
  /** `acquired`: M7, a device of the acquisition target (its routers until the transfer, its customers and upstream). */
  role: "upstream" | "remote" | "routeserver" | "customer" | "member" | "fabric" | "acquired";
  config: RunningConfig;
}

export interface World {
  topology: Topology;
  devices: PlayerDevice[];
  /** Player devices out of their rack (DCIM `uninstall`): not on the network; files and applied config wait for re-install. */
  stored?: PlayerDevice[];
  ai: AiDevice[];
}

export interface Mail {
  id: string;
  /** Messages with the same thread id form one conversation. */
  thread: string;
  /** Game day the message arrived. */
  day: number;
  /** Sender: display name and address. */
  from: Text;
  to: string;
  subject: Text;
  body: Text;
  read: boolean;
  /** A button the Mail app shows on this message (M3). */
  action?: MailAction;
  /** Story step whose guided-mode hint the Mail app offers on this message (M4 Task 5). */
  hint?: string;
}

/** What a mail's action button does; each maps to one engine method. */
export type MailAction =
  | { kind: "quote"; enquiry: string }
  | { kind: "acceptCounter"; enquiry: string }
  | { kind: "sendLoa"; contract: string }
  | { kind: "ticket"; ticket: string }
  | { kind: "renew"; contract: string }
  /** M5 Task 2: raise a ticket with an upstream or customer (`raiseSupplierTicket`); the form is the desktop's. */
  | { kind: "supplierTicket"; party: string }
  /** M5 Task 5: decline a running side story (`declineSideStory`). */
  | { kind: "sideStory"; story: string }
  /** M6 chapter 5: the post-incident review form (`submitReview`). */
  | { kind: "review" }
  /** M7 Task 2: the acquisition's due-diligence report and offer form (`submitReport`, `makeOffer`). */
  | { kind: "deal" };

/** One cash movement; costs are negative. */
export interface LedgerEntry {
  day: number;
  label: Text;
  amount: number;
  /** Set on bill and invoice entries: the bill id, so the P&L counts it in its service month (M3 Task 2). */
  bill?: string;
  /** Capital (opening capital, injections): not revenue in the P&L (M3 Task 2). */
  capital?: boolean;
  /** Equipment bought (an order of devices, optics, cables): capital expenditure, left out of the OKR gross margin (M4 Task 6). */
  capex?: boolean;
}

/**
 * The story (M1 plan decision 11, M2 plan decision 7). `step` is the objective in progress:
 * 2 session with the first upstream, 3 traceroute, 4 second upstream preferred by local-pref,
 * 5 M1 done (M2 starts next morning), 6 rack the second router, 7 OSPF and iBGP, 8 second upstream moved to it,
 * 9 waiting for the A-feed maintenance, 10 done.
 */
export interface Scenario {
  step: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
  /** Day of the planned A-feed maintenance, once announced. */
  maintenanceDay: number | null;
  /** Player devices that lost power on the maintenance day. */
  hit: string[];
}

/** Plain serialisable game state (plan decision 10); saves are its encoding (`codec.ts`). */
export interface GameState {
  version: number;
  seed: number;
  /** M5: the seeded city, datacenter, IX, upstreams, the player's resources and story identifiers. */
  names: WorldNames;
  company: string;
  day: number;
  /** Dollars. */
  cash: number;
  world: World;
  mail: Mail[];
  scenario: Scenario;
  ledger: LedgerEntry[];
  dc: DcState;
  /** Seeded random streams; each persists its own state so outcomes survive save and load. */
  rng: { remoteHands: { state: number } };
  tickets: Ticket[];
  orders: Order[];
  /** Planned PDU maintenance: the feed is down for that day. */
  maintenance: Maintenance[];
  monitor: MonitorState;
  /** M3 Task 1: RIR allocations and applications, ROAs, IRR objects. */
  registry: RegistryState;
  /** M3 Task 2 (finance): contracts, bills, bankruptcy count and game-over flag. */
  finance: FinanceState;
  /** M3 business: customers, enquiries, service tickets, reputation, the M3 story. */
  business: BusinessState;
  /** M4 Task 1 (OKRs): the quarter in progress and graded history. */
  okr: OkrState;
  /** M4 Task 5: guided mode and the hint levels revealed. */
  guided: GuidedState;
  /** M5 Task 3 (IX): the player's port and peering requests. */
  ix: IxState;
  /** M5 Task 2 (faults): real faults in the network, their schedule, and tickets raised with suppliers and customers. */
  faults: FaultsState;
  /** M5 Task 5 (side stories): stories started so far and how they ended. */
  side: SideState;
  /** M5 Notes app: the player's own pages of text. */
  notes: NotesState;
  /** The player's own todos, in their order (the Todo app); system todos are derived, not saved. */
  todos: TodoState;
  /** M5 IPAM app: the player's address records (prefix, purpose, assigned to, status). */
  ipam: IpamState;
  /** M5 Calendar app: the player's reminders (events are derived, not saved). */
  agenda: AgendaState;
  /** M6 chapter 5, the big incident: the incident, the steps done and the review. */
  ch5: Ch5State;
  /** M6 Task 3: the second city (remote datacenter, its upstream, carriers, long-haul circuits); null until chapter 6 unlocks it. */
  city2: CityState | null;
  /** M6 Task 4: chapter 6 (second city): its step, the dual-homed customer and the long-haul cut. */
  ch6: Ch6State;
  /** M6 Task 5: scrubbing orders bought from upstreams (DDoS mitigation). */
  ddos: DdosState;
  /**
   * M6: ROAs each router holds from an RPKI cache it synchronised with, as of its last update. `lostDay`: the day the
   * cache was lost (null while it is up); the ROAs stay until the cache's expire time has passed since then.
   */
  rpkiCarry: RpkiHeld[];
  /** M6: what route limits did to the player's BGP sessions: flap counts, and the sessions they keep down. */
  bgpLimits: BgpLimitHeld[];
  /** M7 Task 1: the acquisition target (routers, customers, upstream, data room, flaws); null until chapter 7 unlocks it. */
  acq: AcqState | null;
  /** M7 Task 2: the acquisition (target, due-diligence report, offers, closing); null until chapter 7 opens it. */
  deal: DealState | null;
  /** M7 Task 2: bank loans, repaid or not. */
  loans: Loan[];
  /** M7 Task 4: board meetings, capex requests, the final review and the ending. */
  board: BoardState;
  /** M7 Task 3: chapter 7, the acquisition and its migration. */
  ch7: Ch7State;
}

export interface BgpLimitHeld {
  dev: string;
  /** The session's name on the device (BIRD protocol, vendor-x neighbor session). */
  name: string;
  /** Times a route limit took the session down. */
  flaps: number;
  /**
   * While the session is down for its limit: which one, how many times in a row, the day it last tripped, the
   * restart delay (seconds; null: BIRD's error wait, retried the next morning) and a fingerprint of the device's
   * configuration then. A configuration change brings the session back.
   */
  down: { dir: LimitDir; action: "restart" | "disable"; trips: number; day: number; idle: number | null; conf: string } | null;
}

export interface RpkiHeld {
  dev: string;
  /** The cache session's name on the device, and where it connects. */
  name: string;
  remote: IpAddr;
  port: number;
  sessionId: number;
  serial: number;
  roas: Roa[];
  lostDay: number | null;
}

export interface OrderLine {
  item: InventoryItem;
  qty: number;
}

export interface Order {
  id: string;
  dc: string;
  lines: OrderLine[];
  /** Dollars. */
  total: number;
  dueDay: number;
  delivered: boolean;
}

export interface Maintenance {
  rack: string;
  feed: Feed;
  day: number;
}
