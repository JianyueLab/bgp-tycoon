import { afOf, comparePrefix, formatIp, formatPrefix, parseIp, parsePrefix, prefixCovers, prefixEq, prefixOf, prefixKey, type Prefix, type Route } from "@bgp-tycoon/net";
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

const syntaxError = (word: string | undefined): CommandOut =>
  fail([READY, word === undefined ? "syntax error, unexpected END" : `syntax error, unexpected '${word}'`]);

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
  const line = (r: ProtoRow): string => `${r.name.padEnd(10)} ${r.proto.padEnd(10)} ${"---".padEnd(10)} ${r.state.padEnd(6)} ${SINCE.padEnd(12)}  ${r.info}`.trimEnd();
  const out = [READY, "Name       Proto      Table      State  Since         Info"];
  for (const r of rows) {
    out.push(line(r));
    if (all && r.proto === "BGP") {
      const s = ctx.net.sessions().find((x) => x.name === r.name) ?? { state: "Idle", info: "" };
      out.push(`  BGP state:          ${s.state}`);
      if (s.info !== "") out.push(`    Last error:       ${s.info}`);
      out.push("");
    }
  }
  return ok(out);
}

function routeLines(r: Route, proto: string, first: boolean, all: boolean): string[] {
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
    }
  }
  return out;
}

function showRoute(ctx: CommandCtx, words: string[]): CommandOut {
  let all = false;
  let forWhat: Prefix | null = null;
  let proto: string | null = null;
  for (let i = 0; i < words.length; i++) {
    const k = keyword(words[i], ["all", "for", "protocol"]);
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
    } else return syntaxError(words[i]);
  }
  // BIRD's table holds only routes of configured protocols, named after them.
  const protos: ProtocolInfo[] = appliedBird(ctx.host)?.protocols ?? [];
  const nameOf = (r: Route): string | null => {
    if (r.source === "bgp") return r.proto;
    const want = r.source === "direct" ? "Direct" : r.source === "static" ? "Static" : "OSPF";
    return protos.find((p) => p.proto === want && (want !== "OSPF" || r.ospf?.version === p.version))?.name ?? null;
  };
  let routes = ctx.net.routes().flatMap((r) => {
    const name = nameOf(r);
    return name !== null && (proto === null || name === proto) ? [{ r, name }] : [];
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

function showOspfNeighbors(ctx: CommandCtx): CommandOut {
  const out = [READY];
  for (const version of [2, 3] as const) {
    const list = ctx.net.ospfNeighbors().filter((n) => n.version === version);
    if (list.length === 0) continue;
    out.push(`ospf${version}:`, "Router ID   \tPri\t     State     \tDTime\tInterface  Router IP");
    for (const n of list) out.push(`${formatIp(n.routerId).padEnd(12)}\t  1\t${`${n.state}/PtP`.padEnd(14)}\t30.000\t${n.iface.padEnd(10)} ${formatIp(n.addr)}`);
  }
  return ok(out);
}

/** `birdc <command>`: BIRD control, non-interactive. Commands and keywords accept unambiguous prefixes. */
export function birdc(args: string[], ctx: CommandCtx): CommandOut {
  if (args.length === 0) return fail(["birdc: interactive mode is not supported by the game; run birdc <command>, e.g. birdc show protocols"]);
  const top = keyword(args[0], ["show", "configure"]);
  if (top === "configure") {
    const opt = args[1] === undefined ? null : keyword(args[1], ["check", "soft"]);
    if (args[1] !== undefined && opt === null) {
      return args[1].startsWith('"') || args[1].includes("/") ? fail([READY, "configure <file>: not supported by the game"]) : syntaxError(args[1]);
    }
    const res = birdConfigure(ctx.host, ctx.effects, opt === "check");
    return { out: res.out, code: res.ok ? 0 : 1 };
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
    return showOspfNeighbors(ctx);
  }
  return syntaxError(args[1]);
}
