/**
 * M6 Task 3: the second city. `unlockSecondCity` (called by chapter 6) adds a remote datacenter, a transit upstream
 * there, the long-haul carriers' portals and a first customer enquiry in that city; a new game has none of it.
 */
import { tx } from "@bgp-tycoon/i18n";
import { parseIp, type Flow, type NetState } from "@bgp-tycoon/net";
import type { SyntheticHop } from "@bgp-tycoon/persona";
import { byTeam } from "../cast.ts";
import { PDU_MAX_W, REMOTE_HANDS_FEE_USD } from "../dc/index.ts";
import { signContract, startBilling, TRANSIT } from "../finance/contracts.ts";
import { send } from "../mail.ts";
import { regenerateFilters } from "../registry/filters.ts";
import { newCustomer } from "../business/customers.ts";
import { openEnquiry } from "../business/sales.ts";
import type { GameState } from "../state.ts";
import { playerAddrs, remoteConfig, synthetic, upstreamConfig } from "../world.ts";
import type { UpstreamSpec } from "../world/names.ts";
import { carrierMorning } from "./carrier.ts";
import { newCity } from "./names.ts";
import { dcSender } from "./sender.ts";
import type { CityState } from "./types.ts";

export { carrierViews, orderCircuit, quotesOf, US_PER_KM, type CarrierRouteView, type CarrierView, type CircuitEndView, type CircuitQuote, type CircuitView } from "./carrier.ts";
export { circuitCut, circuitOf, circuitPorts, circuitUp, isLongHaulTo, lhTo, longHaulLinks, longHaulLit, upCircuits } from "./longhaul.ts";
export { cityXcId, newCity } from "./names.ts";
export { CIRCUIT_ROUTES, emptyCh6, type CarrierSpec, type CircuitRoute, type Ch6Drill, type Ch6State, type Ch6Step, type Circuit, type CircuitSpeed, type CityNames, type CityState, type Potato } from "./types.ts";
export { backboneUp, chapter6Check, chapter6Due, chapter6Morning, cityRouters, cityUpstreamUp, dualCustomer, dualReachable, dualUp, homeRouters, potatoOf, previousChapterEnd } from "./story.ts";
export { dcNameOf, dcSender } from "./sender.ts";

/** Inbound traffic the second city's upstream brings once it has a route to the player, Mbps. */
export const CITY_INBOUND_MBPS = 150;

/** Every transit upstream in the world: the home city's two, then the second city's once unlocked. */
export const allUpstreams = (s: GameState): UpstreamSpec[] => [...s.names.upstreams, ...(s.city2 ? [s.city2.upstream] : [])];

/**
 * Unlocks the second city (idempotent; returns it): the remote datacenter with two racks and panels, its upstream on
 * the network with the port delivered on the first panel's port 1 and a signed transit contract (billed once the port
 * is up), the carriers, and a customer enquiry there. Mails the welcome, the upstream's details and the enquiry.
 */
