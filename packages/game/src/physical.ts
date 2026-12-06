/** Game wiring of the DC layer: world placement, topology from link states, ordering, remote hands, DCIM views. */
import { TextError, tx, type Text } from "@bgp-tycoon/i18n";
import type { Link, LinkEnd } from "@bgp-tycoon/net";
import { addWorkingDays, streamRand } from "./calendar.ts";
import {
  actionSite,
  applyAction,
  CABLES,
  completeTickets,
  DEVICE_MODELS,
  feedKey,
  linkStates,
  OPTICS,
  openTicket,
  PDU_MAX_W,
  REMOTE_HANDS_FEE_USD,
  settlePower,
  type DcAction,
  type DcState,
  type End,
  type InventoryItem,
  type LinkReason,
  type PowerReport,
  type Ticket,
} from "./dc/index.ts";
import type { ModelId } from "./dc/catalogue.ts";
import { customerPort, DUAL_PORT, dualProviderOf } from "./business/customers.ts";
import { newVxState } from "@bgp-tycoon/persona";
import { send } from "./mail.ts";
import type { GameState, Order, OrderLine, PlayerDevice } from "./state.ts";
import { fqdn, linuxDevice, playerOf } from "./world.ts";
import { rhId, type UpstreamSpec, type WorldNames } from "./world/names.ts";
import { allUpstreams, circuitOf, dcSender, isLongHaulTo, longHaulLinks, longHaulLit } from "./city/index.ts";
import { fabricId, IX_PORTS, IX_XC_TO, PLAYER_FABRIC_PORT } from "./ix/index.ts";
import { approveCapex } from "./board/index.ts";

const SUPPLIER = tx("sender.supplier");
/** Working days from order to delivery at the datacenter. */
export const DELIVERY_DAYS = 3;

/** The cross-connect `to` name of an upstream and the provider port it lands on. */
const providerOf = (u: UpstreamSpec) => `upstream:${u.label}`;
const providerEnd = (s: GameState, to: string) => allUpstreams(s).find((u) => providerOf(u) === to);

/** Day-1 DC: the first router in the first rack fed from A and B, LR optics in eth1/eth2, the first upstream delivered on the first panel's port 1 and patched to eth1. */
export function initialDc(n: WorldNames): DcState {
  const pdus = () => ({ A: { maxW: PDU_MAX_W, tripped: false }, B: { maxW: PDU_MAX_W, tripped: false } });
  const player = playerOf(n);
  return {
    datacenters: [{ id: n.site, name: n.dc.name, remote: false }],
    racks: n.racks.map((id) => ({ id, dc: n.site, name: id, units: 42, pdus: pdus() })),
    devices: [
      {
        id: player.id,
        model: "r-small",
        rack: n.racks[0]!,
        u: 20,
        psus: ["A", "B"],
        ports: DEVICE_MODELS["r-small"].ports.map((p) => ({ name: p.name, optic: player.ifaces.includes(p.name) ? "SFP+-10G-LR" : null })),
      },
    ],
    inventory: [],
    panels: n.panels.map((id, i) => ({ id, rack: n.racks[i]!, ports: 24 })),
    ...connectUpstreamParts(n, 0),
  };
}

/** Upstream `i`'s cross-connect on the first panel's port i+1, patched to the player's interface for it. */
function connectUpstreamParts(n: WorldNames, i: number): Pick<DcState, "cables" | "crossConnects"> {
  const u = n.upstreams[i]!;
  const panel = n.panels[0]!;
  return {
    crossConnects: [{ id: u.xc, dc: n.site, to: providerOf(u), panelPort: { panel, port: i + 1 } }],
    cables: [{ id: `c-${u.id}`, a: { kind: "port", dev: playerOf(n).id, port: u.playerIface }, b: { kind: "panel", panel, port: i + 1 }, fibre: "SMF", lengthM: 3 }],
  };
}

