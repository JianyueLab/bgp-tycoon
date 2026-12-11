/** Daily monitoring: samples in a 90-day ring buffer and fixed alert rules (plan decision 6, spec §7). */
import { TextError, tx, type Text } from "@bgp-tycoon/i18n";
import { parseIp, routeFlows, type Flow, type NetState } from "@bgp-tycoon/net";
import { OPTICS, portLinkState, type DcState, type PowerReport } from "../dc/index.ts";
import type { WorldNames } from "../world/names.ts";
import { memberMbps } from "../ix/model.ts";

export const SAMPLE_DAYS = 90;
/** Resolved alerts kept for the alert list. */
const RESOLVED_KEPT = 50;

export interface LinkSample {
  /** Mbps carried from `a` to `b` and back. */
  ab: number;
  ba: number;
  capacity: number;
  /** Percent of the offered traffic lost to an MTU mismatch, per direction; absent when none is lost. */
  loss?: { ab: number; ba: number };
}

export interface Sample {
  day: number;
  /** Keyed `dev:iface|dev:iface` (topology order) for links touching player devices. */
  links: Record<string, LinkSample>;
  /** BGP `bgp:dev:protocol` and OSPF `ospf:dev:iface:neighbour:vN`: state name, or `Down` once gone. */
  sessions: Record<string, string>;
  /** Keyed `rack:feed`. */
  feeds: Record<string, { w: number; maxW: number; live: boolean }>;
  /** Received power per cabled port with an optic, keyed `dev:port`. */
  rx: Record<string, number>;
}

export type AlertRule = "link-utilisation" | "session-down" | "optical-los" | "optical-abnormal" | "rack-power" | "single-fed" | "pdu-trip";
export type Severity = "critical" | "warning";

export interface Alert {
  id: string;
  rule: AlertRule;
  target: string;
  severity: Severity;
  detail: Text;
  since: number;
  state: "firing" | "acked" | "resolved";
  resolvedDay: number | null;
}

export interface MonitorState {
  samples: Sample[];
  alerts: Alert[];
  nextAlert: number;
  /** Sessions seen up at least once; only those can be "down". */
  seen: string[];
}

export const emptyMonitor = (): MonitorState => ({ samples: [], alerts: [], nextAlert: 1, seen: [] });

const SEVERITY: Record<AlertRule, Severity> = {
  "link-utilisation": "warning",
  "session-down": "critical",
  "optical-los": "critical",
  "optical-abnormal": "warning",
  "rack-power": "warning",
  "single-fed": "warning",
  "pdu-trip": "critical",
};

/**
 * Daily demand: the remote Internet sends to the player's prefix, the first router sends towards each remote. Part of
 * what the Internet sends comes from the IX members; their share is left out here and sent by `ixFlows`, over the IX
 * or over transit, so the total stays the same.
 */
export function demand(n: WorldNames): Flow[] {
  const to = parseIp(n.prefix4.replace("0/24", "1"))!;
  const members = n.ix.members.reduce((t, m) => t + memberMbps(n, m), 0) / n.upstreams.length;
  return n.upstreams.flatMap((u) => [
    { src: u.remote, dst: to, mbps: 300 - members },
    { src: n.routers[0]!, dst: parseIp(u.target4)!, mbps: 80 },
  ]);
}

export interface SampleInput {
  day: number;
  net: NetState;
  dc: DcState;
  power: PowerReport;
  /** Player device ids. */
  devices: ReadonlySet<string>;
  /** The world: the upstreams and the player's prefix carry the base demand. */
  names: WorldNames;
  /** Demand beyond the upstreams' (customer traffic from the business layer). */
  flows?: Flow[];
}

export function takeSample({ day, net, dc, power, devices, names, flows = [] }: SampleInput): Sample {
  const traffic = routeFlows(net, [...demand(names), ...flows]);
  const links: Record<string, LinkSample> = {};
  net.l2.topology.links.forEach((l, i) => {
    if (!devices.has(l.a.dev) && !devices.has(l.b.dev)) return;
    const t = traffic.links[i]!;
    const pct = (lost: number | undefined, offered: number) => (lost && offered > 0 ? Math.round((100 * lost) / offered) : 0);
    const loss = { ab: pct(t.lostAToB, t.offeredAToB), ba: pct(t.lostBToA, t.offeredBToA) };
    links[`${l.a.dev}:${l.a.iface}|${l.b.dev}:${l.b.iface}`] = { ab: Math.round(t.aToB), ba: Math.round(t.bToA), capacity: l.mbps, ...((loss.ab > 0 || loss.ba > 0) && { loss }) };
  });
  const sessions: Record<string, string> = {};
  for (const s of net.sessions) if (devices.has(s.dev)) sessions[`bgp:${s.dev}:${s.name}`] = s.state;
  for (const n of net.ospfNeighbors) if (devices.has(n.dev)) sessions[`ospf:${n.dev}:${n.iface}:${n.neighbor}:v${n.version}`] = n.state;
  const feeds: Sample["feeds"] = {};
  for (const f of power.feeds) feeds[`${f.rack}:${f.feed}`] = { w: Math.round(f.w), maxW: f.maxW, live: f.live };
  const rx: Record<string, number> = {};
  const plugged = new Set(dc.cables.flatMap((c) => [c.a, c.b]).flatMap((e) => (e.kind === "port" ? [`${e.dev}:${e.port}`] : [])));
  for (const d of dc.devices)
    for (const p of d.ports) if (p.optic && plugged.has(`${d.id}:${p.name}`)) rx[`${d.id}:${p.name}`] = portLinkState(dc, d.id, p.name, { powered: power.powered }).rxDbm;
  return { day, links, sessions, feeds, rx };
}

