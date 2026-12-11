import type { RunningConfig } from "./config.ts";
import { prefixContains, prefixOf, type IpAddr } from "./ip.ts";
import { MAX_PATHS, PREFERENCE, withHops, type EcmpHop, type Route } from "./route.ts";
import { linkIndex, type LinkEnd, type Topology } from "./topology.ts";

/** Running config per device id; a missing or `null` entry is a device with nothing configured. */
export type Configs = Readonly<Record<string, RunningConfig | null | undefined>>;

export interface IfaceState {
  name: string;
  /** Configured and administratively up. */
  admin: boolean;
  /** Admin up with carrier: link up and the far end admin up (loopback: admin). */
  oper: boolean;
  mtu: number;
  addrs: { addr: IpAddr; len: number }[];
  /** Index into `topology.links`. */
  link: number | null;
  peer: LinkEnd | null;
  loopback: boolean;
  /** VLAN: its parent interface and tag. */
  vlan?: { parent: string; id: number };
  /** Bond: its member ports in port order. */
  members?: string[];
  /** A bond member: its bond. */
  master?: string;
  /** VLAN or bond: the port its frames leave by now (`link` is that port's cable). */
  phys?: string;
  /** IPv6 link-local address (EUI-64 of the port's MAC; a VLAN has its parent's, a bond its first member's). */
  ll?: bigint;
}

export interface L2 {
  topology: Topology;
  configs: Configs;
  /** Per device: topology interfaces in order, then bonds and VLANs, then `lo` when configured. */
  ifaces: Map<string, IfaceState[]>;
  /** Device and interface owning each address on an admin-up interface (first wins). */
  owners: Map<IpAddr, LinkEnd>;
  /** Devices that are L2 switches (`Device.bridge`). */
  bridges: Set<string>;
}

export function computeL2(topology: Topology, configs: Configs): L2 {
  const links = linkIndex(topology);
  const ifaces = new Map<string, IfaceState[]>();
  const bridges = new Set(topology.devices.filter((d) => d.bridge).map((d) => d.id));
  // A switch port has no config: it is up whenever cabled.
  const adminUp = (dev: string, iface: string): boolean => bridges.has(dev) || (configs[dev]?.interfaces.some((i) => i.name === iface && i.up) ?? false);
  topology.devices.forEach((device, di) => {
    const cfg = configs[device.id];
    const list: IfaceState[] = [];
    device.ifaces.forEach((name, ii) => {
      const c = cfg?.interfaces.find((i) => i.name === name);
      const linkNo = links.get(device.id)!.get(name) ?? null;
      const link = linkNo === null ? null : topology.links[linkNo]!;
      const peer = link ? (link.a.dev === device.id && link.a.iface === name ? link.b : link.a) : null;
      const admin = bridges.has(device.id) || (c?.up ?? false);
      list.push({
        name,
        admin,
        oper: admin && !!link && link.up && adminUp(peer!.dev, peer!.iface),
        mtu: c?.mtu ?? 1500,
        addrs: c ? c.addrs.map((a) => ({ ...a })) : [],
        link: linkNo,
        peer,
        loopback: false,
        ...(c?.master !== undefined && { master: c.master }),
        ll: linkLocal(macOf(di + 1, ii + 1)),
      });
    });
    const lo = cfg?.interfaces.find((i) => i.name === "lo");
    if (lo && !device.ifaces.includes("lo")) {
      list.push({ name: "lo", admin: lo.up, oper: lo.up, mtu: lo.mtu, addrs: lo.addrs.map((a) => ({ ...a })), link: null, peer: null, loopback: true });
    }
    ifaces.set(device.id, list);
  });
  // VLANs and bonds (systemd-networkd .netdev), after every port is known: bonds first, a VLAN may sit on one.
  for (const device of topology.devices) {
    const cfg = configs[device.id];
    if (!cfg) continue;
    const list = ifaces.get(device.id)!;
    const virtual: IfaceState[] = [];
    const find = (name: string): IfaceState | undefined => list.find((i) => i.name === name) ?? virtual.find((i) => i.name === name);
    /** The far end of a member's cable: its bond, or the port itself. */
    const farOf = (end: LinkEnd): string => configs[end.dev]?.interfaces.find((i) => i.name === end.iface)?.master ?? end.iface;
    for (const c of cfg.interfaces) {
      if (!c.bond) continue;
      const members = list.filter((i) => i.master === c.name);
      const first = members.find((m) => m.oper && m.peer !== null && !bridges.has(m.peer.dev));
      const oper = c.up && first !== undefined;
      virtual.push({
        name: c.name,
        admin: c.up,
        oper,
        mtu: c.mtu,
        addrs: c.addrs.map((a) => ({ ...a })),
        link: first?.link ?? null,
        peer: oper ? { dev: first.peer!.dev, iface: farOf(first.peer!) } : null,
        loopback: false,
        members: members.map((m) => m.name),
        ...(first && { phys: first.name }),
        ...(members[0]?.ll !== undefined && { ll: members[0].ll }),
      });
    }
    for (const c of cfg.interfaces) {
      if (!c.vlan) continue;
      const parent = find(c.vlan.parent);
      const bridged = parent?.peer ? bridges.has(parent.peer.dev) : false;
      const admin = c.up && (parent?.admin ?? false);
      const oper = admin && (parent?.oper ?? false) && !bridged;
      const far = oper ? configs[parent!.peer!.dev]?.interfaces.find((i) => i.vlan?.id === c.vlan!.id && i.vlan.parent === parent!.peer!.iface) : undefined;
      virtual.push({
        name: c.name,
        admin,
        oper,
        mtu: c.mtu,
        addrs: c.addrs.map((a) => ({ ...a })),
        link: parent?.link ?? null,
        peer: far ? { dev: parent!.peer!.dev, iface: far.name } : null,
        loopback: false,
        vlan: { ...c.vlan },
        ...(parent && { phys: parent.phys ?? parent.name }),
        ...(parent?.ll !== undefined && { ll: parent.ll }),
      });
    }
    const loAt = list.findIndex((i) => i.loopback);
    list.splice(loAt === -1 ? list.length : loAt, 0, ...virtual);
  }
  const owners = new Map<IpAddr, LinkEnd>();
  for (const [dev, list] of ifaces) {
    for (const i of list) {
      if (!i.admin) continue;
      for (const a of i.addrs) if (!owners.has(a.addr)) owners.set(a.addr, { dev, iface: i.name });
    }
  }
  return { topology, configs, ifaces, owners, bridges };
}

