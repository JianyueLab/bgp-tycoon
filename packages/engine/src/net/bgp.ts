import {
  compareIp, comparePrefix, formatIp, formatPrefix, ipEquals, isLinkLocal, type Af, type BgpAttrs, type Channel, type IpAddr, type Prefix, type RouteAttrs,
} from "@bgp-tycoon/core";
import { baseRoute } from "./connected.ts";
import { bestNonBgp, usable, type TableRow } from "./fib.ts";
import { runFilter, type RouterCtx } from "./filter.ts";
import { resolve, type Igp } from "./igp.ts";
import type { Topology } from "./l2.ts";
import type { BgpLink, RouterEnd } from "./sessions.ts";

/** Rounds per prefix before it is reported as oscillating (decision 9). */
export const ROUND_CAP = 64;
/** Interface name the transparent route server gives the routes it learns; it forwards nothing. */
const RS_IFACE = "lan";

/** A BGP speaker: a router, or an IX route server. */
interface Speaker { id: number; router: number | null; rc: RouterCtx; igp: Igp | null; sessions: Sess[]; nonBgp: Record<Af, Map<string, RouteAttrs[]>> }

/** One end of an Established session. Only negotiated families have a channel. */
interface Sess {
  idx: number; speaker: number; peer: number; name: string; channels: Record<Af, Channel | null>;
  ibgp: boolean; localAs: number; neighborAs: number; defaultLocalPref: number;
  /** Address used as `next hop self`, per family. */
  self: Record<Af, IpAddr | null>;
  /** `peerAddr` as table entries show it. */
  peerAddr: IpAddr; from: string; peerRouterId: number;
  /** Shared interface of a single-hop session; next hops must be on a connected network (BIRD `gateway direct`). */
  direct: string | null;
  rrClient: boolean; clusterId: number | null; rsClient: boolean;
  /** Index into the session states, null on the route-server side. */
  state: number | null;
  link: number;
}

export interface BgpResult {
  /** Per router: every table prefix with its candidates and selected route. */
  rows: TableRow[][];
  oscillating: Prefix[];
  /** Per session state index: routes imported / exported per family. */
  counts: Map<number, { imported: Record<Af, number>; exported: Record<Af, number> }>;
  /** Sessions shut down by `import limit`: session state index of the limited end → its link index. */
  limited: Map<number, number>;
}

const ZERO: Record<Af, IpAddr> = { 4: { af: 4, v: 0 }, 6: { af: 6, v: 0n } };

function sameList<T>(a: readonly T[], b: readonly T[], eq: (x: T, y: T) => boolean): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!eq(a[i]!, b[i]!)) return false;
  return true;
}
const eqNum = (x: number, y: number) => x === y;
const eqTuple = (x: readonly number[], y: readonly number[]) => sameList(x, y, eqNum);

function sameBgp(a: BgpAttrs, b: BgpAttrs): boolean {
  return a.localPref === b.localPref && a.med === b.med && a.origin === b.origin && ipEquals(a.nextHop, b.nextHop) && a.fromAsn === b.fromAsn
    && ipEquals(a.fromAddr, b.fromAddr) && a.ibgp === b.ibgp && a.originatorId === b.originatorId && sameList(a.path, b.path, eqNum)
    && sameList(a.clusterList, b.clusterList, eqNum) && sameList(a.communities, b.communities, eqTuple) && sameList(a.largeCommunities, b.largeCommunities, eqTuple);
}

function sameRoute(a: RouteAttrs | null, b: RouteAttrs | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return a.source === b.source && a.proto === b.proto && a.iface === b.iface && a.igpMetric === b.igpMetric && a.blackhole === b.blackhole
    && (a.nextHop === null ? b.nextHop === null : b.nextHop !== null && ipEquals(a.nextHop, b.nextHop))
    && (a.bgp === null ? b.bgp === null : b.bgp !== null && sameBgp(a.bgp, b.bgp));
}

/** BIRD `bgp_get_neighbor`: first AS of the path, the local AS for an empty one. */
function neighborAs(r: RouteAttrs, s: Sess): number {
  return r.bgp!.path[0] ?? s.localAs;
}

/**
 * BGP best path, BIRD order (proto/bgp/attrs.c `bgp_rte_better`; resolvability is checked by the caller):
 * local-pref, AS path length, origin, MED (same neighbour AS only), eBGP over iBGP, IGP metric, router id
 * (originator id for reflected routes), cluster list length, neighbour address.
 */
