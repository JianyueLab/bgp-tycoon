/** vendor-x operational show commands over the computed network, in Junos style. */
import { afOf, comparePrefix, formatIp, formatPrefix, parseCidr, parseIp, prefixContains, prefixCovers, prefixEq, prefixOf, type Route, type RunningConfig } from "@bgp-tycoon/net";
import type { NetView } from "../linux/netview.ts";
import { vxUnit } from "./compile.ts";

const SINCE = "00:00:00";
const STATE: Record<string, string> = { Established: "Establ", Idle: "Idle", Connect: "Connect", Active: "Active" };
const PREF: Record<Route["source"], [string, number]> = { direct: ["Direct", 0], static: ["Static", 5], ospf: ["OSPF", 10], bgp: ["BGP", 170] };
const ORIGIN = { igp: "I", egp: "E", incomplete: "?" } as const;
const table = (af: 4 | 6): string => (af === 4 ? "inet.0" : "inet6.0");

/** `show interfaces terse [name]`: physical interfaces, and unit 0 with its addresses where configured. */
export function interfacesTerse(net: NetView, applied: RunningConfig | null, only: string | undefined): string[] {
  const out = [`${"Interface".padEnd(24)}${"Admin".padEnd(6)}${"Link".padEnd(5)}${"Proto".padEnd(9)}${"Local".padEnd(22)}Remote`];
  const configured = new Set((applied?.interfaces ?? []).map((i) => i.name));
  for (const i of net.ifaces()) {
    const phys = i.name === "lo" ? "lo0" : i.name;
    if (only !== undefined && only !== phys && only !== vxUnit(i.name)) continue;
    const admin = i.admin ? "up" : "down";
    const link = i.oper ? "up" : "down";
    out.push(`${phys.padEnd(24)}${admin.padEnd(6)}${link}`.trimEnd());
    if (!configured.has(i.name)) continue;
    const fams = ([4, 6] as const).map((af) => ({ af, addrs: i.addrs.filter((a) => afOf(a.addr) === af) })).filter((f) => f.addrs.length > 0);
    const unit = `${vxUnit(i.name).padEnd(24)}${admin.padEnd(6)}${link.padEnd(5)}`;
    if (fams.length === 0) out.push(unit.trimEnd());
    fams.forEach((f, fi) => {
      f.addrs.forEach((a, ai) => {
        const host = i.name === "lo" && a.len === (f.af === 4 ? 32 : 128);
        const local = host ? `${formatIp(a.addr).padEnd(20)}--> ${f.af === 4 ? "0/0" : "::/0"}` : `${formatIp(a.addr)}/${a.len}`;
        const lead = fi === 0 && ai === 0 ? unit : " ".repeat(35);
        const proto = ai === 0 ? (f.af === 4 ? "inet" : "inet6") : "";
        out.push(`${lead}${proto.padEnd(9)}${local}`.trimEnd());
      });
    });
  }
  return out;
}

/** `show bgp summary`. */
export function bgpSummary(net: NetView, applied: RunningConfig | null): string[] {
  const bgp = applied?.bgp;
  if (!bgp || bgp.sessions.length === 0) return ["BGP is not running"];
  const views = new Map(net.sessions().map((s) => [s.name, s]));
  const groups = new Set(bgp.sessions.map((s) => s.name.replace(/-\d+$/, "")));
  const down = bgp.sessions.filter((s) => views.get(s.name)?.state !== "Established").length;
  const out = [`Groups: ${groups.size} Peers: ${bgp.sessions.length} Down peers: ${down}`];
  out.push("Table          Tot Paths  Act Paths Suppressed    History Damp State    Pending");
  for (const af of [4, 6] as const) {
    const fams = bgp.sessions.flatMap((s) => views.get(s.name)?.routes.filter((r) => r.af === af) ?? []);
    if (!bgp.sessions.some((s) => afOf(s.peer) === af)) continue;
    const tot = fams.reduce((n, r) => n + r.imported + r.filtered, 0);
    const act = fams.reduce((n, r) => n + r.preferred, 0);
    out.push(table(af), `${String(tot).padStart(24)}${String(act).padStart(11)}${"0".padStart(11)}${"0".padStart(11)}${"0".padStart(11)}${"0".padStart(11)}`);
  }
  out.push("Peer                     AS      InPkt     OutPkt    OutQ   Flaps Last Up/Dwn State|#Active/Received/Accepted/Damped...");
  for (const s of bgp.sessions) {
    const v = views.get(s.name);
    const est = v?.state === "Established";
    const recv = v?.routes.reduce((n, r) => n + r.imported + r.filtered, 0) ?? 0;
    const sent = v?.routes.reduce((n, r) => n + r.exported.length, 0) ?? 0;
    const peer = formatIp(s.peer);
    const head = `${peer.padEnd(peer.length > 20 ? peer.length + 1 : 21)}${String(s.peerAs).padStart(6)}${String(est ? 3 + recv : 0).padStart(11)}${String(est ? 3 + sent : 0).padStart(11)}${"0".padStart(8)}${"0".padStart(8)}${"0:00".padStart(12)} ${est ? "Establ" : STATE[v?.state ?? "Idle"]}`;
    out.push(head);
    if (est) for (const r of v!.routes) out.push(`  ${table(r.af)}: ${r.preferred}/${r.imported + r.filtered}/${r.imported}/0`);
  }
  return out;
}

