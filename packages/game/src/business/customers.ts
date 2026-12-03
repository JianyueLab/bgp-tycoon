/**
 * Customers and their generated AI routers on the network core (M3 plan decision 1): `linux-bird`-equivalent
 * running configs, except the `enterprise-vx` customer, whose router runs a vendor-x configuration (M4 decision 5).
 */
import { TextError, tx } from "@bgp-tycoon/i18n";
import { afOf, formatIp, parseCidr, parseIp, parsePrefix, type IpAddr, type Policy, type Prefix, type RunningConfig } from "@bgp-tycoon/net";
import { compileSet } from "@bgp-tycoon/persona";
import { addRoute, regenerateFilters } from "../registry/index.ts";
import type { AiDevice, GameState } from "../state.ts";
import { CUSTOMER_COMPANIES, xcId, type WorldNames } from "../world/names.ts";
import type { Customer, CustomerKind } from "./types.ts";

const companies = (kind: CustomerKind): readonly string[] => CUSTOMER_COMPANIES[kind === "enterprise-vx" ? "enterprise" : kind];

/** The customer router's port to the player: `xe-0/0/0` on the vendor-x router, `eth1` otherwise. */
export const customerPort = (c: Pick<Customer, "kind">): string => (c.kind === "enterprise-vx" ? "xe-0/0/0" : "eth1");

/** The link nets the player assigns to customer `n` (1-based). */
export function customerLink(n: number) {
  const hex = n.toString(16);
  return {
    link4: `10.255.${n}.0/31`,
    link6: `fd00:c:${hex}::/127`,
    peer4: `10.255.${n}.1`,
    peer6: `fd00:c:${hex}::1`,
  };
}

/** The customer router's port on its second circuit, when dual-homed across both cities (M6). */
export const DUAL_PORT = "eth2";

/** The link nets of customer `n`'s second circuit: the next /31 and /127 after its first. */
export function dualLink(n: number) {
  const hex = n.toString(16);
  return {
    link4: `10.255.${n}.2/31`,
    link6: `fd00:c:${hex}::2/127`,
    peer4: `10.255.${n}.3`,
    peer6: `fd00:c:${hex}::3`,
  };
}

/** Customer `n` (1-based): ASN and provider-independent space from the world's pool, and its link nets. */
export function customerResources(names: WorldNames, n: number) {
  const block = names.customers[(n - 1) % names.customers.length]!;
  return { asn: block.asn, prefix4: block.prefix4, prefix6: block.prefix6, ...customerLink(n) };
}

/** A new prospect of `kind` with the `n`th resources; `pick` (0–1) chooses its name. */
export function newCustomer(s: GameState, kind: CustomerKind, demandMbps: number, pick: number): Customer {
  const n = s.business.customers.length + 1;
  const r = customerResources(s.names, n);
  const taken = new Set(s.business.customers.map((c) => c.name));
  const recurring = kind === "hosting" ? s.names.recurring.hosting : kind === "eyeball" ? s.names.recurring.eyeball : null;
  const names = companies(kind).filter((x) => !taken.has(x));
  const name = recurring && !taken.has(recurring) ? recurring : names.length ? names[Math.floor(pick * names.length)]! : `${companies(kind)[0]} ${n}`;
  const c: Customer = {
    id: `c${n}`,
    name,
    kind,
    asn: r.asn,
    prefix4: r.prefix4,
    prefix6: r.prefix6,
    demandMbps,
    device: null,
    contract: null,
    state: "prospect",
    stage: null,
    link4: null,
    link6: null,
    peer4: null,
    peer6: null,
    filtered: null,
    misannounce: null,
    reputationEffect: 0,
  };
  // M6: once the second city is open, every third new customer is there.
  if (s.city2 && n % 3 === 0) c.site = s.city2.names.site;
  s.business.customers.push(c);
  return c;
}

export const customerOf = (s: GameState, id: string): Customer => {
  const c = s.business.customers.find((x) => x.id === id);
  if (!c) throw new TextError(tx("error.customer.none", { id }));
  return c;
};