/** The provider delivers and patches upstream `u` (M1's morning cabling of the second upstream). */
export function connectUpstream(n: WorldNames, dc: DcState, u: UpstreamSpec): DcState {
  const parts = connectUpstreamParts(n, n.upstreams.indexOf(u));
  return { ...dc, crossConnects: [...dc.crossConnects, ...parts.crossConnects], cables: [...dc.cables, ...parts.cables] };
}

/** A provider's port behind a cross-connect: its net end, port speed and latency. */
interface ProviderPort {
  end: LinkEnd;
  mbps: number;
  latencyUs: number;
}

/**
 * The provider port behind a cross-connect `to`: an upstream, or a customer whose router is on the network
 * (its contract's port speed); null for anything else.
 */
function providerPort(s: GameState, to: string): ProviderPort | null {
  const upstream = providerEnd(s, to);
  if (upstream) return { end: { dev: upstream.id, iface: "eth1" }, mbps: 1000, latencyUs: upstream.linkLatencyUs };
  // M5 Task 3: the IX port lands on the fabric at the port's speed.
  if (to === IX_XC_TO && s.ix.port) return { end: { dev: fabricId(s.names), iface: PLAYER_FABRIC_PORT }, mbps: IX_PORTS.find((p) => p.speed === s.ix.port!.speed)!.mbps, latencyUs: 200 };
  if (!to.startsWith("customer:")) return null;
  // M6: a dual-homed customer's second circuit (`customer:<id>:b`) lands on its router's eth2.
  const leg = s.business.customers.flatMap((x) => (`customer:${x.id}` === to ? [{ c: x, iface: customerPort(x) }] : x.dual && dualProviderOf(x) === to ? [{ c: x, iface: DUAL_PORT }] : []))[0];
  if (!leg?.c.device || !s.world.topology.devices.some((d) => d.id === leg.c.device)) return null;
  const mbps = s.finance.contracts.find((k) => k.id === leg.c.contract)?.portMbps ?? 1000;
  return { end: { dev: leg.c.device, iface: leg.iface }, mbps, latencyUs: 300 };
}

/** Far end of a link-state key part: a device port, or a provider port; null for unmodelled providers. */
function netEnd(s: GameState, part: string): ProviderPort | { end: LinkEnd; mbps: null; latencyUs: null } | null {
  const provider = providerPort(s, part);
  if (provider) return provider;
  if (part.startsWith("upstream:") || part.startsWith("customer:") || part === IX_XC_TO) return null;
  const i = part.lastIndexOf(":");
  return { end: { dev: part.slice(0, i), iface: part.slice(i + 1) }, mbps: null, latencyUs: null };
}

/** Feeds under planned maintenance today. */
const downToday = (s: GameState) => new Set(s.maintenance.filter((m) => m.day === s.day).map((m) => feedKey(m.rack, m.feed)));

/** Whether the provider port behind cross-connect `to` is up: shut for an upstream's maintenance, it sends no light. */
const providerLit = (s: GameState) => (to: string): boolean => {
  const p = providerPort(s, to);
  const iface = p && s.world.ai.find((d) => d.id === p.end.dev)?.config.interfaces.find((i) => i.name === p.end.iface);
  return iface ? iface.up : true;
};

/**
 * Settles power (persisting trips) and rebuilds the player-side topology from DC link states:
 * a link exists while its cable path is complete and is up while it is physically lit.
 */
