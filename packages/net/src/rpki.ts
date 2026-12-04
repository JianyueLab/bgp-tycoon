import type { Roa, RoaState, RpkiCache } from "./config.ts";
import type { Fib } from "./fib.ts";
import { traceFrom } from "./forward.ts";
import { afOf, prefixCovers, prefixKey, type IpAddr, type Prefix } from "./ip.ts";
import type { L2 } from "./l2.ts";

/** A ROA in a table, with the caches (RPKI session names, in configuration order) that supplied it. */
export interface RoaEntry extends Roa {
  caches: readonly string[];
}

/** One device's ROA tables by name. */
export type RoaDb = ReadonlyMap<string, { af: 4 | 6; roas: readonly RoaEntry[] }>;

/**
 * What a router still holds from a cache it synchronised with earlier: the ROAs, session id and serial of its last
 * update, `age` seconds ago. The ROAs stay in the tables while the cache is lost, until `age` reaches its expire time.
 */
export interface RpkiCarry {
  dev: string;
  name: string;
  remote: IpAddr;
  port: number;
  sessionId: number;
  serial: number;
  roas: readonly Roa[];
  age: number;
}

/** BIRD's default RPKI expire interval, seconds. */
export const RPKI_EXPIRE = 7200;

/**
 * Why an RPKI cache session is in its state:
 * - `established`: connected and synchronised; the cache's ROAs are in the tables.
 * - `noRoute`: no route to the cache on this device.
 * - `timeout`: packets do not make it to the cache and back.
 * - `refused`: the address answers but serves no RPKI-to-router on that port (TCP RST).
 */
export type RpkiInfo = "established" | "noRoute" | "timeout" | "refused";

export interface RpkiSessionState {
  dev: string;
  name: string;
  remote: IpAddr;
  port: number;
  info: RpkiInfo;
  /** The validator device once established. */
  server: string | null;
  /** RTR session id and serial of the cache once established. */
  sessionId: number | null;
  serial: number | null;
  /** ROAs held per family (0 unless established or stale). */
  records: { 4: number; 6: number };
  /** Lost after an earlier sync, ROAs not yet expired: seconds since the last update. Null otherwise. */
  stale: number | null;
}

export interface RpkiResult {
  sessions: RpkiSessionState[];
  /** Per device with ROA tables: their contents, deduplicated and sorted by prefix, then max length, then AS. */
  dbs: Map<string, RoaDb>;
}

/** RFC 6811 for one origin: covered by no ROA is unknown; valid needs a covering ROA of that AS whose max length allows it. AS 0 never validates. */
export function roaCheck(roas: readonly Roa[], prefix: Prefix, origin: number): RoaState {
  const af = afOf(prefix.addr);
  let covered = false;
  for (const r of roas) {
    if (afOf(r.prefix.addr) !== af || !prefixCovers(r.prefix, prefix)) continue;
    if (origin !== 0 && r.asn === origin && prefix.len <= r.maxLen) return "valid";
    covered = true;
  }
  return covered ? "invalid" : "unknown";
}

/** Validation against the tables of `db` named in `tables` that hold the prefix's family; none of them: unknown. */
export function roaState(db: RoaDb | undefined, tables: readonly string[], prefix: Prefix, origin: number): RoaState {
  const af = afOf(prefix.addr);
  let invalid = false;
  for (const name of tables) {
    const t = db?.get(name);
    if (!t || t.af !== af) continue;
    const s = roaCheck(t.roas, prefix, origin);
    if (s === "valid") return "valid";
    if (s === "invalid") invalid = true;
  }
  return invalid ? "invalid" : "unknown";
}

function compareRoa(a: Roa, b: Roa): number {
  const fa = afOf(a.prefix.addr);
  const fb = afOf(b.prefix.addr);
  if (fa !== fb) return fa - fb;
  if (a.prefix.addr !== b.prefix.addr) return a.prefix.addr < b.prefix.addr ? -1 : 1;
  return a.prefix.len - b.prefix.len || a.maxLen - b.maxLen || a.asn - b.asn;
}

/**
 * RPKI-to-router sessions over the given FIBs (the full ones: a cache usually sits behind BGP routes), and the ROA
 * tables they fill. The connection leaves from the egress interface's address; the cache must route the reply back.
 * `up`: sessions (`dev\0name`) established on an earlier routing pass, by validator device; they stay connected.
 */
