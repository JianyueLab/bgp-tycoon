import { describe, expect, test } from "bun:test";
import { dailySeed, utcDate } from "./seed.ts";

describe("dailySeed", () => {
  test("is 16 hex chars and stable", () => {
    const a = dailySeed("s", "2026-12-01");
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(dailySeed("s", "2026-12-01")).toBe(a);
  });

  test("differs per date and per secret", () => {
    const a = dailySeed("s", "2026-12-01");
    expect(dailySeed("s", "2026-12-02")).not.toBe(a);
    expect(dailySeed("t", "2026-12-01")).not.toBe(a);
  });
});

describe("utcDate", () => {
  test("uses UTC day boundaries", () => {
    expect(utcDate(Date.parse("2026-12-01T23:59:59Z"))).toBe("2026-12-01");
    expect(utcDate(Date.parse("2026-12-02T00:00:00Z"))).toBe("2026-12-02");
  });
});
