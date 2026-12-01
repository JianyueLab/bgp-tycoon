import { containsPrefix, formatPrefix, IpError, ipAdd, maxLen, type IpAddr, type Prefix } from "./ip.ts";

/** Prefix as a bigint half-open range [lo, hi). */
function range(p: Prefix): [bigint, bigint] {
  const lo = BigInt(p.v);
  return [lo, lo + (1n << BigInt(maxLen(p.af) - p.len))];
}

/** Deterministic sequential carving of link and loopback prefixes from one block. */
export class Allocator {
  readonly #block: Prefix;
  /** Used ranges, sorted by start, non-overlapping. */
  #used: [bigint, bigint][] = [];

  constructor(block: Prefix) {
    this.#block = { ...block };
  }

  get block(): Prefix {
    return { ...this.#block };
  }

  /** Lowest free aligned prefix of length `len`. */
  next(len: number): Prefix {
    const af = this.#block.af;
    if (!Number.isInteger(len) || len < this.#block.len || len > maxLen(af)) throw new IpError(`cannot carve /${len} from ${formatPrefix(this.#block)}`);
    const size = 1n << BigInt(maxLen(af) - len);
    const [, end] = range(this.#block);
    let cand = BigInt(this.#block.v);
    for (const [lo, hi] of this.#used) {
      if (cand + size <= lo) break;
      if (hi > cand) cand = ((hi + size - 1n) / size) * size;
    }
    if (cand + size > end) throw new IpError("exhausted");
    const p: Prefix = af === 4 ? { af, v: Number(cand), len } : { af, v: cand, len };
    this.#mark(range(p));
    return p;
  }

  /** Mark a specific prefix used. */
  reserve(p: Prefix): void {
    if (!containsPrefix(this.#block, p)) throw new IpError(`${formatPrefix(p)} is outside ${formatPrefix(this.#block)}`);
    const [lo, hi] = range(p);
    if (this.#used.some(([ulo, uhi]) => lo < uhi && ulo < hi)) throw new IpError(`${formatPrefix(p)} overlaps an allocated prefix`);
    this.#mark([lo, hi]);
  }

  #mark(r: [bigint, bigint]): void {
    const i = this.#used.findIndex(([lo]) => lo > r[0]);
    this.#used.splice(i < 0 ? this.#used.length : i, 0, r);
  }
}

/** Both addresses of a /31 or /127. */
export function linkPair(p: Prefix): [IpAddr, IpAddr] {
  if (p.len !== maxLen(p.af) - 1) throw new IpError(`link prefix must be /31 or /127: ${formatPrefix(p)}`);
  const first: IpAddr = p.af === 4 ? { af: 4, v: p.v } : { af: 6, v: p.v };
  return [first, ipAdd(first, 1)];
}

/** fe80::/64 with a deterministic 64-bit interface identifier derived from `seed` (splitmix64). */
export function linkLocal(seed: number): IpAddr {
  const M = (1n << 64n) - 1n;
  let z = (BigInt(Math.trunc(seed)) * 0x9e3779b97f4a7c15n + 0x9e3779b97f4a7c15n) & M;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M;
  z ^= z >> 31n;
  return { af: 6, v: (0xfe80n << 112n) | z };
}
