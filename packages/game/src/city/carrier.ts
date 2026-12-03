/**
 * Long-haul carriers' portals (M6 Task 3): quotes priced and timed by distance, orders, LOA-CFA mails for both ends
 * and the handover, after which the circuit's cross-connects carry light and billing starts.
 */
import { TextError, tx } from "@bgp-tycoon/i18n";
import { byTeam } from "../cast.ts";
import { addWorkingDays } from "../calendar.ts";
import type { PortType } from "../dc/catalogue.ts";
import type { CrossConnect, DcState } from "../dc/index.ts";
import { signContract, startBilling } from "../finance/contracts.ts";
import { send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { xcId } from "../world/names.ts";
import { circuitCut, lhTo } from "./longhaul.ts";
import { cityXcId } from "./names.ts";
import { dcNameOf } from "./sender.ts";
import type { CarrierSpec, Circuit, CircuitSpeed, CityState } from "./types.ts";

/** One-way latency of light in fibre per km of route, µs. */
export const US_PER_KM = 5;
/** Contract term of a long-haul circuit, months. */
export const CIRCUIT_TERM_MONTHS = 12;
/**
 * Long-haul cross-connects are numbered from here: customers take `10 + n` and dual-homed second legs `600 + n`,
 * so circuits sit in a range neither reaches.
 */
const LH_XC_K = 5000;
/** The first cross-connect number from `k` on that the datacenters do not use yet: two orders never share one. */
function freeXc(dc: DcState, id: (j: number) => string, k: number): string {
  for (let j = k; ; j++) if (!dc.crossConnects.some((x) => x.id === id(j))) return id(j);
}
const SPEEDS: readonly { speed: CircuitSpeed; port: PortType; mbps: number }[] = [
  { speed: "10G", port: "SFP+", mbps: 10_000 },
  { speed: "100G", port: "QSFP28", mbps: 100_000 },
];

export interface CircuitQuote {
  speed: CircuitSpeed;
  /** Router port type of the handoff. */
  port: PortType;
  /** Fibre route, km. */
  km: number;
  /** Round-trip delay the carrier promises, ms. */
  rttMs: number;
  setup: number;
  monthly: number;
  leadDays: number;
  termMonths: number;
}

export interface CircuitEndView {
  dc: string;
  xc: string;
  panel: string | null;
  port: number | null;
}

export interface CircuitView {
  id: string;
  speed: CircuitSpeed;
  km: number;
  rttMs: number;
  monthly: number;
  ordered: number;
  dueDay: number;
  delivered: number | null;
  cut: boolean;
  a: CircuitEndView;
  b: CircuitEndView;
}

/** A carrier's customer portal: the route between the player's datacenters, its price list and the player's circuits. */
export interface CarrierView {
  name: string;
  short: string;
  /** Browser address. */
  site: string;
  /** Datacenter names of the A end (home) and B end (second city), and the straight-line distance. */
  aEnd: string;
  bEnd: string;
  distanceKm: number;
  quotes: CircuitQuote[];
  circuits: CircuitView[];
}

const rtt = (latencyUs: number) => Math.round((latencyUs * 2) / 100) / 10;
const round = (x: number, step: number) => Math.round(x / step) * step;

/** Carrier `c`'s price list between the two datacenters. */
export function quotesOf(city: CityState, c: CarrierSpec): CircuitQuote[] {
  const km = Math.round(city.names.distanceKm * c.routeFactor);
  const monthly10 = round((600 + 2.5 * km) * c.price, 10);
  return SPEEDS.map(({ speed, port }) => ({
    speed,
    port,
    km,
    rttMs: rtt(km * US_PER_KM),
    setup: round((speed === "10G" ? 2500 : 4000) * c.price, 50),
    monthly: speed === "10G" ? monthly10 : round(monthly10 * 2.6, 10),
    leadDays: c.leadDays,
    termMonths: CIRCUIT_TERM_MONTHS,
  }));
}

const carrierSite = (c: CarrierSpec) => `portal.${c.domain}`;

/** The highest panel port in datacenter `site` with no cross-connect and no cable on it. */
function freePanelPort(dc: DcState, site: string): { panel: string; port: number } | null {
  const racks = new Set(dc.racks.filter((r) => r.dc === site).map((r) => r.id));
  const taken = new Set([
    ...dc.crossConnects.flatMap((x) => (x.panelPort ? [`${x.panelPort.panel}:${x.panelPort.port}`] : [])),
    ...dc.cables.flatMap((c) => [c.a, c.b]).flatMap((e) => (e.kind === "panel" ? [`${e.panel}:${e.port}`] : [])),
  ]);
  for (const p of dc.panels.filter((x) => racks.has(x.rack)))
    for (let port = p.ports; port >= 1; port--) if (!taken.has(`${p.id}:${port}`)) return { panel: p.id, port };
  return null;
}

function endView(s: GameState, xc: string): CircuitEndView {
  const x = s.dc.crossConnects.find((c) => c.id === xc);
  return { dc: dcNameOf(s, x?.dc), xc, panel: x?.panelPort?.panel ?? null, port: x?.panelPort?.port ?? null };
}

export function carrierViews(s: GameState): CarrierView[] {
  const city = s.city2;
  if (!city) return [];
  const monthly = (c: Circuit) => {
    const k = s.finance.contracts.find((x) => x.id === c.contract);
    return k ? Math.round(k.commitMbps * k.commitRate) : 0;
  };
  return structuredClone(
    city.carriers.map((c) => ({
      name: c.name,
      short: c.short,
      site: carrierSite(c),
      aEnd: s.names.dc.name,
      bEnd: city.names.dc.name,
      distanceKm: city.names.distanceKm,
      quotes: quotesOf(city, c),
      circuits: city.circuits
        .filter((x) => x.carrier === c.short)
        .map((x) => ({ id: x.id, speed: x.speed, km: x.km, rttMs: rtt(x.latencyUs), monthly: monthly(x), ordered: x.ordered, dueDay: x.dueDay, delivered: x.delivered, cut: circuitCut(s, x), a: endView(s, x.xcA), b: endView(s, x.xcB) })),
    })),
  );
}

/**
 * Orders a circuit from carrier `short` at `speed`: pays the setup fee, signs the contract (billed from handover),
 * reserves a panel port in each datacenter for the carrier's cross-connects and sends the confirmation and both LOAs.
 */
export function orderCircuit(s: GameState, short: string, speed: CircuitSpeed): Circuit {
  const city = s.city2;
  if (!city) throw new TextError(tx("error.carrier.noCity"));
  const carrier = city.carriers.find((c) => c.short === short);
  if (!carrier) throw new TextError(tx("error.carrier.unknown", { carrier: short }));
  const q = quotesOf(city, carrier).find((x) => x.speed === speed);
  if (!q) throw new TextError(tx("error.carrier.speed", { speed }));
  const portA = freePanelPort(s.dc, s.names.site);
  if (!portA) throw new TextError(tx("error.carrier.noPort", { dc: s.names.dc.name }));
  const portB = freePanelPort(s.dc, city.names.site);
  if (!portB) throw new TextError(tx("error.carrier.noPort", { dc: city.names.dc.name }));
  const mbps = SPEEDS.find((x) => x.speed === speed)!.mbps;
  const contract = signContract(s, { party: "supplier", counterparty: carrier.name, device: null, quote: { portMbps: mbps, commitMbps: mbps, commitRate: q.monthly / mbps, burstRate: 0, termMonths: q.termMonths, deliveryDays: q.leadDays } });
  s.cash -= q.setup;
  const k = city.circuits.length + 1;
  const circuit: Circuit = {
    id: `${carrier.short}/LH/${String(100000 + ((city.names.xcBase * 13 + k * 1009) % 900000)).padStart(6, "0")}`,
    carrier: carrier.short,
    speed,
    km: q.km,
    latencyUs: q.km * US_PER_KM,
    ordered: s.day,
    dueDay: addWorkingDays(s.day, q.leadDays),
    delivered: null,
    xcA: freeXc(s.dc, (j) => xcId(s.names, LH_XC_K + j), k),
    xcB: freeXc(s.dc, (j) => cityXcId(city.names, LH_XC_K + j), k),
    contract: contract.id,
    cut: false,
  };
  s.ledger.push({ day: s.day, label: tx("ledger.circuitSetup", { circuit: circuit.id, carrier: carrier.name }), amount: -q.setup });
  city.circuits.push(circuit);
  const xcs: CrossConnect[] = [
    { id: circuit.xcA, dc: s.names.site, to: lhTo(circuit.id, "a"), panelPort: portA },
    { id: circuit.xcB, dc: city.names.site, to: lhTo(circuit.id, "b"), panelPort: portB },
  ];
  s.dc.crossConnects.push(...xcs);
  const thread = `circuit-${circuit.id}`;
  const a = s.names.dc.name;
  const b = city.names.dc.name;
  send(s, {
    thread,
    subject: tx("mail.circuit.order.subject", { circuit: circuit.id, speed, a, b }),
    ...byTeam(carrier, "provisioning", tx("mail.circuit.order.body", { carrier: carrier.name, circuit: circuit.id, speed, a, b, km: q.km, rtt: q.rttMs, due: circuit.dueDay, monthly: q.monthly, setup: q.setup, months: q.termMonths })),
  });
  for (const [end, x, dc] of [["A", xcs[0]!, a], ["B", xcs[1]!, b]] as const)
    send(s, {
      thread,
      subject: tx("mail.circuit.loa.subject", { circuit: circuit.id, end, dc }),
      ...byTeam(carrier, "provisioning", tx("mail.circuit.loa.body", { company: s.company, carrier: carrier.name, circuit: circuit.id, end, dc, xc: x.id, panel: x.panelPort!.panel, port: x.panelPort!.port, due: circuit.dueDay })),
    });
  return circuit;
}

/** Morning: circuits due today are handed over; billing starts and the carrier sends the test results. */
export function carrierMorning(s: GameState): void {
  const city = s.city2;
  if (!city) return;
  for (const c of city.circuits) {
    if (c.delivered !== null || c.dueDay > s.day) continue;
    c.delivered = s.day;
    startBilling(s, c.contract);
    const carrier = city.carriers.find((x) => x.short === c.carrier)!;
    const a = endView(s, c.xcA);
    const b = endView(s, c.xcB);
    send(s, {
      thread: `circuit-${c.id}`,
      subject: tx("mail.circuit.live.subject", { circuit: c.id }),
      ...byTeam(carrier, "provisioning", tx("mail.circuit.live.body", { circuit: c.id, speed: c.speed, a: a.dc, b: b.dc, rtt: rtt(c.latencyUs), xcA: a.xc, panelA: a.panel ?? "-", portA: a.port ?? 0, xcB: b.xc, panelB: b.panel ?? "-", portB: b.port ?? 0 })),
    });
  }
}
