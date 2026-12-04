/**
 * Chapter 4, join the IX (spec §11, M5 Task 4), after the M3 story: the finance lead worries about transit bills, the
 * CTO walks the player through a port application, the cross-connect, route-server sessions with import filters,
 * bilateral peering, local-pref so peering beats transit, and a peering share held for a few days; the finance lead
 * closes with the transit savings. Every step is checked against the simulated network.
 */
import { tx, type Text } from "@bgp-tycoon/i18n";
import { formatIp, parsePrefix, prefixEq, runPolicy, type Af, type NetState, type PolicyRoute } from "@bgp-tycoon/net";
import { byCast, CAST } from "../cast.ts";
import { portSpec } from "../dc/catalogue.ts";
import { MONTH_DAYS } from "../calendar.ts";
import { deviceP95, usageLines } from "../finance/billing.ts";
import type { Contract } from "../finance/contracts.ts";
import { fromCto, send, type MailDraft } from "../mail.ts";
import type { Sample } from "../monitor/monitor.ts";
import type { GameState } from "../state.ts";
import type { IxMemberName } from "../world/names.ts";
import { memberId, playerLan, rsAddrs, rsId, RS_HOSTS } from "./model.ts";
import { externalTraffic, IX_PORTS, ixSite, peeringShare } from "./portal.ts";

/** The peering share chapter 4 asks for, and for how many consecutive daily samples. */
export const SHARE_TARGET = 0.28;
export const SHARE_DAYS = 5;
/** Bilateral sessions (both families) chapter 4 asks for. */
export const BILATERAL_TARGET = 2;
/** Mornings after the M3 story's first invoice before chapter 4 starts: a month of open play first (M7 balance). */
export const START_DELAY = 28;

const THREAD = "ix-join";
const pct = (share: number) => Math.round(share * 100);
const memberPrefixes = (m: IxMemberName) => [m.prefix4, m.prefix6];
/** Day a story mail with this subject key arrived, if it did. */
const mailDay = (s: GameState, key: string) => s.mail.find((m) => m.subject.key === key)?.day;

/**
 * A free SFP+ port (the references fit SFP+ optics) on a racked player router, from the last port down (customers
 * fill ports from the first one up), or null when every one is taken: the player racks another router first.
 */
export function freeSfpPort(s: GameState): { dev: string; iface: string } | null {
  const cabled = new Set(s.dc.cables.flatMap((c) => [c.a, c.b]).flatMap((e) => (e.kind === "port" ? [`${e.dev}:${e.port}`] : [])));
  for (const id of s.names.routers) {
    const d = s.dc.devices.find((x) => x.id === id && x.rack !== null);
    if (!d || !s.world.devices.some((w) => w.id === id && w.persona === "linux-bird")) continue;
    const free = d.ports.findLast((p) => p.optic === null && !cabled.has(`${id}:${p.name}`) && portSpec(d.model, p.name)?.type === "SFP+");
    if (free) return { dev: id, iface: free.name };
  }
  return null;
}

/** `freeSfpPort` with a placeholder when none is free. Chapter 6's references only; they move to `freeSfpPort`. */
export function freePort(s: GameState): { dev: string; iface: string } {
  return freeSfpPort(s) ?? { dev: s.names.routers[0]!, iface: "eth8" };
}

/** The hint while no player router has a free SFP+ port: buy and rack another router first. */
export function noFreePortHint(s: GameState): { approach: Text; manual: string[]; snippet: Text } {
  return {
    approach: tx("hint.no-free-port"),
    manual: ["second-router.md#1-order-the-hardware", "second-router.md#2-rack-power-and-cable-it", "ds-r-small.md", "ds-r-medium.md"],
    snippet: tx("hint.snippet.no-free-port", { routers: s.names.routers.join(", ") }),
  };
}

/** The patch panel in the rack of the port's router, and a free port on it with free neighbours (counted from the top). */
export function freePanelPort(s: GameState, dev: string): { panel: string; port: number } {
  const rack = s.dc.devices.find((d) => d.id === dev)?.rack;
  const panel = s.dc.panels.find((p) => p.rack === rack) ?? s.dc.panels[0]!;
  const used = new Set<number>();
  for (const x of s.dc.crossConnects) if (x.panelPort?.panel === panel.id) used.add(x.panelPort.port);
  for (const c of s.dc.cables) for (const e of [c.a, c.b]) if (e.kind === "panel" && e.panel === panel.id) used.add(e.port);
  for (const t of s.tickets) if (!t.done && t.action.kind === "crossConnect" && t.action.panelPort.panel === panel.id) used.add(t.action.panelPort.port);
  for (let p = panel.ports - 1; p > 1; p--) if (![p - 1, p, p + 1].some((q) => used.has(q))) return { panel: panel.id, port: p };
  return { panel: panel.id, port: panel.ports };
}

