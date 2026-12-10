import { isText, TextError, tx } from "@bgp-tycoon/i18n";
import { parseCidr, parseIp, parsePrefix } from "@bgp-tycoon/net";
import { appliedVx, rebuildBird, vxStateProblem } from "@bgp-tycoon/persona";
import { STATE_VERSION, type GameState } from "./state.ts";
import { KINDS } from "./faults/kinds.ts";
import { quoteProblem, type Quote } from "./finance/contracts.ts";
import { OBJECTIVES } from "./okr/index.ts";
import { TEMPLATE_BY_ID } from "./okr/templates.ts";
import { HINT_IDS } from "./hints.ts";
import { newNotes, notesProblem } from "./notes/index.ts";
import { emptyTodos, todosProblem } from "./todo/index.ts";
import { emptyIpam, ipamProblem } from "./ipam/index.ts";
import { agendaProblem, newAgenda } from "./agenda/index.ts";
import { newDdos } from "./ddos/types.ts";
import { newFaults } from "./faults/index.ts";
import { newSide } from "./side/index.ts";
import { emptyIx, memberId } from "./ix/index.ts";
import { CIRCUIT_ROUTES, emptyCh6 } from "./city/types.ts";
import { allUpstreams } from "./city/index.ts";
import { ch5Problem, emptyCh5 } from "./ch5/index.ts";
import { acqProblem } from "./acq/problem.ts";
import { dealProblem, loansProblem } from "./deal/index.ts";
import { boardProblem, emptyBoard } from "./board/index.ts";
import { ch7Problem, emptyCh7 } from "./ch7/index.ts";

/**
 * Save format: JSON with each `bigint` (IPv6 addresses) written as `{"$bigint": "<decimal>"}`. A plain string
 * would be ambiguous: file contents are strings too.
 */
export function encodeState(state: GameState): string {
  return JSON.stringify(state, (_, v: unknown) => (typeof v === "bigint" ? { $bigint: v.toString() } : v));
}

