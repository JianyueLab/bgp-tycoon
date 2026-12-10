/**
 * Network overlays of active faults (M5 plan decision 4). Faults inside upstreams, customer routers and the remote
 * Internet change the running configs and links the network core computes from, on top of the saved world, so
 * regenerated IRR filters and refreshed customer configs never undo them. Physical faults change the DC state
 * itself and need no overlay.
 */
import { computeNet, formatPrefix, parsePrefix, prefixOf, type FExpr, type Flow, type IpAddr, type NetState, type Policy, type Prefix, type PrefixRange, type RunningConfig, type Rule } from "@bgp-tycoon/net";
import type { SyntheticHop } from "@bgp-tycoon/persona";
import { customerPort, firstHost } from "../business/customers.ts";
import { allUpstreams } from "../city/index.ts";
import type { Customer } from "../business/types.ts";
import { bgpLimitMemory } from "../limits.ts";
import { rpkiMemory } from "../rpki/index.ts";
import type { GameState } from "../state.ts";
import { blackholed, discarding } from "../ddos/blackhole.ts";
import { scrubbed } from "../ddos/scrubbing.ts";
import { sideConfigs, sideFlows } from "../side/overlay.ts";
import { isCabled } from "../world.ts";
import type { UpstreamSpec } from "../world/names.ts";
import type { Fault } from "./types.ts";

/** One-way queueing delay a congested upstream adds inside its network, from its second internal hop on. */
export const CONGESTION_DELAY_US = 45_000;
/** Throughput a customer still gets through a link whose MTUs differ: large packets vanish, TCP crawls. */
export const MTU_THROUGHPUT = 0.3;

export const activeFaults = (s: GameState): Fault[] => s.faults.faults.filter((f) => f.state === "active");

/** An upstream by id: the home city's two, or the second city's once unlocked. */
export const upstreamOf = (s: GameState, id: string | null): UpstreamSpec | undefined => allUpstreams(s).find((u) => u.id === id);
export const customerById = (s: GameState, id: string | null): Customer | undefined => s.business.customers.find((c) => c.id === id);

/** The two halves of a prefix: more-specifics that win by longest match. */
export function halves(prefix: string): Prefix[] {
  const p = parsePrefix(prefix)!;
  const second = typeof p.addr === "number" ? p.addr + 2 ** (32 - p.len - 1) : p.addr + (1n << BigInt(128 - p.len - 1));
  return [prefixOf(p.addr, p.len + 1), prefixOf(second, p.len + 1)];
}
/** `Fault.value` of a route leak that carries the leaker's whole table (chapter 5), not just one upstream's prefix. */
export const FULL_TABLE_LEAK = 1;
export const halvesText = (prefix: string): string[] => halves(prefix).map(formatPrefix);

/** The address a flood aims at: the tenth host of the customer's IPv4 prefix (its main servers answer on the first). */
export const floodTarget = (c: Customer): IpAddr => (firstHost(c.prefix4) as number) + 9;

const covering = (set: Prefix[]): PrefixRange[] => set.map((prefix) => ({ prefix, ge: prefix.len, le: 32 }));
const reject = (set: Prefix[]): Rule => ({ match: [{ kind: "prefix", set: covering(set), negate: false }], actions: [], terminal: "reject" });

/** `policy` with a reject rule for `set` (and everything more specific) in front. */
function rejecting(policy: Policy, set: Prefix[]): Policy {
  if (policy.kind === "none") return policy;
  if (policy.kind === "all") return { kind: "rules", rules: [reject(set)], default: "accept" };
  if (policy.kind === "program") {
    const cond: FExpr = { k: "in", e: { k: "attr", a: "net" }, set: { k: "prefixes", ranges: covering(set) }, negate: false, line: 0 };
    return { kind: "program", program: { ...policy.program, body: [{ k: "if", cond, then: [{ k: "reject" }], else: [] }, ...policy.program.body] } };
  }
  return { ...policy, rules: [reject(set), ...policy.rules] };
}

