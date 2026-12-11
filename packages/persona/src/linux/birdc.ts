import { shortHelp } from "@bgp-tycoon/manual";
import { afOf, cloneAttrs, linkLocal, comparePrefix, formatIp, formatPrefix, parseIp, parsePrefix, policyRoute, prefixCovers, prefixEq, prefixOf, prefixKey, runPolicy, type BgpAttrs, type IpAddr, type OspfSegmentRouter, type Policy, type Prefix, type Roa, type Route, type RpkiSessionState } from "@bgp-tycoon/net";
import { appliedBird, appliedBirdWhere, BIRD_READY as READY, BIRD_VERSION, birdConfigure, disabledProtocols, limitDisabled, markSince, rebuildBird, setDisabled, sinceOf, type Disabled } from "./apply.ts";
import type { BirdConfig, ProtocolInfo } from "./bird/compile.ts";
import { appendLog, BIRD_LOG } from "./fs.ts";
import { fail, hostnameOf, ok, type CommandCtx, type CommandOut } from "./host.ts";
import { ifIndexes } from "./iproute.ts";

/** Routes keep the time of BIRD's start. */
const ROUTE_SINCE = "00:00:00";

/** Matches `word` against keywords by unambiguous prefix, as the BIRD CLI does. */
function keyword(word: string | undefined, options: readonly string[]): string | null {
  if (word === undefined) return null;
  const exact = options.find((o) => o === word);
  if (exact) return exact;
  const hits = options.filter((o) => o.startsWith(word));
  return hits.length === 1 ? hits[0]! : null;
}

/** BIRD's replies, errors included, go to standard output; the exit status is still 1. */
const replyError = (out: string[]): CommandOut => ({ out, err: [], code: 1 });

const syntaxError = (word: string | undefined): CommandOut =>
  replyError([READY, word === undefined ? "syntax error, unexpected END" : `syntax error, unexpected '${word}'`]);

interface ProtoRow {
  name: string;
  proto: string;
  state: "up" | "start" | "down";
  info: string;
}

/** BIRD's RPKI cache state names (proto/rpki/rpki.c): a refused or unroutable connection waits out the retry timer. */
const rpkiStatus = (s: RpkiSessionState | undefined): string => (s?.info === "established" ? "Established" : s?.info === "timeout" || s === undefined ? "Connecting" : "Transport-Error");

/** Protocols of the applied configuration; BGP and RPKI state comes from the network. */
function protocolRows(ctx: CommandCtx, bird: BirdConfig | null): ProtoRow[] {
  const sessions = new Map(ctx.net.sessions().map((s) => [s.name, s]));
  const caches = new Map((ctx.net.rpki?.() ?? []).map((s) => [s.name, s]));
  const off = new Map(disabledProtocols(ctx.host.fs).map((d) => [d.name, d.message]));
  // Sessions a `neighbor range` listener spawned follow the configured protocols (BIRD adds them as they connect).
  const spawned: ProtocolInfo[] = [...sessions.values()].filter((s) => s.dynamic).map((s) => ({ name: s.name, proto: "BGP", version: null }));
  return [...(bird?.protocols ?? []), ...spawned].map((p) => {
    if (p.disabled) return { name: p.name, proto: p.proto, state: "down", info: off.get(p.name) ?? "" };
    if (p.proto === "RPKI") {
      const c = caches.get(p.name);
      return { name: p.name, proto: p.proto, state: c?.info === "established" ? "up" : "start", info: rpkiStatus(c) };
    }
    if (p.proto !== "BGP") return { name: p.name, proto: p.proto, state: "up", info: p.proto === "OSPF" ? "Running" : "" };
    const s = sessions.get(p.name) ?? { state: "Idle", info: "" };
    // A limit with action disable shuts the protocol down; BIRD then shows only the error.
    if ("limit" in s && s.limit?.action === "disable") return { name: p.name, proto: p.proto, state: "down", info: s.info };
    // BIRD's bgp_state_dsc: a passive protocol that is not up shows Passive in place of its state.
    const dsc = "passive" in s && s.passive ? "Passive" : s.state;
    return { name: p.name, proto: p.proto, state: s.state === "Established" ? "up" : "start", info: s.info === "" ? dsc : `${dsc.padEnd(14)}${s.info}` };
  });
}

function showProtocols(ctx: CommandCtx, all: boolean, name: string | undefined): CommandOut {
  const bird = appliedBird(ctx.host);
  const rows = protocolRows(ctx, bird).filter((r) => name === undefined || r.name === name);
  // The name column widens to the longest name, as in BIRD 2.
  const w = Math.max(10, ...rows.map((r) => r.name.length));
  const line = (r: ProtoRow): string => `${r.name.padEnd(w)} ${r.proto.padEnd(10)} ${"---".padEnd(10)} ${r.state.padEnd(6)} ${sinceOf(ctx.host.fs, ctx.clock, r.name).padEnd(12)}  ${r.info}`.trimEnd();
  const out = [READY, `${"Name".padEnd(w)} Proto      Table      State  Since         Info`];
  for (const r of rows) {
    out.push(line(r));
    if (all && r.proto === "BGP") out.push(...bgpDetails(ctx, bird!, r.name));
    if (all && r.proto === "RPKI") out.push(...rpkiDetails(ctx, bird!, r.name));
  }
  return ok(out);
}

const filterName = (p: Policy): string => (p.kind === "all" ? "ACCEPT" : p.kind === "none" ? "REJECT" : "(unnamed)");

/**
 * BGP startup delay after the n-th limit restart in a row (proto/bgp/bgp.c `bgp_update_startup_delay`, error wait
 * time 60–300 s): it doubles from 60 up to 300; an error 300 s after the previous one is forgotten, so back to 60.
 */
export const BIRD_ERROR_WAIT = [60, 120, 240, 300] as const;