/** Members to ask for bilateral peering: open members off the route servers first, then the busiest open ones. */
export function suggestedPeers(s: GameState): IxMemberName[] {
  const open = s.names.ix.members.filter((m) => m.policy === "open");
  return [...open].sort((a, b) => Number(a.routeServer) - Number(b.routeServer) || b.mbps - a.mbps).slice(0, BILATERAL_TARGET);
}

/** The first selective member: the one that declines a network still small. */
export const selectiveMember = (s: GameState): IxMemberName | undefined => s.names.ix.members.find((m) => m.policy === "selective");

const players = (s: GameState) => new Set(s.world.devices.map((d) => d.id));

/** Families negotiated on Established sessions between player routers and device `peer`. */
function familiesWith(s: GameState, net: NetState, peer: string): Set<Af> {
  const mine = players(s);
  const out = new Set<Af>();
  for (const x of net.sessions) if (mine.has(x.dev) && x.peerDev === peer && x.state === "Established") for (const f of x.families) out.add(f.af);
  return out;
}

const bothFamilies = (f: Set<Af>) => f.has(4) && f.has(6);

/** A route a member could send: `prefix` with the member's AS as the path. */
const offered = (prefix: string, asn: number): PolicyRoute => ({
  prefix: parsePrefix(prefix)!,
  source: "bgp",
  attrs: { asPath: [asn], origin: "igp", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [] },
});

/**
 * Whether every player session configured towards a route server rejects a default route and the player's own
 * prefixes, and the route servers still deliver members' routes in both families.
 */
export function routeServersFiltered(s: GameState, net: NetState): boolean {
  const n = s.names;
  const peers = new Set(RS_HOSTS.flatMap((k) => Object.values(rsAddrs(n, k))));
  const families = s.world.devices.flatMap((d) => (d.applied?.bgp?.sessions ?? []).filter((x) => peers.has(formatIp(x.peer))).flatMap((x) => x.families));
  const asn = n.ix.members.find((m) => m.routeServer)?.asn ?? n.ix.rsAsn;
  const bad = { 4: ["0.0.0.0/0", n.prefix4], 6: ["::/0", n.prefix6] } as const;
  if (families.length === 0 || families.some((f) => bad[f.af].some((p) => runPolicy(f.import, offered(p, asn))))) return false;
  const rsSessions = net.sessions.filter((x) => players(s).has(x.dev) && RS_HOSTS.some((k) => x.peerDev === rsId(n, k)));
  return ([4, 6] as const).every((af) => rsSessions.some((x) => x.families.some((f) => f.af === af && f.imported > 0)));
}

/** Both route servers Established in both families with a player router. */
export const routeServersUp = (s: GameState, net: NetState): boolean => RS_HOSTS.every((k) => bothFamilies(familiesWith(s, net, rsId(s.names, k))));

/** Members with Established bilateral sessions in both families. */
export const bilateralPeers = (s: GameState, net: NetState): IxMemberName[] => s.names.ix.members.filter((m) => bothFamilies(familiesWith(s, net, memberId(s.names, m))));

/**
 * Whether peering beats transit: on every player router that learned a member's prefix over the IX (route server
 * or bilateral session), the best route for that prefix is one of those, though the upstreams carry it too.
 * Returns the first member prefix that still goes out through transit, or null when none does.
 */
export function transitPreferred(s: GameState, net: NetState): string | null {
  const n = s.names;
  const ix = new Set([...RS_HOSTS.map((k) => rsId(n, k)), ...n.ix.members.map((m) => memberId(n, m))]);
  let seen = 0;
  for (const dev of players(s)) {
    const peerOf = (proto: string) => net.sessions.find((x) => x.dev === dev && x.name === proto)?.peerDev ?? "";
    const rib = net.rib.get(dev) ?? [];
    for (const p of n.ix.members.flatMap(memberPrefixes)) {
      const prefix = parsePrefix(p)!;
      const routes = rib.filter((r) => r.source === "bgp" && prefixEq(r.prefix, prefix));
      if (!routes.some((r) => ix.has(peerOf(r.proto)))) continue;
      seen++;
      const best = routes.find((r) => r.best);
      if (!best || !ix.has(peerOf(best.proto))) return p;
    }
  }
  return seen > 0 ? null : n.ix.members[0]!.prefix4;
}

