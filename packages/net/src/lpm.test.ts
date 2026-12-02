import { describe, expect, test } from "bun:test";
import { comparePrefix, formatPrefix, parseIp, parsePrefix, prefixContains, prefixOf, type IpAddr, type Prefix } from "./ip.ts";
import { Lpm } from "./lpm.ts";

const p = (s: string): Prefix => parsePrefix(s)!;
const ip = (s: string): IpAddr => parseIp(s)!;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("Lpm", () => {
  test("longest match per family", () => {
    const t = new Lpm<string>();
    t.set(p("0.0.0.0/0"), "default4");
    t.set(p("10.0.0.0/8"), "ten");
    t.set(p("10.1.0.0/16"), "ten-one");
    t.set(p("10.1.2.3/32"), "host");
    t.set(p("::/0"), "default6");
    t.set(p("2001:db8::/32"), "doc");
    expect(t.lookup(ip("10.1.2.3"))?.value).toBe("host");
    expect(t.lookup(ip("10.1.2.4"))?.value).toBe("ten-one");
    expect(t.lookup(ip("10.2.0.1"))?.value).toBe("ten");
    expect(t.lookup(ip("192.0.2.1"))?.value).toBe("default4");
    expect(formatPrefix(t.lookup(ip("10.2.0.1"))!.prefix)).toBe("10.0.0.0/8");
    expect(t.lookup(ip("2001:db8::1"))?.value).toBe("doc");
    expect(t.lookup(ip("2001:db9::1"))?.value).toBe("default6");
    expect(t.size).toBe(6);
  });
  test("families are separate", () => {
    const t = new Lpm<number>();
    t.set(p("0.0.0.0/0"), 1);
    expect(t.lookup(ip("::1"))).toBeNull();
    t.set(p("::/0"), 2);
    expect(t.lookup(ip("::1"))?.value).toBe(2);
    expect(t.lookup(ip("0.0.0.1"))?.value).toBe(1);
  });
  test("get, replace, delete, entries order", () => {
    const t = new Lpm<number>();
    t.set(p("10.0.0.0/8"), 1);
    t.set(p("10.0.0.0/8"), 2);
    t.set(p("10.0.0.0/16"), 3);
    t.set(p("2001:db8::/32"), 4);
    t.set(p("9.0.0.0/8"), 5);
    expect(t.size).toBe(4);
    expect(t.get(p("10.0.0.0/8"))).toBe(2);
    expect(t.get(p("10.0.0.0/9"))).toBeUndefined();
    expect(t.entries().map((e) => formatPrefix(e.prefix))).toEqual(["9.0.0.0/8", "10.0.0.0/8", "10.0.0.0/16", "2001:db8::/32"]);
    expect(t.delete(p("10.0.0.0/16"))).toBe(true);
    expect(t.delete(p("10.0.0.0/16"))).toBe(false);
    expect(t.lookup(ip("10.0.0.1"))?.value).toBe(2);
    expect(t.size).toBe(3);
  });
  for (const af of [4, 6] as const) {
    test(`randomized against brute force (v${af})`, () => {
      const r = rng(af * 7919);
      const bits = af === 4 ? 32 : 128;
      const rand = (): IpAddr => {
        if (af === 4) return Math.floor(r() * 2 ** 32) >>> 0;
        let v = 0n;
        // cluster addresses so prefixes overlap often
        for (let i = 0; i < 4; i++) v = (v << 32n) | BigInt(i < 2 ? Math.floor(r() * 4) : Math.floor(r() * 2 ** 32));
        return v;
      };
      const t = new Lpm<number>();
      const all: { prefix: Prefix; value: number }[] = [];
      for (let i = 0; i < 400; i++) {
        const len = Math.floor(r() * (bits + 1));
        const prefix = prefixOf(af === 4 ? (Math.floor(r() * 16) << 28) >>> 0 | (Math.floor(r() * 2 ** 28) >>> 0) : rand(), len);
        t.set(prefix, i);
        const existing = all.find((e) => comparePrefix(e.prefix, prefix) === 0);
        if (existing) existing.value = i;
        else all.push({ prefix, value: i });
      }
      for (let i = 0; i < 2000; i++) {
        const a = rand();
        let best: { prefix: Prefix; value: number } | null = null;
        for (const e of all) if (prefixContains(e.prefix, a) && (!best || e.prefix.len > best.prefix.len)) best = e;
        const got = t.lookup(a);
        expect(got?.value ?? null).toBe(best?.value ?? null);
      }
      expect(t.size).toBe(all.length);
    });
  }
});