/** `show protocols all` block of a BGP protocol: neighbour, then one block per channel. */
function bgpDetails(ctx: CommandCtx, bird: BirdConfig, name: string): string[] {
  const bgp = bird.bgp;
  const dyn = ctx.net.sessions().find((x) => x.name === name)?.dynamic;
  const listener = dyn && bgp?.sessions.find((x) => x.name === dyn.listener);
  const s = bgp?.sessions.find((x) => x.name === name) ?? (listener && dyn ? { ...listener, peer: dyn.peer } : undefined);
  if (!bgp || !s) return [];
  const keep = bird.protocols.find((p) => p.name === name)?.keepFiltered ?? [];
  const v = ctx.net.sessions().find((x) => x.name === name) ?? { state: "Idle", info: "", neighborId: null, routes: [] };
  const limit = "limit" in v ? v.limit : undefined;
  const disabled = limit?.action === "disable";
  const down = disabled || bird.protocols.find((p) => p.name === name)?.disabled === true;
  const out = [`  BGP state:          ${down ? "Down" : v.state}`, `    Neighbor address: ${formatIp(s.peer)}`, `    Neighbor AS:      ${s.peerAs}`, `    Local AS:         ${s.localAs?.asn ?? bgp.localAs}`];
  if (v.neighborId !== null) out.push(`    Neighbor ID:      ${formatIp(v.neighborId)}`);
  // proto/bgp/bgp.c bgp_show_capabilities, ADD-PATH only (the game models no other capability).
  const paths = v.routes.filter((r) => r.addPaths);
  if (paths.length > 0) {
    const afis = (side: "local" | "peer", dir: "rx" | "tx") => paths.filter((r) => r.addPaths![side] === dir || r.addPaths![side] === "both").map((r) => ` ipv${r.af}`).join("");
    for (const [label, side] of [["Local capabilities", "local"], ["Neighbor capabilities", "peer"]] as const) {
      if (!paths.some((r) => r.addPaths![side])) continue;
      out.push(`    ${label}`, "      ADD-PATH", `        RX:${afis(side, "rx")}`, `        TX:${afis(side, "tx")}`);
    }
  }
  // Restarted by its limit: Idle until the startup delay runs out (shown half gone).
  if (limit?.action === "restart") {
    const wait = BIRD_ERROR_WAIT[(limit.trips - 1) % BIRD_ERROR_WAIT.length]!;
    out.push(`    Error wait:       ${(wait / 2).toFixed(3)}/${wait}`);
  }
  if (v.info !== "") out.push(`    Last error:       ${v.info}`);
  for (const f of s.families) {
    const r = v.routes.find((x) => x.af === f.af);
    out.push(
      `  Channel ipv${f.af}`,
      `    State:          ${r ? "UP" : "DOWN"}`,
      `    Table:          master${f.af}`,
      "    Preference:     100",
      `    Input filter:   ${filterName(f.import)}`,
      `    Output filter:  ${filterName(f.export)}`,
    );
    // BIRD channel_show_limit: a limit stays [HIT] while it blocks, and while the protocol it disabled is down.
    for (const [dir, label] of [["receive", "Receive limit:"], ["import", "Import limit:"], ["export", "Export limit:"]] as const) {
      const lim = f.limits?.[dir];
      if (!lim) continue;
      const hit = (r?.limitHit?.includes(dir) ?? false) || (disabled && "limit" in v && v.limit?.dir === dir);
      out.push(`    ${label.padEnd(16)}${lim.max}${hit ? " [HIT]" : ""}`, `      Action:       ${lim.action}`);
    }
    if (r) out.push(`    Routes:         ${r.imported} imported, ${keep.includes(f.af) ? `${r.filtered} filtered, ` : ""}${r.exported.length} exported, ${r.preferred} preferred`);
  }
  out.push("");
  return out;
}

/** Seconds since the last cache update; the timers count down from there. */
const RPKI_ELAPSED = 60;

/** `show protocols all` block of an RPKI protocol (BIRD 2.15 rpki_show_proto_info). */
function rpkiDetails(ctx: CommandCtx, bird: BirdConfig, name: string): string[] {
  const p = bird.protocols.find((x) => x.name === name)?.rpki;
  if (!p) return [];
  const c = ctx.net.rpki?.().find((x) => x.name === name);
  const up = c?.info === "established";
  // Lost after an earlier sync: the session id, serial and ROAs stay until the expire timer runs out.
  const stale = up ? null : (c?.stale ?? null);
  const held = up || stale !== null;
  // Seconds since the last update (established) or the last failed attempt; active timers count down from there.
  const since = Math.min(RPKI_ELAPSED, Math.floor((up ? p.refresh : p.retry) / 2));
  const updated = up ? since : (stale ?? 0) + RPKI_ELAPSED;
  const timer = (label: string, interval: number, active: boolean, elapsed = since): string => `  ${label.padEnd(16)}: ${active ? `${(interval - elapsed).toFixed(3)}/${interval}` : "---"}`;
  const out = [`  Cache server:     ${formatIp(p.remote)}`];
  if (p.port !== 323) out.push(`  Cache port:       ${p.port}`);
  out.push(
    `  Status:           ${rpkiStatus(c)}`,
    "  Transport:        Unprotected over TCP",
    "  Protocol version: 1",
    `  Session ID:       ${held ? c!.sessionId : "---"}`,
    `  Serial number:    ${held ? c!.serial : "---"}`,
    `  Last update:      ${held ? `before ${updated.toFixed(3)} s` : "---"}`,
    timer("Refresh timer", p.refresh, up),
    timer("Retry timer", p.retry, !up),
    timer("Expire timer", p.expire, held, updated),
  );
  const db = ctx.net.roaTables?.();
  for (const af of [4, 6] as const) {
    const t = p.tables.find((x) => x.af === af);
    if (!t) {
      out.push(`  No roa${af} channel`);
      continue;
    }
    // Each cache imports its own route for a ROA; the table prefers the first cache's.
    const mine = (db?.get(t.table)?.roas ?? []).filter((r) => r.caches.includes(name));
    const preferred = mine.filter((r) => r.caches[0] === name).length;
    out.push(
      `  Channel roa${af}`,
      `    State:          ${up ? "UP" : "START"}`,
      `    Table:          ${t.table}`,
      "    Preference:     100",
      "    Input filter:   ACCEPT",
      "    Output filter:  REJECT",
      `    Routes:         ${mine.length} imported, 0 exported, ${preferred} preferred`,
    );
  }
  out.push("");
  return out;
}

