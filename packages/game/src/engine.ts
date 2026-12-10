import { TextError, tx, type Locale } from "@bgp-tycoon/i18n";
import { FILTER_LOG_CAP, type NetState } from "@bgp-tycoon/net";
import { appendLog, BIRD_LOG, birdEvents, completeShell, continueShell, disableAfterErrors, hostnameOf, kernelWarning, netView, newSession, newVxSession, prompt, resumeShell, runShell, runVx, vxComplete, vxFilePath, vxPrompt, writeProblem, writeText, type Effect, type LinuxHost, type ListItem, type PromptResume, type ShellResult, type ShellSession, type VxSession } from "@bgp-tycoon/persona";
import { vendorxMorning, vxDevice } from "./vendorx.ts";
import { decodeState, encodeState } from "./codec.ts";
import { closeDay, STARTING_CASH } from "./day.ts";
import { provisioning, send, welcome } from "./mail.ts";
import { checkScenario, morning, onPower, onTrace } from "./scenario.ts";
import { catalogue, dcAct, dcView, initialDc, morningPhysical, placeOrder, settlePhysical, type CatalogueEntry, type DcActResult, type DcView } from "./physical.ts";
import type { DcAction } from "./dc/index.ts";
import { ackAlert, emptyMonitor, monitorDay, type Alert, type Sample } from "./monitor/monitor.ts";
import { emptyFinance, financeMorning, forecast, profitAndLoss, signTransit, type Bill, type Contract, type ForecastMonth, type GameOver, type PnlMonth } from "./finance/index.ts";
import { STATE_VERSION, type OrderLine, type Order, type GameState, type LedgerEntry, type Mail, type PlayerDevice } from "./state.ts";
import { newWorld, synthetic } from "./world.ts";
import { DEFAULT_COMPANY, newNames } from "./world/names.ts";
import { newRegistry, regenerateFilters, registryMorning } from "./registry/index.ts";
import { publishRpki, syncRpkiCarry } from "./rpki/index.ts";
import { clearSession, enableProtocol, syncBgpLimits } from "./limits.ts";
import { registryFinanceApi, type RegistryFinanceApi } from "./api-registry-finance.ts";
import { mapView, type MapView } from "./api-map.ts";
import { acceptCounter, businessCheck, businessMorning, businessView, customerFlows, newBusiness, quote, renew, sendLoa, ticketsView, type BusinessView, type Enquiry, type ServiceTicket } from "./business/index.ts";
import { faultsStrike, faultSynthetic, marginalPorts, newFaults, raiseSupplierTicket, supplierParties, supplierTicketsView, worldNet, type SupplierTicketView } from "./faults/index.ts";
import { chooseSideStory, declineSideStory, newSide, sideStoriesView, type SideStory } from "./side/index.ts";
import { newDdos, orderScrubbing, scrubbingView, type ScrubbingView, type ScrubOrder } from "./ddos/index.ts";
import { emptyIpam, ipamImport, ipamRemove, ipamSave, ipamView, type IpamEntry, type IpamInput, type IpamView } from "./ipam/index.ts";
import { addReminder, calendarView, deleteReminder, newAgenda, remindersDue, type CalendarView, type Reminder } from "./agenda/index.ts";
import type { Quote } from "./finance/index.ts";
import { emptyOkr, okrMorning, okrView, type OkrView } from "./okr/index.ts";
import { hintView, newGuided, revealHint, type HintLevel, type HintView } from "./hints.ts";
import { addIx, applyPort, emptyIx, ixFlows, ixMorning, ixView, requestPeering, type IxSpeed, type IxView } from "./ix/index.ts";
import { createNote, deleteNote, newNotes, notesView, updateNote, type Note } from "./notes/index.ts";
import { carrierViews, chapter6Morning, cityFlows, cityMorning, citySynthetic, emptyCh6, orderCircuit, type CarrierView, type CircuitRoute, type CircuitSpeed } from "./city/index.ts";
import { addTodo, emptyTodos, moveTodo, openTodos, removeTodo, setTodo, todoView, type Todo, type TodoLink, type TodoView } from "./todo/index.ts";
import { ch5Morning, ch5Trace, emptyCh5, reviewView, submitReview, type ReviewInput, type ReviewResult, type ReviewView } from "./ch5/index.ts";
import { acqFlows, acqShellDevices, acqSynthetic, dataRoomView, returnAsn, rirAsns, type AsnView, type DataRoomView } from "./acq/index.ts";
import { ch7Morning, ch7Sla, emptyCh7 } from "./ch7/index.ts";
import { dealMorning, dealView, giveNotice, makeOffer, noticeable, repayLoan, submitReport, type DealView, type Financing, type Loan, type ReportInput, type ReportResult, type Round } from "./deal/index.ts";
import { acqStaffMorning } from "./acq/staff.ts";
import { boardHalted, boardMorning, boardView, continueFreePlay, emptyBoard, pendingEnding, requestCapex, type BoardView, type CapexPurpose, type CapexRequest, type Ending } from "./board/index.ts";

/** A message as the desktop sees it: the story hint's revealed levels instead of its id (M4 Task 5). */
export type MailItem = Omit<Mail, "hint"> & { hint?: HintView };

/** What the desktop renders (the desktop's `View`). */
export interface GameView {
  company: string;
  day: number;
  cash: number;
  alert: boolean;
  unreadMail: number;
  devices: { id: string; hostname: string }[];
  /** Every message, in arrival order. */
  mail: MailItem[];
  /** Bankrupt: the day loop has stopped. */
  gameOver: boolean;
  /** Guided mode: story mail offers hints (M4 Task 5). */
  guided: boolean;
  /** Open todos: the player's unchecked ones plus every system todo (the tray's count). */
  openTodos: number;
  /** M5 Calendar: the player's reminders for today (the tray notice). */
  remindersDue: Reminder[];
  /** M7 Task 4: the ending screen while it is up (until the player continues in free play); null otherwise. */
  ending: Ending | null;
}

