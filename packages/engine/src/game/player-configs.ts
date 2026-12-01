import { formatIp, formatPrefix, type IpAddr, type Prefix, type Router, type World } from "@bgp-tycoon/core";
import { BOGONS4, BOGONS6, ospfCost, TOO_LONG4, TOO_LONG6 } from "../world/configs/ai.ts";
import { asOf, routerOf } from "./topology.ts";
import type { SessionType } from "./state.ts";

/**
 * Normal difficulty: commented config text for the player. `minimalConfig` is a working starting point with
 * explanations; snippets are appended to a router's draft as commented-out code (`# ` before each code line, `## `
 * before prose), so removing one leading `# ` from every line of a snippet gives valid BIRD 2.
 */

export type SessionRole = "provider" | "peer" | "customer";

/**
 * A structural change an action made, for the player's configs. `session`: one eBGP neighbour (both families) on
 * player router `router`; `backbone`: a new circuit between two player routers; `note`: prose for a router's draft
 * (removals). Router and link ids are those after the action.
 */
export type Change =
  | { kind: "router"; router: number }
  | { kind: "backbone"; link: number }
  | {
    kind: "session"; router: number; name: string; role: SessionRole; asn: number; iface: string; addr4: IpAddr; addr6: IpAddr;
    /** Customer sessions: the prefixes the customer may announce and what it receives. */
    customer: { blocks: Prefix[]; sessionType: SessionType } | null;
  }
  | { kind: "note"; router: number; title: string; lines: string[] };

/** Session name as the generator writes it: `<up|peer|cust|rs>_<asn>_<iface>` (families append `_4` / `_6`). */
export function sessionName(role: SessionRole | "rs", asn: number, iface: string): string {
  const tag = role === "provider" ? "up" : role === "customer" ? "cust" : role;
  return `${tag}_${asn}_${iface}`;
}

const prefixList = (ps: readonly Prefix[], suffix = "") => `[ ${ps.map((p) => `${formatPrefix(p)}${suffix}`).join(", ")} ]`;

/** Router id, the player's blocks, device, direct on `lo`, and the aggregates as blackhole statics. No sessions. */
export function minimalConfig(w: World, r: Router): string {
  const as = asOf(w, r.asn);
  return [
    `# ${r.hostname} (AS${as.asn} ${as.name})`,
    "# A minimal starting config. Apply it from the Config tab when it looks right; each circuit, IX port,",
    "# transit contract, peering and customer you add appends a commented snippet below.",
    "",
    "# The router id is the IPv4 loopback address.",
    `router id ${formatIp(r.loopback4)};`,
    "",
    "# OWN4/OWN6 are exactly the aggregates you announce; OWN_SPACE4/OWN_SPACE6 also match every more-specific",
    "# inside them (your infrastructure). The snippets below use these names.",
    `define OWN4 = ${prefixList(as.blocks4)};`,
    `define OWN6 = ${prefixList(as.blocks6)};`,
    `define OWN_SPACE4 = ${prefixList(as.blocks4, "+")};`,
    `define OWN_SPACE6 = ${prefixList(as.blocks6, "+")};`,
    "",
    "# Learns interface state; every config needs it.",
    "protocol device {",
    "}",
    "",
    "# Puts the loopback addresses into the routing table.",
    "protocol direct {",
    "  ipv4;",
    "  ipv6;",
    '  interface "lo";',
    "}",
    "",
    "# Your aggregates as blackhole routes: they are always in the table, so BGP can announce them, and traffic",
    "# to unused parts of your space is dropped here.",
    "protocol static originate4 {",
    "  ipv4;",
    ...as.blocks4.map((p) => `  route ${formatPrefix(p)} blackhole;`),
    "}",
    "",
    "protocol static originate6 {",
    "  ipv6;",
    ...as.blocks6.map((p) => `  route ${formatPrefix(p)} blackhole;`),
    "}",
    "",
  ].join("\n");
}

const code = (lines: string[]) => lines.map((l) => (l === "" ? "#" : `# ${l}`));
const prose = (lines: string[]) => lines.map((l) => `## ${l}`);

/** Snippets for one change, per player router; `draftOf` gives a router's current draft (to avoid repeating shared parts). */
export function snippets(w: World, asn: number, day: number, c: Change, draftOf: (router: number) => string): { router: number; text: string }[] {
  if (c.kind === "router") return [];
  if (c.kind === "note") return [{ router: c.router, text: block(prose([`---- ${c.title} (day ${day}) ----`, ...c.lines])) }];
  if (c.kind === "session") return [{ router: c.router, text: sessionSnippet(asn, day, c) }];
  const link = w.links[c.link]!;
  return [link.a, link.b].map((end, k) => {
    const other = k === 0 ? link.b : link.a;
    return { router: end.router, text: backboneSnippet(w, day, routerOf(w, end.router), end.iface, routerOf(w, other.router), link.kind, link.capacityMbps, link.latencyUs, draftOf(end.router)) };
  });
}

function block(lines: string[]): string {
  return `\n${lines.join("\n")}\n`;
}

