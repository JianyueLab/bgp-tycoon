import { afOf, comparePrefix, formatIp, formatPrefix, hasHostBits, hopsOf, linkLocal, macOf, parseCidr, parseIp, prefixContains, prefixCovers, prefixOf, BIRD_KERNEL_METRIC, PREFERENCE, type Af, type IpAddr, type KernelRoute, type KernelStatic, type Prefix, type Route } from "@bgp-tycoon/net";
import { fail, ok, type CommandCtx, type CommandOut } from "./host.ts";
import { DEFAULT_METRIC } from "./networkd.ts";
import type { IfaceView } from "./netview.ts";

/** `ip` object names accept any prefix (`a`, `addr`, `r`, `ro`, …). */
const OBJECTS = ["address", "link", "route"] as const;

interface Link {
  index: number;
  name: string;
  view: IfaceView;
  loopback: boolean;
}

/** `lo` first, then the physical interfaces in topology order, then bonds and VLANs; unconfigured interfaces are down with no addresses. */
function links(ctx: CommandCtx): Link[] {
  const views = new Map(ctx.net.ifaces().map((v) => [v.name, v]));
  const lo = views.get("lo");
  const out: Link[] = [{ index: 1, name: "lo", loopback: true, view: { name: "lo", admin: true, oper: true, mtu: 65536, addrs: lo?.addrs ?? [], mac: "00:00:00:00:00:00" } }];
  ctx.host.ifaces.forEach((name, i) => {
    out.push({ index: i + 2, name, loopback: false, view: views.get(name) ?? { name, admin: false, oper: false, mtu: 1500, addrs: [], mac: macOf(0, i + 1) } });
  });
  for (const v of ctx.net.ifaces()) if (v.kind) out.push({ index: out.length + 1, name: v.name, loopback: false, view: v });
  return out;
}

/** The name `ip` shows: a VLAN as `name@parent`. */
const shownName = (l: Link): string => (l.view.kind === "vlan" ? `${l.name}@${l.view.parent}` : l.name);

function linkFlags(l: Link): string {
  const v = l.view;
  if (l.loopback) return "LOOPBACK,UP,LOWER_UP";
  const role = v.kind === "bond" ? ",MASTER" : v.master !== undefined ? ",SLAVE" : "";
  if (!v.admin) return `BROADCAST,MULTICAST${role}`;
  if (v.oper) return `BROADCAST,MULTICAST${role},UP,LOWER_UP`;
  return v.kind === "vlan" ? "NO-CARRIER,BROADCAST,MULTICAST,UP,M-DOWN" : `NO-CARRIER,BROADCAST,MULTICAST${role},UP`;
}

const linkState = (l: Link): string => (l.loopback ? "UNKNOWN" : l.view.oper ? "UP" : l.view.kind === "vlan" && l.view.admin ? "LOWERLAYERDOWN" : "DOWN");

function linkLines(l: Link): string[] {
  const v = l.view;
  if (l.loopback) {
    return [`${l.index}: lo: <${linkFlags(l)}> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000`, "    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00"];
  }
  return [
    `${l.index}: ${shownName(l)}: <${linkFlags(l)}> mtu ${v.mtu} qdisc ${v.kind ? "noqueue" : "fq_codel"}${v.master !== undefined ? ` master ${v.master}` : ""} state ${linkState(l)} group default qlen 1000`,
    `    link/ether ${v.mac} brd ff:ff:ff:ff:ff:ff`,
  ];
}

/** Addresses as `ip addr` lists them: IPv4 first, the link-local address on interfaces with carrier. */
function addrsOf(l: Link, af: Af | null): { addr: IpAddr; len: number; scope: "host" | "link" | "global" }[] {
  const ll = !l.loopback && l.view.oper ? [{ addr: linkLocal(l.view.mac), len: 64 }] : [];
  const addrs = [...(l.loopback ? [{ addr: 0x7f000001, len: 8 }] : []), ...l.view.addrs, ...(l.loopback ? [{ addr: 1n, len: 128 }] : []), ...ll];
  return addrs
    .filter((a) => af === null || afOf(a.addr) === af)
    .sort((x, y) => afOf(x.addr) - afOf(y.addr))
    .map((a) => ({ ...a, scope: (a.addr === 0x7f000001 || a.addr === 1n) && l.loopback ? "host" : ll.some((x) => x.addr === a.addr) ? "link" : "global" }));
}

