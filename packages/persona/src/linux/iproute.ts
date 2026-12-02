import { afOf, comparePrefix, formatIp, formatPrefix, prefixContains, type Af, type IpAddr, type Route } from "@bgp-tycoon/net";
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

/** `ip [-4|-6] [-br] addr|link|route [show] [dev IFACE]`; changes are refused (configuration lives in networkd and BIRD). */
export function ip(args: string[], ctx: CommandCtx): CommandOut {
  let af: Af | null = null;
  let brief = false;
  const rest: string[] = [];
  for (const a of args) {
    if (a === "-4") af = 4;
    else if (a === "-6") af = 6;
    else if (/^-br(i(e(f)?)?)?$/.test(a)) brief = true;
    else if (a.startsWith("-") && rest.length === 0) return fail([`Option "${a}" is unknown, try "ip -help".`]);
    else rest.push(a);
  }
  const [objWord, actionWord = "show", ...more] = rest;
  if (objWord === undefined) return fail(["Usage: ip [ -4 | -6 ] [ -brief ] { addr | link | route } [ show [ dev IFACE ] ]"]);
  const obj = OBJECTS.find((full) => full.startsWith(objWord));
  if (!obj) return fail([`Object "${objWord}" is unknown, try "ip help".`]);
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
  return ok(shown.flatMap((l) => [...linkLines(l), ...(obj === "address" ? addrLines(l, af) : [])]));
}
