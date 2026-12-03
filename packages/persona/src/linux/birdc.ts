import { shortHelp } from "@bgp-tycoon/manual";
import { afOf, comparePrefix, formatIp, formatPrefix, parseIp, parsePrefix, prefixCovers, prefixEq, prefixOf, prefixKey, runPolicy, type BgpAttrs, type Policy, type Prefix, type Route } from "@bgp-tycoon/net";
import { appliedBird, BIRD_READY as READY, BIRD_VERSION, birdConfigure } from "./apply.ts";
import type { ProtocolInfo } from "./bird/compile.ts";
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

/** Protocols of the applied configuration; BGP state comes from the network. */
function protocolRows(ctx: CommandCtx): ProtoRow[] {
  const sessions = new Map(ctx.net.sessions().map((s) => [s.name, s]));
  return (appliedBird(ctx.host)?.protocols ?? []).map((p) => {
    if (p.proto !== "BGP") return { name: p.name, proto: p.proto, state: "up", info: p.proto === "OSPF" ? "Running" : "" };
    const s = sessions.get(p.name) ?? { state: "Idle", info: "" };
    return { name: p.name, proto: p.proto, state: s.state === "Established" ? "up" : "start", info: s.info === "" ? s.state : `${s.state.padEnd(14)}${s.info}` };
  });
}

function showProtocols(ctx: CommandCtx, all: boolean, name: string | undefined): CommandOut {
  const rows = protocolRows(ctx).filter((r) => name === undefined || r.name === name);
  // The name column widens to the longest name, as in BIRD 2.
  const w = Math.max(10, ...rows.map((r) => r.name.length));
  const line = (r: ProtoRow): string => `${r.name.padEnd(w)} ${r.proto.padEnd(10)} ${"---".padEnd(10)} ${r.state.padEnd(6)} ${SINCE.padEnd(12)}  ${r.info}`.trimEnd();
  const out = [READY, `${"Name".padEnd(w)} Proto      Table      State  Since         Info`];
  for (const r of rows) {
    out.push(line(r));
    if (all && r.proto === "BGP") out.push(...bgpDetails(ctx, r.name));
  }
  return ok(out);
}

const filterName = (p: Policy): string => (p.kind === "all" ? "ACCEPT" : p.kind === "none" ? "REJECT" : "(unnamed)");

/** `show protocols all` block of a BGP protocol: neighbour, then one block per channel. */
function bgpDetails(ctx: CommandCtx, name: string): string[] {
  const bgp = appliedBird(ctx.host)?.bgp;
  const s = bgp?.sessions.find((x) => x.name === name);
  if (!bgp || !s) return [];
  const v = ctx.net.sessions().find((x) => x.name === name) ?? { state: "Idle", info: "", neighborId: null, routes: [] };
  const out = [`  BGP state:          ${v.state}`, `    Neighbor address: ${formatIp(s.peer)}`, `    Neighbor AS:      ${s.peerAs}`, `    Local AS:         ${bgp.localAs}`];
  if (v.neighborId !== null) out.push(`    Neighbor ID:      ${formatIp(v.neighborId)}`);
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
    if (r) out.push(`    Routes:         ${r.imported} imported, ${r.exported.length} exported, ${r.preferred} preferred`);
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

function showRoute(ctx: CommandCtx, words: string[]): CommandOut {
  let all = false;
  let forWhat: Prefix | null = null;
  let proto: string | null = null;
  let exportTo: string | null = null;
  for (let i = 0; i < words.length; i++) {
    const k = keyword(words[i], ["all", "for", "protocol", "export"]);
    if (k === "all") all = true;
    else if (k === "for") {
      const arg = words[++i];
      const a = arg === undefined ? null : parseIp(arg);
      const p = arg === undefined ? null : parsePrefix(arg);
      if (a !== null) forWhat = prefixOf(a, afOf(a) === 4 ? 32 : 128);
      else if (p !== null) forWhat = p;
      else return syntaxError(arg);
    } else if (k === "protocol") {
      proto = words[++i] ?? null;
      if (proto === null) return syntaxError(undefined);
    } else if (k === "export") {
      exportTo = words[++i] ?? null;
      if (exportTo === null) return syntaxError(undefined);
    } else return syntaxError(words[i]);
  }
  // BIRD's table holds only routes of configured protocols, named after them.
  const protos: ProtocolInfo[] = appliedBird(ctx.host)?.protocols ?? [];
  const nameOf = (r: Route): string | null => {
    if (r.source === "bgp") return r.proto;
    const want = r.source === "direct" ? "Direct" : r.source === "static" ? "Static" : "OSPF";
    const candidates = protos.filter((p) => p.proto === want && (want !== "OSPF" || r.ospf?.version === p.version));
    // A static route belongs to the protocol that declares it.
    return (candidates.find((p) => p.nets?.some((n) => prefixEq(n, r.prefix))) ?? candidates[0])?.name ?? null;
  };
  // `export P`: the best routes that P's export filter sends to the neighbour, as the filter leaves them: like BIRD,
  // the attributes it sets (communities, local-pref, MED, prepends) show with `all`.
  const exported = exportTo === null ? null : new Set((ctx.net.sessions().find((s) => s.name === exportTo)?.routes ?? []).flatMap((f) => f.exported.map(prefixKey)));
  const exportSession = exportTo === null ? undefined : appliedBird(ctx.host)?.bgp?.sessions.find((s) => s.name === exportTo);
  let routes = ctx.net.routes().flatMap((r) => {
    const name = nameOf(r);
    if (exported && !(r.best && exported.has(prefixKey(r.prefix)))) return [];
    if (name === null || (proto !== null && name !== proto)) return [];
    const policy = exportSession?.families.find((f) => f.af === afOf(r.prefix.addr))?.export;
    return [{ r: policy ? afterExport(r, policy) : r, name }];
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

/** `birdc <command>`: BIRD control, non-interactive. Commands and keywords accept unambiguous prefixes. */
export function birdc(args: string[], ctx: CommandCtx): CommandOut {
  if (args.length === 0) return fail(["birdc: interactive mode is not supported by the game; run birdc <command>, e.g. birdc show protocols"]);
  const top = keyword(args[0], ["show", "configure", "help"]);
  if (top === "help") return ok([READY, ...(shortHelp("birdc", ctx.session.locale) ?? "").split("\n")]);
  if (top === "configure") {
    const opt = args[1] === undefined ? null : keyword(args[1], ["check", "soft"]);
    if (args[1] !== undefined && opt === null) {
      return args[1].startsWith('"') || args[1].includes("/") ? replyError([READY, "configure <file>: not supported by the game"]) : syntaxError(args[1]);
    }
    const res = birdConfigure(ctx.host, ctx.effects, opt === "check");
    return { out: res.out, err: [], code: res.ok ? 0 : 1 };
  }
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