/** The remote Internet behind `remote` starts originating `nets` with `path` prepended (a hijack or a leak). */
function originateFrom(cfg: RunningConfig, nets: Prefix[], path: number[]): RunningConfig {
  const rule: Rule = {
    match: [{ kind: "prefix", set: nets.map((prefix) => ({ prefix, ge: prefix.len, le: prefix.len })), negate: false }],
    // Prepends apply in order, each in front: the last one is nearest.
    actions: [...path].reverse().map((asn) => ({ kind: "prepend" as const, asn, count: 1 })),
    terminal: "accept",
  };
  return {
    ...cfg,
    statics: [...cfg.statics, ...nets.map((net) => ({ net, via: null, blackhole: true }))],
    originate: [...cfg.originate, ...nets],
    bgp: cfg.bgp && {
      ...cfg.bgp,
      sessions: cfg.bgp.sessions.map((x) => ({ ...x, families: x.families.map((f) => ({ ...f, export: f.export.kind === "rules" ? { ...f.export, rules: [rule, ...f.export.rules] } : { kind: "rules" as const, rules: [rule], default: f.export.kind === "all" ? ("accept" as const) : ("reject" as const) } })) })),
    },
  };
}

/** The config change one active fault makes, if any. */
function changeConfig(s: GameState, f: Fault, id: string, cfg: RunningConfig): RunningConfig {
  const u = upstreamOf(s, f.upstream);
  const c = customerById(s, f.customer);
  switch (f.kind) {
    case "upstream-session-reset":
      // The upstream's side of every session with the player is gone after the reset: the player sees it refused.
      return id === u?.id && cfg.bgp ? { ...cfg, bgp: { ...cfg.bgp, sessions: cfg.bgp.sessions.filter((x) => x.peerAs !== s.names.asn) } } : cfg;
    case "upstream-filter": {
      const victim = customerById(s, f.victim);
      if (id !== u?.id || !cfg.bgp || !victim) return cfg;
      const set = [parsePrefix(victim.prefix4)!];
      return { ...cfg, bgp: { ...cfg.bgp, sessions: cfg.bgp.sessions.map((x) => (x.peerAs !== s.names.asn ? x : { ...x, families: x.families.map((fam) => (fam.af === 4 ? { ...fam, import: rejecting(fam.import, set) } : fam)) })) } };
    }
    case "customer-wrong-as":
      return id === c?.device && cfg.bgp ? { ...cfg, bgp: { ...cfg.bgp, localAs: f.value! } } : cfg;
    case "customer-extra-prefix": {
      const victim = customerById(s, f.victim);
      if (id !== c?.device || !victim) return cfg;
      const nets = halves(victim.prefix4);
      return { ...cfg, statics: [...cfg.statics, ...nets.map((net) => ({ net, via: null, blackhole: true }))], originate: [...cfg.originate, ...nets] };
    }
    case "customer-mtu":
      return id === c?.device ? { ...cfg, interfaces: cfg.interfaces.map((i) => (i.name === customerPort(c) ? { ...i, mtu: f.value! } : i)) } : cfg;
    case "remote-hijack":
      return id === u?.remote && c ? originateFrom(cfg, halves(c.prefix4), [f.actor!.asn]) : cfg;
    case "route-leak": {
      const leaked = upstreamOf(s, f.victim);
      if (id !== u?.remote || !leaked) return cfg;
      if (f.value !== FULL_TABLE_LEAK) return originateFrom(cfg, halves(leaked.specific4), [f.actor!.asn, leaked.asn]);
      // A multihomed network's route optimiser leaks more-specifics of the networks it reaches through `leaked`: every
      // IX member that buys transit there. (`leaked`'s own prefix stays out: its NOC, traceroute target and RPKI cache.)
      let out = cfg;
      for (const m of s.names.ix.members) out = originateFrom(out, [m.prefix4, m.prefix6].flatMap(halves), [f.actor!.asn, leaked.asn, m.asn]);
      return out;
    }
    default:
      return cfg;
  }
}

