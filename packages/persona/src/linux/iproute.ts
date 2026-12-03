import { afOf, comparePrefix, formatIp, formatPrefix, parseIp, prefixContains, type Af, type IpAddr, type Route } from "@bgp-tycoon/net";
import { fail, ok, type CommandCtx, type CommandOut } from "./host.ts";
import { linkLocal, macOf, type IfaceView } from "./netview.ts";

/** `ip` object names accept any prefix (`a`, `addr`, `r`, `ro`, …). */
const OBJECTS = ["address", "link", "route"] as const;

interface Link {
  index: number;
  name: string;
  view: IfaceView;
  loopback: boolean;
}

/** `lo` first, then the physical interfaces in topology order; unconfigured interfaces are down with no addresses. */
function links(ctx: CommandCtx): Link[] {
  const views = new Map(ctx.net.ifaces().map((v) => [v.name, v]));
  const lo = views.get("lo");
  const out: Link[] = [{ index: 1, name: "lo", loopback: true, view: { name: "lo", admin: true, oper: true, mtu: 65536, addrs: lo?.addrs ?? [], mac: "00:00:00:00:00:00" } }];
  ctx.host.ifaces.forEach((name, i) => {
    out.push({ index: i + 2, name, loopback: false, view: views.get(name) ?? { name, admin: false, oper: false, mtu: 1500, addrs: [], mac: macOf(0, i + 1) } });
  });
  return out;
}

function linkFlags(l: Link): string {
  const v = l.view;
  if (l.loopback) return "LOOPBACK,UP,LOWER_UP";
  return v.admin ? (v.oper ? "BROADCAST,MULTICAST,UP,LOWER_UP" : "NO-CARRIER,BROADCAST,MULTICAST,UP") : "BROADCAST,MULTICAST";
}

const linkState = (l: Link): string => (l.loopback ? "UNKNOWN" : l.view.oper ? "UP" : "DOWN");

