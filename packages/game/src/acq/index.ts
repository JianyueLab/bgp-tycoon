/**
 * M7 Task 1: the acquisition target on the network. `unlockAcquisition` (chapter 7) puts a seeded regional ISP in a
 * third city on the network: two vendor-x routers the player may log into read-only (`dd-audit`), its customers, its
 * upstream, and a data room in the Browser. `transferOwnership` (at closing) hands the routers and their site over.
 */
import { TextError, tx } from "@bgp-tycoon/i18n";
import { appliedVx } from "@bgp-tycoon/persona";
import { formatPrefix, forward, parseCidr, parseIp, parsePrefix, type Flow, type IpAddr, type NetState, type Policy, type Prefix, type RunningConfig } from "@bgp-tycoon/net";
import type { SyntheticHop } from "@bgp-tycoon/persona";
import { byCast, byTeam } from "../cast.ts";
import { allUpstreams } from "../city/index.ts";
import { DEVICE_MODELS, PDU_MAX_W, type Cable, type CrossConnect, type DcDevice } from "../dc/index.ts";
import { send } from "../mail.ts";
import { settlePhysical } from "../physical.ts";
import { addRoa, addRoute, regenerateFilters } from "../registry/index.ts";
import type { AiDevice, GameState, PlayerDevice } from "../state.ts";
import { remoteConfig, synthetic } from "../world.ts";
import { acqXcId } from "./geo.ts";
import { ACQ_USER, CORE_PORT, CUSTOMER_IFACE, customerAddrs, newAcquisition, UPSTREAM_PORT } from "./generate.ts";
import type { AcqCustomer, AcqMonth, AcqState, Target } from "./types.ts";

export { acqDistances, acqXcId } from "./geo.ts";
export { ACQ_USER, ACQ_V4, ACQ_V6, CORE_PORT, newAcquisition, REGIONAL_ISPS, UPSTREAM_PORT } from "./generate.ts";
export { FINDING_KINDS, type AcqCustomer, type AcqMonth, type AcqNames, type AcqRouter, type AcqState, type AcqUpstream, type FindingKind, type Target, type TargetCustomer, type TargetFlaw, type TargetSupplier } from "./types.ts";

const pfx = (s: string): Prefix => parsePrefix(s)!;
const ALL: Policy = { kind: "all" };
/** The customer exports what it originates and nothing it learned. */
const OWN_ROUTES: Policy = { kind: "rules", rules: [{ match: [{ kind: "source", source: "static" }], actions: [], terminal: "accept" }], default: "reject" };

/** The data room's Browser address. */
export const dataRoomSite = (a: Pick<AcqState, "names">): string => `dataroom.${a.names.domain}`;

