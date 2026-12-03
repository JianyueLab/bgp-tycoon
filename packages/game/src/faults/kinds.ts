/**
 * Fault kinds (spec §11 "Real faults"): how each one picks its targets and changes the network, who can remove the
 * cause, and which symptom a customer reports. Tickets only ever carry the symptom; whether it is gone is decided by
 * the simulation (`symptomGone`).
 */
import { tx, type Text } from "@bgp-tycoon/i18n";
import { formatIp, forward, parseIp, routeFlows, type IpAddr, type NetState } from "@bgp-tycoon/net";
import { customerFlows } from "../business/flows.ts";
import { customerPort, firstHost, refreshCustomer, xcIdOf } from "../business/customers.ts";
import type { Customer, Priority } from "../business/types.ts";
import { feedKey, FEEDS, OPTICS, portLinkState, resolvePath, settlePower, type Cable, type DcState, type Feed } from "../dc/index.ts";
import { demand } from "../monitor/monitor.ts";
import type { GameState } from "../state.ts";
import { allUpstreams, upCircuits } from "../city/index.ts";
import { isCabled } from "../world.ts";
import { BAD_ACTORS, type UpstreamSpec } from "../world/names.ts";
import { isExcludedAsn } from "../world/exclusions.ts";
import { activeFaults, customerById, floodTarget, upstreamOf } from "./overlay.ts";
import type { Fault, FaultKind, FaultOwner, Symptom } from "./types.ts";

export interface Report {
  customer: Customer;
  symptom: Symptom;
  /** The upstream whose part of the Internet the symptom is about (`remote`, `inbound`, `slow`). */
  upstream: UpstreamSpec | null;
}

export interface KindSpec {
  kind: FaultKind;
  owner: FaultOwner;
  /** Difficulty: tier 1 from the start of open play, tiers 2 and 3 as the game goes on. */
  tier: 1 | 2 | 3;
  priority: Priority;
  /** Working days until the responsible party notices by itself; null for player-owned faults. */
  selfFix: number | null;
  /** Working days the responsible party needs to fix it after a supplier ticket. */
  answerDays: number;
  /** Picks targets and changes the network; false when the fault cannot happen now (nothing changes then). */
  inject(s: GameState, f: Fault, rand: () => number, net: () => NetState): boolean;
  /** The symptom a customer would report now; null while nobody notices. */
  report(s: GameState, net: NetState, f: Fault): Report | null;
  /** The cause is repaired (player-owned faults), or worked around for good on the player's side. */
  repaired?(s: GameState, f: Fault): boolean;
  /** Runs as a `repaired` fault ends: what the responsible party keeps once the player worked around it. */
  keep?(s: GameState, f: Fault): void;
}

// --- Helpers ---------------------------------------------------------------------------------------------------

const pickOf = <T>(xs: readonly T[], rand: () => number): T | undefined => (xs.length === 0 ? undefined : xs[Math.floor(rand() * xs.length)]);

/** Live customers with a router on the network. */
export const liveCustomers = (s: GameState): Customer[] => s.business.customers.filter((c) => c.state === "live" && c.stage === "live" && c.device !== null && s.world.ai.some((d) => d.id === c.device));
export const cabledUpstreams = (s: GameState): UpstreamSpec[] => allUpstreams(s).filter((u) => isCabled(s.world, u));

/** Targets an active fault already holds: one fault per customer, upstream, circuit and feed at a time. */
function busy(s: GameState): Set<string> {
  return new Set(activeFaults(s).flatMap((f) => [f.customer, f.victim, f.upstream, f.circuit, f.feed, f.reporter].filter((x): x is string => x !== null)));
}

export const reaches = (net: NetState, src: string, dst: IpAddr): boolean => forward(net, src, dst).outcome === "delivered";
const remoteReaches = (net: NetState, u: UpstreamSpec, c: Customer): boolean => reaches(net, u.remote, firstHost(c.prefix4));
const toTarget = (net: NetState, c: Customer, u: UpstreamSpec): boolean => reaches(net, c.device!, firstHost(u.specific4));

/** Devices with power today (planned maintenance included), as Monitor and the topology see them. */
function powered(s: GameState): Set<string> {
  const down = new Set(s.maintenance.filter((m) => m.day === s.day).map((m) => feedKey(m.rack, m.feed)));
  return settlePower(s.dc, down).report.powered;
}

