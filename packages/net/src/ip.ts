/** An IP address: IPv4 as an unsigned 32-bit `number`, IPv6 as a 128-bit `bigint`. */
export type IpAddr = number | bigint;
export type Af = 4 | 6;

/** A network prefix. Host bits are zero (see `prefixOf`). */
export interface Prefix {
  addr: IpAddr;
  len: number;
}

/** Prefixes covered by `prefix` whose length lies in `ge..le` (BIRD `{ge,le}`, `+`, `-`). */
export interface PrefixRange {
  prefix: Prefix;
  ge: number;
  le: number;
}

const V6_ALL = (1n << 128n) - 1n;

export function afOf(a: IpAddr): Af {
  return typeof a === "number" ? 4 : 6;
}

export function bitsOf(af: Af): 32 | 128 {
  return af === 4 ? 32 : 128;
}

export function parseIpv4(s: string): number | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  let v = 0;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    v = v * 256 + n;
  }
  return v;
}

function parseGroups(part: string, allowV4Tail: boolean): number[] | null {
  if (part === "") return [];
  const groups = part.split(":");
  const out: number[] = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i]!;
    if (allowV4Tail && i === groups.length - 1 && g.includes(".")) {
      const v4 = parseIpv4(g);
      if (v4 === null) return null;
      out.push(Math.floor(v4 / 65536), v4 % 65536);
      continue;
    }
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

export function parseIpv6(s: string): bigint | null {
  if (!/^[0-9a-fA-F:.]+$/.test(s)) return null;
  const dbl = s.indexOf("::");
  let groups: number[];
  if (dbl === -1) {
    const g = parseGroups(s, true);
    if (!g || g.length !== 8) return null;
    groups = g;
  } else {
    if (s.indexOf("::", dbl + 1) !== -1) return null;
    const head = parseGroups(s.slice(0, dbl), false);
    const tail = parseGroups(s.slice(dbl + 2), true);
    if (!head || !tail || head.length + tail.length > 7) return null;
    groups = [...head, ...new Array<number>(8 - head.length - tail.length).fill(0), ...tail];
  }
  let v = 0n;
  for (const g of groups) v = (v << 16n) | BigInt(g);
  return v;
}

export function parseIp(s: string): IpAddr | null {
  return s.includes(":") ? parseIpv6(s) : parseIpv4(s);
}

function formatIpv4(v: number): string {
  return `${Math.floor(v / 16777216) % 256}.${Math.floor(v / 65536) % 256}.${Math.floor(v / 256) % 256}.${v % 256}`;
}

function formatIpv6(v: bigint): string {
  if (v >> 32n === 0xffffn) return `::ffff:${formatIpv4(Number(v & 0xffffffffn))}`;
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((v >> BigInt(i * 16)) & 0xffffn));
  let bestStart = -1;
  let bestLen = 1;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = (gs: number[]): string => gs.map((g) => g.toString(16)).join(":");
  if (bestStart === -1) return hex(groups);
  return `${hex(groups.slice(0, bestStart))}::${hex(groups.slice(bestStart + bestLen))}`;
}

/** Formats an address; IPv6 per RFC 5952 (mixed notation for `::ffff:0:0/96`). */
export function formatIp(a: IpAddr): string {
  return typeof a === "number" ? formatIpv4(a) : formatIpv6(a);
}

export function compareIp(a: IpAddr, b: IpAddr): number {
  if (typeof a !== typeof b) return typeof a === "number" ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** `a + n`, wrapping within the family. */
export function ipAdd(a: IpAddr, n: number): IpAddr {
  return typeof a === "number" ? (a + n) >>> 0 : (a + BigInt(n)) & V6_ALL;
}

/** Returns `addr` with all bits after `len` cleared. */
export function maskAddr(addr: IpAddr, len: number): IpAddr {
  if (typeof addr === "number") return len === 0 ? 0 : (addr & ((0xffffffff << (32 - len)) >>> 0)) >>> 0;
  return len === 0 ? 0n : addr & (V6_ALL ^ ((1n << BigInt(128 - len)) - 1n));
}

export function prefixOf(addr: IpAddr, len: number): Prefix {
  return { addr: maskAddr(addr, len), len };
}

export function hasHostBits(addr: IpAddr, len: number): boolean {
  return maskAddr(addr, len) !== addr;
}

/** Parses `addr/len` keeping host bits (interface addresses). */
export function parseCidr(s: string): { addr: IpAddr; len: number } | null {
  const slash = s.indexOf("/");
  if (slash === -1) return null;
  const addr = parseIp(s.slice(0, slash));
  const lenText = s.slice(slash + 1);
  if (addr === null || !/^(0|[1-9]\d{0,2})$/.test(lenText)) return null;
  const len = Number(lenText);
  if (len > bitsOf(afOf(addr))) return null;
  return { addr, len };
}

/** Parses a network prefix; `null` when malformed or host bits are set. */
export function parsePrefix(s: string): Prefix | null {
  const c = parseCidr(s);
  return c && !hasHostBits(c.addr, c.len) ? c : null;
}

export function formatPrefix(p: Prefix): string {
  return `${formatIp(p.addr)}/${p.len}`;
}

export function prefixContains(p: Prefix, addr: IpAddr): boolean {
  return typeof p.addr === typeof addr && maskAddr(addr, p.len) === p.addr;
}

/** True when `inner` lies inside `outer` (or equals it). */
export function prefixCovers(outer: Prefix, inner: Prefix): boolean {
  return inner.len >= outer.len && prefixContains(outer, inner.addr);
}

/** Orders by family, address, then length. */
export function comparePrefix(a: Prefix, b: Prefix): number {
  return compareIp(a.addr, b.addr) || a.len - b.len;
}

export function prefixEq(a: Prefix, b: Prefix): boolean {
  return a.addr === b.addr && a.len === b.len;
}

/** A string key unique per prefix (for maps and sets). */
export function prefixKey(p: Prefix): string {
  return typeof p.addr === "number" ? `4:${p.addr}/${p.len}` : `6:${p.addr.toString(16)}/${p.len}`;
}

export function prefixRangeMatches(r: PrefixRange, p: Prefix): boolean {
  return p.len >= r.ge && p.len <= r.le && prefixCovers(r.prefix, p);
}

export interface Allocator {
  /** Next aligned block of length `len` inside the pool, in address order. Throws when exhausted. */
  next(len: number): Prefix;
}

export function createAllocator(pool: Prefix): Allocator {
  const af = afOf(pool.addr);
  const bits = bitsOf(af);
  const end = af === 4 ? BigInt(pool.addr) + (1n << BigInt(32 - pool.len)) : (pool.addr as bigint) + (1n << BigInt(128 - pool.len));
  let cursor = BigInt(pool.addr);
  return {
    next(len) {
      if (!Number.isInteger(len) || len < pool.len || len > bits) throw new Error(`cannot allocate /${len} from ${formatPrefix(pool)}`);
      const size = 1n << BigInt(bits - len);
      const start = ((cursor + size - 1n) / size) * size;
      if (start + size > end) throw new Error(`${formatPrefix(pool)} exhausted`);
      cursor = start + size;
      return { addr: af === 4 ? Number(start) : start, len };
    },
  };
}
