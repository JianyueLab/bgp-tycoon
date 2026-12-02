import { containsIp, containsPrefix, formatIp, formatPrefix, prefixEquals, type Af, type IpAddr, type Prefix } from "@bgp-tycoon/core";
import type { NetState, TableEntry } from "../net/types.ts";
import { SINCE } from "./show-protocols.ts";

/** `table` limits the output to master4 or master6. */
export interface RouteQuery { all: boolean; count: boolean; for: IpAddr | Prefix | null; net: Prefix | null; protocol: string | null; table: Af | null }

const ORIGIN = ["IGP", "EGP", "Incomplete"] as const;
const ORIGIN_CHAR = ["i", "e", "?"] as const;
const PREFIX_W = 20;

function entryLine(e: TableEntry, first: boolean): string {
  const r = e.route;
  const b = r.bgp;
  const kind = r.blackhole ? "blackhole" : r.iface === null && r.nextHop === null && r.source === "bgp" ? "unreachable" : "unicast";
  const parts = [`${(first ? formatPrefix(r.net) : "").padEnd(PREFIX_W)} ${kind}`, `[${r.proto} ${SINCE}${b?.ibgp ? ` from ${formatIp(b.fromAddr)}` : ""}]`];
  if (e.best) parts.push("*");
  parts.push(`(${e.preference}${r.source === "ospf" || b?.ibgp ? `/${r.igpMetric}` : ""})`);
  if (b) parts.push(`[${b.path.length > 0 ? `AS${b.path[b.path.length - 1]}` : ""}${ORIGIN_CHAR[b.origin]}]`);
  if (!r.blackhole) {
    if (r.nextHop && r.iface) parts.push(`via ${formatIp(r.nextHop)} on ${r.iface}`);
    else if (r.iface) parts.push(`dev ${r.iface}`);
  }
  return parts.join(" ");
}

function attrLines(e: TableEntry): string[] {
  const r = e.route;
  const b = r.bgp;
  if (!b) return [`\tType: ${r.source} univ`];
  const out = [
    `\tType: BGP univ`,
    `\tBGP.origin: ${ORIGIN[b.origin]}`,
    `\tBGP.as_path: ${b.path.join(" ")}`,
    `\tBGP.next_hop: ${formatIp(b.nextHop)}`,
  ];
  if (b.med !== null) out.push(`\tBGP.med: ${b.med}`);
  out.push(`\tBGP.local_pref: ${b.localPref}`);
  if (b.originatorId !== null) out.push(`\tBGP.originator_id: ${formatIp({ af: 4, v: b.originatorId })}`);
  if (b.clusterList.length > 0) out.push(`\tBGP.cluster_list: ${b.clusterList.map((c) => formatIp({ af: 4, v: c })).join(" ")}`);
  if (b.communities.length > 0) out.push(`\tBGP.community: ${b.communities.map(([x, y]) => `(${x},${y})`).join(" ")}`);
  if (b.largeCommunities.length > 0) out.push(`\tBGP.large_community: ${b.largeCommunities.map(([x, y, z]) => `(${x}, ${y}, ${z})`).join(" ")}`);
  return out;
}

/** `show route [all] [count] [for <ip|prefix>] [<prefix>] [protocol <name>]`; `for` picks the longest matching network (BIRD does it on the table, not the FIB). */
export function showRoute(net: NetState, router: number, q: RouteQuery): string {
  const target = q.for ?? q.net;
  if (target && q.table !== null && target.af !== q.table) return "Network not found";
  const afs: Af[] = q.table !== null ? [q.table] : target ? [target.af] : [4, 6];
  const blocks: string[] = [];
  for (const af of afs) {
    const table = net.routers[router]!.tables[af];
    let nets = [...table.values()].filter((es) => es.length > 0);
    const total = nets.reduce((n, es) => n + es.length, 0);
    if (q.net) nets = nets.filter((es) => prefixEquals(es[0]!.route.net, q.net!));
    if (q.for) {
      const f = q.for;
      let best: TableEntry[] | null = null;
      for (const es of nets) {
        const p = es[0]!.route.net;
        if (("len" in f ? containsPrefix(p, f) : containsIp(p, f)) && (!best || p.len > best[0]!.route.net.len)) best = es;
      }
      nets = best ? [best] : [];
    }
    if (q.protocol !== null) nets = nets.map((es) => es.filter((e) => e.route.proto === q.protocol)).filter((es) => es.length > 0);
    const shown = nets.reduce((n, es) => n + es.length, 0);
    if (q.count) {
      blocks.push(`${shown} of ${total} routes for ${table.size} networks in table master${af}`);
      continue;
    }
    if (shown === 0) continue;
    const lines = [`Table master${af}:`];
    for (const es of nets)
      es.forEach((e, i) => {
        lines.push(entryLine(e, i === 0));
        if (q.all) lines.push(...attrLines(e));
      });
    blocks.push(lines.join("\n"));
  }
  if (blocks.length === 0) return target ? "Network not found" : "";
  return blocks.join(q.count ? "\n" : "\n\n");
}