export function settlePhysical(s: GameState): PowerReport {
  const { dc, report } = settlePower(s.dc, downToday(s));
  s.dc = dc;
  const dcIds = new Set(dc.devices.map((d) => d.id));
  const links: Link[] = [];
  const states = linkStates(dc, { powered: report.powered });
  for (const [key, st] of states) {
    const [p, q] = key.split("|") as [string, string];
    // M6: the two ends of a long-haul circuit become one link below.
    if (isLongHaulTo(p) || isLongHaulTo(q)) continue;
    const pe = netEnd(s, p);
    const qe = netEnd(s, q);
    if (!pe || !qe) continue;
    // The DC device is the `a` end (provider ends sort either way).
    const [x, y] = dcIds.has(pe.end.dev) ? [pe.end, qe.end] : [qe.end, pe.end];
    const provider = pe.mbps === null ? qe : pe;
    const optic = dc.devices.find((d) => d.id === x.dev)?.ports.find((pt) => pt.name === x.iface)?.optic;
    links.push({ a: x, b: y, mbps: provider.mbps ?? (optic ? OPTICS[optic].gbps : 10) * 1000, latencyUs: provider.latencyUs ?? 5, up: st.up });
  }
  links.push(...longHaulLinks(s, states));
  const topo = s.world.topology;
  topo.links = [...links, ...topo.links.filter((l) => !dcIds.has(l.a.dev) && !dcIds.has(l.b.dev))];
  return report;
}

/** A new player device; the model decides its personality (M4 plan decision 4). */
function newPlayerDevice(s: GameState, id: string, model: ModelId): PlayerDevice {
  const hostname = fqdn(s.names, id);
  if (DEVICE_MODELS[model].persona === "vendor-x") return { id, hostname, persona: "vendor-x", fs: {}, applied: null, vx: newVxState() };
  return linuxDevice(id, hostname, s.day);
}

/**
 * Keeps the player's devices in step with the racks: a device racked for the first time becomes a player device and
 * a net device; one taken out of its rack moves to `world.stored` with its files and applied config, and comes back
 * from there when racked again. Its topology entry stays (it has no links and no config while stored), so interface
 * numbering elsewhere does not shift.
 */
function syncDevices(s: GameState): void {
  const stored = s.world.stored ?? [];
  for (const d of s.dc.devices) {
    const live = s.world.devices.findIndex((x) => x.id === d.id);
    const kept = stored.findIndex((x) => x.id === d.id);
    if (d.rack === null) {
      if (live >= 0) stored.push(...s.world.devices.splice(live, 1));
      continue;
    }
    if (live >= 0) continue;
    if (kept >= 0) {
      s.world.devices.push(...stored.splice(kept, 1));
      continue;
    }
    s.world.devices.push(newPlayerDevice(s, d.id, d.model));
    s.world.topology.devices.push({ id: d.id, asn: s.names.asn, ifaces: DEVICE_MODELS[d.model].ports.map((p) => p.name) });
  }
  if (stored.length) s.world.stored = stored;
  else delete s.world.stored;
}

export type DcActResult = { kind: "done" } | { kind: "ticket"; id: string; dueDay: number };

/** Local sites apply at once (throws on a refused action); remote sites open a remote hands ticket. */
export function dcAct(s: GameState, action: DcAction): DcActResult {
  const site = actionSite(s.dc, action);
  const dc = s.dc.datacenters.find((d) => d.id === site);
  if (!dc) throw new TextError(tx("error.dc.noObject"));
  // Cross-connects are the datacenter's own work, so they always go through a ticket.
  if (dc.remote || action.kind === "crossConnect") {
    // A cross-connect move depends on nothing still pending, so refuse an impossible one before charging for it.
    const check = action.kind === "crossConnect" ? applyAction(s.dc, action) : null;
    if (check && !check.ok) throw new TextError(check.error);
    const t = openTicket(s.dc, rhId(s.names, s.tickets.length + 1, s.day), action, s.day, streamRand(s.rng.remoteHands));
    s.tickets.push(t);
    book(s, tx("ledger.remoteHands", { ticket: t.id, dc: dc.name }), -REMOTE_HANDS_FEE_USD);
    return { kind: "ticket", id: t.id, dueDay: t.dueDay };
  }
  const r = applyAction(s.dc, action);
  if (!r.ok) throw new TextError(r.error);
  s.dc = r.dc;
  syncDevices(s);
  return { kind: "done" };
}

export function book(s: GameState, label: Text, amount: number): void {
  s.cash += amount;
  s.ledger.push({ day: s.day, label, amount });
}

