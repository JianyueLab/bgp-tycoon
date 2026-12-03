/** The side stories of spec §12 (M6): a competitor's renewal offer, temporary transit for an IX member, DDoS extortion. */
import { tx, type Text } from "@bgp-tycoon/i18n";
import { formatIp, formatPrefix, forward, parseIp, parsePrefix, routeFlows, runPolicy, type Link, type NetState, type PolicyRoute, type RunningConfig } from "@bgp-tycoon/net";
import { byCast, byCoordinator, byUpstream, domainFor } from "../cast.ts";
import { firstHost } from "../business/customers.ts";
import { allUpstreams } from "../city/index.ts";
import { customerFlows } from "../business/flows.ts";
import { renewalDay } from "../business/generator.ts";
import { customerFrom } from "../business/mails.ts";
import { adjustReputation, REPUTATION } from "../business/tickets.ts";
import type { Customer } from "../business/types.ts";
import { addWorkingDays, MONTH_DAYS } from "../calendar.ts";
import { placeScrub, SCRUB_FEE, scrubbed } from "../ddos/scrubbing.ts";
import { cabledUpstreams, liveCustomers } from "../faults/kinds.ts";
import { activeFaults, customerById, floodTarget } from "../faults/overlay.ts";
import type { Contract } from "../finance/contracts.ts";
import { memberId } from "../ix/model.ts";
import { bilateralPeers } from "../ix/story.ts";
import { send } from "../mail.ts";
import { demand } from "../monitor/monitor.ts";
import { book } from "../physical.ts";
import type { GameState } from "../state.ts";
import type { IxMemberName, UpstreamSpec } from "../world/names.ts";
import type { SideStory, SideStoryDef } from "./types.ts";

const thread = (st: SideStory) => `side-${st.id}`;
const action = (st: SideStory) => ({ kind: "sideStory" as const, story: st.id });
const cents = (x: number) => Math.round(x * 100) / 100;
const signedBy = (s: GameState, c: Customer, body: Text) => ({ from: customerFrom(s, c), body: tx("mail.supplierTicket.customerSigned", { body, name: c.name }) });
/** Customers, upstreams and the like an active fault already holds. */
const busy = (s: GameState) => new Set(activeFaults(s).flatMap((f) => [f.customer, f.victim, f.reporter, f.upstream]));
const pickBySeed = <T>(s: GameState, xs: readonly T[]): T => xs[s.seed % xs.length]!;

// --- 4. A competitor undercuts a renewal ---------------------------------------------------------------------------

/** Competing transit providers (names are data). */
export const COMPETITORS: readonly string[] = ["Brightwave Transit", "Halcyon IP", "Cobalt Backbone", "Northgate Carrier"];
/** The competitor's price is this much below the customer's, on commit and burst. */
export const UNDERCUT = 0.2;
/** Calendar days before a renewal comes up that the offer may arrive: the five working days to answer end before it. */
const OFFER_WINDOW = { from: 10, to: 25 } as const;

const contractOf = (s: GameState, c: Customer): Contract | undefined => s.finance.contracts.find((k) => k.id === c.contract);

/** A live customer whose renewal comes up within the offer window, the earliest first. */
function undercutTarget(s: GameState): Customer | undefined {
  const taken = busy(s);
  return liveCustomers(s)
    .filter((c) => {
      const k = contractOf(s, c);
      const ahead = k ? renewalDay(k) - s.day : -1;
      return !taken.has(c.id) && k !== undefined && k.live !== null && k.end - k.start >= 2 * MONTH_DAYS && ahead >= OFFER_WINDOW.from && ahead <= OFFER_WINDOW.to;
    })
    .sort((a, b) => renewalDay(contractOf(s, a)!) - renewalDay(contractOf(s, b)!))[0];
}