function addrLines(l: Link, af: Af | null): string[] {
  return addrsOf(l, af).flatMap((a) => {
    const family = afOf(a.addr) === 4 ? "inet" : "inet6";
    return [`    ${family} ${formatIp(a.addr)}/${a.len} scope ${a.scope}${family === "inet" ? ` ${l.name}` : ""}`, "       valid_lft forever preferred_lft forever"];
  });
}

/** `ip -brief`: one line per interface, columns as iproute2 pads them. */
function briefLine(l: Link, obj: "address" | "link", af: Af | null): string {
  const rest = obj === "address" ? addrsOf(l, af).map((a) => `${formatIp(a.addr)}/${a.len}`) : [l.view.mac, `<${linkFlags(l)}>`];
  return `${shownName(l).padEnd(16)} ${linkState(l).padEnd(14)} ${rest.join(" ")}`.trimEnd();
}

/** The kernel table: from the network, or on stub views the RIB's best routes as a kernel `export all` installs them. */
export function kernelTable(ctx: CommandCtx): KernelRoute[] {
  return (
    ctx.net.kernel?.() ??
    ctx.net
      .routes()
      .filter((r) => r.best)
      .map((r): KernelRoute => (r.source === "direct" ? { route: r, proto: "kernel", metric: afOf(r.prefix.addr) === 4 ? 0 : 256 } : { route: r, proto: "bird", metric: BIRD_KERNEL_METRIC }))
  );
}

/** Fields a selector fixes, which iproute2 leaves out of each line (`print_route`'s `filter.*mask`). */
interface Hide {
  dev: boolean;
  proto: boolean;
  scope: boolean;
  via: boolean;
}
const SHOW_ALL: Hide = { dev: false, proto: false, scope: false, via: false };

/** The route's scope: `link` for connected and gatewayless static IPv4 routes, otherwise `global` (IPv6 routes always). */
function routeScope(k: KernelRoute): "link" | "global" {
  const nh = k.route.nexthop;
  return afOf(k.route.prefix.addr) === 4 && nh.kind === "iface" && nh.via === null && k.proto !== "bird" ? "link" : "global";
}

/** A route's lines: one, or (multipath) the route without a gateway, then one `nexthop` line per next hop (iproute2 `print_rta_multipath`). */
function routeLines(k: KernelRoute, ctx: CommandCtx, hide: Hide = SHOW_ALL): string[] {
  const r = k.route;
  if (!r.multipath) return [routeLine(k, ctx, hide)];
  const v6 = afOf(r.prefix.addr) === 6;
  const dst = r.prefix.len === 0 ? "default" : formatPrefix(r.prefix);
  const proto = hide.proto ? "" : ` proto ${k.proto}`;
  const metric = k.proto === "static" && !v6 && k.metric === 0 ? "" : ` metric ${k.metric}`;
  return [`${dst}${proto}${metric}${v6 && k.proto === "static" ? " pref medium" : ""}`, ...r.multipath.map((h) => `\tnexthop${h.via === null ? "" : ` via ${formatIp(h.via)}`} dev ${h.iface} weight ${h.weight}`)];
}

function routeLine(k: KernelRoute, ctx: CommandCtx, hide: Hide = SHOW_ALL): string {
  const r = k.route;
  const v6 = afOf(r.prefix.addr) === 6;
  const dst = r.prefix.len === 0 ? "default" : formatPrefix(r.prefix);
  const nh = r.nexthop;
  const proto = hide.proto ? "" : ` proto ${k.proto}`;
  if (nh.kind !== "iface") return `${nh.kind} ${dst}${proto} metric ${k.metric}`;
  const via = nh.via === null || hide.via ? "" : ` via ${formatIp(nh.via)}`;
  const dev = hide.dev ? "" : ` dev ${nh.iface}`;
  const scope = routeScope(k) === "link" && !hide.scope ? " scope link" : "";
  if (k.proto === "kernel") {
    if (v6) return `${dst}${dev}${proto} metric ${k.metric} pref medium`;
    const src = ctx.net
      .ifaces()
      .find((i) => i.name === nh.iface)
      ?.addrs.find((a) => a.len === r.prefix.len && prefixContains(r.prefix, a.addr));
    return `${dst}${dev}${proto}${scope}${src ? ` src ${formatIp(src.addr)}` : ""}`;
  }
  if (k.proto === "static") return `${dst}${via}${dev}${proto}${scope}${v6 || k.metric !== 0 ? ` metric ${k.metric}` : ""}${v6 ? " pref medium" : ""}`;
  return `${dst}${via}${dev}${proto} metric ${k.metric}`;
}