function routeLines(r: Route & { set?: BgpAttrs }, proto: string, first: boolean, all: boolean): string[] {
  const nh = r.nexthop;
  const type = nh.kind === "iface" ? "unicast" : nh.kind;
  // The origin AS: the path's last, else the last of the confederation segment.
  const originAs = r.bgp ? (r.bgp.asPath.at(-1) ?? r.bgp.confed?.at(-1) ?? "") : "";
  const path = r.bgp ? ` [AS${originAs}${r.bgp.origin === "igp" ? "i" : r.bgp.origin === "egp" ? "e" : "?"}]` : "";
  // proto/ospf/ospf.c ospf_get_route_info: type, (preference/metric), [router id]; BGP: (preference) [ASnnn origin].
  const ospfType = r.ospf?.type === "inter" ? "IA" : r.ospf?.type === "ext2" ? "E2" : "I";
  const metrics = r.ospf?.type === "ext2" ? `${r.metric}/${r.ospf.metric2}` : `${r.metric}`;
  const info = r.ospf ? ` ${ospfType} (${r.pref}/${metrics}) [${formatIp(r.ospf.router)}]` : ` (${r.pref})${path}`;
  const head = `${(first ? formatPrefix(r.prefix) : "").padEnd(20)} ${type} [${proto} ${ROUTE_SINCE}]${r.best ? " *" : ""}${info}`;
  const out = [head];
  // nest/rt-show.c rt_show_rte: one line per next hop, with its weight when there are several.
  if (r.multipath) for (const h of r.multipath) out.push(h.via === null ? `\tdev ${h.iface} weight ${h.weight}` : `\tvia ${formatIp(h.via)} on ${h.iface} weight ${h.weight}`);
  else if (nh.kind === "iface") out.push(nh.via === null ? `\tdev ${nh.iface}` : `\tvia ${formatIp(nh.via)} on ${nh.iface}`);
  if (all) {
    const kind = r.source === "bgp" ? "BGP" : r.source === "ospf" ? (r.ospf?.type === "inter" ? "OSPF-IA" : r.ospf?.type === "ext2" ? "OSPF-E2" : "OSPF") : r.source === "direct" ? "device" : "static";
    out.push(`\tType: ${kind} univ`);
    if (r.bgp?.pathId !== undefined) out.push(`\tBGP.path_id: ${r.bgp.pathId}`);
    if (r.ospf?.type === "ext2") out.push(`\tOSPF.metric1: ${r.metric}`, `\tOSPF.metric2: ${r.ospf.metric2}`, "\tOSPF.tag: 0x00000000", `\tOSPF.router_id: ${formatIp(r.ospf.router)}`);
    else if (r.ospf) out.push(`\tOSPF.metric1: ${r.metric}`, `\tOSPF.router_id: ${formatIp(r.ospf.router)}`);
    if (r.bgp) {
      out.push(`\tBGP.origin: ${r.bgp.origin === "igp" ? "IGP" : r.bgp.origin === "egp" ? "EGP" : "Incomplete"}`, `\tBGP.as_path: ${[...(r.bgp.confed?.length ? [`(${r.bgp.confed.join(" ")})`] : []), ...r.bgp.asPath].join(" ")}`.trimEnd());
      if (r.bgp.nextHop !== null) out.push(`\tBGP.next_hop: ${formatIp(r.bgp.nextHop)}`);
      if (r.bgp.med !== null) out.push(`\tBGP.med: ${r.bgp.med}`);
      out.push(`\tBGP.local_pref: ${r.bgp.localPref}`);
      if (r.bgp.communities.length > 0) out.push(`\tBGP.community: ${r.bgp.communities.map(([a, b]) => `(${a},${b})`).join(" ")}`);
      if (r.bgp.largeCommunities.length > 0) out.push(`\tBGP.large_community: ${r.bgp.largeCommunities.map(([a, b, c]) => `(${a}, ${b}, ${c})`).join(" ")}`);
    }
    // A static or connected route through an export filter carries only the BGP attributes the filter set.
    const set = r.set;
    if (!r.bgp && set) {
      if (set.asPath.length > 0) out.push(`\tBGP.as_path: ${set.asPath.join(" ")}`);
      if (set.med !== null) out.push(`\tBGP.med: ${set.med}`);
      if (set.localPref !== 100) out.push(`\tBGP.local_pref: ${set.localPref}`);
      if (set.communities.length > 0) out.push(`\tBGP.community: ${set.communities.map(([a, b]) => `(${a},${b})`).join(" ")}`);
      if (set.largeCommunities.length > 0) out.push(`\tBGP.large_community: ${set.largeCommunities.map(([a, b, c]) => `(${a}, ${b}, ${c})`).join(" ")}`);
    }
  }
  return out;
}

/** Attributes a route starts an export filter with when it is not from BGP: an empty path, origin IGP, local-pref 100. */
const freshAttrs = (): BgpAttrs => ({ asPath: [], origin: "igp", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [] });

/** `r` as export filter `policy` leaves it; a non-BGP route keeps only the attributes the filter set on it. */
function afterExport(r: Route, policy: Policy): Route & { set?: BgpAttrs } {
  const attrs = r.bgp ? cloneAttrs(r.bgp) : freshAttrs();
  runPolicy(policy, policyRoute(r, attrs));
  if (r.bgp) return { ...r, bgp: { ...r.bgp, ...attrs } };
  const changed = attrs.communities.length > 0 || attrs.largeCommunities.length > 0 || attrs.asPath.length > 0 || attrs.med !== null || attrs.localPref !== 100;
  return changed ? { ...r, set: attrs } : r;
}

/** BGP attributes of a route without them, as `bgp_path` and friends read in a filter: empty. */
const NO_ATTRS: BgpAttrs = { asPath: [], origin: "incomplete", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [] };

/** A ROA table entry: `45.140.0.0/22-24 AS64512  [rpki1 00:00:00] * (100)` (no destination, so two spaces). */
function roaLines(roa: Roa, proto: string, primary: boolean, first: boolean, all: boolean): string[] {
  const head = `${(first ? `${formatPrefix(roa.prefix)}-${roa.maxLen} AS${roa.asn}` : "").padEnd(20)}  [${proto} ${ROUTE_SINCE}]${primary ? " *" : ""} (100)`;
  return all ? [head, "\tType: RPKI univ"] : [head];
}