interface PortEnd {
  dev: string;
  port: string;
}

/** Player ports whose cable path ends at cross-connect `to`, with the first cable from the port. */
function circuitPorts(dc: DcState, to: string): (PortEnd & { cable: Cable; far: Cable["a"] })[] {
  return dc.devices.flatMap((d) =>
    d.ports.flatMap((p) => {
      const path = resolvePath(dc, d.id, p.name);
      if (path?.far.kind !== "xc" || path.far.to !== to) return [];
      const cable = path.cables[0]!;
      const far = cable.a.kind === "port" && cable.a.dev === d.id && cable.a.port === p.name ? cable.b : cable.a;
      return [{ dev: d.id, port: p.name, cable, far }];
    }),
  );
}

/** Received light within 2 dB of the optic's sensitivity: the link is up, but frames arrive damaged. */
const MARGIN_DB = 2;

/** A circuit as the optics see it: up on some port, and its received power against the optic's sensitivity. */
export function circuitState(s: GameState, to: string, on = powered(s)): { up: boolean; rx: number | null; low: boolean } {
  for (const e of circuitPorts(s.dc, to)) {
    const st = portLinkState(s.dc, e.dev, e.port, { powered: on });
    const optic = s.dc.devices.find((d) => d.id === e.dev)?.ports.find((p) => p.name === e.port)?.optic;
    if (st.up) return { up: true, rx: st.rxDbm, low: optic ? st.rxDbm < OPTICS[optic].minRxDbm + MARGIN_DB : false };
  }
  return { up: false, rx: null, low: true };
}

/** A device's ports that are up on marginal light (what `ip -s link` counts as receive errors). */
export function marginalPorts(s: GameState, dev: string): Set<string> {
  const on = powered(s);
  const ports = s.dc.devices.find((d) => d.id === dev)?.ports ?? [];
  return new Set(
    ports.flatMap((p) => {
      if (!p.optic) return [];
      const st = portLinkState(s.dc, dev, p.name, { powered: on });
      return st.up && st.rxDbm < OPTICS[p.optic].minRxDbm + MARGIN_DB ? [p.name] : [];
    }),
  );
}

const circuitOf = (c: Customer) => `customer:${c.id}`;
const upstreamCircuit = (u: UpstreamSpec) => `upstream:${u.label}`;

/** Circuits a physical fault may hit: live customers' and cabled upstreams' that are up. */
function liveCircuits(s: GameState): { to: string; customer: Customer | null; upstream: UpstreamSpec | null }[] {
  const on = powered(s);
  return [
    ...liveCustomers(s).map((c) => ({ to: circuitOf(c), customer: c, upstream: null })),
    ...cabledUpstreams(s).map((u) => ({ to: upstreamCircuit(u), customer: null, upstream: u })),
  ].filter((x) => circuitState(s, x.to, on).up);
}

/** Who notices a problem that hits everyone: the first live customer (by id) that sees it. */
const anyCustomer = (s: GameState, sees: (c: Customer) => boolean): Customer | undefined => liveCustomers(s).find(sees);

/** The report for a physical fault on circuit `to`: its customer sees the link down or erroring; a dark upstream costs a remote network. */
function circuitReport(s: GameState, net: NetState, to: string, errors: boolean): Report | null {
  const st = circuitState(s, to);
  if (st.up && !(errors && st.low)) return null;
  const c = s.business.customers.find((x) => circuitOf(x) === to);
  if (c) return liveCustomers(s).includes(c) ? { customer: c, symptom: st.up ? "linkErrors" : "linkDown", upstream: null } : null;
  const u = allUpstreams(s).find((x) => upstreamCircuit(x) === to);
  if (!u || st.up) return null;
  const who = anyCustomer(s, (x) => !toTarget(net, x, u));
  return who ? { customer: who, symptom: "remote", upstream: u } : null;
}

/** A plausible public AS for a bad actor that no world network uses. */
function actorOf(s: GameState, rand: () => number): { name: string; asn: number } {
  const used = new Set([s.names.asn, ...s.names.upstreams.map((u) => u.asn), ...s.names.customers.map((c) => c.asn), ...s.names.ix.members.map((m) => m.asn), ...s.names.ix.joiners.map((m) => m.asn), s.names.ix.rsAsn]);
  const name = pickOf(BAD_ACTORS, rand)!;
  for (;;) {
    const asn = 140_000 + Math.floor(rand() * 9_000);
    if (!used.has(asn) && !isExcludedAsn(asn)) return { name, asn };
  }
}