/** Commit and burst rates after taking `share` of the undercut off. */
const ratesAfter = (k: Contract, share: number) => ({ commitRate: cents(k.commitRate * (1 - UNDERCUT * share)), burstRate: cents(k.burstRate * (1 - UNDERCUT * share)) });
const monthly = (k: Pick<Contract, "commitMbps" | "commitRate">) => Math.round(k.commitMbps * k.commitRate);

/**
 * 4. On a renewal, a competitor offers the customer transit 20% cheaper. The player matches the price (renewed at
 * the competitor's rates), improves the terms (half the discount for twice the term) or lets the customer go
 * (it leaves when the contract ends). Silence until the deadline loses the customer with a worse name.
 */
const competitorUndercut: SideStoryDef = {
  id: "competitor-undercut",
  after: 80,
  days: 5,
  choices: ["match", "improve"],
  trigger: (s) => undercutTarget(s) !== undefined,
  start(s, st) {
    const c = undercutTarget(s)!;
    const k = contractOf(s, c)!;
    st.customer = c.id;
    const competitor = pickBySeed(s, COMPETITORS);
    const match = ratesAfter(k, 1);
    const improve = ratesAfter(k, 0.5);
    const now = monthly(k);
    const p = { name: c.name, contract: k.id, end: k.end, competitor, rate: k.commitRate, burst: k.burstRate, theirRate: match.commitRate, theirBurst: match.burstRate, months: k.termMonths, day: st.deadline };
    send(s, { thread: thread(st), subject: tx("side.competitor-undercut.offer.subject", p), ...signedBy(s, c, tx("side.competitor-undercut.offer.body", p)) });
    const options = {
      ...p,
      matchLoss: now - monthly({ commitMbps: k.commitMbps, commitRate: match.commitRate }),
      improveRate: improve.commitRate,
      improveBurst: improve.burstRate,
      improveMonths: k.termMonths * 2,
      improveLoss: now - monthly({ commitMbps: k.commitMbps, commitRate: improve.commitRate }),
      revenue: now,
    };
    send(s, { thread: thread(st), subject: tx("side.competitor-undercut.sales.subject", p), ...byCast(s, "sales", tx("side.competitor-undercut.sales.body", options)), action: action(st) });
    return true;
  },
  steps: [(_s, _net, st) => st.choice !== null],
  fail: (s, _net, st) => customerById(s, st.customer)?.state !== "live",
  end(s, st, how) {
    const c = customerById(s, st.customer)!;
    const k = contractOf(s, c)!;
    if (c.state !== "live") return;
    if (how === "done") {
      const before = monthly(k);
      const improve = st.choice === "improve";
      Object.assign(k, ratesAfter(k, improve ? 0.5 : 1));
      if (improve) k.termMonths *= 2;
      k.end += k.termMonths * MONTH_DAYS;
      adjustReputation(s, c, improve ? 0.02 : 0.01);
      const p = { name: c.name, contract: k.id, rate: k.commitRate, burst: k.burstRate, months: k.termMonths, end: k.end, before, after: monthly(k), loss: before - monthly(k) };
      send(s, { thread: thread(st), subject: tx(`side.competitor-undercut.${improve ? "improve" : "match"}.subject`, p), ...signedBy(s, c, tx(`side.competitor-undercut.${improve ? "improve" : "match"}.body`, p)) });
      send(s, { thread: thread(st), subject: tx("side.competitor-undercut.margin.subject", p), ...byCast(s, "finance", tx("side.competitor-undercut.margin.body", p)) });
      return;
    }
    // Declined or silent: the customer signs with the competitor and leaves when its contract ends.
    if (how === "failed") adjustReputation(s, c, -0.02);
    const p = { name: c.name, contract: k.id, end: k.end, competitor: pickBySeed(s, COMPETITORS), day: st.deadline, revenue: monthly(k) };
    send(s, { thread: thread(st), subject: tx(`side.competitor-undercut.${how}.subject`, p), ...signedBy(s, c, tx(`side.competitor-undercut.${how}.body`, p)) });
  },
};

// --- 5. Temporary transit for an IX member ------------------------------------------------------------------------

