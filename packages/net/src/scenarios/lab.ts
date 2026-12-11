import type { BgpSession, Interface, Policy, RunningConfig } from "../config.ts";
import { formatIp, ipAdd, parseCidr, parseIp, parsePrefix, type IpAddr, type Prefix } from "../ip.ts";
import type { Link, Topology } from "../topology.ts";

/** Test and benchmark helper: builds a topology and running configs tersely. Specs are "dev:iface". */
export class Lab {
  topology: Topology = { devices: [], links: [] };
  configs: Record<string, RunningConfig> = {};

  device(id: string, asn = 65000, routerId?: string): RunningConfig {
    const n = this.topology.devices.length + 1;
    this.topology.devices.push({ id, asn, ifaces: [] });
    const cfg: RunningConfig = {
      hostname: id,
      routerId: routerId ? ip(routerId) as number : 0x0a000000 + n,
      interfaces: [],
      statics: [],
      ospf: [],
      bgp: null,
      originate: [],
      originateOspf: false,
    };
    this.configs[id] = cfg;
    return cfg;
  }

  cfg(dev: string): RunningConfig {
    const c = this.configs[dev];
    if (!c) throw new Error(`no device ${dev}`);
    return c;
  }

  /** Configures an interface (up, MTU 1500) and adds addresses ("192.0.2.1/24"). */
  iface(spec: string, ...cidrs: string[]): Interface {
    const [dev, name] = split(spec);
    const cfg = this.cfg(dev);
    let i = cfg.interfaces.find((x) => x.name === name);
    if (!i) {
      i = { name, up: true, mtu: 1500, addrs: [] };
      cfg.interfaces.push(i);
    }
    for (const c of cidrs) {
      const a = parseCidr(c);
      if (!a) throw new Error(`bad cidr ${c}`);
      i.addrs.push(a);
    }
    return i;
  }

  /** Cables two interfaces, adding them to the topology devices. */
  link(a: string, b: string, opts: Partial<Pick<Link, "mbps" | "latencyUs" | "up">> = {}): Link {
    const [ad, ai] = split(a);
    const [bd, bi] = split(b);
    for (const [d, i] of [[ad, ai], [bd, bi]] as const) {
      const dev = this.topology.devices.find((x) => x.id === d);
      if (!dev) throw new Error(`no device ${d}`);
      if (!dev.ifaces.includes(i)) dev.ifaces.push(i);
    }
    const link: Link = { a: { dev: ad, iface: ai }, b: { dev: bd, iface: bi }, mbps: opts.mbps ?? 1000, latencyUs: opts.latencyUs ?? 100, up: opts.up ?? true };
    this.topology.links.push(link);
    return link;
  }

  /** Cables and numbers a point-to-point link: per net, `a` gets the first usable address, `b` the next (/31, /127: .0 and .1). */
  p2p(a: string, b: string, ...nets: string[]): Link {
    const link = this.link(a, b);
    this.iface(a);
    this.iface(b);
    for (const n of nets) {
      const net = pfx(n);
      const first = net.len === 31 || net.len === 127 ? net.addr : ipAdd(net.addr, 1);
      this.cfg(split(a)[0]).interfaces.find((x) => x.name === split(a)[1])!.addrs.push({ addr: first, len: net.len });
      this.cfg(split(b)[0]).interfaces.find((x) => x.name === split(b)[1])!.addrs.push({ addr: ipAdd(first, 1), len: net.len });
    }
    return link;
  }

  ospf(spec: string, version: 2 | 3, cost = 10, opts: { area?: number; passive?: boolean } = {}): void {
    const [dev, name] = split(spec);
    const cfg = this.cfg(dev);
    let inst = cfg.ospf.find((o) => o.version === version);
    if (!inst) {
      inst = { version, areas: [] };
      cfg.ospf.push(inst);
    }
    const areaId = opts.area ?? 0;
    let area = inst.areas.find((x) => x.id === areaId);
    if (!area) {
      area = { id: areaId, ifaces: [] };
      inst.areas.push(area);
    }
    area.ifaces.push({ name, cost, passive: opts.passive ?? false });
  }

  /** Adds a BGP session; families default to the peer address family with import/export `all`; `nextHopSelf` applies to the default family. */
  session(
    dev: string,
    name: string,
    peer: string,
    peerAs: number,
    opts: Partial<Omit<BgpSession, "name" | "peer" | "peerAs" | "source">> & { source?: string; nextHopSelf?: boolean } = {},
  ): BgpSession {
    const cfg = this.cfg(dev);
    cfg.bgp ??= { localAs: this.topology.devices.find((d) => d.id === dev)!.asn, sessions: [] };
    const peerAddr = ip(peer);
    const all: Policy = { kind: "all" };
    const { source, nextHopSelf, multihop, rrClient, families, ...rest } = opts;
    const s: BgpSession = {
      ...rest,
      name,
      peer: peerAddr,
      peerAs,
      source: source ? ip(source) : null,
      multihop: multihop ?? false,
      rrClient: rrClient ?? false,
      families: families ?? [{ af: typeof peerAddr === "number" ? 4 : 6, import: all, export: all, nextHopSelf: nextHopSelf ?? false }],
    };
    cfg.bgp.sessions.push(s);
    return s;
  }

  /** Turns next-hop-self on (or off) for every family of the sessions. */
  static nextHopSelf(on: boolean, ...sessions: BgpSession[]): void {
    for (const s of sessions) for (const f of s.families) f.nextHopSelf = on;
  }

  static(dev: string, net: string, via: string | null, blackhole = false): void {
    this.cfg(dev).statics.push({ net: pfx(net), via: via === null ? null : ip(via), blackhole });
  }

  originate(dev: string, ...nets: string[]): void {
    this.cfg(dev).originate.push(...nets.map(pfx));
  }

  /** Blackhole static plus originate: the usual way to announce an aggregate. */
  announce(dev: string, ...nets: string[]): void {
    for (const n of nets) this.static(dev, n, null, true);
    this.originate(dev, ...nets);
  }

  /**
   * Point-to-point link plus one session each way over the first net's addresses (import/export `all`).
   * Sessions are named after the far device (`_2`, `_3`… when repeated).
   */
  peer(a: string, b: string, ...nets: string[]): [BgpSession, BgpSession] {
    this.p2p(a, b, ...nets);
    const [ad, ai] = split(a);
    const [bd, bi] = split(b);
    const addrOf = (dev: string, iface: string) => this.cfg(dev).interfaces.find((x) => x.name === iface)!.addrs.at(-nets.length)!.addr;
    const asOf = (dev: string) => this.topology.devices.find((d) => d.id === dev)!.asn;
    const nameFor = (dev: string, far: string) => {
      const used = new Set(this.cfg(dev).bgp?.sessions.map((s) => s.name));
      let name = far;
      for (let n = 2; used.has(name); n++) name = `${far}_${n}`;
      return name;
    };
    return [this.session(ad, nameFor(ad, bd), formatIp(addrOf(bd, bi)), asOf(bd)), this.session(bd, nameFor(bd, ad), formatIp(addrOf(ad, ai)), asOf(ad))];
  }
}

function split(spec: string): [string, string] {
  const i = spec.indexOf(":");
  if (i === -1) throw new Error(`bad spec ${spec}`);
  return [spec.slice(0, i), spec.slice(i + 1)];
}

export function ip(s: string): IpAddr {
  const a = parseIp(s);
  if (a === null) throw new Error(`bad ip ${s}`);
  return a;
}

export function pfx(s: string): Prefix {
  const p = parsePrefix(s);
  if (!p) throw new Error(`bad prefix ${s}`);
  return p;
}