function showRoute(ctx: CommandCtx, words: string[]): CommandOut {
  let all = false;
  let forWhat: Prefix | null = null;
  /** A bare prefix: only that network (RSD_ADDR_EQUAL); `for`: the longest prefix covering it (RSD_ADDR_FOR). */
  let exact = false;
  let proto: string | null = null;
  let exportTo: string | null = null;
  let table: string | null = null;
  let filtered = false;
  let count = false;
  let where: string | null = null;
  for (let i = 0; i < words.length && where === null; i++) {
    // BIRD's r_args: a bare prefix (net_any) is an exact match; a bare address is not accepted.
    const bare = parsePrefix(words[i]!);
    if (bare !== null && forWhat === null) {
      forWhat = bare;
      exact = true;
      continue;
    }
    const k = keyword(words[i], ["all", "for", "protocol", "export", "table", "filtered", "where", "count"]);
    if (k === "all") all = true;
    else if (k === "filtered") filtered = true;
    else if (k === "count") count = true;
    else if (k === "for") {
      const arg = words[++i];
      const a = arg === undefined ? null : parseIp(arg);
      const p = arg === undefined ? null : parsePrefix(arg);
      if (a !== null) forWhat = prefixOf(a, afOf(a) === 4 ? 32 : 128);
      else if (p !== null) forWhat = p;
      else return syntaxError(arg);
    } else if (k === "protocol" || k === "export" || k === "table") {
      const arg = words[++i] ?? null;
      if (arg === null) return syntaxError(undefined);
      if (k === "protocol") proto = arg;
      else if (k === "export") exportTo = arg;
      else table = arg;
    } else if (k === "where") {
      where = words.slice(i + 1).join(" ");
      if (where === "") return syntaxError(undefined);
    } else return syntaxError(words[i]);
  }
  const bird = appliedBird(ctx.host);
  // BIRD's table holds only routes of configured protocols, named after them.
  const protos: ProtocolInfo[] = bird?.protocols ?? [];
  const roaTables = bird?.roaTables ?? [];
  if (table !== null && table !== "master4" && table !== "master6" && !roaTables.some((t) => t.name === table)) return syntaxError(table);
  let policy: Policy | null = null;
  if (where !== null) {
    const w = appliedBirdWhere(ctx.host, where);
    if (w && !w.ok) return replyError([READY, w.error.message]);
    policy = w?.policy ?? null;
  }
  const rpkiProto = protos.find((p) => p.name === proto)?.rpki ?? null;
  const nameOf = (r: Route): string | null => {
    if (r.source === "bgp") return r.proto;
    const want = r.source === "direct" ? "Direct" : r.source === "static" ? "Static" : "OSPF";
    const candidates = protos.filter((p) => p.proto === want && (want !== "OSPF" || r.ospf?.version === p.version));
    // A static route belongs to the protocol that declares it.
    return (candidates.find((p) => p.nets?.some((n) => prefixEq(n, r.prefix))) ?? candidates[0])?.name ?? null;
  };
  // `filtered`: routes import filters rejected, kept only by channels with `import keep filtered`.
  const keeps = (r: Route): boolean => protos.find((p) => p.name === r.proto)?.keepFiltered?.includes(afOf(r.prefix.addr)) ?? false;
  const source = filtered ? (ctx.net.filtered?.() ?? []).filter(keeps) : ctx.net.routes();
  // `export P`: the best routes that P's export filter sends to the neighbour, as the filter leaves them: like BIRD,
  // the attributes it sets (communities, local-pref, MED, prepends) show with `all`.
  const exported = exportTo === null ? null : new Set((ctx.net.sessions().find((s) => s.name === exportTo)?.routes ?? []).flatMap((f) => f.exported.map(prefixKey)));
  const exportSession = exportTo === null ? undefined : appliedBird(ctx.host)?.bgp?.sessions.find((s) => s.name === exportTo);
  const roaDb = ctx.net.roaTables?.();
  let routes = rpkiProto
    ? []
    : source.flatMap((r) => {
        const name = nameOf(r);
        if (exported && !(r.best && exported.has(prefixKey(r.prefix)))) return [];
        if (table !== null && table !== `master${afOf(r.prefix.addr)}`) return [];
        if (policy && !runPolicy(policy, policyRoute(r, { ...(r.bgp ?? NO_ATTRS) }), roaDb)) return [];
        if (name === null || (proto !== null && name !== proto)) return [];
        const exportPolicy = exportSession?.families.find((f) => f.af === afOf(r.prefix.addr))?.export;
        return [{ r: exportPolicy ? afterExport(r, exportPolicy) : r, name }];
      });
  if (forWhat !== null) {
    const q = forWhat;
    // Exactly that network, or the longest route prefix covering the queried address or prefix.
    const target = exact ? q : (routes.filter(({ r }) => prefixCovers(r.prefix, q)).sort((a, b) => b.r.prefix.len - a.r.prefix.len)[0]?.r.prefix ?? null);
    routes = target ? routes.filter(({ r }) => prefixEq(r.prefix, target)) : [];
  }
  // ROA tables: the first of each type unless a table or an RPKI protocol is named; never for IP queries or filters.
  const roaShown =
    forWhat === null && exportTo === null && !filtered && policy === null && (proto === null || rpkiProto)
      ? roaTables.filter((t) => (table !== null ? t.name === table : rpkiProto ? rpkiProto.tables.some((x) => x.table === t.name) : roaTables.find((x) => x.af === t.af) === t)).sort((a, b) => a.af - b.af)
      : [];
  if (count) {
    // nest/rt-show.c: the tables are the named protocol's channel tables (rt_show_get_default_tables), else master4
    // and master6; an RPKI protocol's are ROA tables only.
    const named = protos.find((p) => p.name === (proto ?? exportTo));
    const masters: (4 | 6)[] =
      rpkiProto ? []
      : table !== null ? ([4, 6] as const).filter((af) => table === `master${af}`)
      : named?.proto === "BGP" ? (bird?.bgp?.sessions.find((s) => s.name === named.name)?.families.map((f) => f.af) ?? [])
      : named?.proto === "OSPF" ? [named.version === 2 ? 4 : 6]
      : named?.proto === "Static" && named.nets?.length ? [...new Set(named.nets.map((n) => afOf(n.addr)))]
      : [4, 6];
    // rt_counter and net_counter count every route of a table whose filtered flag matches, before the protocol,
    // export and `where` filters; only show_counter counts the routes shown.
    const inTables = source.filter((r) => nameOf(r) !== null && masters.includes(afOf(r.prefix.addr)));
    if (forWhat !== null) {
      // An address query takes the single-net path: no counter lines, only whether the network is there.
      const q = forWhat;
      return ok(inTables.some((r) => (exact ? prefixEq(r.prefix, q) : prefixCovers(r.prefix, q))) ? [READY] : [READY, "Network not found"]);
    }
    // "X of Y routes for Z networks in table T" per table, then a total over several tables.
    const lines: string[] = [];
    const sum = { shown: 0, total: 0, nets: 0, tables: 0 };
    const add = (name: string, shown: number, total: number, nets: number): void => {
      lines.push(`${shown} of ${total} routes for ${nets} networks in table ${name}`);
      sum.shown += shown;
      sum.total += total;
      sum.nets += nets;
      sum.tables++;
    };
    for (const af of masters) {
      const all = inTables.filter((r) => afOf(r.prefix.addr) === af);
      add(`master${af}`, routes.filter(({ r }) => afOf(r.prefix.addr) === af).length, all.length, new Set(all.map((r) => prefixKey(r.prefix))).size);
    }
    for (const t of roaShown) {
      const roas = roaDb?.get(t.name)?.roas ?? [];
      const n = roas.reduce((k, roa) => k + roa.caches.filter((by) => proto === null || by === proto).length, 0);
      add(t.name, n, roas.reduce((k, roa) => k + roa.caches.length, 0), roas.filter((roa) => roa.caches.length > 0).length);
    }
    if (sum.tables > 1) lines.push(`Total: ${sum.shown} of ${sum.total} routes for ${sum.nets} networks in ${sum.tables} tables`);
    return ok([READY, ...lines]);
  }
  const out = [READY];
  for (const af of [4, 6] as const) {
    const list = routes.filter(({ r }) => afOf(r.prefix.addr) === af).sort((a, b) => comparePrefix(a.r.prefix, b.r.prefix) || Number(b.r.best) - Number(a.r.best));
    if (list.length === 0) continue;
    out.push(`Table master${af}:`);
    let prev: string | null = null;
    for (const { r, name } of list) {
      const key = prefixKey(r.prefix);
      out.push(...routeLines(r, name, key !== prev, all));
      prev = key;
    }
    out.push("");
  }
  for (const t of roaShown) {
    // Each cache that supplied a ROA has its own route for it; the first cache's is the primary one.
    const lines = (roaDb?.get(t.name)?.roas ?? []).flatMap((roa) =>
      roa.caches.flatMap((by, i) => (proto === null || by === proto ? [{ by, primary: i === 0 }] : [])).flatMap((x, j) => roaLines(roa, x.by, x.primary, j === 0, all)),
    );
    if (lines.length === 0) continue;
    out.push(`Table ${t.name}:`, ...lines, "");
  }
  if (out[out.length - 1] === "") out.pop();
  if (forWhat !== null && out.length === 1) out.push("Network not found");
  return ok(out);
}