/** Working days the member needs transit for. */
export const TRANSIT_DAYS = 6;
/** What the member pays for the period, dollars. */
export const TRANSIT_FEE = 900;

const memberOf = (s: GameState, st: SideStory): IxMemberName => s.names.ix.members.find((m) => memberId(s.names, m) === st.device)!;
const players = (s: GameState) => new Set(s.world.devices.map((d) => d.id));

/** The member reaches every cabled upstream's network through one of the player's routers. */
function transitWorks(s: GameState, net: NetState, m: IxMemberName): boolean {
  const mine = players(s);
  const ups = cabledUpstreams(s);
  return (
    ups.length > 0 &&
    ups.every((u) => {
      const t = forward(net, memberId(s.names, m), firstHost(u.specific4));
      return t.outcome === "delivered" && t.hops.some((h) => mine.has(h.dev));
    })
  );
}

const offered = (prefix: string, path: number[]): PolicyRoute => ({
  prefix: parsePrefix(prefix)!,
  source: "bgp",
  attrs: { asPath: path, origin: "igp", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [] },
});

/** Every player session with the member accepts its own prefix and rejects one it has no right to send. */
function importsOnlyTheirs(s: GameState, m: IxMemberName): boolean {
  const u = s.names.upstreams[0]!;
  const families = s.world.devices.flatMap((d) => (d.applied?.bgp?.sessions ?? []).filter((x) => x.peerAs === m.asn).flatMap((x) => x.families));
  const theirs = { 4: m.prefix4, 6: m.prefix6 };
  const foreign = { 4: u.specific4, 6: u.specific6 };
  return families.length > 0 && families.every((f) => runPolicy(f.import, offered(theirs[f.af], [m.asn])) && !runPolicy(f.import, offered(foreign[f.af], [m.asn, u.asn])));
}

/**
 * The first upstream, route server or other IX member that a player router sends the member's prefixes to, by AS.
 * Customers getting them is transit as usual.
 */
function leakedTo(s: GameState, net: NetState, m: IxMemberName): number | null {
  const mine = players(s);
  const theirs = new Set([m.prefix4, m.prefix6]);
  const peers = new Set(s.world.ai.filter((d) => (d.role === "upstream" || d.role === "routeserver" || d.role === "member") && d.id !== memberId(s.names, m)).map((d) => d.id));
  const x = net.sessions.find((y) => mine.has(y.dev) && y.peerDev !== null && peers.has(y.peerDev) && y.families.some((f) => f.exported.some((p) => theirs.has(formatPrefix(p)))));
  return x ? x.peerAs : null;
}

/** The member mails: its coordinator, by its order in the world's member list. */
const fromMember = (s: GameState, m: IxMemberName, body: Text) => byCoordinator({ name: m.name, domain: domainFor(m.name) }, s.names.ix.members.indexOf(m), body);

/**
 * 5. An IX member the player peers with loses its transit provider for a few days and asks for temporary transit:
 * a full table on the existing bilateral session, only its own prefixes accepted, and its prefixes kept away from
 * everyone else (its inbound stays on its other links). Done once the transit has carried it through the period;
 * failed the moment a player router sends its prefixes to an upstream, a route server or another member.
 */