/** A target customer's router: its prefixes, one session per family to the target's router. */
function customerRouterConfig(c: AcqCustomer, asn: number): RunningConfig {
  const a = customerAddrs(c);
  const nets = [c.prefix4, c.prefix6].map(pfx);
  const session = (name: string, peer: string, af: 4 | 6) => ({ name, peer: parseIp(peer)!, peerAs: asn, source: null, multihop: false, rrClient: false, families: [{ af, import: ALL, export: OWN_ROUTES, nextHopSelf: false }] });
  return {
    hostname: `border1.${c.name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
    routerId: parseIp(a.peer4) as number,
    interfaces: [
      { name: CUSTOMER_IFACE, up: true, mtu: 1500, addrs: [parseCidr(`${a.peer4}/31`)!, parseCidr(`${a.peer6}/127`)!] },
      { name: "lo", up: true, mtu: 65536, addrs: [{ addr: a.host4, len: 32 }, { addr: a.host6, len: 128 }] },
    ],
    statics: nets.map((net) => ({ net, via: null, blackhole: true })),
    ospf: [],
    bgp: { localAs: c.asn, sessions: [session("transit4", a.ours4, 4), session("transit6", a.ours6, 6)] },
    originate: nets,
    originateOspf: false,
  };
}

/** The target's upstream border: accepts the target's space (up to /24 and /48) and its customers' prefixes. */
function upstreamConfig(a: Omit<AcqState, "day" | "owned" | "asnReturned">): RunningConfig {
  const u = a.upstream.spec;
  const at = (p: string, n: number): IpAddr => {
    const x = pfx(p);
    return typeof x.addr === "number" ? x.addr + n : x.addr + BigInt(n);
  };
  const own = [{ prefix: pfx(a.names.prefix4), ge: 22, le: 24 }, { prefix: pfx(a.names.prefix6), ge: 32, le: 48 }, ...a.customers.flatMap((c) => [c.prefix4, c.prefix6].map((p) => ({ prefix: pfx(p), ge: pfx(p).len, le: pfx(p).len })))];
  const customer: Policy = { kind: "rules", rules: [{ match: [{ kind: "prefix", set: own, negate: false }], actions: [], terminal: "accept" }], default: "reject" };
  const cidr = (p: string, n: number) => ({ addr: at(p, n), len: pfx(p).len });
  return {
    hostname: u.hostname,
    routerId: at(u.link4, 0) as number,
    interfaces: [
      { name: "eth1", up: true, mtu: 1500, addrs: [cidr(u.link4, 0), cidr(u.link6, 0)] },
      { name: "eth2", up: true, mtu: 9000, addrs: [cidr(u.core4, 0), cidr(u.core6, 0)] },
    ],
    statics: [],
    ospf: [],
    bgp: {
      localAs: u.asn,
      sessions: [
        { name: "customer", peer: at(u.link4, 1), peerAs: a.names.asn, source: null, multihop: false, rrClient: false, families: [{ af: 4, import: customer, export: ALL, nextHopSelf: false }] },
        { name: "customer6", peer: at(u.link6, 1), peerAs: a.names.asn, source: null, multihop: false, rrClient: false, families: [{ af: 6, import: customer, export: ALL, nextHopSelf: false }] },
        {
          name: "core",
          peer: at(u.core4, 1),
          peerAs: u.asn,
          source: null,
          multihop: false,
          rrClient: false,
          families: [
            { af: 4, import: ALL, export: ALL, nextHopSelf: true },
            { af: 6, import: ALL, export: ALL, nextHopSelf: true },
          ],
        },
      ],
    },
    originate: [pfx(u.link4), pfx(u.link6)],
    originateOspf: false,
  };
}

/**
 * Puts the acquisition target on the network (idempotent; returns it): its routers, customers and upstream as AI
 * devices with their links, and mails the data room access. The home world is untouched.
 */
export function unlockAcquisition(s: GameState): AcqState {
  if (s.acq) return s.acq;
  const gen = newAcquisition(s.seed, s.names);
  const u = gen.upstream.spec;
  const ai: AiDevice[] = [
    ...gen.routers.map((r): AiDevice => ({ id: r.id, role: "acquired", config: appliedVx({ hostname: r.hostname, state: r.vx }) })),
    ...gen.customers.map((c): AiDevice => ({ id: c.device!, role: "acquired", config: customerRouterConfig(c, gen.names.asn) })),
    { id: u.id, role: "acquired", config: upstreamConfig(gen) },
    { id: u.remote, role: "acquired", config: remoteConfig(s.names, u) },
  ];
  s.world.ai.push(...ai);
  const vxPorts = DEVICE_MODELS["vx-edge"].ports.map((p) => p.name);
  const topo = s.world.topology;
  topo.devices.push(
    ...gen.routers.map((r) => ({ id: r.id, asn: gen.names.asn, ifaces: vxPorts })),
    ...gen.customers.map((c) => ({ id: c.device!, asn: c.asn, ifaces: [CUSTOMER_IFACE] })),
    { id: u.id, asn: u.asn, ifaces: ["eth1", "eth2"] },
    { id: u.remote, asn: u.asn, ifaces: ["eth1"] },
  );
  const [edge1, edge2] = gen.routers as [(typeof gen.routers)[0], (typeof gen.routers)[0]];
  topo.links.push(
    { a: { dev: edge1.id, iface: CORE_PORT }, b: { dev: edge2.id, iface: CORE_PORT }, mbps: 10_000, latencyUs: 5, up: true },
    { a: { dev: edge1.id, iface: UPSTREAM_PORT }, b: { dev: u.id, iface: "eth1" }, mbps: gen.upstream.quote.portMbps, latencyUs: u.linkLatencyUs, up: true },
    { a: { dev: u.id, iface: "eth2" }, b: { dev: u.remote, iface: "eth1" }, mbps: 100_000, latencyUs: 1000, up: true },
    ...gen.customers.map((c) => ({ a: { dev: c.router, iface: c.port }, b: { dev: c.device!, iface: CUSTOMER_IFACE }, mbps: c.portMbps, latencyUs: 300, up: true })),
  );
  const acq: AcqState = { ...gen, day: s.day, owned: null, asnReturned: null };
  s.acq = acq;
  const n = gen.names;
  send(s, {
    thread: `acq-${n.short.toLowerCase()}`,
    subject: tx("mail.acq.dataRoom.subject", { target: n.name }),
    ...byTeam({ name: n.name, domain: n.domain }, "board", tx("mail.acq.dataRoom.body", { target: n.name, company: s.company, city: n.city, site: dataRoomSite(acq), user: ACQ_USER, routers: gen.routers.map((r) => r.hostname), asn: n.asn })),
  });
  return acq;
}

/** Whether `id` is one of the target's routers and the player does not own it yet (read-only login). */
export const acqReadOnly = (s: GameState, id: string): boolean => !!s.acq && s.acq.owned === null && s.acq.routers.some((r) => r.id === id);

/** The target's routers as devices the Terminal can log into before the transfer (read-only). */
export function acqShellDevices(s: GameState): PlayerDevice[] {
  const a = s.acq;
  if (!a || a.owned !== null) return [];
  return a.routers.map((r) => ({ id: r.id, hostname: r.hostname, persona: "vendor-x" as const, fs: {}, applied: s.world.ai.find((d) => d.id === r.id)?.config ?? null, vx: r.vx }));
}

/**
 * Closing (M7 Task 2 runs it): the player owns the target. Its routers become the player's vendor-x devices with full
 * access, racked in its site, now a remote datacenter in DCIM whose cross-connects carry the customer and upstream
 * links; its address space, ROAs and route objects move into the player's RIR account, and its customers' route
 * objects join the player's customers'. Idempotent.
 */
export function transferOwnership(s: GameState): void {
  const a = s.acq;
  if (!a || a.owned !== null) return;
  const n = a.names;
  const ids = new Set(a.routers.map((r) => r.id));
  for (const r of a.routers) {
    const ai = s.world.ai.find((d) => d.id === r.id);
    s.world.devices.push({ id: r.id, hostname: r.hostname, persona: "vendor-x", fs: {}, applied: ai?.config ?? appliedVx({ hostname: r.hostname, state: r.vx }), vx: structuredClone(r.vx) });
  }
  s.world.ai = s.world.ai.filter((d) => !ids.has(d.id));

  // The site in DCIM: a rack with both routers, a panel with a cross-connect per customer and the upstream.
  const pdus = () => ({ A: { maxW: PDU_MAX_W, tripped: false }, B: { maxW: PDU_MAX_W, tripped: false } });
  s.dc.datacenters.push({ id: n.site, name: n.dc.name, remote: true });
  s.dc.racks.push({ id: n.rack, dc: n.site, name: n.rack, units: 42, pdus: pdus() });
  s.dc.panels.push({ id: n.panel, rack: n.rack, ports: 48 });
  const used = new Map<string, Set<string>>(a.routers.map((r) => [r.id, new Set([CORE_PORT])]));
  used.get(a.routers[0]!.id)!.add(UPSTREAM_PORT);
  for (const c of a.customers) used.get(c.router)!.add(c.port);
  const devices: DcDevice[] = a.routers.map((r, i) => ({
    id: r.id,
    model: "vx-edge",
    rack: n.rack,
    u: 30 + i * 2,
    psus: ["A", "B"],
    ports: DEVICE_MODELS["vx-edge"].ports.map((p) => ({ name: p.name, optic: used.get(r.id)!.has(p.name) ? "SFP+-10G-LR" : null })),
  }));
  s.dc.devices.push(...devices);
  const cables: Cable[] = [{ id: `c-${n.site}-core`, a: { kind: "port", dev: a.routers[0]!.id, port: CORE_PORT }, b: { kind: "port", dev: a.routers[1]!.id, port: CORE_PORT }, fibre: "SMF", lengthM: 3 }];
  const xcs: CrossConnect[] = [];
  const land = (k: number, dev: string, port: string, to: string, xc: string) => {
    cables.push({ id: `c-${dev}-${port}`, a: { kind: "port", dev, port }, b: { kind: "panel", panel: n.panel, port: k }, fibre: "SMF", lengthM: 3 });
    xcs.push({ id: xc, dc: n.site, to, panelPort: { panel: n.panel, port: k } });
  };
  land(1, a.routers[0]!.id, UPSTREAM_PORT, `${a.upstream.spec.id}:eth1`, a.upstream.spec.xc);
  a.customers.forEach((c, i) => land(i + 2, c.router, c.port, `${c.device}:${CUSTOMER_IFACE}`, acqXcId(a, i + 1)));
  s.dc.cables.push(...cables);
  s.dc.crossConnects.push(...xcs);
  // The cabling now carries these links.
  s.world.topology.links = s.world.topology.links.filter((l) => !ids.has(l.a.dev) && !ids.has(l.b.dev));
  settlePhysical(s);

  // Address space and RIR objects.
  for (const prefix of [n.prefix4, n.prefix6]) s.registry.allocations.push({ prefix, day: s.day });
  for (const r of a.registry.roas) addRoa(s.registry, r);
  for (const r of a.registry.routes) addRoute(s.registry, r);
  // The customers' own route objects, maintained by them as the player's customers now.
  for (const c of a.customers) for (const prefix of [c.prefix4, c.prefix6]) addRoute(s.registry, { prefix, origin: c.asn, holder: c.id });
  regenerateFilters(s.world, s.registry);
  a.owned = s.day;
}

/** The ASNs the player holds at the RIR: its own, and the target's from the transfer until returned. */
export interface AsnView {
  asn: number;
  /** Organisation it was registered to. */
  holder: string;
  /** The player's own ASN cannot be returned. */
  primary: boolean;
  /** Day it came to the player (0: the opening resources). */
  since: number;
}

export function rirAsns(s: GameState): AsnView[] {
  const a = s.acq;
  return [{ asn: s.registry.asn, holder: s.company, primary: true, since: 0 }, ...(a && a.owned !== null && a.asnReturned === null ? [{ asn: a.names.asn, holder: a.names.name, primary: false, since: a.owned }] : [])];
}

/** The router-wide AS of device `dev` on the network, or null. */
export const routerAs = (s: GameState, dev: string): number | null => (s.world.devices.find((d) => d.id === dev)?.applied ?? s.world.ai.find((d) => d.id === dev)?.config)?.bgp?.localAs ?? null;

/**
 * Returns the target's ASN to the RIR. Refused while it is not the player's to return, while route objects or ROAs
 * name it, while a router running as that AS has a BGP session up, or while any router on the network holds a route
 * originated by it. (A `local-as` on a session is not the router's AS: customers may keep peering with it, and the
 * routes they receive over it carry the old AS by design, so their routers do not count.)
 */
export function returnAsn(s: GameState, net: NetState, asn: number): void {
  const a = s.acq;
  if (!a || a.owned === null || a.asnReturned !== null || asn !== a.names.asn) throw new TextError(tx("error.rir.asnNotHeld", { asn }));
  const objects = s.registry.routes.filter((r) => r.origin === asn).length + s.registry.roas.filter((r) => r.asn === asn).length;
  if (objects > 0) throw new TextError(tx("error.rir.asnObjects", { asn, n: objects }));
  const session = net.sessions.find((x) => x.state === "Established" && routerAs(s, x.dev) === asn);
  if (session) throw new TextError(tx("error.rir.asnSessions", { asn, host: s.world.devices.find((d) => d.id === session.dev)?.hostname ?? session.dev }));
  const behindLocalAs = new Set(a.customers.map((c) => c.device));
  for (const [dev, routes] of net.rib) {
    if (behindLocalAs.has(dev)) continue;
    const r = routes.find((x) => x.bgp?.asPath.at(-1) === asn);
    if (r) throw new TextError(tx("error.rir.asnAnnounced", { asn, prefix: formatPrefix(r.prefix) }));
  }
  a.asnReturned = s.day;
  send(s, { thread: `rir-asn-${asn}`, subject: tx("mail.acq.asnReturned.subject", { asn }), ...byCast(s, "hostmaster", tx("mail.acq.asnReturned.body", { asn, holder: a.names.name })) });
}

/** What the deal needs: the target's money, customers, upstream and real flaws (null before the unlock). */
export function acqTarget(s: GameState): Target | null {
  const a = s.acq;
  if (!a) return null;
  const last = a.months.at(-1)!;
  return structuredClone({
    name: a.names.name,
    asn: a.names.asn,
    revenue: last.revenue,
    costs: monthCosts(last),
    customers: a.customers.map((c) => ({ id: c.id, name: c.name, asn: c.asn, prefix4: c.prefix4, prefix6: c.prefix6, device: c.device, portMbps: c.portMbps, commitMbps: c.commitMbps, commitRate: c.commitRate, burstRate: c.burstRate, monthsLeft: c.monthsLeft })),
    suppliers: [{ name: a.upstream.spec.name, device: a.upstream.spec.id, quote: a.upstream.quote, monthsLeft: a.upstream.monthsLeft }],
    flaws: a.flaws,
  });
}

export const monthCosts = (m: AcqMonth): number => m.transit + m.colocation + m.staff + m.other;

/** Traceroute's routers inside the target's upstream. */
export const acqSynthetic = (s: GameState): Record<string, SyntheticHop[]> => (s.acq ? synthetic({ ...s.names, upstreams: [s.acq.upstream.spec] }) : {});

/**
 * The target's customer traffic: the remote Internet sends to each customer and each customer sends back, through
 * the target's upstream while it carries the customer's prefix from the target, else through the home city's first
 * upstream. Swings daily like the player's own customers; flows without a route are dropped by the network core.
 */
export function acqFlows(s: GameState, net: NetState): Flow[] {
  const a = s.acq;
  if (!a) return [];
  const u = a.upstream.spec;
  const rib = net.rib.get(u.id) ?? [];
  return a.customers.flatMap((c, i): Flow[] => {
    const src = rib.some((r) => r.best && r.proto === "customer" && formatPrefix(r.prefix) === c.prefix4) ? u : s.names.upstreams[0]!;
    const mbps = c.demandMbps * (0.85 + (0.3 * ((s.day * 37 + i * 11) % 13)) / 12);
    return [
      { src: src.remote, dst: customerAddrs(c).host4, mbps: mbps * 0.6 },
      { src: c.device!, dst: parseIp(src.target4)!, mbps: mbps * 0.4 },
    ];
  });
}

/**
 * Whether target customer `id` is on the Internet today (SLA checks during the migration): packets get from it to
 * some upstream's Internet and back again, ours or the target's.
 */
export function acqCustomerUp(s: GameState, net: NetState, id: string): boolean {
  const a = s.acq;
  const c = a?.customers.find((x) => x.id === id);
  if (!a || !c || !c.device) return false;
  const host = customerAddrs(c).host4;
  return [...allUpstreams(s), a.upstream.spec].some((u) => forward(net, c.device!, parseIp(u.target4)!).outcome === "delivered" && forward(net, u.remote, host).outcome === "delivered");
}

// --- Data room ---------------------------------------------------------------------------------------------------

export interface DataRoomView {
  site: string;
  name: string;
  short: string;
  city: string;
  dc: string;
  asn: number;
  prefix4: string;
  prefix6: string;
  /** Day the data room opened, and the day ownership transferred (null before). */
  opened: number;
  owned: number | null;
  /** Monthly P&L, oldest first; costs broken down. */
  months: (AcqMonth & { costs: number; margin: number })[];
  customers: { name: string; asn: number; prefix4: string; prefix6: string; router: string; port: string; contract: string; portMbps: number; commitMbps: number; commitRate: number; burstRate: number; monthsLeft: number; overdue: number }[];
  upstream: { name: string; asn: number; contract: string; circuit: string; portMbps: number; commitMbps: number; commitRate: number; burstRate: number; termMonths: number; monthsLeft: number };
  roas: { prefix: string; maxLen: number; asn: number }[];
  routes: { prefix: string; origin: number }[];
  routers: { hostname: string; user: string }[];
  /** The network diagram, monospace. */
  diagram: string[];
}

/** The network diagram: the upstream, the two routers and the customers on each, side by side. */
function diagram(a: AcqState): string[] {
  const [e1, e2] = a.routers as [AcqState["routers"][0], AcqState["routers"][0]];
  const u = a.upstream;
  const short = (h: string) => h.split(".").slice(0, 2).join(".");
  const col = 46;
  const row = (l: string, r = "") => `${l.padEnd(col)}${r}`.trimEnd();
  const list = (router: string) => a.customers.filter((c) => c.router === router).map((c) => `${c.port.padEnd(10)}${c.name} (AS${c.asn})`);
  const left = list(e1.id);
  const right = list(e2.id);
  const out = [
    `${u.spec.name} (AS${u.spec.asn})`,
    "    |",
    `    | ${UPSTREAM_PORT}  ${u.quote.portMbps >= 1000 ? `${u.quote.portMbps / 1000} Gbps` : `${u.quote.portMbps} Mbps`}  ${u.spec.xc}`,
    "    |",
    row(`[ ${short(e1.hostname)} ]---- ${CORE_PORT} 10 Gbps ----`, `[ ${short(e2.hostname)} ]`),
    row(`    AS${a.names.asn}`, `    AS${a.names.asn}`),
    row("    |", "    |"),
  ];
  for (let i = 0; i < Math.max(left.length, right.length); i++) out.push(row(left[i] ? `    +- ${left[i]}` : "", right[i] ? `    +- ${right[i]}` : ""));
  return out;
}

export function dataRoomView(s: GameState): DataRoomView | null {
  const a = s.acq;
  if (!a) return null;
  const u = a.upstream;
  return structuredClone({
    site: dataRoomSite(a),
    name: a.names.name,
    short: a.names.short,
    city: a.names.city,
    dc: a.names.dc.name,
    asn: a.names.asn,
    prefix4: a.names.prefix4,
    prefix6: a.names.prefix6,
    opened: a.day,
    owned: a.owned,
    months: a.months.map((m) => ({ ...m, costs: monthCosts(m), margin: m.revenue - monthCosts(m) })),
    customers: a.customers.map((c) => ({ name: c.name, asn: c.asn, prefix4: c.prefix4, prefix6: c.prefix6, router: a.routers.find((r) => r.id === c.router)!.hostname, port: c.port, contract: c.contract, portMbps: c.portMbps, commitMbps: c.commitMbps, commitRate: c.commitRate, burstRate: c.burstRate, monthsLeft: c.monthsLeft, overdue: c.overdue })),
    upstream: { name: u.spec.name, asn: u.spec.asn, contract: u.contract, circuit: u.spec.xc, portMbps: u.quote.portMbps, commitMbps: u.quote.commitMbps, commitRate: u.quote.commitRate, burstRate: u.quote.burstRate, termMonths: u.quote.termMonths, monthsLeft: u.monthsLeft },
    roas: a.registry.roas,
    routes: a.registry.routes,
    routers: a.routers.map((r) => ({ hostname: r.hostname, user: a.owned === null ? ACQ_USER : "noc" })),
    diagram: diagram(a),
  });
}