/** Whether `addr` belongs to this device (`lo`'s loopback addresses included). */
function isLocal(ctx: CommandCtx, addr: IpAddr): boolean {
  return addr === 0x7f000001 || addr === 1n || ctx.net.ifaces().some((v) => v.addrs.some((a) => a.addr === addr));
}

/** The kernel route for `dst`: the longest match, the lowest metric among equals; only routes out of `dev` when given. */
export function kernelTo(ctx: CommandCtx, dst: IpAddr, dev: string | null = null): KernelRoute | null {
  let best: KernelRoute | null = null;
  for (const k of kernelTable(ctx)) {
    const r = k.route;
    if (afOf(r.prefix.addr) !== afOf(dst) || !prefixContains(r.prefix, dst)) continue;
    if (dev !== null && !(r.nexthop.kind === "iface" && r.nexthop.iface === dev)) continue;
    if (!best || r.prefix.len > best.route.prefix.len || (r.prefix.len === best.route.prefix.len && k.metric < best.metric)) best = k;
  }
  return best;
}

/** The FIB route the kernel picks for `dst`. */
export function routeTo(ctx: CommandCtx, dst: IpAddr, dev: string | null = null): Route | null {
  return kernelTo(ctx, dst, dev)?.route ?? null;
}

const SHOW_WORDS = ["show", "list", "ls", "lst", "sh", "s"];
const INCOMPLETE = 'Command line is not complete. Try option "help"';
const RT_PROTO_NUMBERS: Record<string, string> = { "2": "kernel", "3": "boot", "4": "static", "12": "bird" };
const SCOPES: Record<string, "link" | "global" | "host"> = { link: "link", "253": "link", global: "global", universe: "global", "0": "global", host: "host", "254": "host" };

/** A route destination word: `default`, a prefix (host bits kept, for the caller to judge) or an address (a host route). */
function routePrefix(word: string, af: Af | null): { addr: IpAddr; len: number } | null {
  if (word === "default") return af === 6 ? { addr: 0n, len: 0 } : { addr: 0, len: 0 };
  const c = parseCidr(word);
  if (c) return c;
  const a = parseIp(word);
  return a === null ? null : { addr: a, len: afOf(a) === 4 ? 32 : 128 };
}

/** Kernel interface indexes by name, as `ip link` numbers them. */
export const ifIndexes = (ctx: CommandCtx): Map<string, number> => new Map(links(ctx).map((l) => [l.name, l.index]));

/** Whether the kernel has the device: `lo`, a port, a bond or a VLAN. */
export const hasDevice = (ctx: CommandCtx, name: string): boolean => links(ctx).some((l) => l.name === name);

/** The kernel table with IPv6 link-local routes on every interface with carrier. */
function mainTable(ctx: CommandCtx): KernelRoute[] {
  const linkLocals = ctx.net
    .ifaces()
    .filter((v) => v.oper && v.name !== "lo")
    .map((v): KernelRoute => {
      const route: Route = { prefix: { addr: 0xfe80n << 112n, len: 64 }, source: "direct", proto: "direct", nexthop: { kind: "iface", iface: v.name, via: null }, metric: 256, pref: PREFERENCE.direct, best: true, ospf: null, bgp: null };
      return { route, proto: "kernel", metric: 256 };
    });
  return [...kernelTable(ctx), ...linkLocals];
}

