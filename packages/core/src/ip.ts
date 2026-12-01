/** Dual-stack addresses: IPv4 as an unsigned 32-bit `number`, IPv6 as an unsigned 128-bit `bigint`. */

export type Af = 4 | 6;
export type IpAddr = { af: 4; v: number } | { af: 6; v: bigint };
/** Network address with host bits zeroed. */
export type Prefix = { af: 4; v: number; len: number } | { af: 6; v: bigint; len: number };

export class IpError extends Error {
  override name = "IpError";
}

const MAX6 = (1n << 128n) - 1n;

export function maxLen(af: Af): 32 | 128 {
  return af === 4 ? 32 : 128;
}

function parseV4(text: string): number | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  let v = 0;
  for (const p of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    v = v * 256 + n;
  }
  return v;
}

function parseV6(text: string): bigint | null {
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const groupsOf = (s: string, allowV4: boolean): number[] | null => {
    if (s === "") return [];
    const parts = s.split(":");
    const out: number[] = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]!;
      if (allowV4 && i === parts.length - 1 && p.includes(".")) {
        const v4 = parseV4(p);
        if (v4 === null) return null;
        out.push(v4 >>> 16, v4 & 0xffff);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(p)) return null;
        out.push(parseInt(p, 16));
      }
    }
    return out;
  };
  let groups: number[];
  if (halves.length === 2) {
    const head = groupsOf(halves[0]!, false);
    const tail = groupsOf(halves[1]!, true);
    if (!head || !tail || head.length + tail.length > 7) return null;
    groups = [...head, ...new Array<number>(8 - head.length - tail.length).fill(0), ...tail];
  } else {
    const all = groupsOf(text, true);
    if (!all || all.length !== 8) return null;
    groups = all;
  }
  let v = 0n;
  for (const g of groups) v = (v << 16n) | BigInt(g);
  return v;
}

export function parseIp(text: string): IpAddr {
  if (text.includes(":")) {
    const v = parseV6(text);
    if (v !== null) return { af: 6, v };
  } else {
    const v = parseV4(text);
    if (v !== null) return { af: 4, v };
  }
  throw new IpError(`invalid IP address: ${JSON.stringify(text)}`);
}

export function formatIp(a: IpAddr): string {
  if (a.af === 4) return [a.v >>> 24, (a.v >>> 16) & 255, (a.v >>> 8) & 255, a.v & 255].join(".");
  const g: number[] = [];
  for (let i = 7; i >= 0; i--) g.push(Number((a.v >> BigInt(i * 16)) & 0xffffn));
  // Longest run of two or more zero groups; the first wins a tie (RFC 5952 4.2.3).
  let best = -1;
  let bestLen = 1;
  for (let i = 0; i < 8; ) {
    if (g[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && g[j] === 0) j++;
    if (j - i > bestLen) {
      best = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = (xs: number[]) => xs.map((x) => x.toString(16)).join(":");
  if (best < 0) return hex(g);
  return `${hex(g.slice(0, best))}::${hex(g.slice(best + bestLen))}`;
}

function checkLen(af: Af, len: number): void {
  if (!Number.isInteger(len) || len < 0 || len > maxLen(af)) throw new IpError(`invalid prefix length ${len} for IPv${af}`);
}

function mask4(len: number): number {
  return len === 0 ? 0 : (0xffffffff << (32 - len)) >>> 0;
}

function mask6(len: number): bigint {
  return MAX6 ^ ((1n << BigInt(128 - len)) - 1n);
}

export function prefixOf(a: IpAddr, len: number): Prefix {
  checkLen(a.af, len);
  return a.af === 4 ? { af: 4, v: (a.v & mask4(len)) >>> 0, len } : { af: 6, v: a.v & mask6(len), len };
}

export function parsePrefix(text: string, opts: { normalize?: boolean } = {}): Prefix {
  const slash = text.indexOf("/");
  const lenText = slash < 0 ? "" : text.slice(slash + 1);
  if (!/^(0|[1-9][0-9]{0,2})$/.test(lenText)) throw new IpError(`invalid prefix: ${JSON.stringify(text)}`);
  const a = parseIp(text.slice(0, slash));
  const p = prefixOf(a, Number(lenText));
  if (!opts.normalize && p.v !== a.v) throw new IpError(`prefix has host bits set: ${text}`);
  return p;
}

export function formatPrefix(p: Prefix): string {
  return `${formatIp(p as IpAddr)}/${p.len}`;
}

export function containsIp(p: Prefix, a: IpAddr): boolean {
  if (p.af !== a.af) return false;
  return prefixOf(a, p.len).v === p.v;
}

export function containsPrefix(outer: Prefix, inner: Prefix): boolean {
  if (outer.af !== inner.af || outer.len > inner.len) return false;
  return containsIp(outer, inner as IpAddr);
}

export function ipEquals(a: IpAddr, b: IpAddr): boolean {
  return a.af === b.af && a.v === b.v;
}

export function prefixEquals(a: Prefix, b: Prefix): boolean {
  return a.af === b.af && a.v === b.v && a.len === b.len;
}

export function compareIp(a: IpAddr, b: IpAddr): number {
  if (a.af !== b.af) return a.af - b.af;
  return a.v < b.v ? -1 : a.v > b.v ? 1 : 0;
}

export function comparePrefix(a: Prefix, b: Prefix): number {
  return compareIp(a as IpAddr, b as IpAddr) || a.len - b.len;
}

export function ipAdd(a: IpAddr, n: number): IpAddr {
  if (!Number.isSafeInteger(n)) throw new IpError(`invalid offset ${n}`);
  if (a.af === 4) {
    const v = a.v + n;
    if (v < 0 || v > 0xffffffff) throw new IpError(`IPv4 overflow: ${formatIp(a)} + ${n}`);
    return { af: 4, v };
  }
  const v = a.v + BigInt(n);
  if (v < 0n || v > MAX6) throw new IpError(`IPv6 overflow: ${formatIp(a)} + ${n}`);
  return { af: 6, v };
}

const LL4 = prefixOf({ af: 4, v: 0xa9fe0000 }, 16);
const LL6 = prefixOf({ af: 6, v: 0xfe80n << 112n }, 10);

export function isLinkLocal(a: IpAddr): boolean {
  return containsIp(a.af === 4 ? LL4 : LL6, a);
}
