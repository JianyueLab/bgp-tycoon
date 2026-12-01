import { createHmac } from "node:crypto";

/** Seed of the daily challenge: first 16 hex chars of HMAC-SHA256(secret, date). */
export function dailySeed(secret: string, date: string): string {
  return createHmac("sha256", secret).update(date).digest("hex").slice(0, 16);
}

/** UTC calendar date `YYYY-MM-DD` of a millisecond timestamp. */
export function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