type Scope = "host" | "link" | "site" | "org" | "univ" | "undef";

/** BIRD's scope of an IPv4 address (lib/ip.c `ip4_classify`); null: an address BIRD rejects. */
function scope4(a: number): Scope | null {
  const b = a >>> 24;
  if (b < 0xe0) {
    if (b === 0) return null;
    if (b === 0x7f) return "host";
    return b === 0x0a || a >>> 16 === 0xc0a8 || a >>> 20 === 0xac1 ? "site" : "univ";
  }
  if (b < 0xf0) return "univ";
  return a === 0xffffffff ? "link" : "site";
}

const MULTICAST_SCOPE: Record<number, Scope> = { 1: "host", 2: "link", 5: "site", 8: "org", 14: "univ" };

/** BIRD's scope of an address (lib/ip.c `ip6_classify`); null: an address BIRD rejects, as the kernel scan does. */
function scopeOf(a: IpAddr): Scope | null {
  if (typeof a === "number") return scope4(a);
  const x = Number(a >> 96n);
  if ((x & 0xe0000000) >>> 0 === 0x20000000) return "univ";
  if ((x & 0xffc00000) >>> 0 === 0xfe800000) return "link";
  if ((x & 0xffc00000) >>> 0 === 0xfec00000 || (x & 0xfe000000) >>> 0 === 0xfc000000) return "site";
  if ((x & 0xff000000) >>> 0 === 0xff000000) return MULTICAST_SCOPE[(x >>> 16) & 0x0f] ?? "undef";
  if (a >> 64n === 0n) {
    const hi = Number((a >> 32n) & 0xffffffffn);
    const lo = Number(a & 0xffffffffn);
    if (hi === 0 && lo === 1) return "host";
    // IPv4-compatible and IPv4-mapped addresses
    return hi === 0 || hi === 0xffff ? scope4(lo) : null;
  }
  return "undef";
}

const isLinkLocal = (a: IpAddr): boolean => typeof a === "bigint" && a >> 118n === 0x3fan;

export interface BirdIface {
  index: number;
  name: string;
  /** IF_UP: administratively up. */
  up: boolean;
  link: boolean;
  mtu: number;
  loopback: boolean;
  /** As the kernel lists them (`ip addr`), IPv4 first. */
  addrs: { addr: IpAddr; len: number }[];
  /** A bond member: its bond. */
  master?: string;
}