export function computeRpki(l2: L2, fibs: ReadonlyMap<string, Fib>, carry?: readonly RpkiCarry[], up?: ReadonlyMap<string, string>): RpkiResult {
  const sessions: RpkiSessionState[] = [];
  const dbs = new Map<string, RoaDb>();
  const sourceOf = (dev: string, egress: string | null, af: 4 | 6): IpAddr | null => {
    const list = (l2.ifaces.get(dev) ?? []).filter((i) => i.admin);
    const pick = (i: (typeof list)[number] | undefined) => i?.addrs.find((a) => afOf(a.addr) === af)?.addr ?? null;
    return pick(list.find((i) => i.name === egress)) ?? list.map(pick).find((a) => a !== null) ?? null;
  };
  const connect = (dev: string, c: RpkiCache): { info: RpkiInfo; server: string | null } => {
    const there = traceFrom(l2, fibs, dev, c.remote);
    const end = there.hops.at(-1)!;
    if (there.outcome !== "delivered") return { info: there.hops.length === 1 ? "noRoute" : "timeout", server: null };
    if (end.dev === dev) return { info: "refused", server: null };
    const src = c.local ?? sourceOf(dev, there.hops[0]!.outIface, afOf(c.remote));
    if (src === null) return { info: "noRoute", server: null };
    const back = traceFrom(l2, fibs, end.dev, src);
    if (back.outcome !== "delivered" || back.hops.at(-1)!.dev !== dev) return { info: "timeout", server: null };
    const srv = l2.configs[end.dev]?.rtrServer;
    if (!srv || srv.port !== c.port) return { info: "refused", server: null };
    return { info: "established", server: end.dev };
  };
  for (const dev of l2.ifaces.keys()) {
    const cfg = l2.configs[dev];
    if (!cfg?.roaTables?.length && !cfg?.rpki?.length) continue;
    const tables = new Map<string, { af: 4 | 6; roas: Map<string, { roa: Roa; caches: string[] }> }>();
    for (const t of cfg.roaTables ?? []) if (!tables.has(t.name)) tables.set(t.name, { af: t.af, roas: new Map() });
    for (const c of cfg.rpki ?? []) {
      const was = up?.get(`${dev}\0${c.name}`);
      const { info, server } = was !== undefined && l2.configs[was]?.rtrServer ? { info: "established" as const, server: was } : connect(dev, c);
      const srv = server === null ? null : l2.configs[server]!.rtrServer!;
      // A lost cache's ROAs from its last update stay until they expire.
      const kept = srv ? null : (carry?.find((k) => k.dev === dev && k.name === c.name && k.remote === c.remote && k.port === c.port && k.age < (c.expire ?? RPKI_EXPIRE)) ?? null);
      const roas = srv?.roas ?? kept?.roas ?? [];
      const records = { 4: 0, 6: 0 };
      for (const r of roas) records[afOf(r.prefix.addr)]++;
      for (const { af, table } of c.tables) {
        const t = tables.get(table);
        if (!t || t.af !== af) continue;
        for (const r of roas) {
          if (afOf(r.prefix.addr) !== af) continue;
          const key = `${prefixKey(r.prefix)}-${r.maxLen}-${r.asn}`;
          const e = t.roas.get(key);
          if (!e) t.roas.set(key, { roa: r, caches: [c.name] });
          else if (!e.caches.includes(c.name)) e.caches.push(c.name);
        }
      }
      const held = srv ?? kept;
      sessions.push({ dev, name: c.name, remote: c.remote, port: c.port, info, server, sessionId: held?.sessionId ?? null, serial: held?.serial ?? null, records, stale: kept?.age ?? null });
    }
    const entries = (t: { roas: Map<string, { roa: Roa; caches: string[] }> }): RoaEntry[] =>
      [...t.roas.values()].map((e) => ({ prefix: e.roa.prefix, maxLen: e.roa.maxLen, asn: e.roa.asn, caches: e.caches })).sort(compareRoa);
    dbs.set(dev, new Map([...tables].map(([name, t]) => [name, { af: t.af, roas: entries(t) }])));
  }
  return { sessions, dbs };
}