/** `ip [-4|-6] route [show] [SELECTOR…]` (iproute2's `iproute_list_flush_or_save`). */
function routeShow(ctx: CommandCtx, af: Af | null, words: string[]): CommandOut {
  let dev: string | null = null;
  let proto: string | null = null;
  let via: IpAddr | null = null;
  let scope: "link" | "global" | "host" | null = null;
  let to: { mode: "exact" | "match" | "root"; prefix: Prefix } | null = null;
  let otherTable = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (["dev", "oif", "proto", "protocol", "via", "table", "scope"].includes(w)) {
      const v = words[++i];
      if (v === undefined) return fail([INCOMPLETE]);
      if (w === "dev" || w === "oif") dev = v;
      else if (w === "proto" || w === "protocol") {
        const name = RT_PROTO_NUMBERS[v] ?? v;
        if (!["kernel", "static", "bird", "boot"].includes(name)) return fail([`Error: argument "${v}" is wrong: "protocol" value is invalid`]);
        proto = name;
      } else if (w === "via") {
        const a = parseIp(v);
        if (a === null) return fail([`Error: inet address is expected rather than "${v}".`]);
        via = a;
      } else if (w === "table") {
        if (!["main", "254", "all", "0", "local", "255", "default", "253"].includes(v) && !/^\d+$/.test(v)) return fail([`Error: argument "${v}" is wrong: table id value is invalid`]);
        otherTable = !["main", "254", "all", "0"].includes(v);
      } else {
        const s = SCOPES[v];
        if (s === undefined) return fail([`Error: argument "${v}" is wrong: invalid "scope" value`]);
        scope = s;
      }
      continue;
    }
    let word: string | undefined = w === "to" ? words[++i] : w;
    let mode: "exact" | "match" | "root" = "exact";
    if (word === "exact" || word === "match" || word === "root") {
      mode = word;
      word = words[++i];
    }
    if (word === undefined) return fail([INCOMPLETE]);
    const p = routePrefix(word, af);
    if (p === null) return fail([`Error: any valid prefix is expected rather than "${word}".`]);
    to = { mode, prefix: prefixOf(p.addr, p.len) };
  }
  if (dev !== null && !hasDevice(ctx, dev)) return fail([`Cannot find device "${dev}"`]);
  const family: Af = af ?? (to ? afOf(to.prefix.addr) : via !== null ? afOf(via) : 4);
  if (otherTable) return ok([]);
  const hide: Hide = { dev: dev !== null, proto: proto !== null, scope: scope !== null, via: via !== null };
  const lines = mainTable(ctx)
    .filter((k) => {
      const r = k.route;
      const hops = hopsOf(r);
      if (afOf(r.prefix.addr) !== family) return false;
      if (dev !== null && !hops.some((h) => h.iface === dev)) return false;
      if (proto !== null && k.proto !== proto) return false;
      if (via !== null && !hops.some((h) => h.via === via)) return false;
      if (scope !== null && routeScope(k) !== scope) return false;
      if (to !== null) {
        const q = to.prefix;
        if (to.mode === "exact" && !(r.prefix.len === q.len && r.prefix.addr === q.addr)) return false;
        if (to.mode === "root" && !prefixCovers(q, r.prefix)) return false;
        if (to.mode === "match" && !(r.prefix.len <= q.len && prefixContains(r.prefix, q.addr))) return false;
      }
      return true;
    })
    .sort((a, b) => comparePrefix(a.route.prefix, b.route.prefix) || a.metric - b.metric)
    .flatMap((k) => routeLines(k, ctx, hide));
  return ok(lines);
}

/**
 * `ip [-4|-6] route add|del|replace PREFIX [via ADDRESS] [dev IFACE] [metric N] [nexthop via ADDRESS [dev IFACE]
 * [weight N]]…`: runtime `proto static` routes. The family is -4/-6, else the gateway's, else the destination's;
 * `default` alone is IPv4, as in iproute2.
 */
