import { afOf, formatIp, forward, linkLocal, macOf, newFilterLog, sourceFor, type IpAddr, type NetState, type OspfSegmentRouter, type SessionInfo } from "@bgp-tycoon/net";
import type { IfaceView, NetView, SessionView, TraceView } from "./netview.ts";

/** A router of the abstract Internet that traceroute shows before reaching a device. */
export interface SyntheticHop {
  v4: number;
  v6: bigint;
  /** One-way latency from the previous hop. */
  latencyUs: number;
}

export interface NetViewOptions {
  /** Per device id: routers shown (in order) just before the device, e.g. an upstream's path to its remote Internet. */
  synthetic?: Readonly<Record<string, readonly SyntheticHop[]>>;
  /** This device's interfaces whose received light is barely above the optic's sensitivity: frames arrive damaged. */
  marginal?: ReadonlySet<string>;
}

/** `birdc show protocols` detail for a session that is not Established. */
export function sessionInfo(info: SessionInfo): string {
  switch (info.code) {
    case "established":
      return "";
    case "noSource":
      return "Socket: Cannot assign requested address";
    case "noRoute":
      return "Socket: No route to host";
    case "timeout":
      return "Socket: Connection timed out";
    case "refused":
      return "Socket: Connection refused";
    case "badPeerAs":
      return info.side === "local" ? `Error: Bad peer AS: ${info.as}` : "Received: Bad peer AS";
    case "waiting":
      return `Neighbor address ${formatIp(info.addr)} not reachable`;
    case "passive":
      return "";
    case "holdTimer":
      return info.side === "local" ? "Error: Hold timer expired" : "Received: Hold timer expired";
    case "disabled":
      return info.side === "local" ? "" : "Received: Administrative shutdown";
    case "limit":
      // BIRD's bgp_shutdown: a receive/import limit sends Cease 1, an export limit Cease 4 (restart) or 2 (disable).
      if (info.side === "local") return "Automatic shutdown: Route limit exceeded";
      if (info.dir !== "export") return "Received: Maximum number of prefixes reached";
      return info.action === "restart" ? "Received: Administrative reset" : "Received: Administrative shutdown";
  }
}

/** Router processing time added per answering hop, so directly connected hops do not show 0 ms. */
const PROCESSING_US = 40;