/** The interfaces BIRD's device protocol knows, in index order (as `ip link`); none without a device protocol. */
export function birdIfaces(ctx: CommandCtx): BirdIface[] {
  if (appliedBird(ctx.host)?.device !== true) return [];
  const views = new Map(ctx.net.ifaces().map((v) => [v.name, v]));
  const known = (addrs: { addr: IpAddr; len: number }[]) => addrs.filter((a) => scopeOf(a.addr) !== null).sort((x, y) => afOf(x.addr) - afOf(y.addr));
  const out: BirdIface[] = [{ index: 1, name: "lo", up: true, link: true, mtu: 65536, loopback: true, addrs: known([{ addr: 0x7f000001, len: 8 }, ...(views.get("lo")?.addrs ?? []), { addr: 1n, len: 128 }]) }];
  ctx.host.ifaces.forEach((name, i) => {
    const v = views.get(name);
    out.push({ index: i + 2, name, up: v?.admin ?? false, link: v?.oper ?? false, mtu: v?.mtu ?? 1500, loopback: false, addrs: known([...(v?.addrs ?? []), ...(v?.oper ? [{ addr: linkLocal(v.mac), len: 64 }] : [])]), ...(v?.master !== undefined && { master: v.master }) });
  });
  for (const v of ctx.net.ifaces()) {
    if (v.kind) out.push({ index: out.length + 1, name: v.name, up: v.admin, link: v.oper, mtu: v.mtu, loopback: false, addrs: known([...v.addrs, ...(v.oper ? [{ addr: linkLocal(v.mac), len: 64 }] : [])]) });
  }
  return out;
}

/** The addresses BIRD marks primary (IA_PRIMARY) on an interface. */
interface Preferred {
  v4?: { addr: IpAddr; len: number };
  v6?: { addr: IpAddr; len: number };
  ll?: { addr: IpAddr; len: number };
}

/** nest/iface.c `if_recalc_preferred`: the first IPv4 address, the first IPv6 one but link-local, the first link-local one. */
function preferred(i: BirdIface): Preferred {
  const out: Preferred = {};
  for (const a of i.addrs) {
    const kind = typeof a.addr === "number" ? "v4" : isLinkLocal(a.addr) ? "ll" : "v6";
    out[kind] ??= a;
  }
  return out;
}

/** The far end of a /31, /30 or /127 (sysdep/linux/netlink.c `nl_parse_addr4`, `nl_parse_addr6`), unless zero. */
function opposite(a: { addr: IpAddr; len: number }): IpAddr | null {
  const far = typeof a.addr === "number" ? (a.len === 31 ? (a.addr ^ 1) >>> 0 : a.len === 30 ? (a.addr ^ 3) >>> 0 : 0) : a.len === 127 ? a.addr ^ 1n : 0n;
  return far ? far : null;
}

/** `show interfaces [summary]` (nest/iface.c `if_show`, `if_show_summary`). */
function showInterfaces(ctx: CommandCtx, summary: boolean): CommandOut {
  const list = birdIfaces(ctx);
  const cidr = (a: { addr: IpAddr; len: number } | undefined): string => (a ? `${formatIp(a.addr)}/${a.len}` : "");
  if (summary) {
    const row = (c: [string, string, string, string]): string => `${c[0].padEnd(10)} ${c[1].padEnd(6)} ${c[2].padEnd(18)} ${c[3]}`.trimEnd();
    return ok([READY, row(["Interface", "State", "IPv4 address", "IPv6 address"]), ...list.map((i) => row([i.name, i.up ? "up" : "down", cidr(preferred(i).v4), cidr(preferred(i).v6)]))]);
  }
  const out = [READY];
  for (const i of list) {
    const p = preferred(i);
    out.push(`${i.name} ${i.up ? "up" : "down"} (index=${i.index}${i.master ? ` master=${i.master}` : ""})`);
    out.push(`\tMultiAccess${i.loopback ? "" : " Broadcast Multicast"} Admin${i.up ? "Up" : "Down"} Link${i.link ? "Up" : "Down"}${i.loopback ? " Loopback Ignored" : ""} MTU=${i.mtu}`);
    for (const a of i.addrs) {
      const far = opposite(a);
      out.push(`\t${cidr(a)} (${a === p.v4 || a === p.v6 || a === p.ll ? "Preferred, " : ""}${far === null ? "" : `opposite ${formatIp(far)}, `}scope ${scopeOf(a.addr)})`);
    }
  }
  return ok(out);
}

/**
 * The protocols a `show ospf` command takes (nest/proto.c `proto_iterate_named`): the named one, else every OSPF
 * protocol that is not down. `single` (`proto_get_named`, for state and topology): exactly one running protocol.
 */
function ospfProtocols(ctx: CommandCtx, name: string | undefined, single = false): ProtocolInfo[] | CommandOut {
  const all = appliedBird(ctx.host)?.protocols ?? [];
  if (name !== undefined) {
    const p = all.find((x) => x.name === name);
    if (!p) return replyError([READY, `${name}: no such OSPF protocol`]);
    return p.proto === "OSPF" ? [p] : replyError([READY, `${name}: Not a OSPF protocol`]);
  }
  const off = new Set(disabledProtocols(ctx.host.fs).map((d) => d.name));
  const running = all.filter((p) => p.proto === "OSPF" && !off.has(p.name));
  if (running.length === 0) return replyError([READY, "There is no OSPF protocol running"]);
  return single && running.length > 1 ? replyError([READY, "There are multiple OSPF protocols running"]) : running;
}

/** `PROTO_WALK_CMD`: `body` per protocol, an empty line between two (nest/cli.h `cli_separator`); a disabled one is not up. */
function walkOspf(ctx: CommandCtx, name: string | undefined, body: (p: ProtocolInfo) => string[]): CommandOut {
  const protos = ospfProtocols(ctx, name);
  if (!Array.isArray(protos)) return protos;
  const off = new Set(disabledProtocols(ctx.host.fs).map((d) => d.name));
  return ok([READY, ...protos.flatMap((p, i) => [...(i > 0 ? [""] : []), ...(off.has(p.name) ? [`${p.name}: is not up`] : body(p))])]);
}

/** OSPF lists interfaces in kernel index order (`ip link`): `lo`, the physical ones, then bonds and VLANs. */
const byIfIndex = <T>(ctx: CommandCtx, list: T[], iface: (x: T) => string): T[] => {
  const indexes = ifIndexes(ctx);
  const index = (name: string): number => indexes.get(name) ?? indexes.size + 1;
  return [...list].sort((x, y) => index(iface(x)) - index(iface(y)));
};

