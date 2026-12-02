import { afOf, comparePrefix, formatIp, formatPrefix, prefixContains, type Af, type Route } from "@bgp-tycoon/net";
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

function linkLines(l: Link): string[] {
  const v = l.view;
  if (l.loopback) {
    return [`${l.index}: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000`, "    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00"];
  }
  const flags = v.admin ? (v.oper ? "BROADCAST,MULTICAST,UP,LOWER_UP" : "NO-CARRIER,BROADCAST,MULTICAST,UP") : "BROADCAST,MULTICAST";
  return [
    `${l.index}: ${l.name}: <${flags}> mtu ${v.mtu} qdisc fq_codel state ${v.oper ? "UP" : "DOWN"} group default qlen 1000`,
    `    link/ether ${v.mac} brd ff:ff:ff:ff:ff:ff`,
  ];
}

function addrLines(l: Link, af: Af | null): string[] {
  const out: string[] = [];
  const ll = !l.loopback && l.view.oper ? [{ addr: linkLocal(l.view.mac), len: 64 }] : [];
  const addrs = [...(l.loopback ? [{ addr: 0x7f000001, len: 8 }] : []), ...l.view.addrs, ...(l.loopback ? [{ addr: 1n, len: 128 }] : []), ...ll];
  for (const a of addrs.filter((a) => af === null || afOf(a.addr) === af).sort((x, y) => afOf(x.addr) - afOf(y.addr))) {
    const host = (a.addr === 0x7f000001 || a.addr === 1n) && l.loopback;
    const family = afOf(a.addr) === 4 ? "inet" : "inet6";
    const scope = host ? "host" : ll.some((x) => x.addr === a.addr) ? "link" : "global";
    out.push(`    ${family} ${formatIp(a.addr)}/${a.len} scope ${scope}${family === "inet" ? ` ${l.name}` : ""}`, "       valid_lft forever preferred_lft forever");
  }
  return out;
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

/** `ip [-4|-6] addr|link|route [show] [dev IFACE]`; changes are refused (configuration lives in networkd and BIRD). */
export function ip(args: string[], ctx: CommandCtx): CommandOut {
  let af: Af | null = null;
  const rest: string[] = [];
  for (const a of args) {
    if (a === "-4") af = 4;
    else if (a === "-6") af = 6;
    else if (a.startsWith("-") && rest.length === 0) return fail([`Option "${a}" is unknown, try "ip -help".`]);
    else rest.push(a);
  }
  const [objWord, actionWord = "show", ...more] = rest;
  if (objWord === undefined) return fail(["Usage: ip [ -4 | -6 ] { addr | link | route } [ show [ dev IFACE ] ]"]);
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
  return ok(shown.flatMap((l) => [...linkLines(l), ...(obj === "address" ? addrLines(l, af) : [])]));
}