export function decodeState(data: string): GameState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data, (_, v: unknown) => {
      if (v !== null && typeof v === "object" && !Array.isArray(v) && "$bigint" in v && Object.keys(v).length === 1) {
        const big = v.$bigint;
        if (typeof big === "string" && /^-?\d+$/.test(big)) return BigInt(big);
      }
      return v;
    });
  } catch {
    throw new TextError(tx("error.save.notSave"));
  }
  const s = parsed as Partial<GameState> | null;
  if (s === null || typeof s !== "object" || typeof s.version !== "number") throw new TextError(tx("error.save.notSave"));
  if (s.version !== STATE_VERSION && s.version !== 8) throw new TextError(tx("error.save.version", { version: s.version, expected: STATE_VERSION }));
  if (typeof s.day !== "number" || typeof s.cash !== "number" || !s.world || !Array.isArray(s.mail) || !s.scenario || !Array.isArray(s.ledger)) {
    throw new TextError(tx("error.save.incomplete"));
  }
  if (!isObject(s.dc) || !isObject(s.rng) || !Array.isArray(s.tickets) || !Array.isArray(s.orders) || !Array.isArray(s.maintenance) || !isObject(s.monitor) || !isObject(s.finance) || !isObject(s.registry) || !isObject(s.business)) throw new TextError(tx("error.save.incomplete"));
  // Saves from before these parts existed start them empty rather than being refused.
  if (s.ix === undefined) s.ix = emptyIx();
  if (s.faults === undefined) s.faults = newFaults(typeof s.seed === "number" ? s.seed : 0);
  if (s.side === undefined) s.side = newSide();
  if (s.notes === undefined) s.notes = newNotes();
  if (s.todos === undefined) s.todos = emptyTodos();
  if (s.ipam === undefined) s.ipam = emptyIpam();
  if (s.agenda === undefined) s.agenda = newAgenda();
  if (s.city2 === undefined) s.city2 = null;
  if (s.ch6 === undefined) s.ch6 = emptyCh6();
  if (s.ddos === undefined) s.ddos = newDdos();
  if (s.rpkiCarry === undefined) s.rpkiCarry = [];
  if (s.bgpLimits === undefined) s.bgpLimits = [];
  if (s.ch5 === undefined) s.ch5 = emptyCh5();
  if (s.acq === undefined) s.acq = null;
  if (s.deal === undefined) s.deal = null;
  if (s.loans === undefined) s.loans = [];
  if (s.board === undefined) s.board = emptyBoard();
  if (s.ch7 === undefined) s.ch7 = emptyCh7();
  if (!isObject(s.okr) || !isObject(s.guided) || typeof s.company !== "string" || !isObject(s.names) || !isObject(s.ix) || !isObject(s.faults) || !isObject(s.side)) throw new TextError(tx("error.save.incomplete"));
  if (!isObject(s.notes)) throw new TextError(tx("error.save.incomplete"));
  const problem =
    namesProblem(s.names) ??
    worldProblem(s.world) ??
    (s.mail.every(isMail) ? null : "a mail message is malformed") ??
    (s.ledger.every((e: unknown) => isObject(e) && typeof e.day === "number" && isText(e.label) && typeof e.amount === "number") ? null : "a ledger entry is malformed") ??
    scenarioProblem(s.scenario) ??
    dcProblem(s.dc) ??
    rngProblem(s.rng) ??
    (s.tickets.every(isTicket) ? null : "a remote hands ticket is malformed") ??
    (s.orders.every(isOrder) ? null : "an order is malformed") ??
    (s.maintenance.every(isMaintenance) ? null : "a maintenance window is malformed") ??
    monitorProblem(s.monitor) ??
    financeProblem(s.finance) ??
    registryProblem(s.registry) ??
    businessProblem(s.business, s.finance, isObject(s.deal) && isStrings(s.deal.contracts) ? s.deal.contracts : []) ??
    okrProblem(s.okr) ??
    guidedProblem(s.guided) ??
    ixProblem(s.ix) ??
    faultsProblem(s.faults, s.business) ??
    sideProblem(s.side, s) ??
    notesProblem(s.notes) ??
    todosProblem(s.todos) ??
    ipamProblem(s.ipam) ??
    agendaProblem(s.agenda) ??
    cityProblem(s.city2) ??
    ch6Problem(s.ch6, s) ??
    ddosProblem(s.ddos, s) ??
    (Array.isArray(s.rpkiCarry) && s.rpkiCarry.every((h: unknown) => isObject(h) && typeof h.dev === "string" && typeof h.name === "string" && Array.isArray(h.roas)) ? null : "an RPKI cache record is malformed") ??
    (Array.isArray(s.bgpLimits) && s.bgpLimits.every((h: unknown) => isObject(h) && typeof h.dev === "string" && typeof h.name === "string" && typeof h.flaps === "number" && (h.down === null || isObject(h.down))) ? null : "a BGP route limit record is malformed") ??
    ch5Problem(s.ch5) ??
    acqProblem(s.acq) ??
    dealProblem(s.deal) ??
    loansProblem(s.loans) ??
    boardProblem(s.board) ??
    ch7Problem(s.ch7, s);
  if (problem) throw new TextError(tx("error.save.damaged", { problem }));
  const state = s as GameState;
  if (state.version === 8) {
    // Version 8 saves come from when a missing `protocol kernel` still exported BIRD routes: add it so they keep running.
    for (const d of [...state.world.devices, ...(state.world.stored ?? [])]) {
      if (d.persona !== "linux-bird") continue;
      const files = ["/etc/bird/bird.conf", "/run/bird/bird.conf"].filter((p) => d.fs[p] !== undefined);
      if (files.some((p) => /^\s*protocol kernel\b/m.test(d.fs[p]!))) continue;
      for (const p of files) d.fs[p] = `${d.fs[p]!.replace(/\n?$/, "\n")}${KERNEL_BLOCKS}`;
    }
    state.version = STATE_VERSION;
  }
  // A vendor-x device runs its committed configuration: rebuild it rather than trust the saved copy.
  for (const d of [...state.world.devices, ...(state.world.stored ?? [])]) if (d.vx && d.applied !== null) d.applied = appliedVx({ hostname: d.hostname, state: d.vx });
  // A BIRD router, racked or in storage, runs its /run snapshot: compile its BIRD half again, so saves from older
  // versions run under today's rules (their files are left as they are).
  for (const d of [...state.world.devices, ...(state.world.stored ?? [])]) {
    if (d.persona !== "linux-bird" || d.applied === null) continue;
    d.applied = rebuildBird({ ifaces: state.world.topology.devices.find((x) => x.id === d.id)?.ifaces ?? [], fs: d.fs, applied: d.applied });
  }
  return state;
}

const KERNEL_BLOCKS = "protocol kernel { ipv4 { export all; }; }\nprotocol kernel { ipv6 { export all; }; }\n";
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isAsn = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0 && v < 2 ** 32;
const isPrefixText = (v: unknown): boolean => typeof v === "string" && parsePrefix(v) !== null;
const isIpText = (v: unknown): boolean => typeof v === "string" && parseIp(v) !== null;

const UPSTREAM_STRINGS = ["id", "remote", "name", "short", "domain", "hostname", "remoteHostname", "xc", "playerIface"] as const;
const UPSTREAM_PREFIXES = ["link4", "link6", "core4", "core6", "specific4", "specific6"] as const;

function isUpstream(u: unknown, label: "A" | "B" | "C"): boolean {
  if (!isObject(u) || u.label !== label || !UPSTREAM_STRINGS.every((k) => typeof u[k] === "string" && u[k] !== "")) return false;
  if (!["open", "selective", "restrictive"].includes(u.policy as string) || !isAsn(u.asn) || typeof u.linkLatencyUs !== "number") return false;
  if (!UPSTREAM_PREFIXES.every((k) => isPrefixText(u[k])) || !isIpText(u.target4) || !isIpText(u.target6)) return false;
  return Array.isArray(u.synthetic) && u.synthetic.every((h: unknown) => Array.isArray(h) && h.length === 2 && isIpText(h[0]) && isIpText(h[1]));
}