const itemPrice = (item: InventoryItem): number =>
  item.kind === "device" ? DEVICE_MODELS[item.model].priceUsd : item.kind === "optic" ? OPTICS[item.optic].priceUsd : (CABLES.find((c) => c.fibre === item.fibre && c.lengthM === item.lengthM)?.priceUsd ?? NaN);

export const itemName = (item: InventoryItem): Text =>
  item.kind === "device" ? tx("common.verbatim", { text: DEVICE_MODELS[item.model].name }) : item.kind === "optic" ? tx("common.verbatim", { text: item.optic }) : tx("item.cable", { fibre: item.fibre, m: item.lengthM });

export interface CatalogueEntry {
  item: InventoryItem;
  name: Text;
  priceUsd: number;
}

export function catalogue(): CatalogueEntry[] {
  const items: InventoryItem[] = [
    ...Object.values(DEVICE_MODELS).map((m): InventoryItem => ({ kind: "device", model: m.id })),
    ...Object.values(OPTICS).map((o): InventoryItem => ({ kind: "optic", optic: o.id })),
    ...CABLES.map((c): InventoryItem => ({ kind: "cable", fibre: c.fibre, lengthM: c.lengthM })),
  ];
  return items.map((item) => ({ item, name: itemName(item), priceUsd: itemPrice(item) }));
}

/** Charges the order now; it arrives in the datacenter inventory after `DELIVERY_DAYS` working days. Above the board's capex limit it needs an approved request (M7). */
export function placeOrder(s: GameState, dcId: string, lines: OrderLine[]): Order {
  if (!s.dc.datacenters.some((d) => d.id === dcId)) throw new TextError(tx("error.order.noDc", { dc: dcId }));
  if (lines.length === 0 || lines.some((l) => !Number.isInteger(l.qty) || l.qty < 1 || !Number.isFinite(itemPrice(l.item)))) throw new TextError(tx("error.order.lines"));
  const total = lines.reduce((sum, l) => sum + itemPrice(l.item) * l.qty, 0);
  const approval = approveCapex(s, total);
  const order: Order = { id: `o${s.orders.length + 1}`, dc: dcId, lines: lines.map((l) => ({ item: { ...l.item }, qty: l.qty })), total, dueDay: addWorkingDays(s.day, DELIVERY_DAYS), delivered: false };
  if (approval) approval.used = order.id;
  s.orders.push(order);
  s.cash -= total;
  s.ledger.push({ day: s.day, label: tx("ledger.order", { order: order.id }), amount: -total, capex: true });
  return order;
}

const listLines = (lines: OrderLine[]): Text[] => lines.map((l) => tx("mail.order.line", { qty: String(l.qty).padStart(3), item: itemName(l.item) }));

/** Morning: deliveries due today and remote hands tickets due today (their mail always says done). */
export function morningPhysical(s: GameState): void {
  for (const o of s.orders) {
    if (o.delivered || o.dueDay > s.day) continue;
    o.delivered = true;
    for (const l of o.lines) {
      const line = s.dc.inventory.find((x) => x.dc === o.dc && JSON.stringify(x.item) === JSON.stringify(l.item));
      if (line) line.qty += l.qty;
      else s.dc.inventory.push({ dc: o.dc, item: { ...l.item }, qty: l.qty });
    }
    send(s, { thread: `order-${o.id}`, from: SUPPLIER, subject: tx("mail.order.subject", { order: o.id }), body: tx("mail.order.body", { order: o.id, dc: o.dc, lines: listLines(o.lines) }) });
  }
  const r = completeTickets(s.dc, s.tickets, s.day);
  s.dc = r.dc;
  s.tickets = r.tickets;
  syncDevices(s);
  for (const c of r.completed) {
    const subject = tx(c.error ? "mail.rh.failedSubject" : "mail.rh.doneSubject", { ticket: c.ticket.id });
    send(s, { thread: `rh-${c.ticket.id}`, subject, ...dcSender(s, actionSite(s.dc, c.ticket.action), tx(c.error ? "mail.rh.failedBody" : "mail.rh.doneBody", { ticket: c.ticket.id, action: describe(c.ticket.action), error: c.error ?? "" })) });
  }
}

