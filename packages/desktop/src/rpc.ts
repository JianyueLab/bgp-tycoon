/** Typed request/response RPC between the desktop (main thread) and the simulation worker. */
import { TextError, type Locale, type Text } from "@bgp-tycoon/i18n";
import type {
  Alert, Allocation, Application, AsSet, Bill, BillLine, BusinessView, CatalogueEntry, Contract, Customer, DcAction, DcActResult, DcView, Enquiry, FinanceView, ForecastMonth, GameOver,
  IxMember, IxPortView, IxRequestView, IxSpeed, IxView, MailAction, MonitorView, Order, OrderLine, PnlMonth, Quote, RegistryView, Roa, RouteObject, RouteObjectView, RovStatus, Sample, ServiceTicket, SupplierView,
  SupplierTicketView, SideStory, ScrubbingView, ScrubOrder,
  OkrView,
  MapCity, MapDevice, MapLink, MapSession, MapSite, MapView,
  CarrierRouteView, CarrierView, CircuitEndView, CircuitQuote, CircuitRoute, CircuitSpeed, CircuitView,
  HintLevel, HintView,
  Note,
  SystemTodo, Todo, TodoLink, TodoView,
  IpamEntry, IpamInput, IpamIssue, IpamIssueKind, IpamPurpose, IpamStatus, IpamView,
  CalendarEvent, CalendarView, Reminder,
  ReviewInput, ReviewOption, ReviewResult, ReviewView,
  AsnView, DataRoomView,
  DealView, Financing, FindingKind, FindingOption, Loan, ReportInput, ReportResult, Round,
  BoardMeeting, BoardView, CapexPurpose, CapexRequest, Ending, EndingKind, EndingStats, MetricId, Mood, Rating,
} from "@bgp-tycoon/game";

export type {
  Alert, Allocation, Application, AsSet, Bill, BillLine, BusinessView, CatalogueEntry, Contract, Customer, DcAction, DcActResult, DcView, Enquiry, FinanceView, ForecastMonth, GameOver,
  IxMember, IxPortView, IxRequestView, IxSpeed, IxView, MailAction, MonitorView, Order, OrderLine, PnlMonth, Quote, RegistryView, Roa, RouteObject, RouteObjectView, RovStatus, Sample, ServiceTicket, SupplierView,
  SupplierTicketView, SideStory, ScrubbingView, ScrubOrder,
  OkrView,
  MapCity, MapDevice, MapLink, MapSession, MapSite, MapView,
  CarrierRouteView, CarrierView, CircuitEndView, CircuitQuote, CircuitRoute, CircuitSpeed, CircuitView,
  HintLevel, HintView,
  Note,
  SystemTodo, Todo, TodoLink, TodoView,
  IpamEntry, IpamInput, IpamIssue, IpamIssueKind, IpamPurpose, IpamStatus, IpamView,
  CalendarEvent, CalendarView, Reminder,
  ReviewInput, ReviewOption, ReviewResult, ReviewView,
  AsnView, DataRoomView,
  DealView, Financing, FindingKind, FindingOption, Loan, ReportInput, ReportResult, Round,
  BoardMeeting, BoardView, CapexPurpose, CapexRequest, Ending, EndingKind, EndingStats, MetricId, Mood, Rating,
};

export interface DeviceView {
  id: string;
  hostname: string;
}

export interface MailView {
  id: string;
  /** Messages with the same thread id form one conversation. */
  thread: string;
  /** Game day the message arrived. */
  day: number;
  from: Text;
  to: string;
  subject: Text;
  body: Text;
  read: boolean;
  /** The message's action button (quote form, accept counter-offer, send LOA, open ticket, renew). */
  action?: MailAction;
  /** Story mail in guided mode: the hint levels revealed so far. */
  hint?: HintView;
}

/** What the desktop renders; pushed by the worker after every change. */
export interface View {
  company: string;
  day: number;
  cash: number;
  alert: boolean;
  unreadMail: number;
  devices: DeviceView[];
  /** Every message, in arrival order. */
  mail: MailView[];
  /** Bankrupt: the day loop has stopped. */
  gameOver: boolean;
  /** Guided mode: story mail offers hints. */
  guided: boolean;
  /** Open todos: the player's unchecked ones plus every system todo. */
  openTodos: number;
  /** The player's reminders for today: shown as a tray notice. */
  remindersDue: Reminder[];
  /** The ending screen while it is up (the board's ending, until the player continues in free play). */
  ending: Ending | null;
}