export type GameEffect =
  | { kind: "openEditor"; devId: string; path: string; name: string; readOnly: boolean; editor: "vim" | "nano"; cwd: string; line?: number; col?: number; lineNumbers?: true }
  | { kind: "clear" }
  | { kind: "exit" }
  /** Show `text` in the terminal pager (`man`, `less`); `caseless` is less's `-i`/`-I`. */
  | { kind: "pager"; title: string; text: string; caseless?: "smart" | "always" }
  /** cp/mv/rm -i: show `text` and read a line for `shellAnswer`. */
  | { kind: "prompt"; text: string };

export interface GameShellResult {
  output: string;
  effects: GameEffect[];
  /** The session's prompt after the command. */
  prompt: string;
  /** The output ends without a newline (`echo -n`): the prompt follows on the same line. */
  noNewline?: boolean;
  /** The line stopped at the editor or pager it opened (the last effect): `shellContinue` runs the rest once it is closed. */
  more?: true;
  /** The device's whole history after a typed line (and when a session opens): the terminal's Up and Down use it. */
  history?: string[];
  /** The device whose prompt now shows, when `ssh` or `exit` changed it. */
  host?: { devId: string; hostname: string };
}

/** The simulation behind the desktop's worker RPC (implements the desktop's `GameApi`). */
export interface GameEngine extends RegistryFinanceApi {
  /** A new game; `company` names the player's company (default `DEFAULT_COMPANY`). */
  newGame(seed: number, company?: string): GameView;
  load(data: string): GameView;
  save(): string;
  /** Runs one line in a device session; `""` opens the session and returns its prompt. */
  shell(devId: string, sessionId: string, line: string): GameShellResult;
  /** Runs the rest of the line an editor or pager stopped (`more`), once it is closed; empty when there is none. */
  shellContinue(devId: string, sessionId: string): GameShellResult;
  /** Answers the `-i` question a line stopped at (a `prompt` effect) and runs the rest; `null` (Ctrl+C) drops it, status 130. */
  shellAnswer(devId: string, sessionId: string, answer: string | null): GameShellResult;
  /** Ends a terminal's session (the tab closed). */
  shellClose(devId: string, sessionId: string): void;
  /** Completions of the last word of `line`: command names for the first word, paths (directories end in `/`) after it. */
  complete(devId: string, sessionId: string, line: string): string[];
  readFile(devId: string, path: string): string | null;
  /** Throws the file system's reason for paths the player may not write (`Read-only file system`, `No such file or directory`, `Is a directory`). */
  writeFile(devId: string, path: string, content: string): void;
  endDay(): GameView;
  /** Ends up to `max` days, stopping after a morning that brought new mail, a critical alert or a reminder. */
  skipDays(max: number): GameView;
  view(): GameView;
  readMail(id: string): void;
  /** DCIM: the DC state with link states, power and open work. */
  dcView(): DcView;
  /** DCIM action: applied at once in a local datacenter, a remote hands ticket in a remote one. */
  dcAct(action: DcAction): DcActResult;
  catalogue(): CatalogueEntry[];
  /** Orders items for delivery to a datacenter's inventory. */
  order(dc: string, lines: OrderLine[]): Order;
  monitorView(): MonitorView;
  /** Acknowledges a firing alert. */
  ackAlert(id: string): void;
  financeView(): FinanceView;
  /** Business: reputation, customers, enquiries and the market price table. */
  businessView(): BusinessView;
  /** Quotes an open or countered enquiry; the customer answers by mail the next working day. */
  quote(enquiryId: string, q: Quote): Enquiry;
  /** Accepts a customer's counter-offer: the contract is signed at once. */
  acceptCounter(enquiryId: string): Contract;
  /** Mail action: sends a signed customer's LOA; the datacenter adds its cross-connect `xc-cust-<id>` to order in DCIM. */
  sendLoa(contractId: string): void;
  /** Service tickets, newest first. */
  ticketsView(): ServiceTicket[];
  /** M5 Task 2: tickets raised with upstreams and customers, newest first. */
  supplierTickets(): SupplierTicketView[];
  /** M5 Task 6: who a supplier ticket can go to (upstreams, connected customers), with display names. */
  supplierParties(): { id: string; name: string }[];
  /**
   * M5 Task 2: raises a ticket with upstream or customer `party` (its id) about a problem on their side, optionally
   * for service ticket `ticket`; they answer by mail. Throws for an unknown party or one with a ticket still open.
   */
  raiseSupplierTicket(party: string, ticket: string | null, note: string): SupplierTicketView;
  /** M5 Task 5: side stories started so far, with how they ended. */
  sideStories(): SideStory[];
  /** M5 Task 5 (mail action): declines a running side story. */
  declineSideStory(id: string): void;
  /** M6 Task 5 (mail action): answers a running side story that offers choices (a renewal: match, improve). */
  chooseSideStory(id: string, choice: string): void;
  /** M6 Task 5 (supplier portal): the upstreams' scrubbing price and the player's orders. */
  scrubbingView(): ScrubbingView;
  /** M6 Task 5 (supplier portal): orders scrubbing of `prefix` from upstream `upstream` (its id); throws when not allowed. */
  orderScrubbing(upstream: string, prefix: string): ScrubOrder;
  /** Mail action: renews a customer contract within 30 days of its end, for another full term. */
  renew(contractId: string): Contract;
  /** M4 Task 1: this quarter's objectives with live progress, and graded quarters. */
  okrView(): OkrView;
  /** M4 map: sites, devices, links with today's load, player BGP sessions and AS relations. */
  mapView(): MapView;
  /** M4 Task 5: reveals the next level of a story message's hint (guided mode); returns that level. */
  revealHint(mailId: string): HintLevel;
  /** M4 Task 5: turns guided mode on or off. */
  setGuided(on: boolean): void;
  /** M5 Task 3: the IX portal: exchange, route servers, members, the player's port, peering requests and share. */
  ixView(): IxView;
  /** Applies for an IX port for a router interface: LAN addresses, route-server sessions, a cross-connect to order. */
  ixApplyPort(dev: string, iface: string, speed: IxSpeed): IxView;
  /** Sends a member a bilateral peering request (needs a live port); it answers by mail in two working days. */
  ixRequestPeering(asn: number): IxView;
  /** IPAM app: the player's address records and the consistency check against the network. */
  ipamView(): IpamView;
  /** Adds an IPAM entry, or edits the one with `id`; throws on a malformed prefix or an unknown id. */
  ipamSave(entry: IpamInput): IpamEntry;
  ipamRemove(id: string): void;
  /** Records what the network uses (interfaces, BGP neighbours, customer assignments, RIR allocations) that no entry has yet; returns how many were added. */
  ipamImport(): number;
  /** Language of `man` and `--help` in every terminal; not part of the save. */
  setLocale(locale: Locale): void;
  /** M5 Notes app: every page, in creation order. */
  notesView(): Note[];
  /** Adds an empty page; throws once the notebook is full. */
  noteCreate(title: string): Note;
  /** Replaces a page's title and text; throws when too long. */
  noteUpdate(id: string, title: string, body: string): Note;
  noteDelete(id: string): void;
  /** The Todo app: the player's todos and the system todos derived from the game now. */
  todoView(): TodoView;
  /** Adds a todo, optionally linked to a mail, ticket or alert; an open todo with the same link is returned instead. */
  todoAdd(text: string, link: TodoLink | null): Todo;
  /** Checks, unchecks or rewords a todo. */
  todoSet(id: string, patch: { text?: string; done?: boolean }): Todo;
  /** Moves a todo to position `index` in the list. */
  todoMove(id: string, index: number): void;
  todoRemove(id: string): void;
  /** M5 Calendar: billing month `month` (default today's) with derived events and reminders. */
  calendarView(month?: number): CalendarView;
  /** Adds a reminder for `day` (today or later); throws on a past day or an empty or long note. */
  addReminder(day: number, note: string): Reminder;
  deleteReminder(id: string): void;
  /** M6 Task 3: the long-haul carriers' portals (empty until the second city is unlocked). */
  carrierView(): CarrierView[];
  /** Orders a long-haul circuit from carrier `short` on `route` (default home to the second city); throws when refused. */
  carrierOrder(carrier: string, speed: CircuitSpeed, route?: CircuitRoute): CarrierView[];
  /** M6 chapter 5: the post-incident review form: options, the timeline's days, and the graded review once sent. */
  reviewView(): ReviewView;
  /** Sends the post-incident review: graded at once, with the CTO's and the finance lead's answers by mail. */
  submitReview(input: ReviewInput): ReviewResult;
  /** M7 Task 1: the acquisition target's data room (financials, customers, contracts, diagram); null before chapter 7. */
  dataRoomView(): DataRoomView | null;
  /** M7 Task 1 (RIR portal): the ASNs the player holds. */
  rirAsns(): AsnView[];
  /** M7 Task 1 (RIR portal): returns an acquired ASN; throws while it is in use. */
  asnReturn(asn: number): AsnView[];
  /** M7 Task 2: the acquisition form (target, valuation, report, offers); null before chapter 7 opens a deal. */
  dealView(): DealView | null;
  /** Files the due-diligence report: graded at once against the target's real flaws. */
  submitReport(input: ReportInput): ReportResult;
  /** Offers `price` paid with `financing` (cash plus a bank loan); the seller answers at once and an accepted offer closes. */
  makeOffer(price: number, financing: Financing): Round;
  /** Repays `amount` dollars of a bank loan early, with the interest owed so far. */
  repayLoan(id: string, amount: number): Loan;
  /** M7 Task 3: gives notice on a supplier contract that came with the acquisition (Finance, Contracts). */
  giveNotice(contractId: string): Contract;
  /** M7 Task 4: the board's mood, capex limit, meetings, capex requests, the ending and the player's record. */
  boardView(): BoardView;
  /** Asks the board to approve a purchase above the capex limit; it answers by mail. Throws when not needed or not allowed. */
  requestCapex(amount: number, reason: string, purpose?: CapexPurpose): CapexRequest;
  /** Closes the ending screen and goes on in free play; throws before an ending. */
  continueFreePlay(): GameView;
}

