import { expect, test } from "bun:test";
import { createLimiter } from "./limits.ts";

test("allows max hits per window, then rejects until the window passes", () => {
  let t = 1_000_000;
  const lim = createLimiter({ max: 10, windowMs: 600_000, now: () => t });
  for (let i = 0; i < 10; i++) expect(lim.hit("a").ok).toBe(true);
  const r = lim.hit("a");
  expect(r.ok).toBe(false);
  expect(r.retryAfterMs).toBeGreaterThan(0);
  expect(r.retryAfterMs).toBeLessThanOrEqual(600_000);
  expect(lim.hit("b").ok).toBe(true);
  t += 600_000;
  expect(lim.hit("a").ok).toBe(true);
});