export type Effect =
  /**
   * Run `editor` (vim or nano) on `path`, full-screen in the terminal tab that ran the command; the file may not exist
   * yet, and `""` is a new unnamed buffer. `name` is the file as typed, which the editor shows; `cwd` is the shell's
   * directory, for save-as and insert names; `line`, `col` and `lineNumbers` come from `+N[,C]` and `nano -l`.
   */
  | { kind: "openEditor"; devId: string; path: string; name: string; readOnly: boolean; editor: "vim" | "nano"; cwd: string; line?: number; col?: number; lineNumbers?: true }
  | { kind: "clear" }
  /** The device session ended (`exit`, `logout`). */
  | { kind: "exit" }
  /** Show `text` in the terminal pager (`man`, `less`); `caseless` is less's `-i` (smart case) or `-I` (always). */
  | { kind: "pager"; title: string; text: string; caseless?: "smart" | "always" }
  /** cp/mv/rm -i: show `text` on the terminal line and send the line typed with `shellAnswer`. */
  | { kind: "prompt"; text: string };

export interface ShellResult {
  /** Output lines joined by `\n`; a trailing newline is optional. */
  output: string;
  effects: Effect[];
  /** The session's prompt after the command, e.g. `root@br1:~# `. */
  prompt: string;
  /** The output ends without a newline (`echo -n`): the prompt follows on the same line. */
  noNewline?: boolean;
  /** The line stopped at the editor or pager it opened (the last effect): call `shellContinue` once it is closed. */
  more?: true;
  /** The device's whole history after a typed line and when a session opens. */
  history?: string[];
  /** The device whose prompt now shows, when a device's `ssh` or `exit` changed it. */
  host?: { devId: string; hostname: string };
}

