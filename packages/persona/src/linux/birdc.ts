import { shortHelp } from "@bgp-tycoon/manual";
import { afOf, comparePrefix, formatIp, formatPrefix, parseIp, parsePrefix, prefixCovers, prefixEq, prefixOf, prefixKey, runPolicy, type BgpAttrs, type Policy, type Prefix, type Roa, type Route, type RpkiSessionState } from "@bgp-tycoon/net";
import { appliedBird, appliedBirdWhere, BIRD_READY as READY, BIRD_VERSION, birdConfigure, limitDisabled } from "./apply.ts";
import type { BirdConfig, ProtocolInfo } from "./bird/compile.ts";
import { appendLog, BIRD_LOG } from "./fs.ts";
import { fail, hostnameOf, ok, type CommandCtx, type CommandOut } from "./host.ts";

const SINCE = "00:00:00";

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
  return (bird?.protocols ?? []).map((p) => {
    if (p.proto === "RPKI") {
      const c = caches.get(p.name);
      return { name: p.name, proto: p.proto, state: c?.info === "established" ? "up" : "start", info: rpkiStatus(c) };
    }
    if (p.proto !== "BGP") return { name: p.name, proto: p.proto, state: "up", info: p.proto === "OSPF" ? "Running" : "" };
    const s = sessions.get(p.name) ?? { state: "Idle", info: "" };
    // A limit with action disable shuts the protocol down; BIRD then shows only the error.
    if ("limit" in s && s.limit?.action === "disable") return { name: p.name, proto: p.proto, state: "down", info: s.info };
    return { name: p.name, proto: p.proto, state: s.state === "Established" ? "up" : "start", info: s.info === "" ? s.state : `${s.state.padEnd(14)}${s.info}` };
  });
}