const ixTransit: SideStoryDef = {
  id: "ix-transit",
  after: 100,
  days: TRANSIT_DAYS + 2,
  trigger(s, net) {
    const m = bilateralPeers(s, net())[0];
    return m !== undefined && cabledUpstreams(s).length > 0 && leakedTo(s, net(), m) === null && !transitWorks(s, net(), m);
  },
  start(s, st, net) {
    const m = bilateralPeers(s, net())[0]!;
    st.device = memberId(s.names, m);
    st.prefix = m.prefix4;
    const p = { name: m.name, asn: m.asn, prefix4: m.prefix4, prefix6: m.prefix6, until: addWorkingDays(s.day, TRANSIT_DAYS), fee: TRANSIT_FEE, company: s.company, ix: s.names.ix.short, playerAsn: s.names.asn };
    send(s, { thread: thread(st), subject: tx("side.ix-transit.offer.subject", p), ...fromMember(s, m, tx("side.ix-transit.offer.body", p)), action: action(st) });
    return true;
  },
  // The member's side of the deal: it takes everything the player sends on its sessions with the player.
  configs(s, st, configs) {
    const cfg = configs[st.device!];
    if (!cfg?.bgp) return configs;
    const bgp = { ...cfg.bgp, sessions: cfg.bgp.sessions.map((x) => (x.peerAs !== s.names.asn ? x : { ...x, families: x.families.map((f) => ({ ...f, import: { kind: "all" as const } })) })) };
    return { ...configs, [st.device!]: { ...cfg, bgp } satisfies RunningConfig };
  },
  // Every step also needs no leak, so a leak found on the last check ends the story as failed, not done.
  steps: [
    (s, net, st) => leakedTo(s, net, memberOf(s, st)) === null && transitWorks(s, net, memberOf(s, st)) && importsOnlyTheirs(s, memberOf(s, st)),
    (s, net, st) => leakedTo(s, net, memberOf(s, st)) === null && s.day >= addWorkingDays(st.day, TRANSIT_DAYS) && transitWorks(s, net, memberOf(s, st)) && importsOnlyTheirs(s, memberOf(s, st)),
  ],
  fail(s, net, st) {
    const m = memberOf(s, st);
    const asn = leakedTo(s, net, m);
    // Recorded for the ending: who saw the leak, or that the transit stopped (or took more than their prefixes)
    // once it had started. The member cannot wait for it to come back.
    if (asn !== null) st.choice = `leak:${asn}`;
    else if (st.step >= 1 && !(transitWorks(s, net, m) && importsOnlyTheirs(s, m))) st.choice = "broke";
    else return false;
    return true;
  },
  end(s, st, how) {
    const m = memberOf(s, st);
    const p = { name: m.name, asn: m.asn, prefix4: m.prefix4, prefix6: m.prefix6, fee: TRANSIT_FEE, company: s.company, day: st.deadline, playerAsn: s.names.asn };
    const leak = st.choice?.startsWith("leak:") ? Number(st.choice.slice(5)) : null;
    if (how === "done") {
      book(s, tx("ledger.sideTransit", { name: m.name }), TRANSIT_FEE);
      adjustReputation(s, null, 0.02);
    } else if (leak !== null) {
      s.business.securityMarks += 1;
      adjustReputation(s, null, REPUTATION.securityMark);
      const u = allUpstreams(s).find((x) => x.asn === leak);
      const seen = { ...p, at: u ? u.name : s.names.ix.name, peerAsn: leak };
      send(s, { thread: `${thread(st)}-leak`, subject: tx("side.ix-transit.leakNotice.subject", seen), ...(u ? byUpstream(s, u, "upstreamNoc", tx("side.ix-transit.leakNotice.body", seen)) : byCast(s, "ixOps", tx("side.ix-transit.leakNotice.body", seen))) });
    } else if (how === "failed") adjustReputation(s, null, -0.01);
    const key = leak !== null ? "leak" : st.choice === "broke" ? "broke" : how;
    send(s, { thread: thread(st), subject: tx(`side.ix-transit.${key}.subject`, p), ...fromMember(s, m, tx(`side.ix-transit.${key}.body`, p)) });
  },
};

// --- 6. DDoS extortion -----------------------------------------------------------------------------------------------

/** Extortion crews (names are data). */
export const EXTORTIONISTS: readonly string[] = ["Red Lantern Collective", "Kraken Brigade", "Ashfall Group"];
/** Working days between the threat and the attack. */
export const ATTACK_AFTER = 3;
/** Working days from the attack to the deadline. */
const ATTACK_DAYS = 3;
/** Emergency scrubbing the CTO buys when the player declines, dollars. */
export const EMERGENCY_SCRUB = 1800;

