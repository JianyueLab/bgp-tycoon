import { ipEquals, type Af, type IpAddr, type Protocol } from "@bgp-tycoon/core";
import { connectedFor } from "./connected.ts";
import type { RouterCtx } from "./filter.ts";
import { igpHops, type Igp } from "./igp.ts";
import type { Topology } from "./l2.ts";
import type { SessionState, SessionStateName } from "./types.ts";

export type BgpProto = Extract<Protocol, { kind: "bgp" }>;

/** One end of an Established session on a router. `direct`: the shared interface of a single-hop session. */
export interface RouterEnd { kind: "router"; router: number; proto: BgpProto; localAddr: IpAddr; peerAddr: IpAddr; direct: string | null; state: number }
/** The IX route server end of a member's session; the route server is transparent (RFC 7947). */
export interface RsEnd { kind: "rs"; ix: number; asn: number; localAddr: IpAddr; peerAddr: IpAddr; memberAsn: number }
/** An Established session; `families` are the channels both ends configure. */
export interface BgpLink { a: RouterEnd; b: RouterEnd | RsEnd; families: Af[]; ibgp: boolean }
export interface SessionsResult { states: SessionState[]; links: BgpLink[] }

interface Probe { state: SessionStateName; info: string; peer: { router: number; proto: number } | { rs: number } | null; local: IpAddr | null; direct: string | null; families: Af[] }

const NO_ROUTE = "Socket: No route to host";
const REFUSED = "Socket: Connection refused";

function bgpProtos(rc: RouterCtx): BgpProto[] {
  return (rc.config?.protocols ?? []).filter((p): p is BgpProto => p.kind === "bgp");
}

/**
 * BGP session state for every `protocol bgp` (decision 7). Reasons, first match wins: nobody owns or reaches the
 * neighbour address → Connect, No route to host; the owner has no matching protocol → Active, Connection refused;
 * not directly connected without `multihop` on both ends (or beyond its TTL) → Connect, No route to host; ASN
 * mismatch → Idle, Bad peer AS; password mismatch → Connect, Authentication failed; else Established.
 *
 * Bad peer AS follows BIRD's error classes (proto/bgp/bgp.c `bgp_err_classes`): the end whose `neighbor ... as`
 * is wrong rejects the OPEN and shows `BGP Error: Bad peer AS`; the other end receives the notification and
 * shows `Received: Bad peer AS`. IX route servers (`Ix.routeServer`) answer every member of their IX.
 */