/**
 * The device that answers for `addr` on interface `i`: the link peer, or through a switch the port peer that
 * owns `addr` (address resolution across the broadcast domain). `null` when nobody there owns it.
 */
export function resolveOnLink(l2: L2, i: IfaceState, addr: IpAddr): LinkEnd | null {
  if (!i.peer) return null;
  const owns = (dev: string) => l2.ifaces.get(dev)?.some((x) => x.admin && (x.ll === addr || x.addrs.some((a) => a.addr === addr))) ?? false;
  if (!l2.bridges.has(i.peer.dev)) return owns(i.peer.dev) ? i.peer : null;
  for (const port of l2.ifaces.get(i.peer.dev) ?? []) {
    if (port.oper && port.peer && port.name !== i.peer.iface && owns(port.peer.dev)) return port.peer;
  }
  return null;
}

export function ifaceOf(l2: L2, dev: string, name: string): IfaceState | undefined {
  return l2.ifaces.get(dev)?.find((i) => i.name === name);
}

/** Connected prefixes of oper-up interfaces. */
export function connectedRoutes(l2: L2, dev: string): Route[] {
  const out: Route[] = [];
  for (const i of l2.ifaces.get(dev) ?? []) {
    if (!i.oper) continue;
    for (const a of i.addrs) {
      out.push({
        prefix: prefixOf(a.addr, a.len),
        source: "direct",
        proto: "direct",
        nexthop: { kind: "iface", iface: i.name, via: null },
        metric: 0,
        pref: PREFERENCE.direct,
        best: false,
        ospf: null,
        bgp: null,
      });
    }
  }
  return out;
}

/** The oper-up interface whose connected prefix contains `addr`. */
export function connectedIface(l2: L2, dev: string, addr: IpAddr): IfaceState | undefined {
  return l2.ifaces.get(dev)?.find((i) => i.oper && i.addrs.some((a) => prefixContains(prefixOf(a.addr, a.len), addr)));
}

/** Installed static routes: blackhole, unreachable, or via gateways in connected prefixes (every one that resolves). */
export function staticRoutes(l2: L2, dev: string): Route[] {
  const out: Route[] = [];
  for (const s of l2.configs[dev]?.statics ?? []) {
    let hops: Pick<Route, "nexthop"> & { multipath?: EcmpHop[] };
    if (s.blackhole) hops = { nexthop: { kind: "blackhole" } };
    else if (s.via === null) hops = { nexthop: { kind: "unreachable" } };
    else {
      // BIRD without a device protocol knows no interface to reach a gateway through.
      if (l2.configs[dev]?.device === false) continue;
      const list: EcmpHop[] = [];
      for (const g of s.multipath ?? [{ via: s.via, weight: 1 }]) {
        const via = connectedIface(l2, dev, g.via);
        if (via) list.push({ iface: via.name, via: g.via, weight: g.weight });
      }
      if (list.length === 0) continue;
      hops = withHops(list, MAX_PATHS);
    }
    out.push({ prefix: prefixOf(s.net.addr, s.net.len), source: "static", proto: "static", ...hops, metric: 0, pref: PREFERENCE.static, best: false, ospf: null, bgp: null });
  }
  return out;
}

/** QEMU-style MAC of a device's interface: device number and interface number (1-based, `lo` excluded). */
export function macOf(devIndex: number, ifaceIndex: number): string {
  const hex = (n: number) => (n & 0xff).toString(16).padStart(2, "0");
  return `52:54:00:${hex(devIndex >> 8)}:${hex(devIndex)}:${hex(ifaceIndex)}`;
}

/** EUI-64 IPv6 link-local address of a MAC (`fe80::5054:ff:fe00:102`). */
export function linkLocal(mac: string): bigint {
  const b = mac.split(":").map((x) => Number.parseInt(x, 16));
  const bytes = [b[0]! ^ 0x02, b[1]!, b[2]!, 0xff, 0xfe, b[3]!, b[4]!, b[5]!];
  return (0xfe80n << 112n) | bytes.reduce((acc, x) => (acc << 8n) | BigInt(x), 0n);
}
