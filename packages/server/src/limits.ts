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
}

/** Sliding-window limiter: at most `max` hits per key in any `windowMs`. */
export function createLimiter({ max, windowMs, now }: LimiterOptions): Limiter {
  const hits = new Map<string, number[]>();
  return {
    hit(key) {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((h) => h > t - windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return { ok: false, retryAfterMs: (recent[0] as number) + windowMs - t };
      }
      recent.push(t);
      hits.set(key, recent);
      // Drop idle keys so the map does not grow without bound.
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.every((h) => h <= t - windowMs)) hits.delete(k);
      return { ok: true, retryAfterMs: 0 };
    },
  };
}