/** A typo of an AS number: two neighbouring digits swapped (or the last one off by one). */
function typo(asn: number, rand: () => number): number {
  const d = String(asn).split("");
  for (let tries = 0; tries < 8; tries++) {
    const i = Math.floor(rand() * (d.length - 1));
    if (d[i] === d[i + 1] || (i === 0 && d[i + 1] === "0")) continue;
    const x = [...d];
    [x[i], x[i + 1]] = [x[i + 1]!, x[i]!];
    return Number(x.join(""));
  }
  return asn + (asn % 10 === 9 ? -1 : 1);
}

/** Load on the link between the player and device `dev` (a customer router or an upstream), busier direction, against its capacity. */
function linkFill(s: GameState, net: NetState, dev: string): number {
  const mine = new Set(s.world.devices.map((d) => d.id));
  const i = net.l2.topology.links.findIndex((l) => (l.a.dev === dev && mine.has(l.b.dev)) || (l.b.dev === dev && mine.has(l.a.dev)));
  if (i < 0) return 0;
  const t = routeFlows(net, [...demand(s.names), ...customerFlows(s)]).links[i]!;
  return Math.max(t.offeredAToB, t.offeredBToA) / t.capacity;
}

const portMbps = (s: GameState, c: Customer): number => s.finance.contracts.find((k) => k.id === c.contract)?.portMbps ?? 1000;

// --- Kinds -----------------------------------------------------------------------------------------------------

const physical = (kind: FaultKind, tier: 1 | 2, rest: Pick<KindSpec, "inject" | "report" | "repaired">): KindSpec => ({ kind, owner: "player", tier, priority: "high", selfFix: null, answerDays: 1, ...rest });

/** Starting extra attenuation of a degrading patch, in dB; it then grows by the fault's daily step. */
export const DEGRADE_START_DB = 3;

const opticDegrade = physical("optic-degrade", 2, {
  inject(s, f, rand) {
    const taken = busy(s);
    const x = pickOf(liveCircuits(s).filter((c) => !taken.has(c.to) && !taken.has(c.customer?.id ?? c.upstream!.id)), rand);
    const e = x && circuitPorts(s.dc, x.to)[0];
    if (!x || !e) return false;
    e.cable.lossDb = DEGRADE_START_DB;
    Object.assign(f, { circuit: x.to, cable: e.cable.id, port: `${e.dev}:${e.port}`, customer: x.customer?.id ?? null, upstream: x.upstream?.id ?? null, value: Math.round((1.5 + rand()) * 10) / 10 });
    return true;
  },
  report: (s, net, f) => circuitReport(s, net, f.circuit!, true),
  // A new patch cable (even under the old id) carries none of the old one's dirt.
  repaired: (s, f) => !s.dc.cables.some((c) => c.id === f.cable && c.lossDb !== undefined),
});

const patchUnplugged = physical("patch-unplugged", 1, {
  inject(s, f, rand) {
    const taken = busy(s);
    const ends = liveCircuits(s)
      .filter((c) => !taken.has(c.to) && !taken.has(c.customer?.id ?? c.upstream!.id))
      .flatMap((c) => circuitPorts(s.dc, c.to).map((e) => ({ ...e, c })))
      .filter((e) => e.far.kind === "panel");
    const e = pickOf(ends, rand);
    if (!e || e.far.kind !== "panel") return false;
    const site = s.dc.racks.find((r) => r.id === s.dc.devices.find((d) => d.id === e.dev)?.rack)?.dc ?? s.names.site;
    s.dc.cables = s.dc.cables.filter((c) => c.id !== e.cable.id);
    // The patch hangs loose in the rack: it can go straight back in.
    const item = { kind: "cable" as const, fibre: e.cable.fibre, lengthM: e.cable.lengthM };
    const line = s.dc.inventory.find((l) => l.dc === site && JSON.stringify(l.item) === JSON.stringify(item));
    if (line) line.qty += 1;
    else s.dc.inventory.push({ dc: site, item, qty: 1 });
    Object.assign(f, {
      circuit: e.c.to,
      port: `${e.dev}:${e.port}`,
      customer: e.c.customer?.id ?? null,
      upstream: e.c.upstream?.id ?? null,
      patch: { id: e.cable.id, far: { kind: "panel", panel: e.far.panel, port: e.far.port }, fibre: e.cable.fibre, lengthM: e.cable.lengthM },
    });
    return true;
  },
  report: (s, net, f) => circuitReport(s, net, f.circuit!, false),
  repaired: (s, f) => circuitState(s, f.circuit!).up,
});

