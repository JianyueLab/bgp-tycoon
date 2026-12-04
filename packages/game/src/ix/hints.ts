/** Guided-mode hints for chapter 4 (M5 Task 4): the approach, manual links and a reference with this world's names. */
import { tx } from "@bgp-tycoon/i18n";
import type { StoryHint } from "../hints.ts";
import type { GameState } from "../state.ts";
import { xcId, type IxMemberName, type WorldNames } from "../world/names.ts";
import { lanHost, playerHost, playerLan, rsAddrs, RS_HOSTS } from "./model.ts";
import { IX_PORTS, ixSite } from "./portal.ts";
import { freePanelPort, freeSfpPort, noFreePortHint, suggestedPeers, selectiveMember } from "./story.ts";

/** Session and filter names start with the exchange's short name (`amix_rs1`, `amix_as47050`). */
const stem = (n: WorldNames) => n.ix.short.toLowerCase();

/** The IX import filters: no default route, none of our own prefixes, nothing longer than /24 or /48; `localPref` when given. */
export function ixFilters(n: WorldNames, localPref?: number): string {
  const lp = localPref === undefined ? "" : `  bgp_local_pref = ${localPref};\n`;
  return `filter ix_in4 {
  if net = 0.0.0.0/0 then reject;
  if net ~ [ ${n.prefix4}+ ] then reject;
  if net ~ [ 0.0.0.0/0{25,32} ] then reject;
${lp}  accept;
}

filter ix_in6 {
  if net = ::/0 then reject;
  if net ~ [ ${n.prefix6}+ ] then reject;
  if net ~ [ ::/0{49,128} ] then reject;
${lp}  accept;
}`;
}

/** One BGP session per family to a peer on the LAN, importing through the IX filters, exporting our announce filter. */
export function ixSessions(n: WorldNames, name: string, peer: { v4: string; v6: string }, asn: number): string {
  const one = (suffix: string, addr: string, af: 4 | 6) => `protocol bgp ${name}${suffix} {
  local as ${n.asn};
  neighbor ${addr} as ${asn};
  ipv${af} { import filter ix_in${af}; export filter announce; };
}`;
  return `${one("", peer.v4, 4)}\n\n${one("_v6", peer.v6, 6)}`;
}

/** The player's port, or the one the chapter suggests before the application (null: no router has a free one). */
function portOf(s: GameState) {
  const p = s.ix.port;
  const at = p ? { dev: p.dev, iface: p.iface } : freeSfpPort(s);
  if (!at) return null;
  return { ...at, xc: p?.xc ?? xcId(s.names, 5), lan: playerLan(s.names, p?.host ?? playerHost(s.names)), speed: p?.speed ?? IX_PORTS[0]!.speed };
}

const member = (m: IxMemberName) => `${m.name} (AS${m.asn})`;

/** How a member's traffic reaches the player today, as the share hint lists it. */
function memberStatus(s: GameState, m: IxMemberName) {
  const req = s.ix.requests.findLast((r) => r.asn === m.asn);
  if (m.routeServer) return tx("hint.ix-share.rs");
  if (req?.status === "accepted") return tx("hint.ix-share.bilateral");
  if (req?.status === "pending") return tx("hint.ix-share.pending");
  if (m.policy === "restrictive") return tx("hint.ix-share.restrictive");
  if (req?.status === "declined") return tx("hint.ix-share.declined", { min: m.minMbps });
  return tx("hint.ix-share.ask");
}