export function unlockSecondCity(s: GameState): CityState {
  if (s.city2) return s.city2;
  const { names, upstream: u, carriers } = newCity(s.seed, s.names);
  const pdus = () => ({ A: { maxW: PDU_MAX_W, tripped: false }, B: { maxW: PDU_MAX_W, tripped: false } });
  s.dc.datacenters.push({ id: names.site, name: names.dc.name, remote: true });
  s.dc.racks.push(...names.racks.map((id) => ({ id, dc: names.site, name: id, units: 42, pdus: pdus() })));
  s.dc.panels.push(...names.panels.map((id, i) => ({ id, rack: names.racks[i]!, ports: 24 })));
  const portIn = { panel: names.panels[0]!, port: 1 };
  s.dc.crossConnects.push({ id: u.xc, dc: names.site, to: `upstream:${u.label}`, panelPort: portIn });

  s.world.ai.push({ id: u.id, role: "upstream", config: upstreamConfig(s.names, u) }, { id: u.remote, role: "remote", config: remoteConfig(s.names, u) });
  s.world.topology.devices.push({ id: u.id, asn: u.asn, ifaces: ["eth1", "eth2"] }, { id: u.remote, asn: u.asn, ifaces: ["eth1"] });
  s.world.topology.links.push({ a: { dev: u.id, iface: "eth2" }, b: { dev: u.remote, iface: "eth1" }, mbps: 100_000, latencyUs: 1000, up: true });
  regenerateFilters(s.world, s.registry);
  const transit = signContract(s, { party: "supplier", counterparty: u.name, device: u.id, quote: TRANSIT.C });
  const city: CityState = { names, upstream: u, carriers, circuits: [], transit: transit.id };
  s.city2 = city;

  send(s, {
    thread: `dc-${names.site}`,
    subject: tx("mail.city.dc.subject", { dc: names.dc.name }),
    ...dcSender(s, names.site, tx("mail.city.dc.body", { company: s.company, dc: names.dc.name, city: names.city, racks: names.racks, panels: names.panels, site: names.site, fee: REMOTE_HANDS_FEE_USD })),
  });
  const a = playerAddrs(u);
  send(s, {
    thread: `upstream-${u.id}`,
    subject: tx("mail.provisioning.subject", { asn: u.asn }),
    ...byTeam(u, "provisioning", tx("mail.city.upstream.body", {
      upstream: u.name,
      dc: names.dc.name,
      xc: u.xc,
      panel: portIn.panel,
      port: portIn.port,
      link4: u.link4.padEnd(18),
      link6: u.link6,
      you4: a.v4.padEnd(18),
      you6: a.v6,
      us4: a.peer4.padEnd(18),
      us6: a.peer6,
      asn: u.asn,
      playerAsn: s.names.asn,
      prefix4: s.names.prefix4,
      prefix6: s.names.prefix6,
    })),
  });
  const c = newCustomer(s, "enterprise", 150, 0.5);
  c.site = names.site;
  openEnquiry(s, c, { requestedDays: 25, requestedTermMonths: 24 });
  return city;
}

/** Whether the second city's upstream has an up link to a player router. */
function upstreamLive(s: GameState, u: UpstreamSpec): boolean {
  const players = new Set(s.world.devices.map((d) => d.id));
  return s.world.topology.links.some((l) => l.up && ((l.a.dev === u.id && players.has(l.b.dev)) || (l.b.dev === u.id && players.has(l.a.dev))));
}

/** Morning: circuits due today are handed over; the upstream's transit billing starts once its port is up. */
export function cityMorning(s: GameState): void {
  const city = s.city2;
  if (!city) return;
  carrierMorning(s);
  const k = s.finance.contracts.find((x) => x.id === city.transit);
  if (k && k.live === null && upstreamLive(s, city.upstream)) startBilling(s, k.id);
}

/** Cuts (or repairs) long-haul circuit `id`: both of its ends lose light. Returns whether the circuit exists. */
export function setCircuitCut(s: GameState, id: string, cut: boolean): boolean {
  const c = s.city2?.circuits.find((x) => x.id === id);
  if (c) c.cut = cut;
  return c !== undefined;
}

/** Routers traceroute shows between the second city's upstream and its remote Internet. */
export const citySynthetic = (s: GameState): Record<string, SyntheticHop[]> => (s.city2 ? synthetic({ ...s.names, upstreams: [s.city2.upstream] }) : {});

/** The second city's upstream sends `CITY_INBOUND_MBPS` to the player's first address once it has a route there. */
export function cityFlows(s: GameState, net: NetState): Flow[] {
  const u = s.city2?.upstream;
  const to = parseIp(s.names.prefix4.replace(/0\/24$/, "1"))!;
  return u && net.fib.get(u.remote)?.lookup(to) ? [{ src: u.remote, dst: to, mbps: CITY_INBOUND_MBPS }] : [];
}