export const deviceIdOf = (c: Customer): string => `cust-${c.id}`;
/** The customer circuit's cross-connect order number, at the datacenter it lands in (the second city's for `site`). */
export const xcIdOf = (names: WorldNames, c: Customer): string => {
  const id = xcId(names, 10 + Number(c.id.slice(1)));
  return c.site ? id.replace(`-${names.siteCode}-`, `-${c.site.toUpperCase()}-`) : id;
};
/** Cross-connect `to` of a customer's circuit; `physical.ts` maps it to the customer router's eth1. */
export const providerOf = (c: Customer): string => `customer:${c.id}`;
/** The second circuit of a dual-homed customer: its cross-connect at the second site (`dual`), and that circuit's `to`. */
export const dualXcIdOf = (names: WorldNames, c: Customer): string => xcId(names, 600 + Number(c.id.slice(1))).replace(`-${names.siteCode}-`, `-${(c.dual ?? names.site).toUpperCase()}-`);
export const dualProviderOf = (c: Customer): string => `customer:${c.id}:b`;

const pfx = (p: string): Prefix => parsePrefix(p)!;
const ip = (a: string): IpAddr => parseIp(a)!;
/** The first host of a prefix: the customer's servers answer there. */
export const firstHost = (p: string): IpAddr => {
  const x = pfx(p);
  return typeof x.addr === "number" ? x.addr + 1 : x.addr + 1n;
};

/** The customer exports what it originates and nothing it learned. */
const OWN_ROUTES: Policy = { kind: "rules", rules: [{ match: [{ kind: "source", source: "static" }], actions: [], terminal: "accept" }], default: "reject" };
const ALL: Policy = { kind: "all" };

const hostnameOf = (c: Customer): string => `border1.${c.name.toLowerCase().replace(/[^a-z]+/g, "-")}`;

/**
 * The vendor-x customer's router configuration as set commands: what its provisioning mail shows (without a
 * mis-announcement) and what its router runs. `up: false` disables its port (churn).
 */
export function customerVxSnippet(c: Customer, playerAsn: number, up = true): string {
  const r = customerLink(Number(c.id.slice(1)));
  const route = (p: string) => (afOf(pfx(p).addr) === 4 ? `set routing-options static route ${p} discard` : `set routing-options rib inet6.0 static route ${p} discard`);
  return [
    `set system host-name ${hostnameOf(c)}`,
    `set interfaces xe-0/0/0 unit 0 family inet address ${r.peer4}/31`,
    `set interfaces xe-0/0/0 unit 0 family inet6 address ${r.peer6}/127`,
    ...(up ? [] : ["set interfaces xe-0/0/0 disable"]),
    `set interfaces lo0 unit 0 family inet address ${formatIp(firstHost(c.prefix4))}/32`,
    `set interfaces lo0 unit 0 family inet6 address ${formatIp(firstHost(c.prefix6))}/128`,
    `set routing-options router-id ${r.peer4}`,
    `set routing-options autonomous-system ${c.asn}`,
    ...[c.prefix4, c.prefix6, ...(c.misannounce ? [c.misannounce] : [])].map(route),
    "set policy-options policy-statement from-transit then accept",
    "set policy-options policy-statement to-transit term own from protocol static",
    "set policy-options policy-statement to-transit term own then accept",
    "set policy-options policy-statement to-transit then reject",
    "set protocols bgp group transit type external",
    `set protocols bgp group transit peer-as ${playerAsn}`,
    "set protocols bgp group transit import from-transit",
    "set protocols bgp group transit export to-transit",
    `set protocols bgp group transit neighbor ${formatIp(pfx(r.link4).addr)}`,
    `set protocols bgp group transit neighbor ${formatIp(pfx(r.link6).addr)}`,
    "",
  ].join("\n");
}

/** The customer router's running config, with the MTU its router keeps on our link (`Customer.mtu`). */
export function customerConfig(c: Customer, playerAsn: number, up = true): RunningConfig {
  const cfg = baseConfig(c, playerAsn, up);
  return c.mtu === undefined ? cfg : { ...cfg, interfaces: cfg.interfaces.map((i) => (i.name === customerPort(c) ? { ...i, mtu: c.mtu! } : i)) };
}