const opticFailed = physical("optic-failed", 1, {
  inject(s, f, rand) {
    const taken = busy(s);
    const ends = liveCircuits(s)
      .filter((c) => !taken.has(c.to) && !taken.has(c.customer?.id ?? c.upstream!.id))
      .flatMap((c) => circuitPorts(s.dc, c.to).map((e) => ({ ...e, c })));
    const e = pickOf(ends, rand);
    const port = e && s.dc.devices.find((d) => d.id === e.dev)?.ports.find((p) => p.name === e.port);
    if (!e || !port?.optic) return false;
    port.failed = true;
    Object.assign(f, { circuit: e.c.to, port: `${e.dev}:${e.port}`, customer: e.c.customer?.id ?? null, upstream: e.c.upstream?.id ?? null });
    return true;
  },
  report: (s, net, f) => circuitReport(s, net, f.circuit!, false),
  repaired: (s, f) => circuitState(s, f.circuit!).up,
});

const pduTrip = physical("pdu-trip", 1, {
  inject(s, f, rand) {
    const taken = busy(s);
    const today = new Set(s.maintenance.filter((m) => m.day === s.day).map((m) => feedKey(m.rack, m.feed)));
    const feeds = s.dc.racks.flatMap((r) =>
      FEEDS.filter((feed) => !r.pdus[feed].tripped && !today.has(feedKey(r.id, feed)) && !taken.has(feedKey(r.id, feed)) && s.dc.devices.some((d) => d.rack === r.id && s.world.devices.some((x) => x.id === d.id) && d.psus.includes(feed))).map((feed) => ({ r, feed })),
    );
    const x = pickOf(feeds, rand);
    if (!x) return false;
    x.r.pdus[x.feed].tripped = true;
    f.feed = feedKey(x.r.id, x.feed);
    return true;
  },
  report(s, net, f) {
    const on = powered(s);
    const dark = (to: string) => !circuitState(s, to, on).up && circuitPorts(s.dc, to).some((e) => !on.has(e.dev));
    const c = liveCustomers(s).find((x) => dark(circuitOf(x)));
    if (c) return { customer: c, symptom: "linkDown", upstream: null };
    const u = cabledUpstreams(s).find((x) => dark(upstreamCircuit(x)));
    const who = u && anyCustomer(s, (x) => !toTarget(net, x, u));
    return u && who ? { customer: who, symptom: "remote", upstream: u } : null;
  },
  repaired(s, f) {
    const [rack, feed] = f.feed!.split(":") as [string, Feed];
    return !(s.dc.racks.find((r) => r.id === rack)?.pdus[feed].tripped ?? false);
  },
});

const upstreamSessionReset: KindSpec = {
  kind: "upstream-session-reset",
  owner: "supplier",
  tier: 1,
  priority: "high",
  selfFix: 6,
  answerDays: 1,
  inject(s, f, rand, net) {
    const taken = busy(s);
    const u = pickOf(cabledUpstreams(s).filter((x) => !taken.has(x.id) && liveCustomers(s).some((c) => toTarget(net(), c, x))), rand);
    if (!u) return false;
    f.upstream = u.id;
    return true;
  },
  report(s, net, f) {
    const u = upstreamOf(s, f.upstream)!;
    const who = anyCustomer(s, (x) => !toTarget(net, x, u));
    return who ? { customer: who, symptom: "remote", upstream: u } : null;
  },
};

const upstreamFilter: KindSpec = {
  kind: "upstream-filter",
  owner: "supplier",
  tier: 2,
  priority: "normal",
  selfFix: 8,
  answerDays: 2,
  inject(s, f, rand, net) {
    const taken = busy(s);
    const pairs = cabledUpstreams(s)
      .filter((u) => !taken.has(u.id))
      .flatMap((u) => liveCustomers(s).filter((c) => !taken.has(c.id) && remoteReaches(net(), u, c)).map((c) => ({ u, c })));
    const x = pickOf(pairs, rand);
    if (!x) return false;
    Object.assign(f, { upstream: x.u.id, victim: x.c.id });
    return true;
  },
  report(s, net, f) {
    const u = upstreamOf(s, f.upstream)!;
    const c = customerById(s, f.victim);
    return c && !remoteReaches(net, u, c) ? { customer: c, symptom: "inbound", upstream: u } : null;
  },
};