/** Methods the worker exposes (decision 14). Implementations may be sync or async. */
export interface GameApi {
  /** Starts over; `company` is the player's company name (the game defaults it). */
  newGame(seed: number, company?: string): View;
  load(data: string): View;
  save(): string;
  /** Runs one line in a device session; `""` opens the session and returns its prompt. */
  shell(devId: string, sessionId: string, line: string): ShellResult;
  /** Runs the rest of a line that stopped at an editor or pager (`more`), once the player closed it. */
  shellContinue(devId: string, sessionId: string): ShellResult;
  /** Answers the `-i` question a line stopped at; `null` (Ctrl+C) abandons it and the rest of the line. */
  shellAnswer(devId: string, sessionId: string, answer: string | null): ShellResult;
  /** Ends the terminal session (its tab closed). */
  shellClose(devId: string, sessionId: string): void;
  /**
   * Tab completion for `line` (the text left of the cursor): full replacements for its last word —
   * command names for the first word, file paths after it; directories end in `/`.
   */
  complete(devId: string, sessionId: string, line: string): string[];
  readFile(devId: string, path: string): string | null;
  writeFile(devId: string, path: string, content: string): void;
  endDay(): View;
  /** Ends up to `max` days, stopping after a morning that brought new mail, a critical alert or a reminder. */
  skipDays(max: number): View;
  view(): View;
  /** Marks one message read. */
  readMail(id: string): void;
  /** DCIM: DC state with link states, power, tickets, orders and planned maintenance. */
  dcView(): DcView;
  /** DCIM action; local datacenters apply at once (throws when refused), remote ones open a remote hands ticket. */
  dcAct(action: DcAction): DcActResult;
  /** Supplier catalogue with prices. */
  catalogue(): CatalogueEntry[];
  /** Orders items, paid now, delivered to the datacenter inventory in 3 working days. */
  order(dc: string, lines: OrderLine[]): Order;
  /** Monitor: daily samples (last 90 days, oldest first) and alerts. */
  monitorView(): MonitorView;
  /** Acknowledges a firing alert. */
  ackAlert(id: string): void;
  /** Finance: contracts, bills, ledger, monthly P&L, 3-month forecast and the bankruptcy count. */
  financeView(): FinanceView;
  /** Supplier portals: each upstream's transit price list and whether its port is cabled. */
  suppliersView(): SupplierView[];
  /** IX portal: the exchange, its route servers, members and port prices. */
  ixView(): IxView;
  /** Applies for an IX port for a router interface: LAN addresses, route-server sessions, a cross-connect to patch. Throws when refused. */
  ixApplyPort(dev: string, iface: string, speed: IxSpeed): IxView;
  /** Sends an IX member a bilateral peering request (needs a live port); it answers by mail in two working days. */
  ixRequestPeering(asn: number): IxView;
  /** IPAM app: the player's address records and the consistency check against the network. */
  ipamView(): IpamView;
  /** Adds an entry, or edits the one with `id`. Throws on a malformed prefix. */
  ipamSave(entry: IpamInput): IpamEntry;
  ipamRemove(id: string): void;
  /** Records what the network uses and no entry has yet; returns how many were added. */
  ipamImport(): number;
  /** RIR portal: allocations, applications, ROAs, IRR route objects (with RPKI state) and the as-set. */
  registryView(): RegistryView;
  /** Applies for a prefix (family, length, justification); the RIR answers by mail in 3–5 working days. Throws when refused. */
  rirApply(af: 4 | 6, len: number, justification: string): Application;
  /** Answers the RIR's request for more information, optionally asking for another length. */
  rirReply(id: string, justification: string, len?: number): Application;
  /** ROA and IRR changes rebuild the upstream and route server filters at once; each throws when refused. */
  roaAdd(prefix: string, maxLen: number, asn: number): Roa;
  roaRemove(prefix: string, maxLen: number, asn: number): void;
  routeAdd(prefix: string, origin: number): RouteObject;
  routeRemove(prefix: string, origin: number): void;
  /** Replaces the members of the player's as-set. */
  asSetSet(members: number[]): AsSet;
  /** Business: reputation, customers, enquiries and the market price table. */
  businessView(): BusinessView;
  /** Quotes an open or countered enquiry; the customer answers by mail the next working day. Throws on a bad quote. */
  quote(enquiryId: string, q: Quote): Enquiry;
  /** Accepts a customer's counter-offer: signs the contract at once. */
  acceptCounter(enquiryId: string): Contract;
  /** Sends a signed customer's LOA; the datacenter then lists cross-connect `xc-cust-<id>` to order in DCIM. */
  sendLoa(contractId: string): void;
  /** Service tickets, newest first. */
  ticketsView(): ServiceTicket[];
  /** Tickets raised with upstreams and customers, newest first. */
  supplierTickets(): SupplierTicketView[];
  /** Who a supplier ticket can go to: upstreams and connected customers, by id with display name. */
  supplierParties(): { id: string; name: string }[];
  /** Raises a ticket with upstream or customer `party` (its id), optionally for a service ticket; they answer by mail. Throws when not allowed. */
  raiseSupplierTicket(party: string, ticket: string | null, note: string): SupplierTicketView;
  /** Side stories started so far, with how they ended. */
  sideStories(): SideStory[];
  /** Declines a running side story (its offer mail's button). Throws when it has ended. */
  declineSideStory(id: string): void;
  /** Answers a running side story that offers choices (a renewal: `match`, `improve`). Throws for an unknown answer. */
  chooseSideStory(id: string, choice: string): void;
  /** The upstreams' scrubbing price and the player's scrubbing orders, newest first. */
  scrubbingView(): ScrubbingView;
  /** Orders scrubbing of `prefix` from upstream `upstream` (its id) for a week; throws when not allowed. */
  orderScrubbing(upstream: string, prefix: string): ScrubOrder;
  /** Renews a customer contract within 30 days of its end, for another full term. */
  renew(contractId: string): Contract;
  /** OKR app: this quarter's objectives with live progress, and graded quarters. */
  okrView(): OkrView;
  /** Map: sites, devices, links with today's load, player BGP sessions and AS relations. */
  mapView(): MapView;
  /** Reveals the next level of a story message's hint (guided mode); returns that level. */
  revealHint(mailId: string): HintLevel;
  /** Turns guided mode on or off. */
  setGuided(on: boolean): void;
  /** Language of `man` and `--help` in the terminals; the desktop calls it when the locale changes. */
  setLocale(locale: Locale): void;
  /** Notes app: every page, in creation order. */
  notesView(): Note[];
  /** Adds an empty page titled `title`; throws once the notebook is full. */
  noteCreate(title: string): Note;
  /** Replaces a page's title and text (saved with the game); throws when too long. */
  noteUpdate(id: string, title: string, body: string): Note;
  noteDelete(id: string): void;
  /** Todo app: the player's todos and the system todos derived from the game now. */
  todoView(): TodoView;
  /** Adds a todo, optionally linked to a mail, ticket or alert; an open todo with the same link is returned instead. Throws for empty or too long text. */
  todoAdd(text: string, link: TodoLink | null): Todo;
  /** Checks, unchecks or rewords a todo. */
  todoSet(id: string, patch: { text?: string; done?: boolean }): Todo;
  /** Moves a todo to position `index` in the list. */
  todoMove(id: string, index: number): void;
  todoRemove(id: string): void;
  /** Calendar: billing month `month` (default today's) with derived events and the player's reminders. */
  calendarView(month?: number): CalendarView;
  /** Adds a reminder for `day` (today or later). Throws on a past day or an empty or too long note. */
  addReminder(day: number, note: string): Reminder;
  deleteReminder(id: string): void;
  /** Long-haul carrier portals: routes between the player's datacenters, their price lists and the player's circuits; empty before the second city. */
  carrierView(): CarrierView[];
  /** Orders a long-haul circuit from carrier `carrier` (its short name) on `route` (default home to the second city); throws when refused. */
  carrierOrder(carrier: string, speed: CircuitSpeed, route?: CircuitRoute): CarrierView[];
  /** Chapter 5: the post-incident review form (options, timeline days) and its graded result once sent. */
  reviewView(): ReviewView;
  /** Sends the post-incident review; graded at once, answered by mail. Throws when not due or incomplete. */
  submitReview(input: ReviewInput): ReviewResult;
  /** M7: the acquisition target's data room; null before chapter 7. */
  dataRoomView(): DataRoomView | null;
  /** M7 (RIR portal): the ASNs the player holds. */
  rirAsns(): AsnView[];
  /** M7 (RIR portal): returns an acquired ASN; throws while it is in use. */
  asnReturn(asn: number): AsnView[];
  /** M7: the acquisition form (target, valuation, report, offers); null before chapter 7 opens a deal. */
  dealView(): DealView | null;
  /** Files the due-diligence report; graded at once. Throws when filed already. */
  submitReport(input: ReportInput): ReportResult;
  /** Offers a price paid with cash and a bank loan; the seller answers at once, an accepted offer closes. Throws when refused. */
  makeOffer(price: number, financing: Financing): Round;
  /** Repays part or all of a bank loan early, with the interest owed so far. Throws when not possible. */
  repayLoan(id: string, amount: number): Loan;
  /** M7: gives notice on a supplier contract that came with the acquisition; it ends on its last day. Throws for any other. */
  giveNotice(contractId: string): Contract;
  /** Board app: mood, capex limit, meetings, capex requests, the ending and the player's record. */
  boardView(): BoardView;
  /** Asks the board to approve a purchase above the capex limit; it answers by mail. Throws when not needed or not allowed. */
  requestCapex(amount: number, reason: string, purpose?: CapexPurpose): CapexRequest;
  /** Closes the ending screen and goes on in free play. */
  continueFreePlay(): View;
}