function routeEdit(ctx: CommandCtx, af: Af | null, verb: "add" | "del" | "replace", words: string[]): CommandOut {
  let dstWord: string | null = null;
  let via: IpAddr | null = null;
  let dev: string | null = null;
  let metric: number | null = null;
  /** `nexthop` groups; the words after one belong to it. */
  const hops: { via: IpAddr | null; dev: string | null; weight: number }[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (w === "nexthop") {
      hops.push({ via: null, dev: null, weight: 1 });
      continue;
    }
    const hop = hops.at(-1);
    if (hop && (w === "via" || w === "dev" || w === "weight")) {
      const v = words[++i];
      if (v === undefined) return fail([INCOMPLETE]);
      if (w === "via") {
        const a = parseIp(v);
        if (a === null || (af !== null && afOf(a) !== af)) return fail([`Error: ${af === 6 ? "inet6" : "inet"} address is expected rather than "${v}".`]);
        hop.via = a;
      } else if (w === "dev") hop.dev = v;
      else {
        const n = /^\d+$/.test(v) ? Number(v) : NaN;
        if (!(n >= 1 && n <= 256)) return fail([`Error: argument "${v}" is wrong: "weight" is invalid`]);
        hop.weight = n;
      }
      continue;
    }
    if (["via", "dev", "oif", "metric", "priority", "preference"].includes(w)) {
      const v = words[++i];
      if (v === undefined) return fail([INCOMPLETE]);
      if (w === "via") {
        const a = parseIp(v);
        if (a === null || (af !== null && afOf(a) !== af)) return fail([`Error: ${af === 6 ? "inet6" : "inet"} address is expected rather than "${v}".`]);
        via = a;
      } else if (w === "dev" || w === "oif") dev = v;
      else {
        const m = /^\d+$/.test(v) ? Number(v) : NaN;
        if (!(m >= 0 && m <= 0xffffffff)) return fail([`Error: argument "${v}" is wrong: "metric" value is invalid`]);
        metric = m;
      }
      continue;
    }
    if (dstWord !== null) return fail([`Error: either "to" is duplicate, or "${w}" is a garbage.`]);
    const word = w === "to" ? words[++i] : w;
    if (word === undefined) return fail([INCOMPLETE]);
    dstWord = word;
  }
  if (dstWord === null) return fail([INCOMPLETE]);
  if (hops.length > 0) {
    if (hops.some((h) => h.via === null)) return fail(["Error: Nexthop has invalid gateway."]);
    if (via !== null || dev !== null) return fail([`Error: either "to" is duplicate, or "${via !== null ? "via" : "dev"}" is a garbage.`]);
    via = hops[0]!.via;
    dev = hops[0]!.dev;
  }
  const want = af ?? (via !== null ? afOf(via) : null);
  const dst = routePrefix(dstWord, want);
  if (dst === null || (want !== null && afOf(dst.addr) !== want)) return fail([`Error: ${want === null ? "any valid" : want === 4 ? "inet" : "inet6"} prefix is expected rather than "${dstWord}".`]);
  if (hasHostBits(dst.addr, dst.len)) return fail(["Error: Invalid prefix for given prefix length."]);
  const family = afOf(dst.addr);
  const net: Prefix = { addr: dst.addr, len: dst.len };
  const statics = ctx.host.applied?.kernelRoutes ?? [];
  const same = (k: KernelStatic): boolean => k.net.len === net.len && k.net.addr === net.addr;
  if (verb === "del") {
    const i = statics.findIndex((k) => same(k) && (metric === null || k.metric === metric) && (via === null || k.via === via) && (dev === null || k.dev === dev));
    if (i === -1) return fail(["RTNETLINK answers: No such process"]);
    return commitRoutes(ctx, statics.filter((_, j) => j !== i));
  }
  const views = ctx.net.ifaces();
  for (const h of hops.length > 0 ? hops : [{ via, dev, weight: 1 }]) {
    if (h.dev !== null && !hasDevice(ctx, h.dev)) return fail([`Cannot find device "${h.dev}"`]);
    if (h.dev !== null && !views.find((v) => v.name === h.dev)?.admin) return fail(["Error: Nexthop device is not up."]);
    if (h.via !== null) {
      if (afOf(h.via) !== family) return fail([`Error: ${family === 6 ? "inet6" : "inet"} address is expected rather than "${formatIp(h.via)}".`]);
      // The gateway's family already matches the destination's: it chose `want`, or was checked against -4/-6.
      const out = views.find((v) => v.admin && (h.dev === null || v.name === h.dev) && v.addrs.some((a) => afOf(a.addr) === family && prefixContains(prefixOf(a.addr, a.len), h.via!)));
      if (out === undefined) return fail(["Error: Nexthop has invalid gateway."]);
    } else if (h.dev === null) return fail(["RTNETLINK answers: No such device"]);
  }
  const m = metric ?? DEFAULT_METRIC[family];
  if (verb === "add" && statics.some((k) => same(k) && k.metric === m)) return fail(["RTNETLINK answers: File exists"]);
  const kept = verb === "replace" ? statics.filter((k) => !(same(k) && k.metric === m)) : statics;
  const multipath = hops.length > 1 ? { nexthops: hops.map((h) => ({ via: h.via!, dev: h.dev, weight: h.weight })) } : {};
  return commitRoutes(ctx, [...kept, { net, via, dev, metric: m, runtime: true, ...multipath }]);
}