/** M5: the seeded world names every identifier and check derives from. */
function namesProblem(n: Record<string, unknown>): string | null {
  if (!["domain", "city", "site", "siteCode"].every((k) => typeof n[k] === "string" && n[k] !== "")) return "the world names are malformed";
  const dc = n.dc;
  if (!isObject(dc) || !["name", "operator", "domain"].every((k) => typeof dc[k] === "string")) return "the datacenter name is malformed";
  const ix = n.ix;
  if (!isObject(ix) || !["name", "short", "domain"].every((k) => typeof ix[k] === "string") || !isPrefixText(ix.lan4) || !isPrefixText(ix.lan6) || !isAsn(ix.rsAsn)) return "the IX names are malformed";
  const member = (m: unknown) => isObject(m) && typeof m.name === "string" && isAsn(m.asn);
  const ixMember = (m: unknown) => member(m) && isObject(m) && ["open", "selective", "restrictive"].includes(m.policy as string) && typeof m.routeServer === "boolean" && isPrefixText(m.prefix4) && isPrefixText(m.prefix6) && [m.host, m.mbps, m.minMbps].every((x) => Number.isInteger(x) && (x as number) >= 0);
  if (!Array.isArray(ix.members) || ix.members.length === 0 || !ix.members.every(ixMember)) return "an IX member is malformed";
  if (!Array.isArray(ix.joiners) || ix.joiners.length === 0 || !ix.joiners.every(member)) return "an IX member is malformed";
  const rir = n.rir;
  if (!isObject(rir) || !["name", "short", "domain"].every((k) => typeof rir[k] === "string")) return "the RIR name is malformed";
  if (!isAsn(n.asn) || !isPrefixText(n.prefix4) || !isPrefixText(n.prefix6) || !isIpText(n.probe4)) return "the player's resources are malformed";
  if (!isStrings(n.routers) || n.routers.length < 3 || !isStrings(n.racks) || n.racks.length < 2 || !isStrings(n.panels) || n.panels.length !== n.racks.length) return "the story identifiers are malformed";
  if (!Array.isArray(n.upstreams) || n.upstreams.length !== 2 || !isUpstream(n.upstreams[0], "A") || !isUpstream(n.upstreams[1], "B")) return "an upstream is malformed";
  if (!Array.isArray(n.customers) || n.customers.length === 0 || !n.customers.every((c: unknown) => isObject(c) && isAsn(c.asn) && isPrefixText(c.prefix4) && isPrefixText(c.prefix6))) return "a customer block is malformed";
  const rec = n.recurring;
  if (!isObject(rec) || typeof rec.hosting !== "string" || typeof rec.eyeball !== "string") return "the recurring customers are malformed";
  return Number.isInteger(n.xcBase) && Number.isInteger(n.rhBase) ? null : "the order numbering is malformed";
}
/** M6 Task 3: the second city, null until unlocked. */
function cityProblem(c: unknown): string | null {
  if (c === null) return null;
  if (!isObject(c) || !isObject(c.names) || !isUpstream(c.upstream, "C") || typeof c.transit !== "string" || !Array.isArray(c.carriers) || !Array.isArray(c.circuits)) return "the second city is malformed";
  const n = c.names;
  const dc = n.dc;
  if (!["city", "stem", "site", "siteCode"].every((k) => typeof n[k] === "string" && n[k] !== "") || !isObject(dc) || !["name", "operator", "domain"].every((k) => typeof dc[k] === "string")) return "the second city's names are malformed";
  if (!isStrings(n.racks) || n.racks.length === 0 || !isStrings(n.panels) || n.panels.length !== n.racks.length || !Number.isInteger(n.distanceKm) || !Number.isInteger(n.xcBase)) return "the second city's names are malformed";
  const carrier = (x: unknown) => isObject(x) && ["name", "short", "domain"].every((k) => typeof x[k] === "string") && [x.routeFactor, x.price].every((v) => typeof v === "number" && v > 0) && Number.isInteger(x.leadDays);
  if (!c.carriers.every(carrier)) return "a carrier is malformed";
  const int = (v: unknown) => Number.isInteger(v);
  const circuit = (x: unknown) =>
    isObject(x) && ["id", "carrier", "xcA", "xcB", "contract"].every((k) => typeof x[k] === "string") && (CIRCUIT_ROUTES as readonly unknown[]).includes(x.route) && (x.speed === "10G" || x.speed === "100G") && [x.km, x.latencyUs, x.ordered, x.dueDay].every(int) && (x.delivered === null || int(x.delivered)) && typeof x.cut === "boolean";
  return c.circuits.every(circuit) ? null : "a long-haul circuit is malformed";
}
/** M6 Task 4: chapter 6's step, customer and long-haul cut, against the second city and the customers they name. */
function ch6Problem(c: unknown, s: Record<string, unknown>): string | null {
  const int = (v: unknown) => Number.isInteger(v);
  if (!isObject(c) || !int(c.step) || (c.step as number) < 0 || (c.step as number) > 8) return "the chapter 6 step is malformed";
  if (!orNull(c.customer, isStr) || !orNull(c.potato, (v) => v === "hot" || v === "cold") || !orNull(c.drillDay, int)) return "the chapter 6 state is malformed";
  const d = c.drill;
  if (!orNull(d, (v) => isObject(v) && int(v.day) && isStr(v.fault) && isStr(v.circuit) && typeof v.ok === "boolean" && typeof v.backbone === "boolean")) return "the chapter 6 cut is malformed";
  const customers = (s.business as { customers: { id: string }[] }).customers;
  if ((c.step as number) > 0 && (s.city2 === null || c.customer === null || !customers.some((x) => x.id === c.customer))) return "the chapter 6 state is malformed";
  return null;
}
/** M5 Tasks 3–4: the player's IX port, peering requests and the chapter 4 step. */
function ixProblem(ix: unknown): string | null {
  if (!isObject(ix) || !Array.isArray(ix.requests)) return "the IX state is malformed";
  if (!Number.isInteger(ix.story) || (ix.story as number) < 0 || (ix.story as number) > 7) return "the chapter 4 step is malformed";
  const p = ix.port;
  const int = (v: unknown) => Number.isInteger(v);
  if (p !== null && !(isObject(p) && (p.speed === "10G" || p.speed === "100G") && ["dev", "iface", "xc", "contract"].every((k) => typeof p[k] === "string") && int(p.host) && int(p.applied) && (p.live === null || int(p.live)))) return "the IX port is malformed";
  const reqOk = (r: unknown) => isObject(r) && isAsn(r.asn) && int(r.day) && int(r.answerDay) && ["pending", "accepted", "declined"].includes(r.status as string) && (r.reason === null || r.reason === "small" || r.reason === "restrictive");
  return ix.requests.every(reqOk) ? null : "an IX peering request is malformed";
}
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

