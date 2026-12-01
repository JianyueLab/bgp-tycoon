import { bird2, formatDiagnostic } from "@bgp-tycoon/bird";
import {
  ipAdd, maxLen, parseIp, parsePrefix, type CompiledConfig, type IfaceAddr, type Interface, type IpAddr, type Ix, type IxMember, type Link,
  type Prefix, type Router, type World,
} from "@bgp-tycoon/core";

/** Scenario-test world description; ports are `"<router>:<iface>"`. */
export interface MiniSpec {
  routers: { name: string; asn: number; lo4: string; lo6?: string }[];
  links?: { a: string; b: string; v4?: string; v6?: string; up?: boolean; latencyUs?: number; capacityMbps?: number }[];
  ixes?: {
    name: string; lan4: string; lan6: string; rs?: { asn: number; addr4: string; addr6: string };
    members: { port: string; v4: string; v6: string }[];
  }[];
}

const OPTS = { locked: { rpki: false, communities: false } };

/** Both ends of a link prefix: `.0`/`.1` for a /31 or /127, else the first two host addresses. */
function ends(p: Prefix): [IpAddr, IpAddr] {
  const base: IpAddr = p.af === 4 ? { af: 4, v: p.v } : { af: 6, v: p.v };
  const off = p.len === maxLen(p.af) - 1 ? 0 : 1;
  return [ipAdd(base, off), ipAdd(base, off + 1)];
}

/** Link-local address of interface `k` of router `r`: `fe80::<r+1>:<k>`. */
function ll6(r: number, k: number): IpAddr {
  return { af: 6, v: (0xfe80n << 112n) | (BigInt(r + 1) << 16n) | BigInt(k) };
}

/** Builds a `World` from a compact description: one city, one datacenter, interfaces in order of first use. */
export function miniWorld(spec: MiniSpec): World {
  const byName = new Map(spec.routers.map((r, id) => [r.name, id]));
  const routers: Router[] = spec.routers.map((r, id) => {
    const lo4 = parseIp(r.lo4);
    const lo6 = parseIp(r.lo6 ?? `fd00:ffff::${id + 1}`);
    const lo: Interface = { name: "lo", speedMbps: 0, link: null, ix: null, v4: { addr: lo4, len: 32 }, v6: { addr: lo6, len: 128 }, ll6: null };
    return { id, hostname: r.name, asn: r.asn, datacenter: 0, model: "small", loopback4: lo4, loopback6: lo6, interfaces: [lo], configs: {} };
  });
  const port = (text: string): { router: Router; iface: string } => {
    const [name, iface] = text.split(":");
    const id = byName.get(name ?? "");
    if (id === undefined || !iface) throw new Error(`bad port ${text}`);
    return { router: routers[id]!, iface };
  };
  const addIface = (r: Router, name: string, speedMbps: number, link: number | null, ix: number | null, v4: IfaceAddr | null, v6: IfaceAddr | null) => {
    if (r.interfaces.some((i) => i.name === name)) throw new Error(`${r.hostname}:${name} used twice`);
    r.interfaces.push({ name, speedMbps, link, ix, v4, v6, ll6: ll6(r.id, r.interfaces.length) });
  };
  const links: Link[] = (spec.links ?? []).map((l, id) => {
    const a = port(l.a);
    const b = port(l.b);
    const capacityMbps = l.capacityMbps ?? 10_000;
    const p4 = l.v4 === undefined ? null : parsePrefix(l.v4);
    const p6 = l.v6 === undefined ? null : parsePrefix(l.v6);
    const e4 = p4 && ends(p4);
    const e6 = p6 && ends(p6);
    addIface(a.router, a.iface, capacityMbps, id, null, e4 && p4 && { addr: e4[0], len: p4.len }, e6 && p6 && { addr: e6[0], len: p6.len });
    addIface(b.router, b.iface, capacityMbps, id, null, e4 && p4 && { addr: e4[1], len: p4.len }, e6 && p6 && { addr: e6[1], len: p6.len });
    return { id, kind: "xconnect", a: { router: a.router.id, iface: a.iface }, b: { router: b.router.id, iface: b.iface }, capacityMbps, latencyUs: l.latencyUs ?? 50, up: l.up ?? true };
  });
  const ixMembers: IxMember[] = [];
  const ixes: Ix[] = (spec.ixes ?? []).map((x, id) => {
    const lan4 = parsePrefix(x.lan4);
    const lan6 = parsePrefix(x.lan6);
    for (const m of x.members) {
      const p = port(m.port);
      addIface(p.router, p.iface, 10_000, null, id, { addr: parseIp(m.v4), len: lan4.len }, { addr: parseIp(m.v6), len: lan6.len });
      ixMembers.push({ ix: id, router: p.router.id, iface: p.iface });
    }
    const routeServer = x.rs ? { asn: x.rs.asn, addr4: parseIp(x.rs.addr4), addr6: parseIp(x.rs.addr6) } : null;
    return { id, name: x.name, city: 0, datacenter: 0, lan4, lan6, routeServer };
  });
  const asns = [...new Set(spec.routers.map((r) => r.asn))].sort((a, b) => a - b);
  return {
    seed: "mini",
    cities: [{ id: 0, name: "Testville", x: 0, y: 0, population: 1 }],
    datacenters: [{ id: 0, city: 0, name: "TV1" }],
    ixes,
    ases: asns.map((asn) => ({ asn, name: `AS${asn}`, kind: "tier2", policy: "open", blocks4: [], blocks6: [] })),
    relations: [],
    routers,
    links,
    ixMembers,
    playerAsn: 0,
  };
}

/** Compiles each named router's `bird.conf`; routers without one get `null`. Throws on any diagnostic error. */
export function compileAll(world: World, confs: Record<string, string>): (CompiledConfig | null)[] {
  for (const name of Object.keys(confs)) if (!world.routers.some((r) => r.hostname === name)) throw new Error(`no router ${name}`);
  return world.routers.map((r) => {
    const text = confs[r.hostname];
    if (text === undefined) return null;
    const res = bird2.compile({ "bird.conf": text }, OPTS);
    const errors = res.diagnostics.filter((d) => d.severity === "error");
    if (res.config === null || errors.length > 0) throw new Error(`${r.hostname}: ${errors.map(formatDiagnostic).join("; ") || "no config"}`);
    return res.config;
  });
}

/** Router id by hostname. */
export function rid(world: World, name: string): number {
  const r = world.routers.find((x) => x.hostname === name);
  if (!r) throw new Error(`no router ${name}`);
  return r.id;
}