export function describe(a: DcAction): Text {
  switch (a.kind) {
    case "install":
      return tx("dc.action.install", { model: a.model, dev: a.dev, rack: a.rack, u: a.u });
    case "uninstall":
      return tx("dc.action.uninstall", { dev: a.dev });
    case "insertOptic":
      return tx("dc.action.insertOptic", { optic: a.optic, dev: a.dev, port: a.port });
    case "removeOptic":
      return tx("dc.action.removeOptic", { dev: a.dev, port: a.port });
    case "cable":
      return tx("dc.action.cable", { a: endText(a.a), b: endText(a.b) });
    case "uncable":
      return tx("dc.action.uncable", { cable: a.cable });
    case "power":
      return a.feed ? tx("dc.action.power", { dev: a.dev, psu: a.psu + 1, feed: a.feed }) : tx("dc.action.unpower", { dev: a.dev, psu: a.psu + 1 });
    case "crossConnect":
      return tx("dc.action.crossConnect", { xc: a.xc, panel: a.panelPort.panel, port: a.panelPort.port });
    case "resetFeed":
      return tx("dc.action.resetFeed", { feed: a.feed, rack: a.rack });
  }
}

const endText = (e: End): Text =>
  e.kind === "port" ? tx("dc.end.port", { dev: e.dev, port: e.port }) : e.kind === "panel" ? tx("dc.end.panel", { panel: e.panel, port: e.port }) : tx("dc.end.xc", { xc: e.xc });

export interface DcLinkView {
  key: string;
  up: boolean;
  reason: LinkReason | null;
  rxDbm: number;
}

/** Everything DCIM shows. Remote hands tickets omit what the technician will really do. */
export interface DcView {
  dc: DcState;
  links: DcLinkView[];
  power: { feeds: PowerReport["feeds"]; singleFed: string[] };
  tickets: Omit<Ticket, "wrong">[];
  orders: Order[];
  /** Planned maintenance from today on; past windows are left out. */
  maintenance: GameState["maintenance"];
  /** Host name of every player device, racked or stored, by device id. */
  hostnames: Record<string, string>;
  /** Display name of each cross-connect's far side (`to`): the upstream's short name, the customer, the IX. */
  xcNames: Record<string, string>;
}

export function dcView(s: GameState): DcView {
  const { report } = settlePower(s.dc, downToday(s));
  // The optical level the router itself reads: loss of light while the far end is down.
  const lit = providerLit(s);
  const links = [...linkStates(s.dc, { powered: report.powered, farLit: (to) => (isLongHaulTo(to) ? longHaulLit(s, to, report.powered) : lit(to)) })].map(([key, st]) => ({ key, ...st }));
  return {
    dc: structuredClone(s.dc),
    links,
    power: { feeds: report.feeds, singleFed: report.singleFed },
    tickets: s.tickets.map(({ wrong: _, ...t }) => structuredClone(t)),
    orders: structuredClone(s.orders),
    maintenance: s.maintenance.filter((m) => m.day >= s.day).map((m) => ({ ...m })),
    hostnames: Object.fromEntries([...s.world.devices, ...(s.world.stored ?? [])].map((d) => [d.id, d.hostname])),
    xcNames: Object.fromEntries(s.dc.crossConnects.map((x) => [x.to, xcName(s, x.to)])),
  };
}

function xcName(s: GameState, to: string): string {
  if (to === IX_XC_TO) return s.names.ix.name;
  const lh = circuitOf(s, to);
  if (lh) return `${lh.circuit.carrier} ${lh.circuit.id}`;
  const upstream = providerEnd(s, to);
  if (upstream) return upstream.short;
  return s.business.customers.find((c) => `customer:${c.id}` === to || (c.dual && dualProviderOf(c) === to))?.name ?? to;
}