/** The last `SHARE_DAYS` daily samples, all taken after step 6 began, consecutive and each at or above the target. */
export function shareHeld(s: GameState): boolean {
  const since = mailDay(s, "mail.ch4.share.subject");
  const last = s.monitor.samples.slice(-SHARE_DAYS);
  return since !== undefined && last.length === SHARE_DAYS && last.every((x, i) => x.day > since && x.day === last[0]!.day + i && peeringShare(s, x) >= SHARE_TARGET);
}

const cto = (s: GameState, subject: Text, body: Text, hint?: string): MailDraft => ({ thread: THREAD, ...(hint && { hint }), subject, ...fromCto(s, body) });

/** The finance lead's opening mail: last month's transit bills. */
function billsMail(s: GameState): MailDraft {
  const rows = s.names.upstreams.flatMap((u) => {
    const bill = s.finance.bills.findLast((b) => b.party === "supplier" && b.counterparty === u.name);
    const contract = s.finance.contracts.findLast((c) => c.party === "supplier" && c.device === u.id);
    return bill && contract ? [{ bill, row: tx("mail.ch4.bills.row", { name: u.name, total: bill.total, p95: bill.p95, commit: contract.commitMbps }) }] : [];
  });
  const total = rows.reduce((t, r) => t + r.bill.total, 0);
  const busiest = [...s.names.ix.members].sort((a, b) => b.mbps - a.mbps).slice(0, 3).map((m) => m.name);
  return {
    thread: "ix-finance",
    subject: tx("mail.ch4.bills.subject", { total }),
    ...byCast(s, "finance", tx("mail.ch4.bills.body", { rows: rows.map((r) => r.row), total, ix: s.names.ix.short, members: busiest, cto: CAST.cto.name })),
  };
}

function startMail(s: GameState): MailDraft {
  const n = s.names;
  const port = freeSfpPort(s);
  const price = IX_PORTS[0]!;
  return cto(
    s,
    tx("mail.ch4.start.subject", { short: n.ix.short }),
    tx("mail.ch4.start.body", { finance: CAST.finance.name, ix: n.ix.name, short: n.ix.short, site: ixSite(n), free: port ? "yes" : "none", dev: port?.dev ?? "", iface: port?.iface ?? "", speed: price.speed, setup: price.setup, monthly: price.monthly }),
    "ix-apply",
  );
}

/** Morning: chapter 4 starts a couple of mornings after the M3 story's first invoice. */
export function chapterMorning(s: GameState): void {
  if (s.ix.story !== 0 || s.business.story !== 5) return;
  const invoice = mailDay(s, "mail.m3.invoice.subject");
  if (invoice === undefined || s.day < invoice + START_DELAY) return;
  s.ix.story = 1;
  send(s, billsMail(s));
  send(s, startMail(s));
}

/**
 * Transit savings: each upstream's 95th percentile over the `SHARE_DAYS` samples before the port went live and the
 * last `SHARE_DAYS`, priced by its contract: burst charges saved now, and the commit the moved traffic frees, worth
 * its commit price once the commit is lowered at renewal.
 */
function savingsMail(s: GameState): MailDraft {
  const port = s.ix.port!;
  const samples = s.monitor.samples;
  const before = samples.filter((x) => x.day < port.live!).slice(-SHARE_DAYS);
  const after = samples.slice(-SHARE_DAYS);
  const span = (xs: Sample[]) => [xs[0]?.day ?? 0, xs.at(-1)?.day ?? -1] as const;
  const monthly = (c: Contract, p: number) => usageLines(c, 1, MONTH_DAYS, p).reduce((t, l) => t + l.amount, 0);
  let burst = 0;
  let commit = 0;
  const rows = s.names.upstreams.flatMap((u) => {
    const c = s.finance.contracts.findLast((k) => k.party === "supplier" && k.device === u.id);
    if (!c) return [];
    const pb = deviceP95(samples, u.id, ...span(before));
    const pa = deviceP95(samples, u.id, ...span(after));
    const now = monthly(c, pb) - monthly(c, pa);
    const freed = Math.round(Math.max(0, Math.min(pb, c.commitMbps) - pa) * c.commitRate);
    burst += now;
    commit += freed;
    return [tx("mail.ch4.savings.row", { name: u.name, before: pb, after: pa, commit: c.commitMbps, saving: now + freed })];
  });
  const fee = IX_PORTS.find((p) => p.speed === port.speed)!.monthly;
  const net = burst + commit - fee;
  return {
    thread: "ix-finance",
    subject: tx("mail.ch4.savings.subject", { short: s.names.ix.short }),
    ...byCast(s, "finance", tx("mail.ch4.savings.body", { rows, saving: burst + commit, burst, commit, fee, speed: port.speed, ahead: net >= 0 ? "yes" : "no", net: Math.abs(net), days: SHARE_DAYS })),
  };
}

