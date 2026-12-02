import type { RunningConfig } from "./config.ts";
import { prefixContains, prefixOf, type IpAddr } from "./ip.ts";
import { PREFERENCE, type Route } from "./route.ts";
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
}

export interface L2 {
  topology: Topology;
  configs: Configs;
  /** Per device: topology interfaces in order, then `lo` when configured. */
  ifaces: Map<string, IfaceState[]>;
  /** Device and interface owning each address on an admin-up interface (first wins). */
  owners: Map<IpAddr, LinkEnd>;
}

export function computeL2(topology: Topology, configs: Configs): L2 {
  const links = linkIndex(topology);
  const ifaces = new Map<string, IfaceState[]>();
  const adminUp = (dev: string, iface: string): boolean => configs[dev]?.interfaces.some((i) => i.name === iface && i.up) ?? false;
  for (const device of topology.devices) {
    const cfg = configs[device.id];
    const list: IfaceState[] = [];
    for (const name of device.ifaces) {
      const c = cfg?.interfaces.find((i) => i.name === name);
      const linkNo = links.get(device.id)!.get(name) ?? null;
      const link = linkNo === null ? null : topology.links[linkNo]!;
      const peer = link ? (link.a.dev === device.id && link.a.iface === name ? link.b : link.a) : null;
      const admin = c?.up ?? false;
      list.push({
        name,
        admin,
        oper: admin && !!link && link.up && adminUp(peer!.dev, peer!.iface),
        mtu: c?.mtu ?? 1500,
        addrs: c ? c.addrs.map((a) => ({ ...a })) : [],
        link: linkNo,
        peer,
        loopback: false,
      });
    }
    const lo = cfg?.interfaces.find((i) => i.name === "lo");
    if (lo && !device.ifaces.includes("lo")) {
      list.push({ name: "lo", admin: lo.up, oper: lo.up, mtu: lo.mtu, addrs: lo.addrs.map((a) => ({ ...a })), link: null, peer: null, loopback: true });
    }
    ifaces.set(device.id, list);
  }
  const owners = new Map<IpAddr, LinkEnd>();
  for (const [dev, list] of ifaces) {
    for (const i of list) {
      if (!i.admin) continue;
      for (const a of i.addrs) if (!owners.has(a.addr)) owners.set(a.addr, { dev, iface: i.name });
    }
  }
  return { topology, configs, ifaces, owners };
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

/** Installed static routes: blackhole, unreachable, or via a gateway in a connected prefix. */
export function staticRoutes(l2: L2, dev: string): Route[] {
  const out: Route[] = [];
  for (const s of l2.configs[dev]?.statics ?? []) {
    let nexthop: Route["nexthop"];
    if (s.blackhole) nexthop = { kind: "blackhole" };
    else if (s.via === null) nexthop = { kind: "unreachable" };
    else {
      const via = connectedIface(l2, dev, s.via);
      if (!via) continue;
      nexthop = { kind: "iface", iface: via.name, via: s.via };
    }
    out.push({ prefix: prefixOf(s.net.addr, s.net.len), source: "static", proto: "static", nexthop, metric: 0, pref: PREFERENCE.static, best: false, ospf: null, bgp: null });
  }
  return out;
}