/** `host.applied` exists here: an edit only passes its checks against an interface networkd configured. */
function commitRoutes(ctx: CommandCtx, kernelRoutes: KernelStatic[]): CommandOut {
  const applied = ctx.host.applied!;
  ctx.host.applied = { ...applied, kernelRoutes };
  ctx.effects.push({ kind: "applied", what: "ip" });
  return ok([]);
}

/**
 * The source address the kernel would choose for packets out of `iface` towards `near` (the gateway or destination):
 * an address of that interface on the same subnet, else any of its addresses, else any global address on the device.
 */
export function sourceFor(ctx: CommandCtx, iface: string, near: IpAddr): IpAddr | null {
  const af = afOf(near);
  const views = ctx.net.ifaces();
  const own = (views.find((v) => v.name === iface)?.addrs ?? []).filter((a) => afOf(a.addr) === af);
  const pick = own.find((a) => prefixContains({ addr: a.addr, len: a.len }, near)) ?? own[0] ?? views.flatMap((v) => v.addrs).find((a) => afOf(a.addr) === af);
  return pick?.addr ?? null;
}

/** `ip route get ADDRESS [from ADDRESS]`, printed the way iproute2 prints the kernel's answer. */
function routeGet(ctx: CommandCtx, words: string[]): CommandOut {
  const usage = fail(["Usage: ip route get ADDRESS [from ADDRESS]"]);
  const [target, fromWord, fromValue, ...extra] = words;
  if (target === undefined || extra.length > 0 || (fromWord !== undefined && (fromWord !== "from" || fromValue === undefined))) return usage;
  const dst = parseIp(target);
  if (dst === null) return fail([`Error: any valid prefix is expected rather than "${target}".`]);
  const from = fromValue === undefined ? null : parseIp(fromValue);
  if (fromValue !== undefined && from === null) return fail([`Error: inet address is expected rather than "${fromValue}".`]);
  const v4 = afOf(dst) === 4;
  if (from !== null && (afOf(from) !== afOf(dst) || !isLocal(ctx, from))) return fail(["RTNETLINK answers: Invalid argument"]);
  const d = formatIp(dst);
  const fromPart = from === null ? (v4 ? "" : " from ::") : ` from ${formatIp(from)}`;
  if (isLocal(ctx, dst)) {
    const src = formatIp(from ?? dst);
    return ok(v4 ? [`local ${d}${fromPart} dev lo src ${src} uid 0`, "    cache <local> "] : [`local ${d}${fromPart} dev lo table local proto kernel src ${src} metric 0 pref medium`]);
  }
  const k = kernelTo(ctx, dst);
  if (!k) return fail(["RTNETLINK answers: Network is unreachable"]);
  const r = k.route;
  const nh = r.nexthop;
  if (nh.kind !== "iface") {
    if (v4) return fail([nh.kind === "blackhole" ? "RTNETLINK answers: Invalid argument" : "RTNETLINK answers: No route to host"]);
    return ok([`${nh.kind} ${d}${fromPart} dev lo proto bird metric 32 pref medium`]);
  }
  const src = from ?? sourceFor(ctx, nh.iface, nh.via ?? dst);
  const via = nh.via === null ? "" : ` via ${formatIp(nh.via)}`;
  const srcPart = src === null ? "" : ` src ${formatIp(src)}`;
  if (v4) return ok([`${d}${fromPart}${via} dev ${nh.iface}${from === null ? srcPart : ""} uid 0`, "    cache "]);
  return ok([`${d}${fromPart}${via} dev ${nh.iface} proto ${k.proto}${srcPart} metric ${k.metric} pref medium`]);
}

/** Deterministic counter seed per interface and direction, so `ip -s link` shows steady, plausible numbers. */
function counterSeed(mac: string, dir: number): number {
  let h = 0x811c9dc5 ^ dir;
  for (const ch of mac) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h;
}

/**
 * `ip -s link` counters in iproute2's layout. A configured interface has passed traffic since boot, and its counters
 * survive losing carrier; without carrier it counts carrier errors on transmit. Marginal light shows as receive (CRC)
 * errors. An interface never brought up has counted nothing.
 */