/** What the Finance app shows. */
export interface FinanceView {
  contracts: Contract[];
  bills: Bill[];
  ledger: LedgerEntry[];
  pnl: PnlMonth[];
  forecast: ForecastMonth[];
  /** Consecutive mornings below zero so far, out of `BANKRUPTCY_DAYS`. */
  belowZeroDays: number;
  gameOver: GameOver | null;
  /** M7 Task 2: bank loans, repaid or not. */
  loans: Loan[];
  /** M7 Task 3: contract ids the player may give notice on (supplier contracts bought with the acquisition). */
  noticeable: string[];
}

/** What the Monitor app shows: up to 90 daily samples (oldest first) and current and recent alerts. */
export interface MonitorView {
  samples: Sample[];
  alerts: Alert[];
}

/** The longest company name a new game accepts. */
export const COMPANY_MAX = 60;

export function newState(seed: number, company: string = DEFAULT_COMPANY): GameState {
  const name = company.trim().replace(/\s+/g, " ").slice(0, COMPANY_MAX) || DEFAULT_COMPANY;
  const names = newNames(seed, name);
  const state: GameState = {
    version: STATE_VERSION,
    seed,
    names,
    company: name,
    day: 1,
    cash: STARTING_CASH,
    world: newWorld(names),
    mail: [],
    scenario: { step: 2, maintenanceDay: null, hit: [] },
    ledger: [{ day: 1, label: tx("ledger.opening"), amount: STARTING_CASH, capital: true }],
    dc: initialDc(names),
    rng: { remoteHands: { state: (seed ^ 0x9e3779b9) >>> 0 } },
    tickets: [],
    orders: [],
    maintenance: [],
    monitor: emptyMonitor(),
    registry: newRegistry({ asn: names.asn, prefixes: [names.prefix4, names.prefix6], seed }),
    finance: emptyFinance(),
    business: newBusiness(seed),
    okr: emptyOkr(seed),
    guided: newGuided(),
    ix: emptyIx(),
    faults: newFaults(seed),
    side: newSide(),
    notes: newNotes(),
    todos: emptyTodos(),
    ipam: emptyIpam(),
    agenda: newAgenda(),
    city2: null,
    ch6: emptyCh6(),
    ddos: newDdos(),
    rpkiCarry: [],
    bgpLimits: [],
    ch5: emptyCh5(),
    acq: null,
    deal: null,
    loans: [],
    board: emptyBoard(),
    ch7: emptyCh7(),
  };
  addIx(state.world, names);
  regenerateFilters(state.world, state.registry);
  publishRpki(state);
  settlePhysical(state);
  send(state, welcome(state));
  send(state, provisioning(state, names.upstreams[0]!));
  signTransit(state, names.upstreams[0]!);
  return state;
}