/** `show ospf interface [NAME]` (proto/ospf/iface.c `ospf_iface_info`). */
function showOspfInterfaces(ctx: CommandCtx, name: string | undefined): CommandOut {
  return walkOspf(ctx, name, (p) => {
    const zero = p.version === 2 ? "0.0.0.0" : "::";
    const addr = (r: OspfSegmentRouter | null): string => (r?.addr != null ? formatIp(r.addr) : zero);
    const out = [`${p.name}:`];
    for (const i of byIfIndex(ctx, (ctx.net.ospfIfaces?.() ?? []).filter((x) => x.version === p.version), (x) => x.iface)) {
      if (i.vlink) out.push(`Virtual link ${i.iface} to ${formatIp(i.vlink.peer)}`, `\tPeer IP: ${i.vlink.peerAddr === null ? zero : formatIp(i.vlink.peerAddr)}`, `\tTransit area: ${formatIp(i.vlink.transit)} (${i.vlink.transit})`);
      else out.push(p.version === 3 ? `Interface ${i.iface} (IID 0)` : `Interface ${i.iface} (${formatPrefix(i.prefix!)})`);
      out.push(`\tType: ${i.type === "vlink" ? "virtual link" : i.type}`, `\tArea: ${formatIp(i.area)} (${i.area})`, `\tState: ${i.state}${i.stub ? " (stub)" : ""}`, `\tPriority: ${i.priority}`, `\tCost: ${i.cost}`);
      if (i.ecmp) out.push(`\tECMP weight: ${i.weight}`);
      out.push("\tHello timer: 10");
      if (i.type === "nbma") out.push("\tPoll timer: 20");
      out.push("\tWait timer: 40", "\tDead timer: 40", "\tRetransmit timer: 5");
      if (i.type !== "ptp" && i.type !== "vlink") {
        out.push(`\tDesignated router (ID): ${formatIp(i.dr?.id ?? 0)}`, `\tDesignated router (IP): ${addr(i.dr)}`, `\tBackup designated router (ID): ${formatIp(i.bdr?.id ?? 0)}`, `\tBackup designated router (IP): ${addr(i.bdr)}`);
      }
    }
    return out;
  });
}

/**
 * `show ospf state [all] [NAME]` (`verbose`: with stub networks, summaries and v3 link prefixes) and `show ospf
 * topology [all] [NAME]` (proto/ospf/ospf.c `ospf_sh_state`): no protocol header; per area every router node, then
 * every network node.
 */
function showOspfState(ctx: CommandCtx, name: string | undefined, verbose: boolean): CommandOut {
  const protos = ospfProtocols(ctx, name, true);
  if (!Array.isArray(protos)) return protos;
  const p = protos[0]!;
  if (disabledProtocols(ctx.host.fs).some((d) => d.name === p.name)) return ok([READY, `${p.name}: is not up`]);
  const out = [READY];
  const net = (prefix: Prefix | null, dr: number, drIface: number): string => (p.version === 2 ? formatPrefix(prefix!) : `[${formatIp(dr)}-${drIface}]`);
  for (const db of (ctx.net.ospfLsdb?.() ?? []).filter((x) => x.version === p.version).sort((a, b) => a.area - b.area)) {
    out.push("", `area ${formatIp(db.area)}`);
    for (const r of db.routers) {
      out.push("", `\trouter ${formatIp(r.id)}`, `\t\tdistance ${r.distance}`);
      for (const l of r.links) {
        if (l.kind === "router") out.push(`\t\trouter ${formatIp(l.id)} metric ${l.metric}`);
        else if (l.kind === "vlink") out.push(`\t\tvirtual link ${formatIp(l.id)} metric ${l.metric}`);
        else if (l.kind === "network") out.push(`\t\tnetwork ${net(l.prefix, l.dr, l.drIface)} metric ${l.metric}`);
        // topology.c show_lsa_external: externals show in both forms.
        else if ("metric2" in l) out.push(`\t\t${l.kind} ${formatPrefix(l.prefix)} metric2 ${l.metric2}`);
        else if (verbose) out.push(`\t\t${l.kind} ${formatPrefix(l.prefix)} metric ${l.metric}`);
      }
    }
    for (const n of db.networks) {
      out.push("", `\tnetwork ${net(n.prefix, n.dr, n.drIface)}`);
      if (p.version === 2) out.push(`\t\tdr ${formatIp(n.dr)}`);
      out.push(`\t\tdistance ${n.distance}`, ...n.routers.map((id) => `\t\trouter ${formatIp(id)}`));
      if (verbose) out.push(...n.addresses.map((a) => `\t\taddress ${formatPrefix(a)}`));
    }
  }
  return ok(out);
}

/** `show ospf neighbors [NAME]`: neighbours grouped by OSPF protocol (v2 protocols get IPv4 neighbours, v3 IPv6). */
function showOspfNeighbors(ctx: CommandCtx, name: string | undefined): CommandOut {
  return walkOspf(ctx, name, (p) => [
    `${p.name}:`,
    "Router ID   \tPri\t     State     \tDTime\tInterface  Router IP",
    ...byIfIndex(
      ctx,
      ctx.net.ospfNeighbors().filter((x) => x.version === p.version),
      (n) => n.iface,
    ).map((n) => `${formatIp(n.routerId).padEnd(12)}\t${String(n.priority).padStart(3)}\t${`${n.state}/${n.role}`.padEnd(14)}\t30.000\t${n.iface.padEnd(10)} ${formatIp(n.addr)}`),
  ]);
}

/** Whether a protocol is up (BIRD's PS_UP): a BGP session Established, an RPKI cache connected; the others always. */
function protoUp(ctx: CommandCtx, p: ProtocolInfo): boolean {
  if (p.proto === "BGP") return ctx.net.sessions().find((s) => s.name === p.name)?.state === "Established";
  if (p.proto === "RPKI") return ctx.net.rpki?.().find((s) => s.name === p.name)?.info === "established";
  return true;
}