function linkLines(l: Link): string[] {
  const v = l.view;
  if (l.loopback) {
    return [`${l.index}: lo: <${linkFlags(l)}> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000`, "    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00"];
  }
  return [
    `${l.index}: ${l.name}: <${linkFlags(l)}> mtu ${v.mtu} qdisc fq_codel state ${linkState(l)} group default qlen 1000`,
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
  return `${l.name.padEnd(16)} ${linkState(l).padEnd(14)} ${rest.join(" ")}`.trimEnd();
}

function routeLine(r: Route, ctx: CommandCtx): string {
  const dst = r.prefix.len === 0 ? "default" : formatPrefix(r.prefix);
  const nh = r.nexthop;
  if (nh.kind === "blackhole") return `blackhole ${dst} proto bird metric 32`;
  if (nh.kind === "unreachable") return `unreachable ${dst} proto bird metric 32`;
  if (r.source === "direct") {
    const src = ctx.net
      .ifaces()
      .find((i) => i.name === nh.iface)
      ?.addrs.find((a) => a.len === r.prefix.len && prefixContains(r.prefix, a.addr));
    if (afOf(r.prefix.addr) === 6) return `${dst} dev ${nh.iface} proto kernel metric 256 pref medium`;
    return `${dst} dev ${nh.iface} proto kernel scope link${src ? ` src ${formatIp(src.addr)}` : ""}`;
  }
  return `${dst}${nh.via === null ? "" : ` via ${formatIp(nh.via)}`} dev ${nh.iface} proto bird metric 32`;
}

/** Whether `addr` belongs to this device (`lo`'s loopback addresses included). */
function isLocal(ctx: CommandCtx, addr: IpAddr): boolean {
  return addr === 0x7f000001 || addr === 1n || ctx.net.ifaces().some((v) => v.addrs.some((a) => a.addr === addr));
}

/** The FIB route the kernel picks for `dst`: the longest matching best route, only those out of `dev` when given. */
export function routeTo(ctx: CommandCtx, dst: IpAddr, dev: string | null = null): Route | null {
  let best: Route | null = null;
  for (const r of ctx.net.routes()) {
    if (!r.best || afOf(r.prefix.addr) !== afOf(dst) || !prefixContains(r.prefix, dst)) continue;
    if (dev !== null && !(r.nexthop.kind === "iface" && r.nexthop.iface === dev)) continue;
    if (!best || r.prefix.len > best.prefix.len) best = r;
  }
  return best;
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
  const r = routeTo(ctx, dst);
  if (!r) return fail(["RTNETLINK answers: Network is unreachable"]);
  const nh = r.nexthop;
  if (nh.kind !== "iface") {
    if (v4) return fail([nh.kind === "blackhole" ? "RTNETLINK answers: Invalid argument" : "RTNETLINK answers: No route to host"]);
    return ok([`${nh.kind} ${d}${fromPart} dev lo proto bird metric 32 pref medium`]);
  }
  const src = from ?? sourceFor(ctx, nh.iface, nh.via ?? dst);
  const via = nh.via === null ? "" : ` via ${formatIp(nh.via)}`;
  const srcPart = src === null ? "" : ` src ${formatIp(src)}`;
  if (v4) return ok([`${d}${fromPart}${via} dev ${nh.iface}${from === null ? srcPart : ""} uid 0`, "    cache "]);
  const direct = r.source === "direct";
  return ok([`${d}${fromPart}${via} dev ${nh.iface} proto ${direct ? "kernel" : "bird"}${srcPart} metric ${direct ? 256 : 32} pref medium`]);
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

/** `ip [-4|-6] [-br] [-s] addr|link|route [show] [dev IFACE]` and `ip route get`; changes are refused (configuration lives in networkd and BIRD). */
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
  if (objWord === undefined) return fail(["Usage: ip [ -4 | -6 ] [ -brief ] [ -s ] { addr | link | route } [ show [ dev IFACE ] ]", "       ip route get ADDRESS [ from ADDRESS ]"]);
  const obj = OBJECTS.find((full) => full.startsWith(objWord));
  if (!obj) return fail([`Object "${objWord}" is unknown, try "ip help".`]);
  if (obj === "route" && actionWord === "get") return routeGet(ctx, more);
  let dev: string | null = null;
  if (actionWord === "dev") dev = more[0] ?? null;
  else if (["show", "list", "ls", "lst", "sh", "s"].includes(actionWord)) {
    if (more[0] === "dev") dev = more[1] ?? null;
    else if (more[0] !== undefined) dev = more[0];
  } else if (["add", "del", "delete", "change", "replace", "set", "flush", "append"].includes(actionWord)) {
    return fail(["ip: changing the configuration at runtime is not supported by the game; edit /etc/systemd/network or /etc/bird/bird.conf"]);
  } else return fail([`Command "${actionWord}" is unknown, try "ip ${obj} help".`]);

  if (obj === "route") {
    const routes = ctx.net
      .routes()
      .filter((r) => r.best && afOf(r.prefix.addr) === (af ?? 4))
      .filter((r) => dev === null || (r.nexthop.kind === "iface" && r.nexthop.iface === dev))
      .sort((a, b) => comparePrefix(a.prefix, b.prefix));
    const lines = routes.map((r) => routeLine(r, ctx));
    // The kernel's link-local route on every interface with carrier.
    if (af === 6) {
      for (const v of ctx.net.ifaces()) if (v.oper && v.name !== "lo" && (dev === null || v.name === dev)) lines.push(`fe80::/64 dev ${v.name} proto kernel metric 256 pref medium`);
    }
    return ok(lines);
  }
  const all = links(ctx);
  const shown = dev === null ? all : all.filter((l) => l.name === dev);
  if (dev !== null && shown.length === 0) return fail([`Device "${dev}" does not exist.`]);
  if (brief) return ok(shown.map((l) => briefLine(l, obj, af)));
  // iproute2 prints the counters for `ip -s link` only (`do_link && show_stats` in ipaddress.c).
  return ok(shown.flatMap((l) => [...linkLines(l), ...(obj === "address" ? addrLines(l, af) : []), ...(stats && obj === "link" ? statLines(l) : [])]));
}