/** `NetView` of device `dev` over a computed network. Methods are lazy; build a new view after recomputing. */
export function netView(net: NetState, dev: string, opts: NetViewOptions = {}): NetView {
  const topology = net.l2.topology;
  const macs = new Map<string, string>();
  topology.devices.forEach((d, di) => d.ifaces.forEach((name, ii) => macs.set(`${d.id}\0${name}`, macOf(di + 1, ii + 1))));
  // A VLAN has its parent's MAC, a bond its first member's.
  for (const [d, list] of net.ifaceState) {
    for (const i of list) {
      const base = i.vlan?.parent ?? i.members?.[0];
      if (base !== undefined) macs.set(`${d}\0${i.name}`, macs.get(`${d}\0${base}`) ?? "00:00:00:00:00:00");
    }
  }
  const macFor = (d: string, iface: string): string => macs.get(`${d}\0${iface}`) ?? "00:00:00:00:00:00";
  const latency = (link: number | null): number => (link === null ? 0 : topology.links[link]!.latencyUs);

  /** One-way latency of the path a reply from `from` takes back to `src`, or null when it does not arrive. */
  const returnUs = (from: string, src: IpAddr | null): number | null => {
    if (src === null) return null;
    if (from === dev) return 0;
    const t = forward(net, from, src);
    if (t.outcome !== "delivered" || t.hops[t.hops.length - 1]!.dev !== dev) return null;
    return t.hops.reduce((sum, h) => sum + latency(h.link), 0);
  };
  const rtt = (us: number): number => Math.round(us) / 1000;

  function trace(dst: IpAddr, from?: IpAddr): TraceView {
    const src = from ?? sourceFor(net, dev, dst);
    const t = forward(net, dev, dst);
    if (t.outcome === "delivered" && t.hops.length === 1) return { outcome: "reached", hops: [{ addr: dst, rttMs: rtt(PROCESSING_US) }] };
    if (t.hops.length === 1) {
      if (t.outcome === "hostUnreachable" && src !== null) return { outcome: "unreachable", hops: [{ addr: src, rttMs: rtt(3_000_000) }] };
      return { outcome: "noRoute", hops: [] };
    }
    const hops: TraceView["hops"] = [];
    // One-way latency to the previous answering point, and of the reply from there back to us.
    let fwdUs = 0;
    let prevBackUs = 0;
    for (let i = 1; i < t.hops.length; i++) {
      const h = t.hops[i]!;
      const back = returnUs(h.dev, src);
      // Synthetic routers sit in front of the device; replies retrace them.
      let synthUs = 0;
      for (const s of opts.synthetic?.[h.dev] ?? []) {
        synthUs += s.latencyUs;
        hops.push({ addr: back === null ? null : afOf(dst) === 4 ? s.v4 : s.v6, rttMs: rtt(fwdUs + synthUs + prevBackUs + synthUs + PROCESSING_US) });
      }
      fwdUs += synthUs + latency(t.hops[i - 1]!.link);
      const last = i === t.hops.length - 1;
      const addr = last && t.outcome === "delivered" ? dst : h.addr;
      hops.push({ addr: back === null ? null : addr, rttMs: back === null ? 0 : rtt(fwdUs + back + synthUs + PROCESSING_US) });
      prevBackUs = (back ?? 0) + synthUs;
    }
    const end = hops[hops.length - 1]!;
    // A blackhole drops silently; a loop runs out of hops; a lost reply looks the same as a lost packet.
    if (end.addr === null || t.outcome === "blackhole" || t.outcome === "ttlExceeded") {
      if (t.outcome === "blackhole" || t.outcome === "delivered" || end.addr === null) hops.pop();
      return { outcome: "timeout", hops };
    }
    const mtuOf = (d: string, iface: string | null) => net.ifaceState.get(d)?.find((x) => x.name === iface)?.mtu ?? 1500;
    const mtus = t.hops.slice(0, -1).map((h, i) => ({ egress: mtuOf(h.dev, h.outIface), ingress: mtuOf(t.hops[i + 1]!.dev, t.hops[i + 1]!.inIface), from: h.addr }));
    return { outcome: t.outcome === "delivered" ? "reached" : "unreachable", hops, mtus };
  }

  return {
    ifaces: (): IfaceView[] =>
      (net.ifaceState.get(dev) ?? []).map((i) => ({
        name: i.name,
        admin: i.admin,
        oper: i.oper,
        mtu: i.mtu,
        addrs: i.addrs,
        mac: macFor(dev, i.name),
        marginal: i.oper && (opts.marginal?.has(i.name) ?? false),
        ...(i.vlan && { kind: "vlan" as const, parent: i.vlan.parent }),
        ...(i.members && { kind: "bond" as const }),
        ...(i.master !== undefined && { master: i.master }),
      })),
    routes: () => net.rib.get(dev) ?? [],
    kernel: () => net.kernel.get(dev) ?? [],
    sessions: (): SessionView[] =>
      net.sessions
        .filter((s) => s.dev === dev)
        .map((s) => ({
          name: s.name,
          state: s.state,
          info: sessionInfo(s.info),
          ...(s.info.code === "limit" && s.info.side === "local" && { limit: { dir: s.info.dir, action: s.info.action, trips: s.info.trips, fresh: s.info.fresh } }),
          ...(s.passive && { passive: true as const }),
          ...(s.dynamic !== undefined && { dynamic: { listener: s.dynamic, peer: s.peer } }),
          ...(s.info.code === "badPeerAs" && { badPeerAs: true as const }),
          ...(s.info.code === "holdTimer" && { holdTimer: true as const }),
          ...(s.flaps > 0 && { flaps: s.flaps }),
          neighborId: s.peerRouterId,
          localAs: s.localAs,
          localAddr: s.localAddr,
          routes: s.families.map((f) => ({ af: f.af, imported: f.imported, filtered: f.filtered, exported: f.exported, preferred: f.preferred, limitHit: f.limitHit, ...(f.addPaths && { addPaths: f.addPaths }) })),
        })),
    ospfNeighbors: () =>
      net.ospfNeighbors
        .filter((n) => n.dev === dev)
        .map((n) => ({ version: n.version, routerId: n.routerId, iface: n.iface, addr: (n.version === 3 && !n.iface.startsWith("vlink") ? linkLocal(macFor(n.neighbor, n.neighborIface)) : n.addr) ?? 0, state: n.state, priority: n.priority, role: n.role })),
    ospfIfaces: () => {
      // OSPFv3 routers know each other by link-local address.
      const ll = (r: OspfSegmentRouter | null): OspfSegmentRouter | null => r && { ...r, addr: linkLocal(macFor(r.dev, r.iface)) };
      return net.ospfIfaces.filter((i) => i.dev === dev).map((i) => (i.version === 2 ? i : { ...i, dr: ll(i.dr), bdr: ll(i.bdr) }));
    },
    ospfLsdb: () => net.ospfLsdb.filter((d) => d.dev === dev),
    ospfProblems: () => net.ospfProblems.filter((p) => p.dev === dev),
    trace,
    rpki: () => net.rpki.filter((s) => s.dev === dev),
    roaTables: () => net.roa.get(dev) ?? new Map(),
    filtered: () => net.filtered.get(dev) ?? [],
    filterLog: () => net.filterLog.get(dev) ?? newFilterLog(),
  };
}