function sessionSnippet(asn: number, day: number, c: Extract<Change, { kind: "session" }>): string {
  const what = c.role === "provider" ? `Transit from AS${c.asn}` : c.role === "customer" ? `Customer AS${c.asn}` : `Peering with AS${c.asn}`;
  const out = prose([
    `---- ${what} on ${c.iface} (day ${day}) ----`,
    "Remove one leading \"# \" from each line below and apply. Uses OWN4/OWN6/OWN_SPACE4/OWN_SPACE6 from the top of the file.",
  ]);
  if (c.role === "customer") {
    out.push(...prose([
      "Import: accept only the customer's own blocks (never trust a customer's announcements), tag them as customer",
      `routes with community (${asn}, 1) and prefer them (local-pref 200).`,
      c.customer?.sessionType === "default"
        ? "Export: this customer bought a default route only, so it gets 0.0.0.0/0 and ::/0 from a blackhole static."
        : "Export: your aggregates and every BGP route (a full table).",
    ]));
  } else {
    out.push(...prose([
      "Import: reject your own space, bogons and prefixes longer than /24 or /48; strip your communities;",
      `local-pref ${c.role === "provider" ? 50 : 100}: customer routes (200) win over peers (100), which win over providers (50).`,
      `Export: only your aggregates and routes tagged (${asn}, 1) by customer imports, never other peers' or providers' routes.`,
    ]));
  }
  for (const af of [4, 6] as const) {
    const name = `${c.name}_${af}`;
    const strip = `bgp_community.delete([(${asn}, *)]);`;
    const lines: string[] = [];
    if (c.role === "customer") {
      const blocks = (c.customer?.blocks ?? []).filter((p) => p.af === af);
      const max = af === 4 ? 24 : 48;
      lines.push(`filter import_${name} {`, `  if net !~ [ ${blocks.map((p) => `${formatPrefix(p)}{${p.len},${Math.max(p.len, max)}}`).join(", ")} ] then reject;`);
      lines.push(`  ${strip}`, `  bgp_community.add((${asn}, 1));`, "  bgp_local_pref = 200;", "  accept;", "}");
      if (c.customer?.sessionType === "default") {
        lines.push(`filter export_${name} {`, `  if net ~ [ ${af === 4 ? "0.0.0.0/0" : "::/0"} ] then accept;`, "  reject;", "}");
        lines.push(`protocol static default_${name} {`, `  ipv${af};`, `  route ${af === 4 ? "0.0.0.0/0" : "::/0"} blackhole;`, "}");
      } else {
        lines.push(`filter export_${name} {`, `  if net ~ OWN${af} then accept;`, `  if net ~ OWN_SPACE${af} then reject;`, `  ${strip}`, "  accept;", "}");
      }
    } else {
      lines.push(`filter import_${name} {`, `  if net ~ OWN_SPACE${af} then reject;`, `  if net ~ [ ${(af === 4 ? BOGONS4 : BOGONS6).join(", ")} ] then reject;`);
      lines.push(`  if net ~ [ ${af === 4 ? TOO_LONG4 : TOO_LONG6} ] then reject;`, `  ${strip}`, `  bgp_local_pref = ${c.role === "provider" ? 50 : 100};`, "  accept;", "}");
      lines.push(`filter export_${name} {`, `  if net ~ OWN${af} then accept;`, `  if net ~ OWN_SPACE${af} then reject;`, `  if (${asn}, 1) ~ bgp_community then {`, `    ${strip}`, "    accept;", "  }", "  reject;", "}");
    }
    lines.push(`protocol bgp ${name} {`, `  local as ${asn};`, `  neighbor ${formatIp(af === 4 ? c.addr4 : c.addr6)} as ${c.asn};`);
    lines.push(`  ipv${af} { import filter import_${name}; export filter export_${name}; };`, "}");
    out.push(...code(lines));
  }
  return block(out);
}

function backboneSnippet(w: World, day: number, r: Router, iface: string, other: Router, kind: string, mbps: number, latencyUs: number, draft: string): string {
  const cost = ospfCost(latencyUs);
  const out = prose([`---- Circuit ${iface} to ${other.hostname} (${kind}, ${mbps / 1000}G, day ${day}) ----`]);
  if (draft.includes("protocol ospf v2 ospf4")) {
    out.push(...prose([`Add this line inside "area 0 { … }" of both protocol ospf v2 ospf4 and protocol ospf v3 ospf6:`]));
    out.push(...code([`    interface "${iface}" { type ptp; cost ${cost}; };`]));
  } else {
    out.push(...prose([
      "OSPF makes the loopbacks of your routers reachable over the backbone; cost is one per 100 µs of latency.",
      "Remove one leading \"# \" from each code line below and apply.",
    ]));
    for (const [v, af] of [[2, 4], [3, 6]] as const) {
      out.push(...code([
        `protocol ospf v${v} ospf${af} {`, `  ipv${af} { import all; export none; };`, "  area 0 {", '    interface "lo" { stub yes; };',
        `    interface "${iface}" { type ptp; cost ${cost}; };`, "  };", "}",
      ]));
    }
  }
  const peers = w.routers.filter((o) => o.asn === r.asn && o.id !== r.id && !draft.includes(`neighbor ${formatIp(o.loopback4)} as ${r.asn}`));
  if (peers.length > 0) {
    out.push(...prose([
      "iBGP between loopbacks carries routes learned from outside across your network. Every router peers with every",
      "other one (full mesh); next hop self points the routes at this router's loopback, which OSPF resolves.",
    ]));
    if (!draft.includes("filter ibgp_out_4")) {
      for (const af of [4, 6] as const) {
        out.push(...code([`filter ibgp_out_${af} {`, `  if net ~ OWN${af} then accept;`, `  if net ~ OWN_SPACE${af} then reject;`, "  accept;", "}"]));
      }
    }
    for (const o of peers) {
      const tag = o.hostname.split(".").slice(0, 2).join("_");
      for (const af of [4, 6] as const) {
        out.push(...code([
          `protocol bgp ibgp_${tag}_${af} {`, `  local as ${r.asn};`, `  neighbor ${formatIp(af === 4 ? o.loopback4 : o.loopback6)} as ${r.asn};`,
          `  source address ${formatIp(af === 4 ? r.loopback4 : r.loopback6)};`, "  multihop;",
          `  ipv${af} { import all; export filter ibgp_out_${af}; next hop self; };`, "}",
        ]));
      }
    }
  }
  return block(out);
}
