/**
 * M6 Task 1: the RPKI validator feed. Every upstream runs a public RPKI cache on its remote network (RTR, RFC 8210,
 * on port 3323), at host 10 of the prefix only that remote announces. Each morning the caches publish the registry's
 * ROAs as they stood at the end of the previous day, plus the ROAs other networks sign, so a ROA created today reaches
 * routers tomorrow.
 */
import { afOf, comparePrefix, formatIp, parseIp, parsePrefix, prefixKey, type IpAddr, type NetMemory, type NetState, type Prefix, type Roa } from "@bgp-tycoon/net";
import { regenerateFilters } from "../registry/filters.ts";
import type { GameState, RpkiHeld } from "../state.ts";
import type { UpstreamSpec, WorldNames } from "../world/names.ts";

/** TCP port of the upstreams' RPKI caches (the usual RTR port of validators such as Routinator). */
export const RTR_PORT = 3323;
/** Host number of the cache inside the upstream's own prefix. */
const RTR_HOST = 10;

const pfx = (s: string): Prefix => parsePrefix(s)!;
const hostOf = (net: string, n: number): IpAddr => {
  const p = pfx(net);
  return typeof p.addr === "number" ? p.addr + n : p.addr + BigInt(n);
};

/** Address of upstream `u`'s RPKI cache, per family. */
export function rtrAddress(u: UpstreamSpec): { v4: string; v6: string } {
  return { v4: formatIp(hostOf(u.specific4, RTR_HOST)), v6: formatIp(hostOf(u.specific6, RTR_HOST)) };
}

/**
 * ROAs other networks sign: each upstream for its own prefixes, and every other IX member for its prefixes (the rest
 * have none, so their routes validate as unknown). The remote Internet's aggregates have no ROA.
 */
export function worldRoas(n: WorldNames): Roa[] {
  const own = (prefix: string, asn: number): Roa => ({ prefix: pfx(prefix), maxLen: pfx(prefix).len, asn });
  return [
    ...n.upstreams.flatMap((u) => [own(u.specific4, u.asn), own(u.specific6, u.asn)]),
    ...n.ix.members.filter((_, i) => i % 2 === 0).flatMap((m) => [own(m.prefix4, m.asn), own(m.prefix6, m.asn)]),
  ];
}

const compareRoa = (a: Roa, b: Roa): number => comparePrefix(a.prefix, b.prefix) || a.maxLen - b.maxLen || a.asn - b.asn;

/** What the caches hand out now: the registry's ROAs (the player's and its customers') and other networks', sorted, without duplicates. */
export function currentRoas(s: GameState): Roa[] {
  const all = [...s.registry.roas.map((r) => ({ prefix: pfx(r.prefix), maxLen: r.maxLen, asn: r.asn })), ...worldRoas(s.names)];
  const seen = new Map<string, Roa>();
  for (const r of all) seen.set(`${prefixKey(r.prefix)}-${r.maxLen}-${r.asn}`, r);
  return [...seen.values()].sort(compareRoa);
}

/**
 * Publishes the feed to every upstream's cache: on day 1, then each morning. The serial goes up when the ROAs change.
 * The cache's addresses sit on the remote's loopback. The upstreams' and route servers' filters validate against the
 * same published set, so they are rebuilt too.
 */
export function publishRpki(s: GameState): void {
  const roas = currentRoas(s);
  for (const u of s.names.upstreams) {
    const d = s.world.ai.find((a) => a.id === u.remote);
    if (!d) continue;
    const lo = d.config.interfaces.find((i) => i.name === "lo");
    const addr = rtrAddress(u);
    for (const a of [parseIp(addr.v4)!, parseIp(addr.v6)!]) {
      if (lo && !lo.addrs.some((x) => x.addr === a)) lo.addrs.push({ addr: a, len: afOf(a) === 4 ? 32 : 128 });
    }
    const prev = d.config.rtrServer;
    const same = prev !== undefined && prev.roas.length === roas.length && prev.roas.every((r, i) => compareRoa(r, roas[i]!) === 0);
    d.config.rtrServer = { port: RTR_PORT, sessionId: prev?.sessionId ?? u.asn & 0xffff, serial: same ? prev.serial : (prev?.serial ?? 0) + 1, roas };
  }
  regenerateFilters(s.world, s.registry);
}

/** A game day, in seconds: how much older a lost cache's ROAs are each morning. */
const DAY_SECONDS = 86_400;

/** What routers still hold from caches they synchronised with, for `computeNet`. */
export function rpkiMemory(s: GameState): NetMemory {
  return { rpkiCarry: s.rpkiCarry.map((h) => ({ ...h, age: h.lostDay === null ? 0 : (s.day - h.lostDay) * DAY_SECONDS })) };
}

/**
 * Records, after each computation, what every router holds: an established cache's current ROAs; a lost cache's
 * last ones (from the day it was lost) until they expire. A cache no longer configured is forgotten.
 */
export function syncRpkiCarry(s: GameState, net: NetState): void {
  const next: RpkiHeld[] = [];
  for (const r of net.rpki) {
    const key = { dev: r.dev, name: r.name, remote: r.remote, port: r.port };
    if (r.info === "established") {
      next.push({ ...key, sessionId: r.sessionId!, serial: r.serial!, roas: net.l2.configs[r.server!]!.rtrServer!.roas, lostDay: null });
      continue;
    }
    const prev = s.rpkiCarry.find((h) => h.dev === r.dev && h.name === r.name && h.remote === r.remote && h.port === r.port);
    if (prev && r.stale !== null) next.push({ ...prev, lostDay: prev.lostDay ?? s.day });
  }
  s.rpkiCarry = next;
}