/** The customer router's config as generated: its prefixes (plus a mis-announced one), one session per family to the player. */
function baseConfig(c: Customer, playerAsn: number, up: boolean): RunningConfig {
  if (c.kind === "enterprise-vx") {
    const res = compileSet(customerVxSnippet(c, playerAsn, up), { hostname: hostnameOf(c) });
    if (!res.ok) throw new Error(`customer ${c.id} vendor-x config: ${res.errors.join("; ")}`);
    return res.config;
  }
  const n = Number(c.id.slice(1));
  const r = customerLink(n);
  const nets = [c.prefix4, c.prefix6, ...(c.misannounce ? [c.misannounce] : [])].map(pfx);
  const session = (name: string, peer: IpAddr, af: 4 | 6) => ({ name, peer, peerAs: playerAsn, source: null, multihop: false, rrClient: false, families: [{ af, import: ALL, export: OWN_ROUTES, nextHopSelf: false }] });
  const d = dualLink(n);
  return {
    hostname: hostnameOf(c),
    routerId: ip(r.peer4) as number,
    interfaces: [
      { name: "eth1", up, mtu: 1500, addrs: [parseCidr(`${r.peer4}/31`)!, parseCidr(`${r.peer6}/127`)!] },
      ...(c.dual ? [{ name: DUAL_PORT, up, mtu: 1500, addrs: [parseCidr(`${d.peer4}/31`)!, parseCidr(`${d.peer6}/127`)!] }] : []),
      { name: "lo", up: true, mtu: 65536, addrs: [{ addr: firstHost(c.prefix4), len: 32 }, { addr: firstHost(c.prefix6), len: 128 }] },
    ],
    statics: nets.map((net) => ({ net, via: null, blackhole: true })),
    ospf: [],
    bgp: {
      localAs: c.asn,
      sessions: [
        session("transit4", pfx(r.link4).addr, 4),
        session("transit6", pfx(r.link6).addr, 6),
        ...(c.dual ? [session("transit4b", pfx(d.link4).addr, 4), session("transit6b", pfx(d.link6).addr, 6)] : []),
      ],
    },
    originate: nets,
    originateOspf: false,
  };
}

/** The customer's AI device, if generated. */
export const aiOf = (s: GameState, c: Customer): AiDevice | undefined => s.world.ai.find((d) => d.id === c.device);

/** Rewrites the customer router's config after a change (mis-announcement, churn). */
export function refreshCustomer(s: GameState, c: Customer): void {
  const d = aiOf(s, c);
  if (d) d.config = customerConfig(c, s.names.asn, c.state !== "churned");
}

/**
 * Puts the customer's router on the network (no links yet: those come from DC cabling) and its route objects in the
 * IRR. Upstreams accept them once the player adds the customer's ASN to its as-set. Its provider-independent space
 * has no ROAs: the player, as its sponsoring LIR, creates them in the RIR portal (chapter 5).
 */
export function generateCustomerDevice(s: GameState, c: Customer): void {
  const n = Number(c.id.slice(1));
  const r = customerLink(n);
  c.device = deviceIdOf(c);
  c.link4 = r.link4;
  c.link6 = r.link6;
  c.peer4 = r.peer4;
  c.peer6 = r.peer6;
  if (!s.world.ai.some((d) => d.id === c.device)) {
    s.world.ai.push({ id: c.device, role: "customer", config: customerConfig(c, s.names.asn) });
    s.world.topology.devices.push({ id: c.device, asn: c.asn, ifaces: c.dual ? [customerPort(c), DUAL_PORT] : [customerPort(c)] });
  }
  for (const prefix of [c.prefix4, c.prefix6]) addRoute(s.registry, { prefix, origin: c.asn, holder: c.id });
  regenerateFilters(s.world, s.registry);
}

/** Player-side and customer-side addresses as text, for mail; `leg` b is a dual-homed customer's second circuit. */
export function linkText(c: Customer, leg: "a" | "b" = "a"): { ours4: string; ours6: string; peer4: string; peer6: string } {
  const n = Number(c.id.slice(1));
  const r = leg === "a" ? customerLink(n) : dualLink(n);
  return { ours4: formatIp(pfx(r.link4).addr), ours6: formatIp(pfx(r.link6).addr), peer4: r.peer4, peer6: r.peer6 };
}