/** A declined selective member is worth asking again once the player's external traffic reaches its threshold. */
function retryNudges(s: GameState): void {
  const t = externalTraffic(s);
  const total = Math.round(t.transit + t.peering);
  for (const m of s.names.ix.members) {
    const declined = s.ix.requests.some((r) => r.asn === m.asn && r.status === "declined" && r.reason === "small");
    const open = s.ix.requests.some((r) => r.asn === m.asn && r.status !== "declined");
    const thread = `ix-retry-${m.asn}`;
    if (!declined || open || total < m.minMbps || s.mail.some((x) => x.thread === thread)) continue;
    send(s, { thread, subject: tx("mail.ch4.retry.subject", { name: m.name }), ...fromCto(s, tx("mail.ch4.retry.body", { name: m.name, mbps: total, min: m.minMbps, site: ixSite(s.names) })) });
  }
}

/** After a network change and each morning: chapter 4 steps checked against the simulation. */
export function chapterCheck(s: GameState, net: NetState): void {
  const ix = s.ix;
  const n = s.names;
  if (ix.story === 0) return;
  const short = n.ix.short;
  if (ix.story === 1 && ix.port) {
    ix.story = 2;
    const pp = freePanelPort(s, ix.port.dev);
    send(s, cto(s, tx("mail.ch4.patch.subject", { short, xc: ix.port.xc }), tx("mail.ch4.patch.body", { short, xc: ix.port.xc, panel: pp.panel, dev: ix.port.dev, iface: ix.port.iface }), "ix-patch"));
  }
  if (ix.story === 2 && ix.port?.live != null) {
    ix.story = 3;
    const lan = playerLan(n, ix.port.host);
    send(s, cto(s, tx("mail.ch4.rs.subject", { short }), tx("mail.ch4.rs.body", { v4: lan.v4, v6: lan.v6, dev: ix.port.dev, iface: ix.port.iface, rsAsn: n.ix.rsAsn }), "ix-rs"));
  }
  if (ix.story === 3 && routeServersUp(s, net)) {
    if (routeServersFiltered(s, net)) {
      ix.story = 4;
      const sel = selectiveMember(s);
      const rsCount = n.ix.members.filter((m) => m.routeServer).length;
      send(
        s,
        cto(
          s,
          tx("mail.ch4.bilateral.subject", { short }),
          tx("mail.ch4.bilateral.body", { rsCount, target: BILATERAL_TARGET, suggest: suggestedPeers(s).map((m) => `${m.name} (AS${m.asn})`), selective: sel ? `${sel.name} (AS${sel.asn})` : "", dev: ix.port!.dev, site: ixSite(n) }),
          "ix-bilateral",
        ),
      );
    } else if (!s.mail.some((m) => m.subject.key === "mail.ch4.unfiltered.subject")) {
      send(s, cto(s, tx("mail.ch4.unfiltered.subject", { short }), tx("mail.ch4.unfiltered.body", { prefix4: n.prefix4, prefix6: n.prefix6 }), "ix-rs"));
    }
  }
  if (ix.story === 4) {
    const peers = bilateralPeers(s, net);
    if (peers.length >= BILATERAL_TARGET) {
      ix.story = 5;
      const example = transitPreferred(s, net) ?? n.ix.members[0]!.prefix4;
      send(s, cto(s, tx("mail.ch4.localpref.subject", { short }), tx("mail.ch4.localpref.body", { peers: peers.map((m) => m.name), upstream: n.upstreams[1]!.short, example }), "ix-localpref"));
    }
  }
  if (ix.story === 5 && transitPreferred(s, net) === null) {
    ix.story = 6;
    send(s, cto(s, tx("mail.ch4.share.subject", { short }), tx("mail.ch4.share.body", { target: pct(SHARE_TARGET), days: SHARE_DAYS, pct: pct(peeringShare(s)) }), "ix-share"));
  }
  if (ix.story === 6 && shareHeld(s)) {
    ix.story = 7;
    send(s, savingsMail(s));
    send(s, cto(s, tx("mail.ch4.done.subject", { short }), tx("mail.ch4.done.body", { pct: pct(peeringShare(s)), short, finance: CAST.finance.name })));
  }
  if (ix.story >= 4) retryNudges(s);
}