export type Method = keyof GameApi;

/** Methods after which the worker pushes a fresh view. */
export const MUTATING: readonly Method[] = [
  "newGame", "load", "shell", "shellContinue", "shellAnswer", "writeFile", "endDay", "skipDays", "readMail", "dcAct", "order", "ackAlert",
  "rirApply", "rirReply", "roaAdd", "roaRemove", "routeAdd", "routeRemove", "asSetSet", "ixApplyPort", "ixRequestPeering",
  "quote", "acceptCounter", "sendLoa", "raiseSupplierTicket", "declineSideStory", "chooseSideStory", "orderScrubbing", "renew",
  "revealHint", "setGuided",
  "noteCreate", "noteUpdate", "noteDelete",
  "todoAdd", "todoSet", "todoMove", "todoRemove",
  "ipamSave", "ipamRemove", "ipamImport",
  "addReminder", "deleteReminder",
  "carrierOrder",
  "submitReview",
  "asnReturn",
  "submitReport", "makeOffer", "repayLoan", "giveNotice",
  "requestCapex", "continueFreePlay",
];

type Impl = { [K in Method]: (...args: Parameters<GameApi[K]>) => ReturnType<GameApi[K]> | Promise<ReturnType<GameApi[K]>> };

export type Client = { [K in Method]: (...args: Parameters<GameApi[K]>) => Promise<ReturnType<GameApi[K]>> } & {
  onView(listener: (view: View) => void): () => void;
};