function showProtocols(ctx: CommandCtx, all: boolean, name: string | undefined): CommandOut {
  const bird = appliedBird(ctx.host);
  const rows = protocolRows(ctx, bird).filter((r) => name === undefined || r.name === name);
  // The name column widens to the longest name, as in BIRD 2.
  const w = Math.max(10, ...rows.map((r) => r.name.length));
  const line = (r: ProtoRow): string => `${r.name.padEnd(w)} ${r.proto.padEnd(10)} ${"---".padEnd(10)} ${r.state.padEnd(6)} ${SINCE.padEnd(12)}  ${r.info}`.trimEnd();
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
  const s = bgp?.sessions.find((x) => x.name === name);
  if (!bgp || !s) return [];
  const keep = bird.protocols.find((p) => p.name === name)?.keepFiltered ?? [];
  const v = ctx.net.sessions().find((x) => x.name === name) ?? { state: "Idle", info: "", neighborId: null, routes: [] };
  const limit = "limit" in v ? v.limit : undefined;
  const disabled = limit?.action === "disable";
  const out = [`  BGP state:          ${disabled ? "Down" : v.state}`, `    Neighbor address: ${formatIp(s.peer)}`, `    Neighbor AS:      ${s.peerAs}`, `    Local AS:         ${s.localAs?.asn ?? bgp.localAs}`];
  if (v.neighborId !== null) out.push(`    Neighbor ID:      ${formatIp(v.neighborId)}`);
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
  const path = r.bgp ? ` [AS${r.bgp.asPath.length > 0 ? r.bgp.asPath[r.bgp.asPath.length - 1] : ""}${r.bgp.origin === "igp" ? "i" : r.bgp.origin === "egp" ? "e" : "?"}]` : "";
  const head = `${(first ? formatPrefix(r.prefix) : "").padEnd(20)} ${type} [${proto} ${SINCE}]${r.best ? " *" : ""} (${r.pref}${r.ospf ? `/${r.metric}` : ""})${path}`;
  const out = [head];
  if (nh.kind === "iface") out.push(nh.via === null ? `\tdev ${nh.iface}` : `\tvia ${formatIp(nh.via)} on ${nh.iface}`);
  if (all) {
    const kind = r.source === "bgp" ? "BGP" : r.source === "ospf" ? "OSPF" : r.source === "direct" ? "device" : "static";
    out.push(`\tType: ${kind} univ`);
    if (r.ospf) out.push(`\tOSPF.metric1: ${r.metric}`, `\tOSPF.router_id: ${formatIp(r.ospf.router)}`);
    if (r.bgp) {
      out.push(`\tBGP.origin: ${r.bgp.origin === "igp" ? "IGP" : r.bgp.origin === "egp" ? "EGP" : "Incomplete"}`, `\tBGP.as_path: ${r.bgp.asPath.join(" ")}`.trimEnd());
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
  const attrs = r.bgp ? structuredClone({ ...r.bgp }) : freshAttrs();
  runPolicy(policy, { prefix: r.prefix, source: r.source, attrs });
  if (r.bgp) return { ...r, bgp: { ...r.bgp, ...attrs } };
  const changed = attrs.communities.length > 0 || attrs.largeCommunities.length > 0 || attrs.asPath.length > 0 || attrs.med !== null || attrs.localPref !== 100;
  return changed ? { ...r, set: attrs } : r;
}

/** BGP attributes of a route without them, as `bgp_path` and friends read in a filter: empty. */
const NO_ATTRS: BgpAttrs = { asPath: [], origin: "incomplete", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [] };

/** A ROA table entry: `45.140.0.0/22-24 AS64512  [rpki1 00:00:00] * (100)` (no destination, so two spaces). */
function roaLines(roa: Roa, proto: string, primary: boolean, first: boolean, all: boolean): string[] {
  const head = `${(first ? `${formatPrefix(roa.prefix)}-${roa.maxLen} AS${roa.asn}` : "").padEnd(20)}  [${proto} ${SINCE}]${primary ? " *" : ""} (100)`;
  return all ? [head, "\tType: RPKI univ"] : [head];
}

function showRoute(ctx: CommandCtx, words: string[]): CommandOut {
  let all = false;
  let forWhat: Prefix | null = null;
  let proto: string | null = null;
  let exportTo: string | null = null;
  let table: string | null = null;
  let filtered = false;
  let where: string | null = null;
  for (let i = 0; i < words.length && where === null; i++) {
    const k = keyword(words[i], ["all", "for", "protocol", "export", "table", "filtered", "where"]);
    if (k === "all") all = true;
    else if (k === "filtered") filtered = true;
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
        if (policy && !runPolicy(policy, { prefix: r.prefix, source: r.source, attrs: { ...(r.bgp ?? NO_ATTRS) } }, roaDb)) return [];
        if (name === null || (proto !== null && name !== proto)) return [];
        const exportPolicy = exportSession?.families.find((f) => f.af === afOf(r.prefix.addr))?.export;
        return [{ r: exportPolicy ? afterExport(r, exportPolicy) : r, name }];
      });
  if (forWhat !== null) {
    const q = forWhat;
    // Longest route prefix covering the queried address or prefix.
    const target = routes.filter(({ r }) => prefixCovers(r.prefix, q)).sort((a, b) => b.r.prefix.len - a.r.prefix.len)[0]?.r.prefix ?? null;
    routes = target ? routes.filter(({ r }) => prefixEq(r.prefix, target)) : [];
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
  // ROA tables: the first of each type unless a table or an RPKI protocol is named; never for IP queries or filters.
  if (forWhat === null && exportTo === null && !filtered && policy === null && (proto === null || rpkiProto)) {
    const shown = roaTables.filter((t) => (table !== null ? t.name === table : rpkiProto ? rpkiProto.tables.some((x) => x.table === t.name) : roaTables.find((x) => x.af === t.af) === t));
    for (const t of shown.sort((a, b) => a.af - b.af)) {
      // Each cache that supplied a ROA has its own route for it; the first cache's is the primary one.
      const lines = (roaDb?.get(t.name)?.roas ?? []).flatMap((roa) =>
        roa.caches.flatMap((by, i) => (proto === null || by === proto ? [{ by, primary: i === 0 }] : [])).flatMap((x, j) => roaLines(roa, x.by, x.primary, j === 0, all)),
      );
      if (lines.length === 0) continue;
      out.push(`Table ${t.name}:`, ...lines, "");
    }
  }
  if (out[out.length - 1] === "") out.pop();
  if (forWhat !== null && out.length === 1) out.push("Network not found");
  return ok(out);
}

/** `show ospf neighbors [NAME]`: neighbours grouped by OSPF protocol (v2 protocols get IPv4 neighbours, v3 IPv6). */
function showOspfNeighbors(ctx: CommandCtx, name: string | undefined): CommandOut {
  const protos = (appliedBird(ctx.host)?.protocols ?? []).filter((p) => p.proto === "OSPF" && (name === undefined || p.name === name));
  if (name !== undefined && protos.length === 0) return replyError([READY, `${name}: no such OSPF protocol`]);
  const out = [READY];
  for (const p of protos) {
    out.push(`${p.name}:`, "Router ID   \tPri\t     State     \tDTime\tInterface  Router IP");
    for (const n of ctx.net.ospfNeighbors().filter((x) => x.version === p.version)) {
      out.push(`${formatIp(n.routerId).padEnd(12)}\t  1\t${`${n.state}/PtP`.padEnd(14)}\t30.000\t${n.iface.padEnd(10)} ${formatIp(n.addr)}`);
    }
  }
  return ok(out);
}

/**
 * `enable NAME|all` (nest/proto.c `proto_cmd_enable`): a protocol a route limit disabled runs again. Any other is
 * already enabled: the game has no `disable`.
 */
function enable(ctx: CommandCtx, target: string | undefined): CommandOut {
  if (target === undefined) return syntaxError(undefined);
  const bird = appliedBird(ctx.host);
  const protos = bird?.protocols ?? [];
  const all = target === "all";
  const chosen = protos.filter((p) => all || p.name === target);
  if (chosen.length === 0 && !all) {
    if (target === "master4" || target === "master6" || bird?.roaTables.some((t) => t.name === target)) return replyError([READY, `${target} is not a protocol`]);
    return replyError([READY, "syntax error, unexpected CF_SYM_UNDEFINED, expecting CF_SYM_KNOWN or TEXT or ALL"]);
  }
  const sessions = new Map(ctx.net.sessions().map((s) => [s.name, s]));
  const out = [READY];
  for (const p of chosen) {
    if (sessions.get(p.name)?.limit?.action !== "disable") {
      out.push(`${p.name}: already enabled`);
      continue;
    }
    appendLog(ctx.host.fs, BIRD_LOG, [`<INFO> Enabling protocol ${p.name}`]);
    ctx.effects.push({ kind: "enable", proto: p.name });
    out.push(`${p.name}: enabled`);
  }
  return ok(out);
}

/**
 * `birdc <command>`: BIRD control, non-interactive. Commands and keywords accept unambiguous prefixes.
 * Like real birdc, the arguments are joined into one command line and split again, so `birdc 'show route where …'` works.
 */
export function birdc(argv: string[], ctx: CommandCtx): CommandOut {
  const args = argv.join(" ").split(/\s+/).filter((a) => a !== "");
  if (args.length === 0) return fail(["birdc: interactive mode is not supported by the game; run birdc <command>, e.g. birdc show protocols"]);
  const top = keyword(args[0], ["show", "configure", "enable", "help"]);
  if (top === "help") return ok([READY, ...(shortHelp("birdc", ctx.session.locale) ?? "").split("\n")]);
  if (top === "configure") {
    const opt = args[1] === undefined ? null : keyword(args[1], ["check", "soft"]);
    if (args[1] !== undefined && opt === null) {
      return args[1].startsWith('"') || args[1].includes("/") ? replyError([READY, "configure <file>: not supported by the game"]) : syntaxError(args[1]);
    }
    const res = birdConfigure(ctx.host, ctx.effects, opt === "check", limitDisabled(ctx.net));
    return { out: res.out, err: [], code: res.ok ? 0 : 1 };
  }
  if (top === "enable") return enable(ctx, args[1]);
  if (top !== "show") return syntaxError(args[0]);
  const what = keyword(args[1], ["protocols", "route", "ospf", "status"]);
  if (what === "status") {
    const id = ctx.host.applied?.routerId;
    return ok([READY, `BIRD ${BIRD_VERSION}`, ...(id === undefined ? [] : [`Router ID is ${formatIp(id)}`]), `Hostname is ${hostnameOf(ctx.host.fs)}`, "Daemon is up and running"]);
  }
  if (what === "protocols") {
    const rest = args.slice(2);
    const all = keyword(rest[0], ["all"]) === "all";
    return showProtocols(ctx, all, all ? rest[1] : rest[0]);
  }
  if (what === "route") return showRoute(ctx, args.slice(2));
  if (what === "ospf") {
    if (keyword(args[2], ["neighbors"]) !== "neighbors") return syntaxError(args[2]);
    return showOspfNeighbors(ctx, args[3]);
  }
  return syntaxError(args[1]);
}