/**
 * `enable|disable|restart NAME|all`, `reload [in|out] NAME|all` (nest/proto.c `proto_cmd_*`). A protocol is down when
 * `birdc disable` or `disable after error` listed it in `/run/bird/disabled`, or a route limit disabled it.
 */
function protoCommand(ctx: CommandCtx, verb: "enable" | "disable" | "restart" | "reload", words: string[]): CommandOut {
  const rest = verb === "reload" && keyword(words[0], ["in", "out"]) !== null ? words.slice(1) : words;
  const target = rest[0];
  if (target === undefined) return syntaxError(undefined);
  if (rest.length > 1) return syntaxError(rest[1]);
  const bird = appliedBird(ctx.host);
  const protos = bird?.protocols ?? [];
  const all = target === "all";
  const chosen = protos.filter((p) => all || p.name === target);
  if (chosen.length === 0 && !all) {
    if (target === "master4" || target === "master6" || bird?.roaTables.some((t) => t.name === target)) return replyError([READY, `${target} is not a protocol`]);
    return replyError([READY, "syntax error, unexpected CF_SYM_UNDEFINED, expecting CF_SYM_KNOWN or TEXT or ALL"]);
  }
  const off = new Map<string, Disabled>(disabledProtocols(ctx.host.fs).map((d) => [d.name, d]));
  const limitOff = new Set(limitDisabled(ctx.net));
  const out = [READY];
  const log: string[] = [];
  let changed = false;
  let applied = false;
  for (const p of chosen) {
    const down = off.has(p.name) || limitOff.has(p.name);
    if (verb === "enable") {
      if (!down) {
        out.push(`${p.name}: already enabled`);
        continue;
      }
      log.push(`<INFO> Enabling protocol ${p.name}`);
      markSince(ctx.host.fs, p.name, ctx.clock.day);
      if (off.delete(p.name)) changed = true;
      if (limitOff.has(p.name)) ctx.effects.push({ kind: "enable", proto: p.name });
      out.push(`${p.name}: enabled`);
      continue;
    }
    if (down) {
      out.push(`${p.name}: already disabled`);
      continue;
    }
    if (verb === "disable") {
      log.push(`<INFO> Disabling protocol ${p.name}`);
      markSince(ctx.host.fs, p.name, ctx.clock.day);
      off.set(p.name, { name: p.name, message: "" });
      changed = true;
      out.push(`${p.name}: disabled`);
    } else if (verb === "restart") {
      log.push(`<INFO> Restarting protocol ${p.name}`);
      markSince(ctx.host.fs, p.name, ctx.clock.day);
      if (p.proto === "BGP") ctx.effects.push({ kind: "clearBgp", proto: p.name });
      applied = true;
      out.push(`${p.name}: restarted`);
    } else if (protoUp(ctx, p)) {
      // The game runs every filter again on each computation: a reload changes nothing.
      log.push(`<INFO> Reloading protocol ${p.name}`);
      out.push(`${p.name}: reloading`);
    }
  }
  if (log.length > 0) appendLog(ctx.host.fs, BIRD_LOG, log);
  if (changed) {
    setDisabled(ctx.host.fs, [...off.values()]);
    ctx.host.applied = rebuildBird(ctx.host);
  }
  if (changed || applied) ctx.effects.push({ kind: "applied", what: "bird" });
  return ok(out);
}

/**
 * `birdc <command>`: BIRD control, non-interactive. Commands and keywords accept unambiguous prefixes.
 * Like real birdc, the arguments are joined into one command line and split again, so `birdc 'show route where …'` works.
 */
export function birdc(argv: string[], ctx: CommandCtx): CommandOut {
  const args = argv.join(" ").split(/\s+/).filter((a) => a !== "");
  if (args.length === 0) return fail(["birdc: interactive mode is not supported by the game; run birdc <command>, e.g. birdc show protocols"]);
  const top = keyword(args[0], ["show", "configure", "enable", "disable", "restart", "reload", "help"]);
  if (top === "help") return ok([READY, ...(shortHelp("birdc", ctx.session.locale) ?? "").split("\n")]);
  if (top === "configure") {
    const opt = args[1] === undefined ? null : keyword(args[1], ["check", "soft"]);
    if (args[1] !== undefined && opt === null) {
      return args[1].startsWith('"') || args[1].includes("/") ? replyError([READY, "configure <file>: not supported by the game"]) : syntaxError(args[1]);
    }
    const res = birdConfigure(ctx.host, ctx.effects, opt === "check", limitDisabled(ctx.net));
    return { out: res.out, err: [], code: res.ok ? 0 : 1 };
  }
  if (top === "enable" || top === "disable" || top === "restart" || top === "reload") return protoCommand(ctx, top, args.slice(1));
  if (top !== "show") return syntaxError(args[0]);
  const what = keyword(args[1], ["protocols", "route", "ospf", "status", "interfaces"]);
  if (what === "status") {
    const id = ctx.host.applied?.routerId;
    return ok([READY, `BIRD ${BIRD_VERSION}`, ...(id === undefined ? [] : [`Router ID is ${formatIp(id)}`]), `Hostname is ${hostnameOf(ctx.host.fs)}`, "Daemon is up and running"]);
  }
  if (what === "protocols") {
    const rest = args.slice(2);
    const all = keyword(rest[0], ["all"]) === "all";
    return showProtocols(ctx, all, all ? rest[1] : rest[0]);
  }
  if (what === "interfaces") {
    if (args[2] !== undefined && keyword(args[2], ["summary"]) === null) return syntaxError(args[2]);
    return showInterfaces(ctx, args[2] !== undefined);
  }
  if (what === "route") return showRoute(ctx, args.slice(2));
  if (what === "ospf") {
    const sub = keyword(args[2], ["neighbors", "interface", "state", "topology"]);
    const rest = args.slice(3).filter((w) => w !== "all");
    if (sub === "neighbors") return showOspfNeighbors(ctx, rest[0]);
    if (sub === "interface") return showOspfInterfaces(ctx, rest[0]);
    if (sub === "state" || sub === "topology") return showOspfState(ctx, rest[0], sub === "state");
    return syntaxError(args[2]);
  }
  return syntaxError(args[1]);
}