function better(a: RouteAttrs, sa: Sess, b: RouteAttrs, sb: Sess): boolean {
  const x = a.bgp!;
  const y = b.bgp!;
  if (x.localPref !== y.localPref) return x.localPref > y.localPref;
  if (x.path.length !== y.path.length) return x.path.length < y.path.length;
  if (x.origin !== y.origin) return x.origin < y.origin;
  if (neighborAs(a, sa) === neighborAs(b, sb) && (x.med ?? 0) !== (y.med ?? 0)) return (x.med ?? 0) < (y.med ?? 0);
  if (sa.ibgp !== sb.ibgp) return !sa.ibgp;
  if (a.igpMetric !== b.igpMetric) return a.igpMetric < b.igpMetric;
  const ia = x.originatorId ?? sa.peerRouterId;
  const ib = y.originatorId ?? sb.peerRouterId;
  if (ia !== ib) return ia < ib;
  if (x.clusterList.length !== y.clusterList.length) return x.clusterList.length < y.clusterList.length;
  return compareIp(sa.peerAddr, sb.peerAddr) < 0;
}

/** Address of `af` on a router end: the session address, the shared interface's, or the loopback (MP-BGP next hop). */
function selfAddr(topo: Topology, e: RouterEnd, af: Af): IpAddr | null {
  if (e.localAddr.af === af) return e.localAddr;
  if (e.direct !== null) {
    const i = topo.iface(e.router, e.direct);
    return (af === 4 ? i?.v4?.addr : i?.v6?.addr) ?? null;
  }
  if (e.proto.sourceAddress?.af === af) return e.proto.sourceAddress;
  const r = topo.world.routers[e.router]!;
  return af === 4 ? r.loopback4 : r.loopback6;
}

/**
 * Per-router BGP over Established sessions (decisions 8 and 9): per family and prefix, a worklist of speakers.
 * Processing a speaker selects its best route (non-BGP routes win by preference) and exports it on every
 * session through the export filter; a changed import re-queues the receiver. A round is one pass over the
 * queued speakers; after `ROUND_CAP` rounds the prefix is oscillating and the last round's state is kept.
 * `import limit`: sessions over their limit after convergence are shut down and BGP runs again without them,
 * until no further session exceeds its limit. Only the last run's logs are kept, then the shutdown lines.
 */
export function computeBgp(topo: Topology, rcs: readonly RouterCtx[], igps: readonly Igp[], nonBgp: readonly RouteAttrs[][], links: readonly BgpLink[]): BgpResult {
  const marks = rcs.map((rc) => rc.logs.length);
  const down = new Map<number, number>();
  const shutdowns: { router: number; name: string }[] = [];
  for (;;) {
    const res = run(topo, rcs, igps, nonBgp, links, down);
    if (res.limited.size === 0) {
      for (const h of shutdowns) rcs[h.router]!.logs.push(`${h.name}: Route limit exceeded, shutting down`);
      return { rows: res.rows, oscillating: res.oscillating, counts: res.counts, limited: down };
    }
    for (const rc of rcs) rc.logs.length = marks[rc.id]!;
    for (const [state, link] of res.limited) down.set(state, link);
    shutdowns.push(...res.hits);
  }
}