export const IX_HINTS: Record<string, (s: GameState) => StoryHint> = {
  "ix-apply": (s) => {
    const p = portOf(s);
    if (!p) return noFreePortHint(s);
    const site = ixSite(s.names);
    return {
      approach: tx("hint.ix-apply", { site, speed: p.speed, dev: p.dev, iface: p.iface }),
      manual: ["join-ix.md#1-apply-for-a-port", "ix.md#internet-exchanges", "app-browser.md"],
      snippet: tx("hint.snippet.ix-apply", { site, dev: p.dev, iface: p.iface, speed: p.speed }),
    };
  },
  "ix-patch": (s) => {
    const p = portOf(s)!; // steps after the application: the port is ours
    const pp = freePanelPort(s, p.dev);
    return {
      approach: tx("hint.ix-patch", { panel: pp.panel, xc: p.xc, dev: p.dev, iface: p.iface }),
      manual: ["join-ix.md#2-patch-the-cross-connect", "provisioning.md#2-order-the-cross-connect", "dc-cabling.md#patch-panels", "remote-hands.md#mistakes"],
      snippet: tx("hint.snippet.ix-patch", { dc: s.names.dc.name, panel: pp.panel, port: pp.port, xc: p.xc, dev: p.dev, iface: p.iface }),
    };
  },
  "ix-rs": (s) => {
    const n = s.names;
    const p = portOf(s)!; // steps after the application: the port is ours
    const [rs1, rs2] = RS_HOSTS.map((k) => rsAddrs(n, k)) as [{ v4: string; v6: string }, { v4: string; v6: string }];
    return {
      approach: tx("hint.ix-rs", { dev: p.dev, iface: p.iface, v4: p.lan.v4, v6: p.lan.v6, prefix4: n.prefix4, prefix6: n.prefix6, rsAsn: n.ix.rsAsn }),
      manual: ["join-ix.md#3-route-server-sessions", "ix.md#internet-exchanges", "bird-filters.md#prefix-sets", "bird-bgp.md"],
      snippet: tx("hint.snippet.ix-rs", {
        dev: p.dev,
        iface: p.iface,
        network: `[Match]\nName=${p.iface}\n\n[Network]\nAddress=${p.lan.v4}\nAddress=${p.lan.v6}`,
        bird: `${ixFilters(n)}\n\n${ixSessions(n, `${stem(n)}_rs1`, rs1, n.ix.rsAsn)}\n\n${ixSessions(n, `${stem(n)}_rs2`, rs2, n.ix.rsAsn)}`,
      }),
    };
  },
  "ix-bilateral": (s) => {
    const n = s.names;
    const p = portOf(s)!; // steps after the application: the port is ours
    const peers = suggestedPeers(s);
    const sel = selectiveMember(s);
    return {
      approach: tx("hint.ix-bilateral", { site: ixSite(n), target: peers.length, dev: p.dev, selective: sel ? member(sel) : "" }),
      manual: ["join-ix.md#4-bilateral-peering", "ix.md#peering", "app-browser.md"],
      snippet: tx("hint.snippet.ix-bilateral", {
        site: ixSite(n),
        dev: p.dev,
        members: [...peers.map(member), ...(sel ? [tx("hint.ix-bilateral.selective", { member: member(sel) })] : [])],
        sessions: peers.map((m) => ixSessions(n, `${stem(n)}_as${m.asn}`, lanHost(n, m.host), m.asn)).join("\n\n"),
      }),
    };
  },
  "ix-localpref": (s) => {
    const n = s.names;
    const p = portOf(s)!; // steps after the application: the port is ours
    const m = n.ix.members.find((x) => x.routeServer) ?? n.ix.members[0]!;
    return {
      approach: tx("hint.ix-localpref", { upstream: n.upstreams[1]!.short, dev: p.dev, prefix: m.prefix4 }),
      manual: ["join-ix.md#5-peering-before-transit", "bgp.md#best-path-selection", "bird-filters.md#filter-statements"],
      snippet: tx("hint.snippet.ix-localpref", { dev: p.dev, filters: ixFilters(n, 300), prefix: m.prefix4 }),
    };
  },
  "ix-share": (s) => {
    const n = s.names;
    const p = portOf(s)!; // steps after the application: the port is ours
    return {
      approach: tx("hint.ix-share", { dev: p.dev, iface: p.iface, site: ixSite(n) }),
      manual: ["join-ix.md#6-watch-the-share", "app-monitor.md", "billing.md"],
      snippet: tx("hint.snippet.ix-share", { dev: p.dev, iface: p.iface, rows: n.ix.members.map((m) => tx("hint.ix-share.row", { member: member(m), status: memberStatus(s, m) })) }),
    };
  },
};