const attackDay = (st: SideStory) => addWorkingDays(st.day, ATTACK_AFTER);
const victimOf = (s: GameState, st: SideStory) => customerById(s, st.customer)!;
const upstreamOfStory = (s: GameState, st: SideStory): UpstreamSpec => s.names.upstreams.find((u) => u.id === st.device)!;
const target = (st: SideStory) => parseIp(st.prefix!.replace(/\/32$/, ""))!;

/** The customer under attack: the recurring hosting company when it is free, else the first free live customer. */
function attackTarget(s: GameState): { c: Customer; u: UpstreamSpec } | undefined {
  const taken = busy(s);
  const free = liveCustomers(s).filter((c) => !taken.has(c.id));
  const c = free.find((x) => x.name === s.names.recurring.hosting) ?? free[0];
  const u = cabledUpstreams(s).find((x) => !taken.has(x.id));
  return c && u && !activeFaults(s).some((f) => f.kind === "ddos") ? { c, u } : undefined;
}

/** Index of the topology link between device `dev` and a player router. */
const linkTo = (s: GameState, links: readonly Link[], dev: string): number => {
  const mine = players(s);
  return links.findIndex((l) => (l.a.dev === dev && mine.has(l.b.dev)) || (l.b.dev === dev && mine.has(l.a.dev)));
};

/** The flood: 40% more than the larger of the customer's port and the upstream's port, so both fill. */
function floodMbps(s: GameState, st: SideStory): number {
  const port = s.finance.contracts.find((k) => k.id === victimOf(s, st).contract)?.portMbps ?? 1000;
  const up = s.world.topology.links[linkTo(s, s.world.topology.links, st.device!)]?.mbps ?? 1000;
  return Math.round(1.4 * Math.max(port, up));
}

/** Neither the upstream's port nor the customer's link is offered more than 90% of its capacity, busier direction. */
function mitigated(s: GameState, net: NetState, st: SideStory): boolean {
  const links = routeFlows(net, [...demand(s.names), ...customerFlows(s)]).links;
  return [st.device!, victimOf(s, st).device!].every((dev) => {
    const t = links[linkTo(s, net.l2.topology.links, dev)];
    return !t || Math.max(t.offeredAToB, t.offeredBToA) / t.capacity <= 0.9;
  });
}

/**
 * 6. An extortion mail threatens a customer; days later the attack comes through one upstream and fills both the
 * upstream's port and the customer's link. Done once neither is full: the attacked address blackholed at the upstream
 * (RFC 7999, community 65535:666) or scrubbing ordered from that upstream's portal. Failed when the deadline passes.
 */