const upstreamCongestion: KindSpec = {
  kind: "upstream-congestion",
  owner: "supplier",
  tier: 3,
  priority: "normal",
  selfFix: 5,
  answerDays: 2,
  inject(s, f, rand, net) {
    const taken = busy(s);
    const n = net();
    const pairs = cabledUpstreams(s)
      .filter((u) => !taken.has(u.id))
      .flatMap((u) => liveCustomers(s).filter((c) => !taken.has(c.id) && forward(n, c.device!, parseIp(s.names.probe4)!).hops.some((h) => h.dev === u.id)).map((c) => ({ u, c })));
    const x = pickOf(pairs, rand);
    if (!x) return false;
    const i = n.l2.topology.links.findIndex((l) => [l.a.dev, l.b.dev].includes(x.u.id) && [l.a.dev, l.b.dev].includes(x.u.remote));
    const t = routeFlows(n, [...demand(s.names), ...customerFlows(s)]).links[i];
    Object.assign(f, { upstream: x.u.id, reporter: x.c.id, value: Math.max(50, Math.round(0.5 * Math.max(t?.offeredAToB ?? 0, t?.offeredBToA ?? 0))) });
    return true;
  },
  report(s, net, f) {
    const u = upstreamOf(s, f.upstream)!;
    const c = customerById(s, f.reporter);
    return c && symptomPresent(s, net, f, { customer: c, symptom: "slow", upstream: u }) ? { customer: c, symptom: "slow", upstream: u } : null;
  },
};

const customerKind = (kind: FaultKind, tier: 1 | 2, priority: Priority, selfFix: number, rest: Pick<KindSpec, "inject" | "report">): KindSpec => ({ kind, owner: "customer", tier, priority, selfFix, answerDays: 1, ...rest });

const customerWrongAs = customerKind("customer-wrong-as", 1, "high", 7, {
  inject(s, f, rand, net) {
    const taken = busy(s);
    const c = pickOf(liveCustomers(s).filter((x) => !taken.has(x.id) && cabledUpstreams(s).some((u) => remoteReaches(net(), u, x))), rand);
    if (!c) return false;
    Object.assign(f, { customer: c.id, value: typo(c.asn, rand) });
    return true;
  },
  report(s, net, f) {
    const c = customerById(s, f.customer)!;
    return symptomPresent(s, net, f, { customer: c, symptom: "offline", upstream: null }) ? { customer: c, symptom: "offline", upstream: null } : null;
  },
});

const customerExtraPrefix = customerKind("customer-extra-prefix", 2, "high", 6, {
  inject(s, f, rand) {
    const taken = busy(s);
    const live = liveCustomers(s).filter((x) => !taken.has(x.id));
    const c = pickOf(live, rand);
    const v = c && pickOf(live.filter((x) => x !== c), rand);
    if (!c || !v) return false;
    Object.assign(f, { customer: c.id, victim: v.id });
    return true;
  },
  report(s, net, f) {
    const v = customerById(s, f.victim);
    return v && symptomPresent(s, net, f, { customer: v, symptom: "unreachable", upstream: null }) ? { customer: v, symptom: "unreachable", upstream: null } : null;
  },
});

/** MTUs a customer's new router might come with (tunnel and PPPoE defaults): below ours, so our big frames vanish at their port. */
const WRONG_MTUS = [1400, 1450, 1476, 1492] as const;

/** The MTU of the player's end of a customer's link, from the applied config; null when there is no such end. */
function ourMtu(s: GameState, c: Customer): number | null {
  const l = s.world.topology.links.find((x) => x.b.dev === c.device && x.b.iface === customerPort(c));
  const d = l && s.world.devices.find((x) => x.id === l.a.dev);
  return d?.applied?.interfaces.find((i) => i.name === l!.a.iface)?.mtu ?? null;
}