const MAIL_ACTIONS: Record<string, string | null> = { quote: "enquiry", acceptCounter: "enquiry", sendLoa: "contract", ticket: "ticket", renew: "contract", supplierTicket: "party", sideStory: "story", review: null, deal: null };

function isMail(m: unknown): boolean {
  if (!isObject(m) || !["id", "thread", "to"].every((k) => typeof m[k] === "string") || !isText(m.from) || !isText(m.subject) || !isText(m.body) || typeof m.day !== "number" || typeof m.read !== "boolean") return false;
  if ("hint" in m && m.hint !== undefined && !(typeof m.hint === "string" && HINT_IDS.includes(m.hint))) return false;
  if (!("action" in m) || m.action === undefined) return true;
  const a = m.action;
  if (!isObject(a) || typeof a.kind !== "string" || !Object.hasOwn(MAIL_ACTIONS, a.kind)) return false;
  const field = MAIL_ACTIONS[a.kind] ?? null;
  return field === null ? Object.keys(a).length === 1 : Object.keys(a).length === 2 && typeof a[field] === "string";
}

function scenarioProblem(sc: unknown): string | null {
  if (!isObject(sc) || typeof sc.step !== "number" || !Number.isInteger(sc.step) || sc.step < 2 || sc.step > 10) return "the scenario step is malformed";
  return (sc.maintenanceDay === null || typeof sc.maintenanceDay === "number") && isStrings(sc.hit) ? null : "the scenario is malformed";
}

const isTicket = (t: unknown): boolean =>
  isObject(t) && typeof t.id === "string" && isObject(t.action) && typeof t.action.kind === "string" && typeof t.dueDay === "number" && typeof t.done === "boolean" && (t.wrong === null || isObject(t.wrong));

const isOrder = (o: unknown): boolean =>
  isObject(o) &&
  typeof o.id === "string" &&
  typeof o.dc === "string" &&
  Array.isArray(o.lines) &&
  o.lines.every((l) => isObject(l) && isObject(l.item) && typeof l.item.kind === "string" && typeof l.qty === "number") &&
  typeof o.total === "number" &&
  typeof o.dueDay === "number" &&
  typeof o.delivered === "boolean";

const isMaintenance = (m: unknown): boolean => isObject(m) && typeof m.rack === "string" && (m.feed === "A" || m.feed === "B") && typeof m.day === "number";

/** What is wrong with the world's shape, or null. The engine indexes these fields without further checks. */
function worldProblem(w: unknown): string | null {
  if (!isObject(w)) return "world is not an object";
  const topo = w.topology;
  if (!isObject(topo) || !Array.isArray(topo.devices) || !Array.isArray(topo.links)) return "topology is malformed";
  if (!topo.devices.every((d) => isObject(d) && typeof d.id === "string" && isStrings(d.ifaces))) return "a topology device is malformed";
  const end = (e: unknown): boolean => isObject(e) && typeof e.dev === "string" && typeof e.iface === "string";
  if (!topo.links.every((l) => isObject(l) && end(l.a) && end(l.b) && typeof l.up === "boolean")) return "a topology link is malformed";
  if (!Array.isArray(w.devices) || (w.stored !== undefined && !Array.isArray(w.stored))) return "player devices are malformed";
  const all: unknown[] = [...w.devices, ...((w.stored as unknown[] | undefined) ?? [])];
  if (all.length === 0) return "no player devices";
  for (const d of all) {
    if (!isObject(d) || typeof d.id !== "string" || typeof d.hostname !== "string" || (d.persona !== "linux-bird" && d.persona !== "vendor-x")) return "a player device is malformed";
    // M4 Task 3 (vendor-x): the device's stored configurations must read back, and its commits compile. Its running
    // config is rebuilt from the committed one on load (decodeState), so only its presence is checked here.
    if (d.persona === "vendor-x") {
      const problem = vxStateProblem(d.vx);
      if (problem) return `device ${d.id}: ${problem}`;
      if (d.applied === null && isObject(d.vx) && d.vx.committed !== "") return `device ${d.id} has no running config`;
    } else if (d.vx !== undefined) return `device ${d.id} is not a vendor-x device but has vendor-x state`;
    if (!isObject(d.fs) || !Object.values(d.fs).every((t) => typeof t === "string")) return `device ${d.id} has a malformed file system`;
    if (d.installedDay !== undefined && (typeof d.installedDay !== "number" || !Number.isInteger(d.installedDay) || d.installedDay < 1)) return `device ${d.id} has a malformed install day`;
    if (d.applied !== null && !isObject(d.applied)) return `device ${d.id} has a malformed running config`;
  }
  if (!Array.isArray(w.ai) || !w.ai.every((d) => isObject(d) && typeof d.id === "string" && isObject(d.config))) return "an AI device is malformed";
  return null;
}