function viewOf(s: GameState): GameView {
  return {
    company: s.company,
    day: s.day,
    cash: s.cash,
    alert: s.monitor.alerts.some((a) => a.state === "firing"),
    gameOver: s.finance.gameOver !== null,
    guided: s.guided.on,
    openTodos: openTodos(s),
    unreadMail: s.mail.filter((m) => !m.read).length,
    // M7: the acquisition target's routers can be logged into (read-only) before the transfer.
    devices: [...s.world.devices, ...acqShellDevices(s)].map((d) => ({ id: d.id, hostname: d.hostname })),
    mail: s.mail.map((m) => {
      const { hint: _, ...rest } = m;
      const hint = s.guided.on ? hintView(s, m) : undefined;
      return hint ? { ...rest, hint } : rest;
    }),
    remindersDue: remindersDue(s),
    ending: pendingEnding(s),
  };
}

export function createGame(): GameEngine {
  let state: GameState | null = null;
  let net: NetState | null = null;
  let sessions = new Map<string, ShellSession>();
  let locale: Locale = "en";
  /** M4 Task 3: CLI sessions on vendor-x devices, keyed like `sessions`. */
  let vxSessions = new Map<string, VxSession>();
  /** Per session, the rest of a line an editor or pager stopped; `shellContinue` runs it, a new line drops it. */
  let paused = new Map<string, ListItem[]>();
  /** Per session, the `-i` question its last line stopped at; `shellAnswer` resumes it, a new line drops it. */
  let asking = new Map<string, PromptResume>();
  /** Per device, the history every session on it shares (like `~/.bash_history`). */
  let histories = new Map<string, string[]>();
  const keyOf = (devId: string, sessionId: string): string => `${devId}\0${sessionId}`;
  const historyOf = (devId: string): string[] => {
    let h = histories.get(devId);
    if (!h) histories.set(devId, (h = []));
    return h;
  };

  const current = (): GameState => {
    if (!state) throw new TextError(tx("error.noGame"));
    return state;
  };
  const deviceOf = (devId: string): PlayerDevice => {
    const d = current().world.devices.find((x) => x.id === devId) ?? acqShellDevices(current()).find((x) => x.id === devId);
    if (!d) throw new TextError(tx("error.noDevice", { dev: devId }));
    return d;
  };
  const hostOf = (d: PlayerDevice): LinuxHost => ({
    ifaces: current().world.topology.devices.find((x) => x.id === d.id)?.ifaces ?? [],
    fs: d.fs,
    applied: d.applied,
  });
  const sessionOf = (devId: string, sessionId: string): ShellSession => {
    const key = keyOf(devId, sessionId);
    let s = sessions.get(key);
    if (!s) {
      s = newSession(locale, hostnameOf(deviceOf(devId).fs).split(".")[0]);
      s.history = historyOf(devId);
      // The terminal answers -i questions.
      s.interactive = true;
      sessions.set(key, s);
    }
    s.locale = locale;
    return s;
  };
  const vxSessionOf = (devId: string, sessionId: string): VxSession => {
    const key = keyOf(devId, sessionId);
    let s = vxSessions.get(key);
    if (!s) vxSessions.set(key, (s = { ...newVxSession(), history: historyOf(devId) }));
    return s;
  };
  /** Devices a terminal can log in to: the player's, and the acquisition target's routers during due diligence. */
  const shellDevices = (): PlayerDevice[] => [...current().world.devices, ...acqShellDevices(current())];
  /** The device `ssh [user@]host` means: its full host name, short host name or id, as on the workstation. */
  const resolveDevice = (target: string): PlayerDevice | undefined => {
    const name = target.slice(target.indexOf("@") + 1);
    return shellDevices().find((d) => d.hostname === name || d.id === name || d.hostname.split(".")[0] === name);
  };

  /** One level of a terminal's ssh stack. */
  interface Level {
    devId: string;
    sessionId: string;
  }
  /** Per terminal (keyed by the session the workstation opened), its ssh levels; the last reads the keyboard. */
  let stacks = new Map<string, Level[]>();
  const levelsOf = (devId: string, sessionId: string): Level[] => {
    const key = keyOf(devId, sessionId);
    let levels = stacks.get(key);
    if (!levels) stacks.set(key, (levels = [{ devId, sessionId }]));
    return levels;
  };
  const dropLevel = (l: Level): void => {
    const key = keyOf(l.devId, l.sessionId);
    sessions.delete(key);
    vxSessions.delete(key);
    paused.delete(key);
    asking.delete(key);
  };
  const hostView = (l: Level) => ({ devId: l.devId, hostname: deviceOf(l.devId).hostname });
  /** A level's prompt and a copy of its device's history (opening its session when needed). */
  const levelView = (l: Level): { prompt: string; history: string[] } => {
    const device = deviceOf(l.devId);
    if (device.persona === "vendor-x") {
      const session = vxSessionOf(l.devId, l.sessionId);
      return { prompt: vxPrompt(vxDevice(current(), device), session), history: [...session.history] };
    }
    const session = sessionOf(l.devId, l.sessionId);
    return { prompt: prompt(hostOf(device), session), history: [...session.history] };
  };
  /** BIRD devices reconfigured since the network was last computed: their filters' prints are written once. */
  let printsDue = new Set<string>();
  /**
   * Per BIRD device, the state log lines the last computed network implied; only new ones are written to its log.
   * Event lines (a limit taking a session down) are written each time they happen.
   */
  let logged = new Map<string, Set<string>>();
  const birdLines = (s: GameState, n: NetState): Map<string, { state: Set<string>; events: string[]; prints: string[] }> =>
    new Map(
      s.world.devices
        .filter((d) => d.persona === "linux-bird")
        .map((d) => {
          const { state, events, prints } = birdEvents(d.applied, netView(n, d.id));
          return [d.id, { state: new Set(state), events, prints }];
        }),
    );
  /**
   * The network after `disable after error` on the player's BIRD routers (Resolution 22): while a computation leaves a
   * protocol with the option in error, it is disabled and the network recomputed. Each computation's route-limit trips
   * are remembered and its event lines kept, as BIRD logs them before it disables the protocol; `lines`: the last one's.
   */
  const settled = (s: GameState) => {
    const events = new Map<string, string[]>();
    for (;;) {
      const n = worldNet(s);
      syncBgpLimits(s, n);
      const lines = birdLines(s, n);
      for (const [id, l] of lines) events.set(id, [...(events.get(id) ?? []), ...l.events]);
      let disabled = false;
      for (const d of s.world.devices) {
        if (d.persona !== "linux-bird" || d.applied === null) continue;
        const host: LinuxHost = { ifaces: s.world.topology.devices.find((x) => x.id === d.id)?.ifaces ?? [], fs: d.fs, applied: d.applied };
        if (disableAfterErrors(host, netView(n, d.id))) {
          d.applied = host.applied;
          disabled = true;
        }
      }
      // Each round disables at least one more protocol, so this ends.
      if (!disabled) return { n, lines, events };
    }
  };
  /**
   * The computed network; recomputed after configs or cabling change. Routers remember their RPKI caches' ROAs and
   * what route limits did to their sessions, and log what BIRD would.
   */
  const network = (): NetState => {
    if (net) return net;
    const s = current();
    const { n, lines, events } = settled(s);
    syncRpkiCarry(s, n);
    for (const d of s.world.devices) {
      const got = lines.get(d.id);
      if (!got) continue;
      const prints = printsDue.has(d.id) ? got.prints.slice(0, FILTER_LOG_CAP) : [];
      const fresh = [...(events.get(d.id) ?? []), ...prints, ...[...got.state].filter((l) => !logged.get(d.id)?.has(l))];
      if (fresh.length > 0) appendLog(d.fs, BIRD_LOG, fresh);
    }
    printsDue = new Set();
    logged = new Map([...lines].map(([id, l]) => [id, l.state]));
    return (net = n);
  };
  /** Switches to `s` only once its view and network have been built, so a bad save leaves the current game intact. */
  const reset = (s: GameState): GameView => {
    const v = viewOf(s);
    const { n, lines } = settled(s);
    // A BIRD config without a kernel protocol: BIRD's routes never reach the FIB (Resolution 16).
    for (const d of s.world.devices) {
      if (d.persona !== "linux-bird") continue;
      const w = kernelWarning({ ifaces: s.world.topology.devices.find((x) => x.id === d.id)?.ifaces ?? [], fs: d.fs, applied: d.applied });
      if (w) appendLog(d.fs, BIRD_LOG, [w]);
    }
    syncRpkiCarry(s, n);
    state = s;
    net = n;
    logged = new Map([...lines].map(([id, l]) => [id, l.state]));
    sessions = new Map();
    vxSessions = new Map();
    paused = new Map();
    asking = new Map();
    printsDue = new Set();
    histories = new Map();
    stacks = new Map();
    return v;
  };

  function view(): GameView {
    return viewOf(current());
  }

  /** Ends the day; returns whether a critical alert fired the next morning. Does nothing once the game is over. */
  function closeAndMonitor(): boolean {
    const s = current();
    if (s.finance.gameOver || boardHalted(s)) return false;
    closeDay(s);
    morningPhysical(s);
    morning(s);
    vendorxMorning(s);
    registryMorning(s);
    // M6: yesterday's ROAs reach the RPKI caches.
    publishRpki(s);
    businessMorning(s);
    // M6: circuits handed over this morning light up when power and links settle below.
    cityMorning(s);
    // M6 Task 4: chapter 6 starts, and its long-haul cut happens, before the DC state settles.
    chapter6Morning(s);
    const power = settlePhysical(s);
    onPower(s, power);
    ixMorning(s);
    // M6 chapter 5: the incident may start (its faults change the network), the upstream's RFO follows its fixes.
    ch5Morning(s);
    // M7 chapter 7: the CEO's proposal puts the acquisition target on the network.
    ch7Morning(s);
    net = null;
    checkScenario(s, network());
    businessCheck(s, network());
    // M7 chapter 7: during the migration, the target's customers cut off this morning count against the grade.
    ch7Sla(s, network());
    const fired = monitorDay(s.monitor, { day: s.day, net: network(), dc: s.dc, power, devices: new Set(s.world.devices.map((d) => d.id)), names: s.names, flows: [...ixFlows(s, network(), customerFlows(s)), ...cityFlows(s, network()), ...acqFlows(s, network())] });
    // M7: loan interest is paid, a supplier given notice ceases its cross-connects, and a seller that walked away
    // writes again, before the bankruptcy count.
    if (dealMorning(s)) {
      settlePhysical(s);
      net = null;
    }
    // M7 balance: a bought company's staff are paid on the month's first day, with the bills.
    acqStaffMorning(s);
    financeMorning(s);
    // M5 Task 2: faults strike during the working day, after the morning sample; the check below opens their tickets.
    if (faultsStrike(s)) {
      settlePhysical(s);
      net = null;
    }
    // Bills are issued after Monitor's sample; progress that waits for a bill (the story's first invoice) sees it today.
    businessCheck(s, network());
    okrMorning(s, network());
    // M7 Task 4: after the quarter's grade, the board pack, the meeting, capex answers.
    boardMorning(s);
    return fired.some((a) => a.severity === "critical");
  }

  function endDay(): GameView {
    closeAndMonitor();
    return view();
  }

  /** What a terminal sends a session: a line, the rest of a line an editor or pager stopped, or an answer to `-i`. */
  type ShellInput = { line: string } | { continue: true } | { answer: string | null };

  /** Runs `input` in a device session. */
  function shellRun(devId: string, sessionId: string, input: ShellInput): GameShellResult & { ssh?: string } {
    const s = current();
    const device = deviceOf(devId);
    const key = keyOf(devId, sessionId);
    const rest = "continue" in input ? paused.get(key) : undefined;
    const resume = "answer" in input ? asking.get(key) : undefined;
    paused.delete(key);
    asking.delete(key);
    const before = device.applied;
    const viewNow = () => netView(network(), devId, { synthetic: faultSynthetic(s, { ...synthetic(s.names), ...citySynthetic(s), ...acqSynthetic(s) }), marginal: marginalPorts(s, devId) });
    let check = false;
    /** Applies a command's network effects; the network is recomputed when next asked for. */
    const netEffects = (fx: readonly Effect[]): void => {
      for (const e of fx) {
        if (e.kind !== "applied" && e.kind !== "enable" && e.kind !== "clearBgp") continue;
        if ((e.kind === "applied" && e.what === "bird") || e.kind === "enable") printsDue.add(devId);
        if (e.kind === "enable") enableProtocol(s, devId, e.proto);
        else if (e.kind === "clearBgp") clearSession(s, devId, e.proto);
        net = null;
        check = true;
      }
    };
    let res: ShellResult = { output: "", effects: [] };
    let promptText: () => string;
    let history: string[] = [];
    try {
      // The device's personality (M4 plan decision 4) decides who reads the line.
      if (device.persona === "vendor-x") {
        const dev = vxDevice(s, device);
        const session = vxSessionOf(devId, sessionId);
        history = session.history;
        try {
          if ("line" in input) res = runVx(dev, session, input.line, viewNow(), s.day);
        } finally {
          device.applied = dev.applied;
        }
        netEffects(res.effects);
        promptText = () => vxPrompt(dev, session);
      } else {
        const host = hostOf(device);
        const session = sessionOf(devId, sessionId);
        history = session.history;
        const clock = { day: s.day, installedDay: device.installedDay ?? 1 };
        // Computing the network can disable protocols (`disable after error`): the shell runs on what that left.
        const view = () => {
          const v = viewNow();
          host.applied = device.applied;
          return v;
        };
        // Later commands of the line see the network as an earlier one left it.
        const refresh = (fx: Effect[]) => {
          device.applied = host.applied;
          netEffects(fx);
          return view();
        };
        try {
          if ("line" in input) res = runShell(host, session, input.line, view(), clock, refresh);
          else if (rest) res = continueShell(host, session, rest, view(), clock, refresh);
          else if (resume && "answer" in input) {
            if (input.answer !== null) res = resumeShell(host, session, resume, input.answer, view(), clock, refresh);
            // Ctrl+C at the question: the command and the rest of its line are abandoned.
            else session.lastStatus = 130;
          }
        } finally {
          device.applied = host.applied;
        }
        promptText = () => prompt(host, session);
      }
    } catch (e) {
      // A command threw: what was applied before it is the device's running config, and the story sees it.
      if (device.applied !== before) {
        net = null;
        check = true;
      }
      if (check) {
        checkScenario(s, network());
        businessCheck(s, network());
      }
      throw e;
    }
    const effects: GameEffect[] = [];
    let ssh: string | undefined;
    for (const e of res.effects) {
      if (e.kind === "openEditor") {
        const { rest: _, ...open } = e;
        effects.push({ ...open, devId });
      } else if (e.kind === "clear" || e.kind === "exit") effects.push({ kind: e.kind });
      else if (e.kind === "pager") effects.push({ kind: "pager", title: e.title, text: e.text, ...(e.caseless ? { caseless: e.caseless } : {}) });
      else if (e.kind === "prompt") {
        asking.set(key, e.resume);
        effects.push({ kind: "prompt", text: e.text });
      } else if (e.kind === "ssh") ssh = e.target;
      else if (e.kind === "trace") {
        onTrace(s, devId, e.dst, e.reached);
        ch5Trace(s, e.dst);
      }
      if ((e.kind === "openEditor" || e.kind === "pager" || e.kind === "ssh") && e.rest) paused.set(key, e.rest);
    }
    if (check) {
      checkScenario(s, network());
      businessCheck(s, network());
    }
    if (effects.some((e) => e.kind === "exit")) {
      sessions.delete(key);
      vxSessions.delete(key);
      paused.delete(key);
      asking.delete(key);
    }
    return {
      output: res.output,
      effects,
      prompt: promptText(),
      ...(res.noNewline ? { noNewline: true } : {}),
      ...(paused.has(key) ? { more: true as const } : {}),
      ...("line" in input ? { history: [...history] } : {}),
      ...(ssh !== undefined ? { ssh } : {}),
    };
  }

  /**
   * Runs `input` in the top level of a terminal's ssh stack. `ssh` to a known device pushes a level (the rest of the
   * line waits below); `exit` above the bottom pops one and lets the rest of the line below run (`more`).
   */
  function termRun(devId: string, sessionId: string, input: ShellInput): GameShellResult {
    const levels = levelsOf(devId, sessionId);
    const top = levels.at(-1)!;
    const { ssh, ...res } = shellRun(top.devId, top.sessionId, input);
    if (res.effects.some((e) => e.kind === "exit")) {
      if (levels.length === 1) {
        stacks.delete(keyOf(devId, sessionId));
        return res;
      }
      levels.pop();
      dropLevel(top);
      const under = levels.at(-1)!;
      const view = levelView(under);
      return {
        output: [res.output, `Connection to ${deviceOf(top.devId).hostname} closed.`].filter(Boolean).join("\n"),
        effects: res.effects.filter((e) => e.kind !== "exit"),
        prompt: view.prompt,
        host: hostView(under),
        history: view.history,
        ...(paused.has(keyOf(under.devId, under.sessionId)) ? { more: true as const } : {}),
      };
    }
    if (ssh === undefined) return res;
    const target = resolveDevice(ssh);
    if (!target) {
      sessionOf(top.devId, top.sessionId).lastStatus = 255;
      return { ...res, output: [res.output, `ssh: Could not resolve hostname ${ssh.slice(ssh.indexOf("@") + 1)}: Name or service not known`].filter(Boolean).join("\n") };
    }
    const level = { devId: target.id, sessionId: `${sessionId}>${levels.length}` };
    levels.push(level);
    const view = levelView(level);
    // The rest of the line waits below until this level exits.
    const { more: _, ...rest } = res;
    return { ...rest, prompt: view.prompt, host: hostView(level), history: view.history };
  }

  return {
    newGame: (seed, company) => reset(newState(seed, company)),
    load: (data) => reset(decodeState(data)),
    save: () => encodeState(current()),
    shell: (devId, sessionId, line) => termRun(devId, sessionId, { line }),
    shellContinue: (devId, sessionId) => termRun(devId, sessionId, { continue: true }),
    shellAnswer: (devId, sessionId, answer) => termRun(devId, sessionId, { answer }),
    shellClose(devId, sessionId) {
      for (const l of levelsOf(devId, sessionId)) dropLevel(l);
      stacks.delete(keyOf(devId, sessionId));
    },
    complete(devId, sessionId, line) {
      const top = levelsOf(devId, sessionId).at(-1)!;
      const device = deviceOf(top.devId);
      if (device.persona === "vendor-x") return vxComplete(vxDevice(current(), device), vxSessionOf(top.devId, top.sessionId), line);
      return completeShell(hostOf(device), sessionOf(top.devId, top.sessionId), line, shellDevices().map((d) => d.hostname));
    },
    readFile: (devId, path) => deviceOf(devId).fs[path] ?? null,
    writeFile(devId, path, content) {
      const device = deviceOf(devId);
      // vendor-x devices keep files in /var/tmp only (`file edit`, `save`, `load set`).
      if (device.persona === "vendor-x") {
        if (vxFilePath(path) !== path) throw new Error("Permission denied");
        device.fs[path] = content;
        return;
      }
      const problem = writeProblem(device.fs, path);
      if (problem) throw new Error(problem);
      writeText(device.fs, path, content, false);
    },
    endDay,
    skipDays(max) {
      const s = current();
      for (let i = 0; i < max && !s.finance.gameOver && !boardHalted(s); i++) {
        const before = s.mail.length;
        const critical = closeAndMonitor();
        // A morning with mail, a critical alert or a reminder for the player stops the skip.
        if (critical || s.mail.length > before || s.agenda.reminders.some((r) => r.day === s.day)) break;
      }
      return view();
    },
    view,
    readMail(id) {
      const m = current().mail.find((x) => x.id === id);
      if (m) m.read = true;
    },
    dcView: () => dcView(current()),
    dcAct(action) {
      const s = current();
      const r = dcAct(s, action);
      if (r.kind === "done") {
        settlePhysical(s);
        net = null;
        checkScenario(s, network());
      }
      businessCheck(s, network());
      return r;
    },
    catalogue,
    monitorView: () => structuredClone({ samples: current().monitor.samples, alerts: current().monitor.alerts }),
    ackAlert: (id) => ackAlert(current().monitor, id),
    financeView() {
      const s = current();
      const { contracts, bills, belowZeroDays, gameOver } = s.finance;
      return structuredClone({ contracts, bills, ledger: s.ledger, pnl: profitAndLoss(s), forecast: forecast(s), belowZeroDays, gameOver, loans: s.loans, noticeable: noticeable(s) });
    },
    order: (dc, lines) => structuredClone(placeOrder(current(), dc, lines)),
    ...registryFinanceApi(current, () => {
      net = null;
      checkScenario(current(), network());
      businessCheck(current(), network());
    }),
    businessView: () => businessView(current()),
    quote: (enquiryId, q) => structuredClone(quote(current(), enquiryId, q)),
    acceptCounter: (enquiryId) => structuredClone(acceptCounter(current(), enquiryId)),
    sendLoa(contractId) {
      sendLoa(current(), contractId);
      net = null;
    },
    ticketsView: () => ticketsView(current()),
    supplierTickets: () => supplierTicketsView(current()),
    supplierParties: () => supplierParties(current()),
    raiseSupplierTicket(party, ticket, note) {
      const st = raiseSupplierTicket(current(), party, ticket, note);
      // A ticket can be a story step (chapter 5).
      businessCheck(current(), network());
      return st;
    },
    sideStories: () => sideStoriesView(current()),
    declineSideStory(id) {
      declineSideStory(current(), id);
      // Declining may roll a change back (the intern's): recompute the network.
      net = null;
    },
    chooseSideStory(id, choice) {
      chooseSideStory(current(), id, choice);
      net = null;
    },
    scrubbingView: () => scrubbingView(current()),
    orderScrubbing(upstream, prefix) {
      const s = current();
      const order = orderScrubbing(s, upstream, prefix);
      // Scrubbing changes today's traffic: a running attack may be over.
      businessCheck(s, network());
      return order;
    },
    renew: (contractId) => structuredClone(renew(current(), contractId)),
    okrView: () => okrView(current(), network()),
    mapView: () => mapView(current(), network()),
    revealHint: (mailId) => revealHint(current(), mailId),
    setGuided(on) {
      current().guided.on = on;
    },
    ixView: () => ixView(current()),
    ixApplyPort(dev, iface, speed) {
      const s = current();
      applyPort(s, dev, iface, speed);
      net = null;
      businessCheck(s, network());
      return ixView(s);
    },
    ixRequestPeering(asn) {
      requestPeering(current(), asn);
      return ixView(current());
    },
    notesView: () => notesView(current()),
    noteCreate: (title) => createNote(current(), title),
    noteUpdate: (id, title, body) => updateNote(current(), id, title, body),
    noteDelete: (id) => deleteNote(current(), id),
    ipamView: () => ipamView(current(), network()),
    ipamSave: (entry) => ipamSave(current(), entry),
    ipamRemove: (id) => ipamRemove(current(), id),
    ipamImport: () => ipamImport(current(), network()),
    setLocale(l) {
      locale = l;
    },
    todoView: () => todoView(current()),
    todoAdd: (text, link) => addTodo(current(), text, link),
    todoSet: (id, patch) => setTodo(current(), id, patch),
    todoMove: (id, index) => moveTodo(current(), id, index),
    todoRemove: (id) => removeTodo(current(), id),
    calendarView: (month) => calendarView(current(), month),
    addReminder: (day, note) => addReminder(current(), day, note),
    deleteReminder: (id) => deleteReminder(current(), id),
    carrierView: () => carrierViews(current()),
    carrierOrder(carrier, speed, route) {
      const s = current();
      orderCircuit(s, carrier, speed, route);
      net = null;
      // A new order moves chapter 6 on at once (its step waits for an ordered circuit).
      businessCheck(s, network());
      return carrierViews(s);
    },
    reviewView: () => reviewView(current()),
    submitReview: (input) => submitReview(current(), input),
    dataRoomView: () => dataRoomView(current()),
    rirAsns: () => rirAsns(current()),
    asnReturn(asn) {
      const s = current();
      returnAsn(s, network(), asn);
      // Returning the old AS can be chapter 7's last step.
      businessCheck(s, network());
      return rirAsns(s);
    },
    dealView: () => dealView(current()),
    submitReport(input) {
      const s = current();
      const r = submitReport(s, input);
      // Filing the report moves chapter 7 on to the offer.
      businessCheck(s, network());
      return r;
    },
    makeOffer(price, financing) {
      const s = current();
      const round = makeOffer(s, price, financing);
      // Closing runs the chapter's hooks, which may change the network.
      if (round.answer === "accept") {
        net = null;
        businessCheck(s, network());
      }
      return round;
    },
    repayLoan: (id, amount) => structuredClone(repayLoan(current(), id, amount)),
    giveNotice(contractId) {
      const s = current();
      const k = structuredClone(giveNotice(s, contractId));
      // Notice can be chapter 7's last step.
      businessCheck(s, network());
      return k;
    },
    boardView: () => boardView(current()),
    requestCapex: (amount, reason, purpose) => requestCapex(current(), amount, reason, purpose),
    continueFreePlay() {
      continueFreePlay(current());
      return view();
    },
  };
}
