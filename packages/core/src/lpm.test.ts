import { expect, test } from "bun:test";
import { comparePrefix, containsIp, formatPrefix, parseIp, parsePrefix, type IpAddr, type Prefix } from "./ip.ts";
import { Lpm } from "./lpm.ts";

const P = (t: string) => parsePrefix(t);
const hit = (l: Lpm<string>, a: string) => l.lookup(parseIp(a))?.value;

test("IPv4 longest match", () => {
  const l = new Lpm<string>();
  for (const p of ["0.0.0.0/0", "10.0.0.0/8", "10.1.0.0/16", "10.1.2.0/24"]) l.insert(P(p), p);
  expect(hit(l, "10.1.2.3")).toBe("10.1.2.0/24");
  expect(hit(l, "10.1.9.9")).toBe("10.1.0.0/16");
  expect(hit(l, "10.9.9.9")).toBe("10.0.0.0/8");
  expect(hit(l, "11.0.0.1")).toBe("0.0.0.0/0");
  expect(formatPrefix(l.lookup(parseIp("10.1.2.3"))!.prefix)).toBe("10.1.2.0/24");
  expect(hit(l, "::1")).toBeUndefined();
});

test("IPv6 longest match", () => {
  const l = new Lpm<string>();
  for (const p of ["::/0", "2001:db8::/32", "2001:db8:1::/48", "2001:db8:1::1/128"]) l.insert(P(p), p);
  expect(hit(l, "2001:db8:1::1")).toBe("2001:db8:1::1/128");
  expect(hit(l, "2001:db8:1::2")).toBe("2001:db8:1::/48");
  expect(hit(l, "2001:db8:2::1")).toBe("2001:db8::/32");
  expect(hit(l, "2002::1")).toBe("::/0");
  expect(hit(l, "10.0.0.1")).toBeUndefined();
});

test("remove falls back; exact; replace keeps size; entries order", () => {
  const l = new Lpm<string>();
  for (const p of ["10.1.0.0/16", "2001:db8::/32", "10.0.0.0/8", "0.0.0.0/0"]) l.insert(P(p), p);
  expect(l.size).toBe(4);
  expect(l.remove(P("10.1.0.0/16"))).toBe(true);
  expect(l.remove(P("10.1.0.0/16"))).toBe(false);
  expect(hit(l, "10.1.2.3")).toBe("10.0.0.0/8");
  expect(l.size).toBe(3);
  expect(l.exact(P("10.0.0.0/8"))).toBe("10.0.0.0/8");
  expect(l.exact(P("10.0.0.0/9"))).toBeUndefined();
  l.insert(P("10.0.0.0/8"), "x");
  expect(l.size).toBe(3);
  expect(l.exact(P("10.0.0.0/8"))).toBe("x");
  l.insert(P("9.0.0.0/8"), "9");
  l.insert(P("10.0.0.0/16"), "16");
  expect(l.entries().map((e) => formatPrefix(e.prefix))).toEqual(["0.0.0.0/0", "9.0.0.0/8", "10.0.0.0/8", "10.0.0.0/16", "2001:db8::/32"]);
});

test("randomized against brute force", () => {
  let s = 12345;
  const rnd = () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return s;
  };
  const big = () => (BigInt(rnd()) << 96n) | (BigInt(rnd()) << 64n) | (BigInt(rnd()) << 32n) | BigInt(rnd());
  const narrow4 = () => 0x0a000000 | (rnd() & 0x00ff0fff); // dense space so prefixes nest
  const narrow6 = () => (0x20010db8n << 96n) | (big() & ((0xffn << 80n) | 0xffn));
  const l = new Lpm<number>();
  const ref = new Map<string, { prefix: Prefix; value: number }>();
  for (let i = 0; i < 2000; i++) {
    const v6 = rnd() % 2 === 0;
    const a: IpAddr = v6 ? { af: 6, v: narrow6() } : { af: 4, v: narrow4() };
    const len = v6 ? rnd() % 129 : rnd() % 33;
    const p = parsePrefix(`${formatPrefix({ ...a, len } as Prefix)}`, { normalize: true });
    l.insert(p, i);
    ref.set(formatPrefix(p), { prefix: p, value: i });
  }
  expect(l.size).toBe(ref.size);
  const sorted = [...ref.values()].sort((x, y) => comparePrefix(x.prefix, y.prefix));
  expect(l.entries()).toEqual(sorted);
  for (let i = 0; i < 2000; i++) {
    const a: IpAddr = rnd() % 2 === 0 ? { af: 6, v: narrow6() } : { af: 4, v: narrow4() };
    let best: { prefix: Prefix; value: number } | undefined;
    for (const e of ref.values()) if (containsIp(e.prefix, a) && (!best || e.prefix.len > best.prefix.len)) best = e;
    expect(l.lookup(a)).toEqual(best);
  }
});