/**
 * The network the game runs: every device's running config (player devices' applied one, AI devices' generated
 * one) with active faults and running side stories applied on top, over the saved topology or a copy whose
 * congested upstream core links carry less. Upstreams then discard what the player asked them to blackhole.
 */
export function worldNet(s: GameState): NetState {
  let configs: Record<string, RunningConfig | null> = {};
  for (const d of s.world.devices) configs[d.id] = d.applied;
  for (const d of s.world.ai) configs[d.id] = d.config;
  const active = activeFaults(s);
  for (const f of active) {
    for (const [id, cfg] of Object.entries(configs)) if (cfg) configs[id] = changeConfig(s, f, id, cfg);
  }
  configs = sideConfigs(s, configs);
  const congested = active.filter((f) => f.kind === "upstream-congestion");
  const saved = s.world.topology;
  const topo =
    congested.length === 0
      ? saved
      : {
          devices: saved.devices,
          links: saved.links.map((l) => {
            const f = congested.find((x) => {
              const u = upstreamOf(s, x.upstream);
              return u && [l.a.dev, l.b.dev].includes(u.id) && [l.a.dev, l.b.dev].includes(u.remote);
            });
            return f ? { ...l, mbps: f.value! } : l;
          }),
        };
  const memory = { ...rpkiMemory(s), bgpLimits: bgpLimitMemory(s) };
  const net = computeNet(topo, configs, memory);
  const holes = blackholed(s, net);
  return holes.size === 0 ? net : computeNet(topo, discarding(configs, holes), memory);
}

/** Traceroute's routers inside each upstream, with the queueing delay of a congested one. */
export function faultSynthetic(s: GameState, base: Record<string, SyntheticHop[]>): Record<string, SyntheticHop[]> {
  const out = { ...base };
  for (const f of activeFaults(s)) {
    const u = f.kind === "upstream-congestion" ? upstreamOf(s, f.upstream) : undefined;
    const hops = u && out[u.remote];
    if (hops && hops.length > 1) out[u.remote] = hops.map((h, i) => (i === 1 ? { ...h, latencyUs: h.latencyUs + CONGESTION_DELAY_US } : h));
  }
  return out;
}

/** The MTU of the player's end of a customer's link, from the saved world (1500 when not configured). */
export function playerMtuTowards(s: GameState, c: Customer): number | null {
  const l = s.world.topology.links.find((x) => x.a.dev === c.device || x.b.dev === c.device);
  if (!l) return null;
  const ours = l.a.dev === c.device ? l.b : l.a;
  return s.world.devices.find((d) => d.id === ours.dev)?.applied?.interfaces.find((i) => i.name === ours.iface)?.mtu ?? 1500;
}

/**
 * Today's traffic with active faults: a customer's surge fills its port, a flood arrives through the upstream that
 * carries it (unless that upstream scrubs it), and a customer behind mismatched MTUs gets a fraction of its traffic
 * through. Running side stories add theirs (an attack).
 */
export function faultFlows(s: GameState, flows: Flow[]): Flow[] {
  let out = flows;
  const cabled = allUpstreams(s).filter((u) => isCabled(s.world, u));
  for (const f of activeFaults(s)) {
    const c = customerById(s, f.customer);
    if (!c?.device) continue;
    if (f.kind === "customer-mtu" && playerMtuTowards(s, c) !== f.value) {
      const mine = firstHost(c.prefix4);
      out = out.map((x) => (x.src === c.device || x.dst === mine ? { ...x, mbps: x.mbps * MTU_THROUGHPUT } : x));
    } else if (f.kind === "customer-saturation" && cabled.length > 0) {
      out = [...out, ...cabled.map((u) => ({ src: c.device!, dst: firstHost(u.specific4), mbps: f.value! / cabled.length }))];
    } else if (f.kind === "ddos") {
      const u = upstreamOf(s, f.upstream);
      if (u && cabled.includes(u) && !scrubbed(s, u.id, floodTarget(c))) out = [...out, { src: u.remote, dst: floodTarget(c), mbps: f.value! }];
    }
  }
  return [...out, ...sideFlows(s)];
}