function run(
  topo: Topology, rcs: readonly RouterCtx[], igps: readonly Igp[], nonBgp: readonly RouteAttrs[][], links: readonly BgpLink[], down: ReadonlyMap<number, number>,
): BgpResult & { hits: { router: number; name: string }[] } {
  const world = topo.world;
  const speakers: Speaker[] = rcs.map((rc) => {
    const nb: Record<Af, Map<string, RouteAttrs[]>> = { 4: new Map(), 6: new Map() };
    for (const r of nonBgp[rc.id]!) {
      const key = `${r.net.v}/${r.net.len}`;
      const list = nb[r.net.af].get(key);
      if (list) list.push(r);
      else nb[r.net.af].set(key, [r]);
    }
    return { id: rc.id, router: rc.id, rc, igp: igps[rc.id]!, sessions: [], nonBgp: nb };
  });
  const rsSpeaker = new Map<number, number>();
  for (const ix of world.ixes) {
    if (!ix.routeServer) continue;
    rsSpeaker.set(ix.id, speakers.length);
    const rc: RouterCtx = { id: -1, routerId: ix.routeServer.addr4.v as number, config: null, logs: [], roas: [], maxSteps: 0 };
    speakers.push({ id: speakers.length, router: null, rc, igp: null, sessions: [], nonBgp: { 4: new Map(), 6: new Map() } });
  }

  const sessions: Sess[] = [];
  const downLinks = new Set(down.values());
  links.forEach((l, li) => {
    if (downLinks.has(li)) return;
    const a = l.a;
    const sa = speakers[a.router]!;
    const routerEnd = (e: RouterEnd, peerRouterId: number): Sess => {
      const ch = (af: Af) => (l.families.includes(af) ? e.proto.channels.find((c) => c.af === af) ?? null : null);
      const rrClient = l.ibgp && e.proto.rrClient;
      return {
        idx: sessions.length, speaker: e.router, peer: -1, name: e.proto.name, channels: { 4: ch(4), 6: ch(6) }, ibgp: l.ibgp,
        localAs: e.proto.localAs, neighborAs: e.proto.neighbor.asn, defaultLocalPref: e.proto.defaultLocalPref,
        self: { 4: selfAddr(topo, e, 4), 6: selfAddr(topo, e, 6) }, peerAddr: e.peerAddr, from: formatIp(e.peerAddr), peerRouterId, direct: e.direct,
        rrClient, clusterId: rrClient ? (e.proto.rrClusterId ?? rcs[e.router]!.routerId) : null, rsClient: false, state: e.state, link: li,
      };
    };
    let x: Sess;
    let y: Sess;
    if (l.b.kind === "router") {
      x = routerEnd(a, rcs[l.b.router]!.routerId);
      sessions.push(x);
      y = routerEnd(l.b, rcs[a.router]!.routerId);
      sessions.push(y);
    } else {
      const rs = l.b;
      const ix = world.ixes[rs.ix]!.routeServer!;
      x = routerEnd(a, ix.addr4.v as number);
      sessions.push(x);
      const all: Channel = { af: 4, table: null, import: { kind: "all" }, export: { kind: "all" }, nextHopSelf: false, importLimit: null };
      y = {
        idx: sessions.length, speaker: rsSpeaker.get(rs.ix)!, peer: -1, name: `rs${rs.ix}`,
        channels: { 4: l.families.includes(4) ? all : null, 6: l.families.includes(6) ? { ...all, af: 6 } : null },
        ibgp: false, localAs: rs.asn, neighborAs: rs.memberAsn, defaultLocalPref: 100, self: { 4: ix.addr4, 6: ix.addr6 },
        peerAddr: rs.peerAddr, from: formatIp(rs.peerAddr), peerRouterId: rcs[a.router]!.routerId, direct: RS_IFACE, rrClient: false, clusterId: null, rsClient: true, state: null, link: li,
      };
      sessions.push(y);
    }
    x.peer = y.idx;
    y.peer = x.idx;
    sa.sessions.push(x);
    speakers[y.speaker]!.sessions.push(y);
  });
  // A speaker's sessions in protocol order (states are indexed in router, protocol order).
  for (const s of speakers) s.sessions.sort((p, q) => (p.state ?? p.idx) - (q.state ?? q.idx));

  const counts = new Map<number, { imported: Record<Af, number>; exported: Record<Af, number> }>();
  for (const s of sessions) if (s.state !== null) counts.set(s.state, { imported: { 4: 0, 6: 0 }, exported: { 4: 0, 6: 0 } });
  const rows: TableRow[][] = rcs.map(() => []);
  const oscillating: Prefix[] = [];

  for (const af of [4, 6] as const) {
    // Prefixes with a non-BGP route somewhere, with the speakers that have one.
    const universe = new Map<string, { prefix: Prefix; origins: number[] }>();
    for (const s of speakers) {
      for (const [k, list] of s.nonBgp[af]) {
        const u = universe.get(k);
        if (u) u.origins.push(s.id);
        else universe.set(k, { prefix: list[0]!.net, origins: [s.id] });
      }
    }
    const prefixes = [...universe.entries()].sort((p, q) => comparePrefix(p[1].prefix, q[1].prefix));
    for (const [key, { prefix, origins }] of prefixes) {
      const adjIn = new Map<number, RouteAttrs>();
      const sent = new Map<number, RouteAttrs>();
      const best = new Map<number, { route: RouteAttrs; src: Sess | null } | null>();
      let dirty = new Set<number>(origins);
      // `print` output and filter errors of the last evaluation per session and direction; earlier rounds' are dropped.
      const filterLogs = new Map<string, { rc: RouterCtx; lines: string[] }>();

      const exportRoute = (sp: Speaker, sess: Sess, b: { route: RouteAttrs; src: Sess | null } | null): RouteAttrs | null => {
        const lines: string[] = [];
        filterLogs.set(`x${sess.idx}`, { rc: sp.rc, lines });
        const ch = sess.channels[af]!;
        const self = sess.self[af];
        if (b === null || self === null || b.src === sess) return null;
        const { route, src } = b;
        // Route reflection (RFC 4456; BIRD `bgp_preexport`).
        if (src && src.ibgp && sess.ibgp && src.localAs === sess.localAs) {
          if (!sess.rrClient && !src.rrClient) return null;
          if (sess.clusterId !== null && route.bgp!.clusterList.includes(sess.clusterId)) return null;
        }
        // Decision 8: a non-BGP route gets default BGP attributes before the export filter.
        const preBgp: BgpAttrs = route.bgp ?? {
          path: [], localPref: sess.defaultLocalPref, med: null, origin: 0, nextHop: self, communities: [], largeCommunities: [],
          fromAsn: 0, fromAddr: route.nextHop ?? ZERO[af], ibgp: false, originatorId: null, clusterList: [],
        };
        const pre: RouteAttrs = route.bgp ? route : { ...route, bgp: preBgp };
        const out = runFilter(sp.rc, sess.name, ch.export, pre, lines);
        if (!out) return null;
        const o = out.bgp!;
        const transparent = sess.ibgp || sess.rsClient;
        // BIRD `bgp_update_next_hop_ip`: next hop self, keep, then the route's gateway, else self.
        const fresh = !ipEquals(o.nextHop, preBgp.nextHop);
        const keep = (): boolean => {
          if (sess.rrClient && src?.ibgp) return true;
          if (fresh) return true;
          if (o.nextHop.af !== af) return false;
          if (sess.ibgp && !ipEquals(o.nextHop, ZERO[af])) return true;
          return sess.direct !== null && src !== null && src.direct === sess.direct;
        };
        const gateway = (): boolean => {
          const gw = route.nextHop;
          if (gw === null || isLinkLocal(gw) || gw.af !== af) return false;
          return sess.ibgp || (sess.direct !== null && sess.direct === route.iface);
        };
        let nextHop: IpAddr;
        if (ch.nextHopSelf) nextHop = self;
        else if (sess.rsClient || ((route.bgp !== null || fresh) && keep())) nextHop = o.nextHop;
        else if (gateway()) nextHop = route.nextHop!;
        else nextHop = self;
        let originatorId = sess.ibgp ? o.originatorId : null;
        let clusterList = sess.ibgp ? o.clusterList : [];
        if (src && src.ibgp && sess.ibgp && src.localAs === sess.localAs) {
          originatorId ??= src.peerRouterId;
          if (src.clusterId !== null) clusterList = [src.clusterId, ...clusterList];
          if (sess.clusterId !== null && sess.clusterId !== src.clusterId) clusterList = [sess.clusterId, ...clusterList];
        }
        return {
          ...baseRoute(prefix, "bgp", ""),
          bgp: {
            path: transparent ? o.path : [sess.localAs, ...o.path],
            // eBGP: local-pref is not sent; MED only when the export filter set it (BIRD: attribute `fresh`).
            localPref: sess.ibgp ? o.localPref : 0,
            med: transparent || o.med !== preBgp.med ? o.med : null,
            origin: o.origin, nextHop, communities: o.communities, largeCommunities: o.largeCommunities,
            fromAsn: 0, fromAddr: ZERO[af], ibgp: false, originatorId, clusterList,
          },
        };
      };

      const importRoute = (sess: Sess, wire: RouteAttrs): RouteAttrs | null => {
        const sp = speakers[sess.speaker]!;
        const lines: string[] = [];
        filterLogs.set(`i${sess.idx}`, { rc: sp.rc, lines });
        const w = wire.bgp!;
        // Loop prevention (BIRD `bgp_decode_attrs`): own AS in the path, own router id as originator, own cluster id.
        if (w.path.includes(sess.localAs)) return null;
        if (sess.ibgp && w.originatorId === sp.rc.routerId) return null;
        if (sess.rrClient && sess.clusterId !== null && w.clusterList.includes(sess.clusterId)) return null;
        const route: RouteAttrs = {
          ...wire, proto: sess.name,
          bgp: {
            ...w, localPref: sess.ibgp ? w.localPref : sess.defaultLocalPref, fromAsn: sess.neighborAs, fromAddr: sess.peerAddr, ibgp: sess.ibgp,
            originatorId: sess.ibgp ? w.originatorId : null, clusterList: sess.ibgp ? w.clusterList : [],
          },
        };
        const r = runFilter(sp.rc, sess.name, sess.channels[af]!.import, route, lines);
        if (!r) return null;
        if (sp.igp === null) return { ...r, nextHop: r.bgp!.nextHop, iface: RS_IFACE, igpMetric: 0 };
        const res = resolve(sp.igp, r.bgp!.nextHop, sess.direct !== null);
        return res ? { ...r, ...res } : { ...r, nextHop: null, iface: null, igpMetric: 0 };
      };

      const select = (sp: Speaker): { route: RouteAttrs; src: Sess | null } | null => {
        const nb = sp.nonBgp[af].get(key);
        const local = nb ? bestNonBgp(nb) : null;
        if (local) return { route: local, src: null };
        let out: { route: RouteAttrs; src: Sess } | null = null;
        for (const s of sp.sessions) {
          const r = adjIn.get(s.idx);
          if (r && usable(r) && (out === null || better(r, s, out.route, out.src))) out = { route: r, src: s };
        }
        return out;
      };

      let round = 0;
      while (dirty.size > 0 && round < ROUND_CAP) {
        round++;
        const cur = [...dirty].sort((p, q) => p - q);
        dirty = new Set();
        for (const id of cur) {
          const sp = speakers[id]!;
          const b = select(sp);
          const old = best.get(id);
          if (old !== undefined && old?.route === b?.route) continue;
          best.set(id, b);
          for (const sess of sp.sessions) {
            if (!sess.channels[af]) continue;
            const out = exportRoute(sp, sess, b);
            if (sameRoute(out, sent.get(sess.idx) ?? null)) continue;
            if (out) sent.set(sess.idx, out);
            else sent.delete(sess.idx);
            const peer = sessions[sess.peer]!;
            const imp = out && importRoute(peer, out);
            if (!out) filterLogs.delete(`i${peer.idx}`);
            if (sameRoute(imp, adjIn.get(peer.idx) ?? null)) continue;
            if (imp) adjIn.set(peer.idx, imp);
            else adjIn.delete(peer.idx);
            dirty.add(peer.speaker);
          }
        }
      }
      if (dirty.size > 0) {
        oscillating.push(prefix);
        for (const id of [...dirty].sort((p, q) => p - q)) speakers[id]!.rc.logs.push(`BGP: ${formatPrefix(prefix)} did not converge in ${ROUND_CAP} rounds (oscillating)`);
      }
      for (const { rc, lines } of filterLogs.values()) rc.logs.push(...lines);

      for (const [idx] of sent) {
        const st = sessions[idx]!.state;
        if (st !== null) counts.get(st)!.exported[af]++;
      }
      const touched = new Set(origins);
      for (const [idx] of adjIn) {
        const s = sessions[idx]!;
        touched.add(s.speaker);
        if (s.state !== null) counts.get(s.state)!.imported[af]++;
      }
      for (const id of [...touched].sort((p, q) => p - q)) {
        const sp = speakers[id]!;
        if (sp.router === null) continue;
        const routes: TableRow["routes"] = (sp.nonBgp[af].get(key) ?? []).map((route) => ({ route, from: null }));
        for (const s of sp.sessions) {
          const r = adjIn.get(s.idx);
          if (r) routes.push({ route: r, from: s.from });
        }
        rows[sp.router]!.push({ prefix, routes, best: select(sp)?.route ?? null });
      }
    }
  }

  const limited = new Map<number, number>();
  const hits: { router: number; name: string }[] = [];
  for (const s of sessions) {
    if (s.state === null) continue;
    const c = counts.get(s.state)!;
    for (const af of [4, 6] as const) {
      const limit = s.channels[af]?.importLimit ?? null;
      if (limit !== null && c.imported[af] > limit) {
        limited.set(s.state, s.link);
        hits.push({ router: s.speaker, name: s.name });
        break;
      }
    }
  }
  return { rows, oscillating, counts, limited, hits };
}