export type Request = { [K in Method]: { kind: "req"; id: number; method: K; args: Parameters<GameApi[K]> } }[Method];
export type Message =
  | Request
  | { kind: "res"; id: number; ok: true; value: unknown }
  | { kind: "res"; id: number; ok: false; error: string; text?: Text }
  | { kind: "view"; view: View };

/** The subset of MessagePort / Worker / DedicatedWorkerGlobalScope used here. */
export interface Port {
  postMessage(message: Message): void;
  addEventListener(type: "message", listener: (event: MessageEvent<Message>) => void): void;
  /** `error` (the worker threw or failed to load) and `messageerror` (a message could not be decoded). */
  addEventListener(type: "error" | "messageerror", listener: (event: Event) => void): void;
}

const METHODS: readonly Method[] = [
  "newGame", "load", "save", "shell", "shellContinue", "shellAnswer", "shellClose", "complete", "readFile", "writeFile", "endDay", "skipDays", "view", "readMail", "dcView", "dcAct", "catalogue", "order", "monitorView", "ackAlert",
  "financeView", "suppliersView", "ixView", "ixApplyPort", "ixRequestPeering", "registryView", "rirApply", "rirReply", "roaAdd", "roaRemove", "routeAdd", "routeRemove", "asSetSet",
  "businessView", "quote", "acceptCounter", "sendLoa", "ticketsView", "supplierTickets", "supplierParties", "raiseSupplierTicket", "sideStories", "declineSideStory", "chooseSideStory", "scrubbingView", "orderScrubbing", "renew",
  "okrView",
  "mapView",
  "revealHint", "setGuided",
  "ipamView", "ipamSave", "ipamRemove", "ipamImport",
  "setLocale",
  "notesView", "noteCreate", "noteUpdate", "noteDelete",
  "todoView", "todoAdd", "todoSet", "todoMove", "todoRemove",
  "calendarView", "addReminder", "deleteReminder",
  "carrierView", "carrierOrder",
  "reviewView", "submitReview",
  "dataRoomView", "rirAsns", "asnReturn",
  "dealView", "submitReport", "makeOffer", "repayLoan", "giveNotice",
  "boardView", "requestCapex", "continueFreePlay",
];

export function createClient(port: Port): Client {
  let nextId = 1;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  const listeners = new Set<(view: View) => void>();
  /** Set once the worker failed: every pending and later call rejects with it. */
  let broken: Error | null = null;
  const fail = (event: Event) => {
    const detail = event instanceof ErrorEvent && event.message ? `: ${event.message}` : "";
    broken ??= new Error(event.type === "messageerror" ? "the game sent a message that could not be read" : `the game stopped${detail}`);
    for (const p of pending.values()) p.reject(broken);
    pending.clear();
  };
  port.addEventListener("error", fail);
  port.addEventListener("messageerror", fail);
  port.addEventListener("message", (event) => {
    const msg = event.data;
    if (msg.kind === "view") {
      for (const l of listeners) l(msg.view);
    } else if (msg.kind === "res") {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.value);
      else p.reject(msg.text ? new TextError(msg.text) : new Error(msg.error));
    }
  });
  const call = (method: Method, args: unknown[]) =>
    new Promise<unknown>((resolve, reject) => {
      if (broken) return reject(broken);
      const id = nextId++;
      pending.set(id, { resolve, reject });
      port.postMessage({ kind: "req", id, method, args } as Request);
    });
  const client = {
    onView(listener: (view: View) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  } as Record<string, unknown>;
  for (const m of METHODS) client[m] = (...args: unknown[]) => call(m, args);
  return client as Client;
}

/** Serves `impl` on `port`; pushes `view` after mutating calls. */
export function serve(port: Port, impl: Impl): void {
  port.addEventListener("message", async (event) => {
    const msg = event.data;
    if (msg.kind !== "req") return;
    let value: unknown;
    try {
      const fn = impl[msg.method] as (...a: unknown[]) => unknown;
      value = await fn.apply(impl, msg.args);
    } catch (e) {
      port.postMessage({ kind: "res", id: msg.id, ok: false, error: e instanceof Error ? e.message : String(e), ...(e instanceof TextError && { text: e.text }) });
      return;
    }
    port.postMessage({ kind: "res", id: msg.id, ok: true, value });
    if (!MUTATING.includes(msg.method)) return;
    try {
      port.postMessage({ kind: "view", view: await impl.view() });
    } catch (e) {
      console.error("view push failed", e);
    }
  });
}