const DC_LISTS = ["datacenters", "racks", "devices", "inventory", "panels", "cables", "crossConnects"] as const;

/** Shallow check of the DC state; the DC functions index these lists without further checks. */
function dcProblem(dc: unknown): string | null {
  return isObject(dc) && DC_LISTS.every((k) => Array.isArray(dc[k]) && dc[k].every(isObject)) ? null : "the datacenter state is malformed";
}

function rngProblem(rng: unknown): string | null {
  return isObject(rng) && isObject(rng.remoteHands) && typeof rng.remoteHands.state === "number" ? null : "the remote hands stream is malformed";
}

function monitorProblem(m: unknown): string | null {
  const alertOk = (a: unknown) => isObject(a) && typeof a.id === "string" && typeof a.rule === "string" && typeof a.target === "string" && isText(a.detail);
  return isObject(m) && Array.isArray(m.samples) && Array.isArray(m.alerts) && m.alerts.every(alertOk) && isStrings(m.seen) && typeof m.nextAlert === "number" ? null : "the monitor state is malformed";
}

const CONTRACT_NUMBERS = ["portMbps", "commitMbps", "commitRate", "burstRate", "termMonths", "start", "end", "deliveryDue", "penaltyPerDay", "lateDays"] as const;

const isContract = (c: unknown): boolean =>
  isObject(c) &&
  typeof c.id === "string" &&
  (c.party === "customer" || c.party === "supplier") &&
  typeof c.counterparty === "string" &&
  (c.device === null || typeof c.device === "string") &&
  CONTRACT_NUMBERS.every((k) => typeof c[k] === "number") &&
  (c.live === null || typeof c.live === "number") &&
  Array.isArray(c.credits) &&
  c.credits.every((x) => isObject(x) && typeof x.day === "number" && typeof x.amount === "number" && isText(x.reason)) &&
  Array.isArray(c.outageDays) &&
  c.outageDays.every((d) => typeof d === "number") &&
  (c.notice === null || typeof c.notice === "number");

const isBill = (b: unknown): boolean =>
  isObject(b) &&
  ["id", "contract", "counterparty"].every((k) => typeof b[k] === "string") &&
  (b.party === "customer" || b.party === "supplier") &&
  ["month", "from", "to", "day", "p95", "total"].every((k) => typeof b[k] === "number") &&
  Array.isArray(b.lines) &&
  b.lines.every((l) => isObject(l) && isText(l.label) && typeof l.amount === "number");