const ddosExtortion: SideStoryDef = {
  id: "ddos-extortion",
  after: 120,
  days: ATTACK_AFTER + ATTACK_DAYS,
  trigger: (s) => attackTarget(s) !== undefined,
  start(s, st) {
    const { c, u } = attackTarget(s)!;
    st.customer = c.id;
    st.device = u.id;
    st.prefix = `${formatIp(floodTarget(c))}/32`;
    const crew = pickBySeed(s, EXTORTIONISTS);
    const wallet = `bc1q${(s.seed * 2654435761 >>> 0).toString(16).padStart(8, "0")}${(st.day * 40503 >>> 0).toString(16).padStart(6, "0")}x7k2`;
    const p = { crew, name: c.name, asn: c.asn, day: attackDay(st), gbps: Math.round(floodMbps(s, st) / 100) / 10, wallet, company: s.company };
    send(s, { thread: `${thread(st)}-threat`, subject: tx("side.ddos-extortion.threat.subject", p), from: tx("sender.named", { name: crew, address: `contact@${crew.toLowerCase().replace(/[^a-z]+/g, "")}.cc` }), body: tx("side.ddos-extortion.threat.body", p) });
    const q = { ...p, upstream: u.name, fee: EMERGENCY_SCRUB, deadline: st.deadline };
    send(s, { thread: thread(st), subject: tx("side.ddos-extortion.offer.subject", q), ...byCast(s, "cto", tx("side.ddos-extortion.offer.body", q)), action: action(st) });
    return true;
  },
  morning(s, st) {
    if (s.day !== attackDay(st)) return;
    const c = victimOf(s, st);
    const u = upstreamOfStory(s, st);
    const p = { name: c.name, addr: formatIp(target(st)), upstream: u.name, gbps: Math.round(floodMbps(s, st) / 100) / 10, iface: u.playerIface, day: st.deadline };
    send(s, { thread: thread(st), subject: tx("side.ddos-extortion.attack.subject", p), ...signedBy(s, c, tx("side.ddos-extortion.attack.body", p)) });
    send(s, { thread: `${thread(st)}-noc`, subject: tx("side.ddos-extortion.noc.subject", p), ...byUpstream(s, u, "upstreamNoc", tx("side.ddos-extortion.noc.body", p)) });
  },
  flows(s, st) {
    const u = upstreamOfStory(s, st);
    if (s.day < attackDay(st) || victimOf(s, st).state !== "live" || scrubbed(s, u.id, target(st))) return [];
    return [{ src: u.remote, dst: target(st), mbps: floodMbps(s, st) }];
  },
  steps: [(s, _net, st) => s.day >= attackDay(st), mitigated],
  fail: (s, _net, st) => victimOf(s, st).state !== "live",
  end(s, st, how) {
    const c = victimOf(s, st);
    if (c.state !== "live") return;
    const u = upstreamOfStory(s, st);
    const p = { name: c.name, addr: formatIp(target(st)), upstream: u.name, fee: EMERGENCY_SCRUB, crew: pickBySeed(s, EXTORTIONISTS) };
    if (how === "declined") {
      // A real order with the upstream, for the customer's whole prefix, through the story's deadline.
      placeScrub(s, u.id, c.prefix4, st.deadline);
      book(s, tx("ledger.scrubEmergency", { name: u.name, prefix: c.prefix4 }), -EMERGENCY_SCRUB);
      send(s, { thread: thread(st), subject: tx("side.ddos-extortion.declined.subject", p), ...byCast(s, "cto", tx("side.ddos-extortion.declined.body", p)) });
      return;
    }
    if (how === "failed") {
      adjustReputation(s, c, -0.04);
      send(s, { thread: thread(st), subject: tx("side.ddos-extortion.failed.subject", p), ...signedBy(s, c, tx("side.ddos-extortion.failed.body", p)) });
      return;
    }
    const method = scrubbed(s, u.id, target(st)) ? "scrub" : "blackhole";
    st.choice = method;
    adjustReputation(s, c, 0.02);
    send(s, { thread: thread(st), subject: tx("side.ddos-extortion.done.subject", p), ...signedBy(s, c, tx(`side.ddos-extortion.done.${method}`, p)) });
    send(s, { thread: thread(st), subject: tx("side.ddos-extortion.over.subject", p), ...byCast(s, "cto", tx("side.ddos-extortion.over.body", p)) });
  },
};

/**
 * What upstream `party`'s NOC answers a supplier ticket with while story 6's attack comes through it: it sees the
 * flood and offers RTBH or its scrubbing; null when no such attack runs through that upstream.
 */
export function attackAdvice(s: GameState, party: string, id: string): Text | null {
  const st = s.side.stories.find((x) => x.id === "ddos-extortion" && x.state === "active" && x.device === party && s.day >= attackDay(x));
  if (!st) return null;
  const c = victimOf(s, st);
  return tx("side.ddos-extortion.ticket.body", { id, addr: formatIp(target(st)), gbps: Math.round(floodMbps(s, st) / 100) / 10, prefix: c.prefix4, fee: SCRUB_FEE });
}

export const M6_STORIES: readonly SideStoryDef[] = [competitorUndercut, ixTransit, ddosExtortion];