interface Condition {
  rule: AlertRule;
  target: string;
  detail: Text;
}

/** Session states that are up: BGP Established; OSPF Full, or 2-Way between two routers of a segment that are neither DR nor BDR. */
const UP_STATES: ReadonlySet<string> = new Set(["Established", "Full", "2-Way"]);

/** Conditions true in this sample. `seen` lists sessions that were up before. */
export function evaluate(sample: Sample, net: NetState, dc: DcState, power: PowerReport, seen: ReadonlySet<string>): Condition[] {
  const out: Condition[] = [];
  for (const [key, l] of Object.entries(sample.links)) {
    const peak = Math.max(l.ab, l.ba);
    if (peak > 0.9 * l.capacity) out.push({ rule: "link-utilisation", target: key, detail: tx("alert.detail.utilisation", { pct: Math.round((100 * peak) / l.capacity), capacity: l.capacity }) });
  }
  for (const key of seen) {
    const st = sample.sessions[key] ?? "Down";
    if (!UP_STATES.has(st)) out.push({ rule: "session-down", target: key, detail: tx("common.verbatim", { text: st }) });
  }
  // Interface admin state from the running configs, as the network core reads it.
  const adminUp = (dev: string, port: string) => net.l2.configs[dev]?.interfaces.some((i) => i.name === port && i.up) ?? false;
  for (const [key, rx] of Object.entries(sample.rx)) {
    const i = key.lastIndexOf(":");
    const dev = key.slice(0, i);
    const port = key.slice(i + 1);
    // A port nobody configured or that has no power is dark on purpose.
    if (!power.powered.has(dev) || !adminUp(dev, port)) continue;
    const st = portLinkState(dc, dev, port, { powered: power.powered, adminUp });
    if (st.reason === "unpowered" || st.reason === "admin down") continue;
    const optic = dc.devices.find((d) => d.id === dev)?.ports.find((p) => p.name === port)?.optic;
    if (!st.up) out.push({ rule: "optical-los", target: key, detail: tx("alert.detail.los", { reason: st.reason === "no cable" ? tx("alert.detail.farEnd") : tx(`link.reason.${st.reason ?? "low light"}`) }) });
    else if (optic && rx < OPTICS[optic].minRxDbm + 2) out.push({ rule: "optical-abnormal", target: key, detail: tx("alert.detail.rx", { rx }) });
  }
  for (const f of power.feeds) {
    const key = `${f.rack}:${f.feed}`;
    if (f.tripped) out.push({ rule: "pdu-trip", target: key, detail: tx("alert.detail.tripped") });
    else if (f.live && f.w > 0.8 * f.maxW) out.push({ rule: "rack-power", target: key, detail: tx("alert.detail.power", { w: Math.round(f.w), max: f.maxW }) });
  }
  for (const dev of power.singleFed) out.push({ rule: "single-fed", target: dev, detail: tx("alert.detail.singleFed") });
  return out;
}

/**
 * The session behind a `sessions` key is still in its device's running config: a BGP protocol, or an
 * OSPF interface (not stub) of that version. Removed sessions are dropped from `seen` so they never alert;
 * so are older saves' `ospf:dev:iface:vN` keys, which name no neighbour.
 */
function configured(net: NetState, key: string): boolean {
  const [kind, dev, name, , v] = key.split(":");
  const cfg = net.l2.configs[dev!];
  if (!cfg) return false;
  if (kind === "bgp") return cfg.bgp?.sessions.some((s) => s.name === name) ?? false;
  return cfg.ospf.some((o) => `v${o.version}` === v && o.areas.some((a) => a.ifaces.some((i) => i.name === name && !i.passive)));
}

/**
 * Records a sample and updates alerts: a new condition fires, a firing or acked alert whose
 * condition cleared resolves. Returns the alerts that fired today.
 */
export function monitorDay(m: MonitorState, input: SampleInput): Alert[] {
  const sample = takeSample(input);
  m.samples.push(sample);
  if (m.samples.length > SAMPLE_DAYS) m.samples.splice(0, m.samples.length - SAMPLE_DAYS);
  const seen = new Set(m.seen.filter((k) => configured(input.net, k)));
  const conditions = evaluate(sample, input.net, input.dc, input.power, seen);
  for (const [k, st] of Object.entries(sample.sessions)) if (UP_STATES.has(st)) seen.add(k);
  m.seen = [...seen].sort();
  const now = new Map(conditions.map((c) => [`${c.rule}\0${c.target}`, c]));
  const fired: Alert[] = [];
  for (const a of m.alerts) {
    if (a.state === "resolved") continue;
    const k = `${a.rule}\0${a.target}`;
    if (now.has(k)) {
      a.detail = now.get(k)!.detail;
      now.delete(k);
    } else {
      a.state = "resolved";
      a.resolvedDay = input.day;
    }
  }
  for (const c of now.values()) {
    const a: Alert = { id: `a${m.nextAlert++}`, ...c, severity: SEVERITY[c.rule], since: input.day, state: "firing", resolvedDay: null };
    m.alerts.push(a);
    fired.push(a);
  }
  const resolved = m.alerts.filter((a) => a.state === "resolved");
  if (resolved.length > RESOLVED_KEPT) {
    const drop = new Set(resolved.slice(0, resolved.length - RESOLVED_KEPT));
    m.alerts = m.alerts.filter((a) => !drop.has(a));
  }
  return fired;
}

/** firing → acked; other states are left alone. */
export function ackAlert(m: MonitorState, id: string): void {
  const a = m.alerts.find((x) => x.id === id);
  if (!a) throw new TextError(tx("error.alert.none", { id }));
  if (a.state === "firing") a.state = "acked";
}