const customerMtu: KindSpec = {
  ...customerKind("customer-mtu", 2, "normal", 10, {
    inject(s, f, rand) {
      const taken = busy(s);
      const c = pickOf(liveCustomers(s).filter((x) => !taken.has(x.id)), rand);
      if (!c) return false;
      Object.assign(f, { customer: c.id, value: pickOf(WRONG_MTUS, rand)! });
      return true;
    },
    report(s, net, f) {
      const c = customerById(s, f.customer)!;
      return symptomPresent(s, net, f, { customer: c, symptom: "stall", upstream: null }) ? { customer: c, symptom: "stall", upstream: null } : null;
    },
  }),
  // Our port matched to theirs: the customer keeps the new router's MTU, so it must outlive the fault.
  repaired(s, f) {
    const c = customerById(s, f.customer);
    return c !== undefined && ourMtu(s, c) === f.value;
  },
  keep(s, f) {
    const c = customerById(s, f.customer)!;
    c.mtu = f.value!;
    refreshCustomer(s, c);
  },
};

const customerSaturation = customerKind("customer-saturation", 1, "normal", 8, {
  inject(s, f, rand) {
    const taken = busy(s);
    const c = pickOf(liveCustomers(s).filter((x) => !taken.has(x.id)), rand);
    if (!c) return false;
    Object.assign(f, { customer: c.id, value: Math.round(1.3 * portMbps(s, c)) });
    return true;
  },
  report(s, net, f) {
    const c = customerById(s, f.customer)!;
    return symptomPresent(s, net, f, { customer: c, symptom: "full", upstream: null }) ? { customer: c, symptom: "full", upstream: null } : null;
  },
});

const remoteHijack: KindSpec = {
  kind: "remote-hijack",
  owner: "internet",
  tier: 3,
  priority: "high",
  selfFix: 6,
  answerDays: 1,
  inject(s, f, rand, net) {
    const taken = busy(s);
    const ups = cabledUpstreams(s).filter((u) => !taken.has(u.id));
    const c = pickOf(liveCustomers(s).filter((x) => !taken.has(x.id) && cabledUpstreams(s).every((u) => remoteReaches(net(), u, x))), rand);
    const u = pickOf(ups, rand);
    if (!c || !u) return false;
    Object.assign(f, { upstream: u.id, customer: c.id, actor: actorOf(s, rand) });
    return true;
  },
  report(s, net, f) {
    const c = customerById(s, f.customer)!;
    return symptomPresent(s, net, f, { customer: c, symptom: "unreachable", upstream: null }) ? { customer: c, symptom: "unreachable", upstream: null } : null;
  },
};

const routeLeak: KindSpec = {
  kind: "route-leak",
  owner: "internet",
  tier: 3,
  priority: "normal",
  selfFix: 4,
  answerDays: 1,
  inject(s, f, rand, net) {
    const taken = busy(s);
    const ups = cabledUpstreams(s);
    const pairs = ups.flatMap((u) => ups.filter((v) => v !== u && !taken.has(u.id) && !taken.has(v.id)).map((v) => ({ u, v })));
    const x = pickOf(pairs, rand);
    const c = x && pickOf(liveCustomers(s).filter((y) => !taken.has(y.id) && toTarget(net(), y, x.v)), rand);
    if (!x || !c) return false;
    Object.assign(f, { upstream: x.u.id, victim: x.v.id, reporter: c.id, actor: actorOf(s, rand) });
    return true;
  },
  report(s, net, f) {
    const v = upstreamOf(s, f.victim)!;
    const c = customerById(s, f.reporter);
    return c && !toTarget(net, c, v) ? { customer: c, symptom: "remote", upstream: v } : null;
  },
};

const ddos: KindSpec = {
  kind: "ddos",
  owner: "internet",
  tier: 2,
  priority: "high",
  selfFix: 3,
  answerDays: 1,
  inject(s, f, rand) {
    const taken = busy(s);
    const c = pickOf(liveCustomers(s).filter((x) => !taken.has(x.id)), rand);
    const u = pickOf(cabledUpstreams(s).filter((x) => !taken.has(x.id)), rand);
    if (!c || !u) return false;
    Object.assign(f, { customer: c.id, upstream: u.id, value: Math.round(1.4 * portMbps(s, c)), actor: actorOf(s, rand) });
    return true;
  },
  report(s, net, f) {
    const c = customerById(s, f.customer)!;
    return symptomPresent(s, net, f, { customer: c, symptom: "flood", upstream: null }) ? { customer: c, symptom: "flood", upstream: null } : null;
  },
};