export interface RouteQuery {
  /** Address (longest match) or prefix (it and more specifics). */
  dest: string | null;
  exact: boolean;
  protocol: Route["source"] | null;
  table: 4 | 6 | null;
}

/** Parses `show route` arguments; returns an error line when malformed. */
export function routeQuery(args: string[]): RouteQuery | string {
  const q: RouteQuery = { dest: null, exact: false, protocol: null, table: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "exact") q.exact = true;
    else if (a === "protocol") {
      const p = args[++i];
      const src = p === "ospf3" ? "ospf" : p;
      if (src !== "bgp" && src !== "ospf" && src !== "static" && src !== "direct") return `syntax error, expecting <protocol>: ${p ?? ""}`.trimEnd();
      q.protocol = src;
    } else if (a === "table") {
      const t = args[++i];
      if (t !== "inet.0" && t !== "inet6.0") return `syntax error, expecting <table>: ${t ?? ""}`.trimEnd();
      q.table = t === "inet.0" ? 4 : 6;
    } else if (q.dest === null && (parseIp(a) !== null || parseCidr(a) !== null)) q.dest = a;
    else return `syntax error, unexpected '${a}'`;
  }
  return q;
}

const ifName = (iface: string): string => vxUnit(iface);

/** `show route …`: routes per table, best marked `*`, Junos preferences and next hops. */
export function showRoute(net: NetView, q: RouteQuery): string[] {
  let routes = net.routes();
  if (q.protocol) routes = routes.filter((r) => r.source === q.protocol);
  if (q.table) routes = routes.filter((r) => afOf(r.prefix.addr) === q.table);
  if (q.dest !== null) {
    const addr = parseIp(q.dest);
    if (addr !== null) {
      // An address: the longest prefix containing it.
      const hits = routes.filter((r) => prefixContains(r.prefix, addr));
      const len = Math.max(-1, ...hits.map((r) => r.prefix.len));
      routes = hits.filter((r) => r.prefix.len === len);
    } else {
      const c = parseCidr(q.dest)!;
      const p = prefixOf(c.addr, c.len);
      routes = routes.filter((r) => (q.exact ? prefixEq(r.prefix, p) : afOf(r.prefix.addr) === afOf(p.addr) && prefixCovers(p, r.prefix)));
    }
  }
  const out: string[] = [];
  for (const af of [4, 6] as const) {
    const rs = routes.filter((r) => afOf(r.prefix.addr) === af).sort((a, b) => comparePrefix(a.prefix, b.prefix) || Number(b.best) - Number(a.best) || b.pref - a.pref);
    if (rs.length === 0) continue;
    const dests = new Set(rs.map((r) => formatPrefix(r.prefix))).size;
    const active = rs.filter((r) => r.best).length;
    out.push("", `${table(af)}: ${dests} destinations, ${rs.length} routes (${active} active, 0 holddown, ${rs.length - active} hidden)`, "+ = Active Route, - = Last Active, * = Both", "");
    let prev = "";
    for (const r of rs) {
      const p = formatPrefix(r.prefix);
      const [name, pref] = PREF[r.source];
      const extras: string[] = [];
      if (r.source === "ospf") extras.push(`metric ${r.metric}`);
      if (r.bgp) {
        if (r.bgp.med !== null) extras.push(`MED ${r.bgp.med}`);
        extras.push(`localpref ${r.bgp.localPref}`);
        if (!r.bgp.ebgp) extras.push(`from ${formatIp(r.bgp.peerAddr)}`);
      }
      const lead = p === prev ? "".padEnd(18) : p.length >= 18 ? `${p}\n${"".padEnd(18)}` : p.padEnd(18);
      prev = p;
      out.push(`${lead} ${r.best ? "*" : " "}[${name}/${pref}] ${SINCE}${extras.length ? `, ${extras.join(", ")}` : ""}`);
      if (r.bgp) out.push(`${"".padEnd(22)}AS path: ${[...r.bgp.asPath, ORIGIN[r.bgp.origin]].join(" ")}, validation-state: unverified`);
      const nh = r.nexthop;
      if (nh.kind === "blackhole") out.push(`${"".padEnd(22)}Discard`);
      else if (nh.kind === "unreachable") out.push(`${"".padEnd(22)}Reject`);
      else out.push(`${"".padEnd(20)}${r.best ? ">" : " "} ${nh.via === null ? "" : `to ${formatIp(nh.via)} `}via ${ifName(nh.iface)}`);
    }
  }
  return out;
}

/** `show ospf neighbor` (v2) and `show ospf3 neighbor` (v3). */
export function ospfNeighbors(net: NetView, version: 2 | 3): string[] {
  const ns = net.ospfNeighbors().filter((n) => n.version === version);
  if (version === 2) {
    const out = ["Address          Interface              State           ID               Pri  Dead"];
    for (const n of ns) out.push(`${formatIp(n.addr).padEnd(17)}${ifName(n.iface).padEnd(23)}${n.state.padEnd(16)}${formatIp(n.routerId).padEnd(17)}128    35`);
    return out;
  }
  const out = ["ID               Interface              State     Pri   Dead"];
  for (const n of ns) out.push(`${formatIp(n.routerId).padEnd(17)}${ifName(n.iface).padEnd(23)}${n.state.padEnd(10)}128     35`, `  Neighbor-address ${formatIp(n.addr)}`);
  return out;
}
