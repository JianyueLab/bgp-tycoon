/**
 * Customers and their generated AI routers on the network core (M3 plan decision 1): `linux-bird`-equivalent
 * running configs, except the `enterprise-vx` customer, whose router runs a vendor-x configuration (M4 decision 5).
 */
import { TextError, tx } from "@bgp-tycoon/i18n";
import { afOf, formatIp, parseCidr, parseIp, parsePrefix, type IpAddr, type Policy, type Prefix, type RunningConfig } from "@bgp-tycoon/net";
import { compileSet } from "@bgp-tycoon/persona";
import { addRoa, addRoute, regenerateFilters } from "../registry/index.ts";
import type { AiDevice, GameState } from "../state.ts";
import { PLAYER } from "../world.ts";
import type { Customer, CustomerKind } from "./types.ts";

const ENTERPRISES = ["Orchard Logistics", "Pemberton & Hale", "Granary Insurance", "Wexley Engineering", "Northmoor University", "Ashgrove Clinics"];
const NAMES: Record<CustomerKind, readonly string[]> = {
  hosting: ["Brightlane Hosting", "Ferncloud Servers", "Quayside Hosting", "Rookery Cloud", "Saltmarsh Hosting", "Ironbark Hosting"],
  eyeball: ["Larkspur Broadband", "Millpond Fibre", "Hollowway Broadband", "Tidewater Fibre", "Elmstead Broadband", "Copperfield Fibre"],
  enterprise: ENTERPRISES,
  "enterprise-vx": ENTERPRISES,
};

/** The customer router's port to the player: `xe-0/0/0` on the vendor-x router, `eth1` otherwise. */
export const customerPort = (c: Pick<Customer, "kind">): string => (c.kind === "enterprise-vx" ? "xe-0/0/0" : "eth1");

/** Customer `n` (1-based): ASN, provider-independent space and the link nets the player assigns. */
export function customerResources(n: number) {
  const hex = n.toString(16);
  return {
    asn: 65010 + n,
    prefix4: `198.19.${n}.0/24`,
    prefix6: `2001:db8:c${hex.padStart(3, "0")}::/48`,
    link4: `10.255.${n}.0/31`,
    link6: `fd00:c:${hex}::/127`,
    peer4: `10.255.${n}.1`,
    peer6: `fd00:c:${hex}::1`,
  };
}

/** A new prospect of `kind` with the `n`th resources; `pick` (0–1) chooses its name. */
export function newCustomer(s: GameState, kind: CustomerKind, demandMbps: number, pick: number): Customer {
  const n = s.business.customers.length + 1;
  const r = customerResources(n);
  const taken = new Set(s.business.customers.map((c) => c.name));
  const names = NAMES[kind].filter((x) => !taken.has(x));
  const name = names.length ? names[Math.floor(pick * names.length)]! : `${NAMES[kind][0]} ${n}`;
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
  s.business.customers.push(c);
  return c;
}

export const customerOf = (s: GameState, id: string): Customer => {
  const c = s.business.customers.find((x) => x.id === id);
  if (!c) throw new TextError(tx("error.customer.none", { id }));
  return c;
};

export const deviceIdOf = (c: Customer): string => `cust-${c.id}`;
export const xcIdOf = (c: Customer): string => `xc-cust-${c.id}`;
/** Cross-connect `to` of a customer's circuit; `physical.ts` maps it to the customer router's eth1. */
export const providerOf = (c: Customer): string => `customer:${c.id}`;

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
export function customerVxSnippet(c: Customer, up = true): string {
  const r = customerResources(Number(c.id.slice(1)));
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
    `set protocols bgp group transit peer-as ${PLAYER.asn}`,
    "set protocols bgp group transit import from-transit",
    "set protocols bgp group transit export to-transit",
    `set protocols bgp group transit neighbor ${formatIp(pfx(r.link4).addr)}`,
    `set protocols bgp group transit neighbor ${formatIp(pfx(r.link6).addr)}`,
    "",
  ].join("\n");
}

/** The customer router's running config: its prefixes (plus a mis-announced one), one session per family to the player. */
export function customerConfig(c: Customer, up = true): RunningConfig {
  if (c.kind === "enterprise-vx") {
    const res = compileSet(customerVxSnippet(c, up), { hostname: hostnameOf(c) });
    if (!res.ok) throw new Error(`customer ${c.id} vendor-x config: ${res.errors.join("; ")}`);
    return res.config;
  }
  const n = Number(c.id.slice(1));
  const r = customerResources(n);
  const nets = [c.prefix4, c.prefix6, ...(c.misannounce ? [c.misannounce] : [])].map(pfx);
  const ours4 = pfx(r.link4).addr;
  const ours6 = pfx(r.link6).addr;
  return {
    hostname: hostnameOf(c),
    routerId: ip(r.peer4) as number,
    interfaces: [
      { name: "eth1", up, mtu: 1500, addrs: [parseCidr(`${r.peer4}/31`)!, parseCidr(`${r.peer6}/127`)!] },
      { name: "lo", up: true, mtu: 65536, addrs: [{ addr: firstHost(c.prefix4), len: 32 }, { addr: firstHost(c.prefix6), len: 128 }] },
    ],
    statics: nets.map((net) => ({ net, via: null, blackhole: true })),
    ospf: [],
    bgp: {
      localAs: c.asn,
      sessions: [
        { name: "transit4", peer: ours4, peerAs: PLAYER.asn, source: null, multihop: false, rrClient: false, families: [{ af: 4, import: ALL, export: OWN_ROUTES, nextHopSelf: false }] },
        { name: "transit6", peer: ours6, peerAs: PLAYER.asn, source: null, multihop: false, rrClient: false, families: [{ af: 6, import: ALL, export: OWN_ROUTES, nextHopSelf: false }] },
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
  if (d) d.config = customerConfig(c, c.state !== "churned");
}

/**
 * Puts the customer's router on the network (no links yet: those come from DC cabling) and its route objects and
 * ROAs in the IRR. Upstreams accept them once the player adds the customer's ASN to its as-set.
 */
export function generateCustomerDevice(s: GameState, c: Customer): void {
  const n = Number(c.id.slice(1));
  const r = customerResources(n);
  c.device = deviceIdOf(c);
  c.link4 = r.link4;
  c.link6 = r.link6;
  c.peer4 = r.peer4;
  c.peer6 = r.peer6;
  if (!s.world.ai.some((d) => d.id === c.device)) {
    s.world.ai.push({ id: c.device, role: "customer", config: customerConfig(c) });
    s.world.topology.devices.push({ id: c.device, asn: c.asn, ifaces: [customerPort(c)] });
  }
  for (const prefix of [c.prefix4, c.prefix6]) {
    addRoute(s.registry, { prefix, origin: c.asn, holder: c.id });
    addRoa(s.registry, { prefix, maxLen: pfx(prefix).len, asn: c.asn, holder: c.id });
  }
  regenerateFilters(s.world, s.registry);
}

/** Player-side and customer-side addresses as text, for mail. */
export function linkText(c: Customer): { ours4: string; ours6: string; peer4: string; peer6: string } {
  const r = customerResources(Number(c.id.slice(1)));
  return { ours4: formatIp(pfx(r.link4).addr), ours6: formatIp(pfx(r.link6).addr), peer4: r.peer4, peer6: r.peer6 };
}
