/** xoshiro128** state: four unsigned 32-bit words. Plain data so it survives structuredClone. */
export interface RngState {
  s: [number, number, number, number];
}

export type StreamName = "world" | "events" | "ai";
export type RngStreams = Record<StreamName, RngState>;

/** FNV-1a 32-bit hash of a string. */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function splitmix32(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x9e3779b9) >>> 0;
    let z = x;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
}

export function rngFromState(s: [number, number, number, number]): RngState {
  if (s.every((w) => w === 0)) throw new RangeError("rng: all-zero state");
  return { s: [s[0] >>> 0, s[1] >>> 0, s[2] >>> 0, s[3] >>> 0] };
}

export function rngFromSeed(seed: string): RngState {
  const next = splitmix32(hashString(seed));
  return rngFromState([next(), next(), next(), next()]);
}

export function createStreams(seed: string): RngStreams {
  return {
    world: rngFromSeed(`${seed}:world`),
    events: rngFromSeed(`${seed}:events`),
    ai: rngFromSeed(`${seed}:ai`),
  };
}

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

/** Next unsigned 32-bit output. Mutates `r`. */
export function nextU32(r: RngState): number {
  const s = r.s;
  const result = Math.imul(rotl(Math.imul(s[1], 5) >>> 0, 7), 9) >>> 0;
  const t = (s[1] << 9) >>> 0;
  s[2] = (s[2] ^ s[0]) >>> 0;
  s[3] = (s[3] ^ s[1]) >>> 0;
  s[1] = (s[1] ^ s[2]) >>> 0;
  s[0] = (s[0] ^ s[3]) >>> 0;
  s[2] = (s[2] ^ t) >>> 0;
  s[3] = rotl(s[3], 11);
  return result;
}

/** Uniform integer in [0, n). Rejection sampling, no modulo bias. */
export function randInt(r: RngState, n: number): number {
  if (!Number.isSafeInteger(n) || n <= 0 || n > 0x100000000) throw new RangeError(`randInt: bad bound ${n}`);
  const limit = 0x100000000 - (0x100000000 % n);
  for (;;) {
    const x = nextU32(r);
    if (x < limit) return x % n;
  }
}

/** Uniform integer in [lo, hi]. */
export function randRange(r: RngState, lo: number, hi: number): number {
  return lo + randInt(r, hi - lo + 1);
}

export function pick<T>(r: RngState, items: readonly T[]): T {
  const item = items[randInt(r, items.length)];
  if (item === undefined) throw new RangeError("pick: empty list");
  return item;
}

/** Fisher-Yates shuffle into a new array. */
export function shuffled<T>(r: RngState, items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(r, i + 1);
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
}

/** True with probability permille / 1000. */
export function chance(r: RngState, permille: number): boolean {
  return randInt(r, 1000) < permille;
}