/**
 * A carrier's fibre cut on a long-haul circuit (M6): both ends go dark. Only the carrier can splice it: quickly once
 * the player raises a ticket with it, much later otherwise. Customers notice only if the backbone has no way around.
 */
const longhaulCut: KindSpec = {
  kind: "longhaul-cut",
  owner: "supplier",
  tier: 2,
  priority: "high",
  selfFix: 5,
  answerDays: 1,
  inject(s, f, rand) {
    const taken = busy(s);
    const c = pickOf(upCircuits(s).filter((x) => !taken.has(x.id)), rand);
    if (!c) return false;
    Object.assign(f, { circuit: c.id, upstream: c.carrier });
    return true;
  },
  report(s, net, f) {
    const who = anyCustomer(s, (c) => symptomPresent(s, net, f, { customer: c, symptom: "offline", upstream: null }));
    return who ? { customer: who, symptom: "offline", upstream: null } : null;
  },
};

export const KINDS: Readonly<Record<FaultKind, KindSpec>> = {
  "optic-degrade": opticDegrade,
  "patch-unplugged": patchUnplugged,
  "optic-failed": opticFailed,
  "pdu-trip": pduTrip,
  "upstream-session-reset": upstreamSessionReset,
  "upstream-filter": upstreamFilter,
  "upstream-congestion": upstreamCongestion,
  "customer-wrong-as": customerWrongAs,
  "customer-extra-prefix": customerExtraPrefix,
  "customer-mtu": customerMtu,
  "customer-saturation": customerSaturation,
  "remote-hijack": remoteHijack,
  "route-leak": routeLeak,
  ddos,
  "longhaul-cut": longhaulCut,
};
export const FAULT_KINDS = Object.keys(KINDS) as FaultKind[];

// --- Symptoms --------------------------------------------------------------------------------------------------

/** Whether the reported symptom is still there, by the simulation. */
export function symptomPresent(s: GameState, net: NetState, f: Fault, r: Report): boolean {
  const c = r.customer;
  if (c.device === null) return false;
  switch (r.symptom) {
    case "linkDown":
      return !circuitState(s, circuitOf(c)).up;
    case "linkErrors":
      return circuitState(s, circuitOf(c)).low;
    case "remote":
      return !toTarget(net, c, r.upstream!);
    case "inbound":
      return !remoteReaches(net, r.upstream!, c);
    case "offline":
      return cabledUpstreams(s).every((u) => !remoteReaches(net, u, c));
    case "unreachable":
      return cabledUpstreams(s).some((u) => !remoteReaches(net, u, c));
    case "slow":
      // Only a congested upstream is slow; routing the customer's traffic elsewhere also helps.
      return f.state === "active" && forward(net, c.device, parseIp(s.names.probe4)!).hops.some((h) => h.dev === r.upstream!.id);
    case "stall": {
      const ifs = net.l2.ifaces.get(c.device) ?? [];
      const port = ifs.find((i) => i.link !== null && i.peer !== null && s.world.devices.some((d) => d.id === i.peer!.dev));
      const far = port?.peer && net.l2.ifaces.get(port.peer.dev)?.find((i) => i.name === port.peer!.iface);
      return !!port && !!far && port.oper && port.mtu !== far.mtu;
    }
    case "full":
      return linkFill(s, net, c.device) > 0.9;
    case "flood":
      // A flood fills the upstream's link before the customer's; dropping it locally does not empty that one.
      return linkFill(s, net, c.device) > 0.9 || (f.state === "active" && f.upstream !== null && linkFill(s, net, f.upstream) > 0.9);
  }
}

/** The ticket's subject and body for a report: symptoms only, in the customer's words. */
export function symptomText(s: GameState, f: Fault, r: Report): { subject: Text; body: Text } {
  const c = r.customer;
  const u = r.upstream;
  const p = { name: c.name, xc: xcIdOf(s.names, c), target: u ? u.target4 : "", specific: u ? u.specific4 : "", addr: formatIp(r.symptom === "flood" ? floodTarget(c) : firstHost(c.prefix4)), probe: s.names.probe4, mtu: f.value ?? 0 };
  // A long-haul cut leaves the customer's own link and session up: it saw no maintenance, only the outage.
  const body = f.kind === "longhaul-cut" && r.symptom === "offline" ? ("fault.offline.backbone.body" as const) : (`fault.${r.symptom}.body` as const);
  return { subject: tx(`fault.${r.symptom}.subject`, p), body: tx(body, p) };
}