function financeProblem(f: Record<string, unknown>): string | null {
  if (!Array.isArray(f.contracts) || !f.contracts.every(isContract)) return "a finance contract is malformed";
  if (!Array.isArray(f.bills) || !f.bills.every(isBill)) return "a finance bill is malformed";
  const over = f.gameOver;
  if (typeof f.belowZeroDays !== "number" || !(over === null || (isObject(over) && typeof over.day === "number" && isText(over.reason)))) return "the finance state is malformed";
  return null;
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isPrefix = (v: unknown): boolean => typeof v === "string" && parsePrefix(v) !== null;
const orNull = (v: unknown, f: (x: unknown) => boolean): boolean => v === null || f(v);
const isStr = (v: unknown): boolean => typeof v === "string";
const oneOf = (v: unknown, values: readonly unknown[]): boolean => values.includes(v);
const listOf = (v: unknown, f: (x: unknown) => boolean): boolean => Array.isArray(v) && v.every(f);
const isStream = (v: unknown): boolean => isObject(v) && isNum(v.state);

function registryProblem(r: Record<string, unknown>): string | null {
  if (!isNum(r.asn) || !isNum(r.nextApp) || !isStream(r.rng)) return "the registry state is malformed";
  if (!listOf(r.allocations, (a) => isObject(a) && isPrefix(a.prefix) && isNum(a.day))) return "a registry allocation is malformed";
  const isApp = (a: unknown) =>
    isObject(a) &&
    isStr(a.id) &&
    oneOf(a.af, [4, 6]) &&
    isStr(a.justification) &&
    [a.len, a.submitted, a.dueDay].every(isNum) &&
    oneOf(a.state, ["pending", "info", "approved"]) &&
    orNull(a.prefix, isPrefix);
  if (!listOf(r.applications, isApp)) return "a registry application is malformed";
  if (!listOf(r.roas, (x) => isObject(x) && isPrefix(x.prefix) && isNum(x.maxLen) && isNum(x.asn) && isStr(x.holder))) return "a ROA is malformed";
  if (!listOf(r.routes, (x) => isObject(x) && isPrefix(x.prefix) && isNum(x.origin) && isStr(x.holder))) return "an IRR route object is malformed";
  if (!isObject(r.asSet) || !isStr(r.asSet.name) || !listOf(r.asSet.members, isNum)) return "the as-set is malformed";
  return null;
}

const QUOTE_NUMBERS = ["portMbps", "commitMbps", "commitRate", "burstRate", "termMonths", "deliveryDays"] as const;
/** A quote the engine would accept: every number present and `quoteProblem` finds nothing. */
const isQuote = (q: unknown): boolean => isObject(q) && QUOTE_NUMBERS.every((k) => isNum(q[k])) && quoteProblem(q as unknown as Quote) === null;

const isCustomer = (c: unknown): boolean =>
  isObject(c) &&
  typeof c.id === "string" &&
  /^c\d+$/.test(c.id) &&
  isStr(c.name) &&
  oneOf(c.kind, ["hosting", "eyeball", "enterprise", "enterprise-vx"]) &&
  isNum(c.asn) &&
  isPrefix(c.prefix4) &&
  isPrefix(c.prefix6) &&
  isNum(c.demandMbps) &&
  [c.device, c.contract].every((v) => orNull(v, isStr)) &&
  [c.link4, c.link6].every((v) => orNull(v, (x) => typeof x === "string" && parseCidr(x) !== null)) &&
  [c.peer4, c.peer6].every((v) => orNull(v, (x) => typeof x === "string" && parseIp(x) !== null)) &&
  oneOf(c.state, ["prospect", "quoted", "signed", "provisioning", "live", "churned"]) &&
  orNull(c.stage, (v) => oneOf(v, ["signed", "loaSent", "xcOrdered", "cabled", "configured", "live"])) &&
  // A customer in provisioning has signed.
  (c.stage === null || c.contract !== null) &&
  orNull(c.filtered, (v) => typeof v === "boolean") &&
  orNull(c.misannounce, isPrefix) &&
  isNum(c.reputationEffect) &&
  (c.mtu === undefined || isNum(c.mtu)) &&
  (c.site === undefined || isStr(c.site)) &&
  (c.dual === undefined || isStr(c.dual));

const isEnquiry = (e: unknown): boolean =>
  isObject(e) &&
  isStr(e.id) &&
  isStr(e.customer) &&
  [e.day, e.demandMbps, e.requestedDays, e.requestedTermMonths, e.dueDay].every(isNum) &&
  oneOf(e.state, ["open", "quoted", "countered", "accepted", "declined", "expired"]) &&
  orNull(e.quote, isQuote) &&
  orNull(e.counter, isQuote) &&
  (e.state !== "quoted" || e.quote !== null) &&
  (e.state !== "countered" || e.counter !== null);

const isServiceTicket = (t: unknown): boolean =>
  isObject(t) &&
  isStr(t.id) &&
  isText(t.subject) &&
  isText(t.body) &&
  oneOf(t.type, ["provisioning", "fault", "security"]) &&
  oneOf(t.priority, ["low", "normal", "high"]) &&
  oneOf(t.state, ["open", "waiting", "resolved"]) &&
  orNull(t.customer, isStr) &&
  // Fault and security tickets are about a customer; the engine follows the reference.
  (t.type === "provisioning" || t.customer !== null) &&
  isStrings(t.devices) &&
  isNum(t.opened) &&
  isNum(t.dueDay) &&
  typeof t.breached === "boolean" &&
  orNull(t.resolvedDay, isNum) &&
  orNull(t.fault, isStr) &&
  orNull(t.waitUntil, isNum) &&
  listOf(t.log, (l) => isObject(l) && isNum(l.day) && isText(l.text));

/**
 * Business state, including its references to customers and finance contracts (the engine follows them unchecked).
 * `bought`: contracts that came with an acquired company (M7), which have no customer of the player's until moved.
 */
function businessProblem(b: Record<string, unknown>, f: Record<string, unknown>, bought: readonly string[]): string | null {
  if (!isObject(b.rng) || !isStream(b.rng.business) || !isStream(b.rng.faults) || !isNum(b.reputation) || !isNum(b.securityMarks)) return "the business state is malformed";
  if (!Number.isInteger(b.story) || (b.story as number) < 0 || (b.story as number) > 5 || !orNull(b.storyCustomer, isStr)) return "the M3 story step is malformed";
  if (!listOf(b.customers, isCustomer)) return "a customer is malformed";
  if (!listOf(b.enquiries, isEnquiry)) return "an enquiry is malformed";
  if (!listOf(b.tickets, isServiceTicket)) return "a service ticket is malformed";
  if (!listOf(b.supplierMaintenance, (m) => isObject(m) && isStr(m.upstream) && isNum(m.day))) return "a supplier maintenance window is malformed";
  const customers = new Set((b.customers as { id: string }[]).map((c) => c.id));
  const contracts = new Set((f.contracts as { id: string }[]).map((c) => c.id));
  const owners = (b.customers as { contract: string | null }[]).flatMap((c) => (c.contract === null ? [] : [c.contract]));
  if (owners.some((k) => !contracts.has(k))) return "a customer's contract is missing";
  // Each customer contract belongs to exactly one customer; one bought with a company may have none.
  const customerContracts = (f.contracts as { id: string; party: string }[]).filter((k) => k.party === "customer").map((k) => k.id);
  if (new Set(owners).size !== owners.length || customerContracts.some((k) => !owners.includes(k) && !bought.includes(k)) || owners.some((k) => !customerContracts.includes(k))) return "a customer contract has no single customer";
  if ((b.enquiries as { customer: string }[]).some((e) => !customers.has(e.customer))) return "an enquiry's customer is missing";
  if ((b.tickets as { customer: string | null }[]).some((t) => t.customer !== null && !customers.has(t.customer))) return "a ticket's customer is missing";
  if (b.storyCustomer !== null && !customers.has(b.storyCustomer as string)) return "the M3 story's customer is missing";
  return null;
}

const isOkrResult = (r: unknown): boolean =>
  isObject(r) && typeof r.template === "string" && TEMPLATE_BY_ID.has(r.template) && isText(r.title) && isObject(r.params) && Object.values(r.params).every(isNum);

const SNAPSHOT_KEYS = ["day", "cash", "signed", "live", "breaches", "securityMarks", "securityTickets", "resolved", "reputation", "dualFed", "devices", "milestones", "outageDays"];

/** M4 Task 1: the OKR quarter in progress and graded history. */
function okrProblem(o: Record<string, unknown>): string | null {
  if (!isStream(o.rng)) return "the OKR state is malformed";
  const q = o.current;
  const snap = isObject(q) ? q.snapshot : null;
  if (q !== null && !(isObject(q) && [q.quarter, q.start, q.end, q.level3Hints].every(isNum) && Array.isArray(q.objectives) && q.objectives.length === OBJECTIVES && q.objectives.every(isOkrResult) && isObject(snap) && SNAPSHOT_KEYS.every((k) => isNum(snap[k]))))
    return "the OKR quarter is malformed";
  const graded = (h: unknown) =>
    isObject(h) &&
    [h.quarter, h.start, h.end, h.level3Hints, h.cash, h.reputation].every(isNum) &&
    oneOf(h.grade, ["A", "B", "C", "D"]) &&
    Array.isArray(h.results) &&
    h.results.length === OBJECTIVES &&
    h.results.every((r) => isOkrResult(r) && isObject(r) && isNum(r.value) && isNum(r.goal) && typeof r.done === "boolean");
  if (!listOf(o.history, graded)) return "a graded OKR quarter is malformed";
  return null;
}

/** M4 Task 5: guided mode, the hint level revealed per story step, and the level-3 count. */
function guidedProblem(g: Record<string, unknown>): string | null {
  const revealed = g.revealed;
  if (typeof g.on !== "boolean" || typeof g.level3 !== "number" || !Number.isInteger(g.level3) || g.level3 < 0 || !isObject(revealed)) return "the guided mode state is malformed";
  if (!Object.entries(revealed).every(([id, level]) => HINT_IDS.includes(id) && oneOf(level, [1, 2, 3]))) return "a revealed hint is malformed";
  return null;
}

const FAULT_STRINGS = ["reporter", "upstream", "customer", "victim", "circuit", "cable", "port", "feed", "ticket"] as const;
const SYMPTOMS = ["linkDown", "linkErrors", "remote", "inbound", "offline", "unreachable", "slow", "stall", "full", "flood"];

const isFault = (f: unknown): boolean =>
  isObject(f) &&
  isStr(f.id) &&
  typeof f.kind === "string" &&
  Object.hasOwn(KINDS, f.kind) &&
  isNum(f.day) &&
  oneOf(f.state, ["active", "fixed", "expired"]) &&
  orNull(f.endDay, isNum) &&
  (f.state === "active") === (f.endDay === null) &&
  FAULT_STRINGS.every((k) => orNull(f[k], isStr)) &&
  orNull(f.symptom, (v) => isObject(v) && oneOf(v.kind, SYMPTOMS) && orNull(v.upstream, isStr)) &&
  orNull(f.patch, (v) => isObject(v) && isStr(v.id) && isObject(v.far) && v.far.kind === "panel" && isStr(v.far.panel) && isNum(v.far.port) && oneOf(v.fibre, ["SMF", "MMF"]) && isNum(v.lengthM)) &&
  orNull(f.value, isNum) &&
  orNull(f.actor, (v) => isObject(v) && isStr(v.name) && isAsn(v.asn)) &&
  orNull(f.selfFixDay, isNum);

const isSupplierTicket = (t: unknown): boolean =>
  isObject(t) && isStr(t.id) && isStr(t.party) && isNum(t.day) && orNull(t.ticket, isStr) && isStr(t.note) && oneOf(t.state, ["open", "fixed", "noFault", "advised"]) && isNum(t.answerDay) && orNull(t.fault, isStr);

/** M5 Task 2: faults and supplier tickets, and their references to service tickets and customers. */
function faultsProblem(f: Record<string, unknown>, b: Record<string, unknown>): string | null {
  if (!isStream(f.rng) || !orNull(f.start, isNum) || !orNull(f.nextDay, isNum)) return "the fault schedule is malformed";
  if (!listOf(f.faults, isFault)) return "a fault is malformed";
  if (!listOf(f.supplierTickets, isSupplierTicket)) return "a supplier ticket is malformed";
  const tickets = new Set((b.tickets as { id: string }[]).map((t) => t.id));
  const customers = new Set((b.customers as { id: string }[]).map((c) => c.id));
  const faults = f.faults as { id: string; ticket: string | null; reporter: string | null; customer: string | null }[];
  if (faults.some((x) => x.ticket !== null && !tickets.has(x.ticket))) return "a fault's ticket is missing";
  if (faults.some((x) => [x.reporter, x.customer].some((c) => c !== null && !customers.has(c)))) return "a fault's customer is missing";
  const ids = new Set(faults.map((x) => x.id));
  if ((f.supplierTickets as { ticket: string | null; fault: string | null }[]).some((t) => (t.ticket !== null && !tickets.has(t.ticket)) || (t.fault !== null && !ids.has(t.fault)))) return "a supplier ticket's reference is missing";
  return null;
}

const SIDE_IDS = ["slow-internet", "intern-change", "fibre-degrading", "competitor-undercut", "ix-transit", "ddos-extortion"];

/**
 * References each running story dereferences: slow-internet its customer and fault, intern-change its router,
 * fibre-degrading its fault (with its circuit) and port; M6: the renewal its customer (with its contract), transit its
 * IX member, the attack its customer, upstream and target.
 */
const SIDE_NEEDS: Record<string, readonly ("customer" | "fault" | "device" | "prefix")[]> = {
  "slow-internet": ["customer", "fault"],
  "intern-change": ["device"],
  "fibre-degrading": ["fault", "device"],
  "competitor-undercut": ["customer"],
  "ix-transit": ["device"],
  "ddos-extortion": ["customer", "device", "prefix"],
};

/** M6: what a story's `choice` may hold: the renewal's answer, who saw a transit leak (or that it broke), how an attack was stopped. */
const SIDE_CHOICES: Record<string, (v: string) => boolean> = {
  "competitor-undercut": (v) => v === "match" || v === "improve",
  "ix-transit": (v) => v === "broke" || /^leak:\d+$/.test(v),
  "ddos-extortion": (v) => v === "scrub" || v === "blackhole",
};

/** M5 Task 5: side stories, each at most once, their references present. */
function sideProblem(side: Record<string, unknown>, s: Partial<GameState>): string | null {
  const ok = (st: unknown) =>
    isObject(st) &&
    oneOf(st.id, SIDE_IDS) &&
    oneOf(st.state, ["active", "declined", "done", "failed"]) &&
    [st.day, st.deadline, st.step].every(isNum) &&
    orNull(st.endDay, isNum) &&
    (st.state === "active") === (st.endDay === null) &&
    [st.customer, st.fault, st.device, st.prefix].every((v) => orNull(v, isStr)) &&
    (st.choice === null || (typeof st.choice === "string" && SIDE_CHOICES[st.id as string]?.(st.choice) === true));
  if (!listOf(side.stories, ok)) return "a side story is malformed";
  const stories = side.stories as { id: string; state: string; customer: string | null; fault: string | null; device: string | null; prefix: string | null }[];
  const ids = stories.map((x) => x.id);
  if (new Set(ids).size !== ids.length) return "a side story repeats";
  const customers = new Map(s.business!.customers.map((c) => [c.id, c]));
  const faults = new Map(s.faults!.faults.map((f) => [f.id, f]));
  const devices = new Set(s.world!.devices.map((d) => d.id));
  const names = s.names!;
  for (const st of stories) {
    if ((st.customer !== null && !customers.has(st.customer)) || (st.fault !== null && !faults.has(st.fault))) return "a side story's reference is missing";
    if (st.state !== "active") continue;
    if (SIDE_NEEDS[st.id]!.some((k) => st[k] === null)) return "a side story's reference is missing";
    if (st.id === "intern-change" && !devices.has(st.device!)) return "a side story's reference is missing";
    if (st.id === "fibre-degrading" && faults.get(st.fault!)!.circuit === null) return "a side story's reference is missing";
    if (st.id === "competitor-undercut" && !s.finance!.contracts.some((k) => k.id === customers.get(st.customer!)!.contract)) return "a side story's reference is missing";
    if (st.id === "ix-transit" && !names.ix.members.some((m) => memberId(names, m) === st.device)) return "a side story's reference is missing";
    if (st.id === "ddos-extortion" && (!names.upstreams.some((u) => u.id === st.device) || !/^[\d.]+\/32$/.test(st.prefix!) || parsePrefix(st.prefix!) === null)) return "a side story's reference is missing";
  }
  return null;
}

/** M6 Task 5: scrubbing orders with known upstreams (the second city's too) and IPv4 prefixes. */
function ddosProblem(d: unknown, s: Partial<GameState>): string | null {
  const upstreams = new Set(allUpstreams(s as GameState).map((u) => u.id));
  const ok = (o: unknown) => isObject(o) && typeof o.id === "string" && typeof o.upstream === "string" && upstreams.has(o.upstream) && typeof o.prefix === "string" && parsePrefix(o.prefix) !== null && isNum(o.day) && isNum(o.until);
  return isObject(d) && listOf(d.scrubs, ok) ? null : "a scrubbing order is malformed";
}
