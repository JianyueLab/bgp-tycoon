export interface LimiterOptions {
  max: number;
  windowMs: number;
  now: () => number;
}

export interface HitResult {
  ok: boolean;
  /** Milliseconds until the next hit is allowed; 0 when `ok`. */
  retryAfterMs: number;
}

export interface Limiter {
  hit(key: string): HitResult;
  /** Number of tracked keys. */
  size(): number;
}

/** Sliding-window limiter: at most `max` hits per key in any `windowMs`. */
export function createLimiter({ max, windowMs, now }: LimiterOptions): Limiter {
  const hits = new Map<string, number[]>();
  let lastSweep = now();
  return {
    hit(key) {
      const t = now();
      // Drop idle keys, at most once per window, so the map does not grow without bound.
      if (t - lastSweep >= windowMs) {
        lastSweep = t;
        for (const [k, v] of hits) if ((v[v.length - 1] as number) <= t - windowMs) hits.delete(k);
      }
      const recent = (hits.get(key) ?? []).filter((h) => h > t - windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return { ok: false, retryAfterMs: (recent[0] as number) + windowMs - t };
      }
      recent.push(t);
      hits.set(key, recent);
      return { ok: true, retryAfterMs: 0 };
    },
    size: () => hits.size,
  };
}