export function computeSessions(topo: Topology, rcs: readonly RouterCtx[], igps: readonly Igp[]): SessionsResult {
  const world = topo.world;
  const protos = rcs.map(bgpProtos);
  const rsAt = (a: IpAddr): number => world.ixes.findIndex((x) => x.routeServer !== null && (ipEquals(x.routeServer.addr4, a) || ipEquals(x.routeServer.addr6, a)));

  /** Local address and shared interface `router` uses towards `p.neighbor`. */
  const endpoint = (router: number, p: BgpProto): { local: IpAddr | null; direct: string | null } => {
    const n = p.neighbor.addr;
    const c = connectedFor(igps[router]!.conn, n);
    const own = topo.owner(n);
    const rs = rsAt(n);
    let direct: string | null = null;
    if (c && own) direct = topo.neighbors(router, c.iface).some((x) => x.router === own.router && x.iface === own.iface) ? c.iface : null;
    else if (c && rs >= 0) direct = topo.iface(router, c.iface)?.ix === rs ? c.iface : null;
    let local = p.sourceAddress;
    if (local === null && direct !== null) local = c!.addr;
    if (local === null) {
      const r = igps[router]!.lpm.lookup(n)?.value;
      const i = r?.iface ? topo.iface(router, r.iface) : undefined;
      local = (n.af === 4 ? i?.v4?.addr : i?.v6?.addr) ?? null;
    }
    return { local, direct };
  };
  const families = (a: BgpProto, b: { channels: { af: Af }[] }): Af[] => ([4, 6] as const).filter((af) => a.channels.some((c) => c.af === af) && b.channels.some((c) => c.af === af));

  const probe = (router: number, p: BgpProto): Probe => {
    const fail = (state: SessionStateName, info: string, peer: Probe["peer"] = null): Probe => ({ state, info, peer, local: null, direct: null, families: [] });
    const n = p.neighbor.addr;
    const own = topo.owner(n);
    const rs = rsAt(n);
    if ((!own && rs < 0) || own?.router === router) return fail("Connect", NO_ROUTE);
    const { local, direct } = endpoint(router, p);
    const fwd = direct !== null ? 1 : own ? igpHops(topo, igps, router, n) : -1;
    if (fwd < 0 || local === null) return fail("Connect", NO_ROUTE);

    if (rs >= 0) {
      const ix = world.ixes[rs]!;
      const server = { localAs: ix.routeServer!.asn, neighborAsn: world.routers[router]!.asn, password: null, channels: [{ af: 4 as Af }, { af: 6 as Af }] };
      // The route server peers with the member's LAN address only.
      if (direct === null || !ipEquals(local, connectedFor(igps[router]!.conn, n)!.addr)) return fail("Active", REFUSED);
      const peer = { rs };
      if (p.neighbor.asn !== server.localAs) return fail("Idle", "BGP Error: Bad peer AS", peer);
      if (server.neighborAsn !== p.localAs) return fail("Idle", "Received: Bad peer AS", peer);
      if (p.password !== server.password) return fail("Connect", "Error: Authentication failed", peer);
      return { state: "Established", info: "", peer, local, direct, families: families(p, server) };
    }

    const s = own!.router;
    const qi = protos[s]!.findIndex((q) => {
      if (!ipEquals(q.neighbor.addr, local)) return false;
      const e = endpoint(s, q);
      return e.local !== null && ipEquals(e.local, n);
    });
    if (qi < 0) return fail("Active", REFUSED);
    const q = protos[s]![qi]!;
    const peer = { router: s, proto: qi };
    if (direct === null) {
      if (p.multihop === null || q.multihop === null) return fail("Connect", NO_ROUTE, peer);
      const back = igpHops(topo, igps, s, local);
      if (back < 0 || fwd > p.multihop || back > q.multihop) return fail("Connect", NO_ROUTE, peer);
    }
    if (p.neighbor.asn !== q.localAs) return fail("Idle", "BGP Error: Bad peer AS", peer);
    if (q.neighbor.asn !== p.localAs) return fail("Idle", "Received: Bad peer AS", peer);
    if (p.password !== q.password) return fail("Connect", "Error: Authentication failed", peer);
    return { state: "Established", info: "", peer, local, direct, families: families(p, q) };
  };

  const probes = rcs.map((rc) => protos[rc.id]!.map((p) => probe(rc.id, p)));
  const states: SessionState[] = [];
  const index = rcs.map(() => [] as number[]);
  for (const rc of rcs) {
    protos[rc.id]!.forEach((p, i) => {
      const pr = probes[rc.id]![i]!;
      const peer = pr.peer;
      index[rc.id]!.push(states.length);
      states.push({
        router: rc.id, proto: p.name,
        peerRouter: peer && "router" in peer ? peer.router : null,
        peerProto: peer && "router" in peer ? protos[peer.router]![peer.proto]!.name : null,
        state: pr.state, info: pr.info, ibgp: p.localAs === p.neighbor.asn, families: pr.families,
        routesImported: { 4: 0, 6: 0 }, routesExported: { 4: 0, 6: 0 },
      });
    });
  }

  const links: BgpLink[] = [];
  for (const rc of rcs) {
    protos[rc.id]!.forEach((p, i) => {
      const pr = probes[rc.id]![i]!;
      if (pr.state !== "Established" || !pr.peer) return;
      const a: RouterEnd = { kind: "router", router: rc.id, proto: p, localAddr: pr.local!, peerAddr: p.neighbor.addr, direct: pr.direct, state: index[rc.id]![i]! };
      const ibgp = p.localAs === p.neighbor.asn;
      if ("rs" in pr.peer) {
        const ix = world.ixes[pr.peer.rs]!;
        links.push({ a, b: { kind: "rs", ix: ix.id, asn: ix.routeServer!.asn, localAddr: p.neighbor.addr, peerAddr: pr.local!, memberAsn: p.localAs }, families: pr.families, ibgp: false });
        return;
      }
      const { router: s, proto: qi } = pr.peer;
      const back = probes[s]![qi]!;
      // Both ends must pick each other (a duplicate protocol on the peer loses); each pair is linked once.
      const mutual = back.state === "Established" && back.peer !== null && "router" in back.peer && back.peer.router === rc.id && back.peer.proto === i;
      if (!mutual) {
        states[a.state] = { ...states[a.state]!, state: "Active", info: REFUSED, families: [] };
        return;
      }
      if (s < rc.id || (s === rc.id && qi < i)) return;
      const q = protos[s]![qi]!;
      const b: RouterEnd = { kind: "router", router: s, proto: q, localAddr: back.local!, peerAddr: q.neighbor.addr, direct: back.direct, state: index[s]![qi]! };
      links.push({ a, b, families: pr.families, ibgp });
    });
  }
  return { states, links };
}