function statLines(l: Link): string[] {
  const counts = (dir: number): [number, number] => {
    if (!l.view.admin && !l.view.oper) return [0, 0];
    const h = counterSeed(l.view.mac, l.loopback ? 0 : dir);
    const packets = 20_000 + (h % 900_000);
    return [packets * (90 + ((h >>> 20) % 400)), packets];
  };
  const [rxBytes, rxPackets] = counts(1);
  const [txBytes, txPackets] = counts(2);
  const carrier = l.view.admin && !l.view.oper && !l.loopback ? 1 + (counterSeed(l.view.mac, 3) % 9) : 0;
  const rxErrors = l.view.marginal ? Math.ceil(rxPackets / 50) + (counterSeed(l.view.mac, 4) % 97) : 0;
  const row = (values: number[]) => `    ${values.map((v, i) => String(v).padStart([10, 8, 7, 8, 8, 8][i]!)).join("")}`;
  return [
    "    RX:  bytes packets errors dropped  missed   mcast",
    row([rxBytes, rxPackets, rxErrors, 0, 0, 0]),
    "    TX:  bytes packets errors dropped carrier collsns",
    row([txBytes, txPackets, carrier, 0, carrier, 0]),
  ];
}

/** `ip [-4|-6] [-br] [-s] addr|link|route …`, `ip route get` and `ip route add|del|replace`; other changes are refused (configuration lives in networkd and BIRD). */
export function ip(args: string[], ctx: CommandCtx): CommandOut {
  let af: Af | null = null;
  let brief = false;
  let stats = false;
  const rest: string[] = [];
  for (const a of args) {
    if (a === "-4") af = 4;
    else if (a === "-6") af = 6;
    else if (/^-br(i(e(f)?)?)?$/.test(a)) brief = true;
    else if (/^-s(tat(s|istics)?)?$/.test(a) && rest.length === 0) stats = true;
    else if (a.startsWith("-") && rest.length === 0) return fail([`Option "${a}" is unknown, try "ip -help".`]);
    else rest.push(a);
  }
  const [objWord, actionWord = "show", ...more] = rest;
  if (objWord === undefined)
    return fail([
      "Usage: ip [ -4 | -6 ] [ -brief ] [ -s ] { addr | link | route } [ show [ dev IFACE ] ]",
      "       ip route get ADDRESS [ from ADDRESS ]",
      "       ip route { add | del | replace } PREFIX [ via ADDRESS ] [ dev IFACE ] [ metric N ]",
      "                                        [ nexthop via ADDRESS [ dev IFACE ] [ weight N ] ]...",
    ]);
  const obj = OBJECTS.find((full) => full.startsWith(objWord));
  if (!obj) return fail([`Object "${objWord}" is unknown, try "ip help".`]);
  if (obj === "route") {
    if (actionWord === "get") return routeGet(ctx, more);
    if (SHOW_WORDS.includes(actionWord)) return routeShow(ctx, af, more);
    if (actionWord === "dev") return routeShow(ctx, af, [actionWord, ...more]);
    if (actionWord === "add" || actionWord === "del" || actionWord === "delete" || actionWord === "replace") return routeEdit(ctx, af, actionWord === "delete" ? "del" : actionWord, more);
  } else if (actionWord === "dev" || SHOW_WORDS.includes(actionWord)) {
    const dev = (actionWord === "dev" || more[0] !== "dev" ? more[0] : more[1]) ?? null;
    const all = links(ctx);
    const shown = dev === null ? all : all.filter((l) => l.name === dev);
    if (dev !== null && shown.length === 0) return fail([`Device "${dev}" does not exist.`]);
    if (brief) return ok(shown.map((l) => briefLine(l, obj, af)));
    // iproute2 prints the counters for `ip -s link` only (`do_link && show_stats` in ipaddress.c).
    return ok(shown.flatMap((l) => [...linkLines(l), ...(obj === "address" ? addrLines(l, af) : []), ...(stats && obj === "link" ? statLines(l) : [])]));
  }
  if (["add", "del", "delete", "change", "replace", "set", "flush", "append"].includes(actionWord)) {
    return fail(["ip: changing the configuration at runtime is not supported by the game; edit /etc/systemd/network or /etc/bird/bird.conf"]);
  }
  return fail([`Command "${actionWord}" is unknown, try "ip ${obj} help".`]);
}
