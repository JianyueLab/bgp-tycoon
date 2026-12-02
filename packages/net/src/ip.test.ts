import { describe, expect, test } from "bun:test";
import {
  afOf,
  compareIp,
  comparePrefix,
  createAllocator,
  formatIp,
  formatPrefix,
  hasHostBits,
  ipAdd,
  parseCidr,
  parseIp,
  parseIpv4,
  parseIpv6,
  parsePrefix,
  prefixContains,
  prefixCovers,
  prefixKey,
  prefixOf,
  prefixRangeMatches,
  type Prefix,
} from "./ip.ts";

const p = (s: string): Prefix => {
  const r = parsePrefix(s);
  if (!r) throw new Error(`bad prefix ${s}`);
  return r;
};

describe("IPv4", () => {
  test("parse and format", () => {
    expect(parseIpv4("0.0.0.0")).toBe(0);
    expect(parseIpv4("255.255.255.255")).toBe(0xffffffff);
    expect(parseIpv4("198.51.100.1")).toBe(0xc6336401);
    expect(formatIp(0xc6336401)).toBe("198.51.100.1");
    expect(formatIp(0xffffffff)).toBe("255.255.255.255");
  });
  test("rejections", () => {
    for (const s of ["", "1.2.3", "1.2.3.4.5", "256.1.1.1", "01.2.3.4", "1.2.3.-1", "1..2.3", " 1.2.3.4", "a.b.c.d", "1.2.3.4/24"]) {
      expect(parseIpv4(s)).toBeNull();
    }
  });
});

describe("IPv6", () => {
  test("parse", () => {
    expect(parseIpv6("::")).toBe(0n);
    expect(parseIpv6("::1")).toBe(1n);
    expect(parseIpv6("2001:db8::1")).toBe(0x20010db8000000000000000000000001n);
    expect(parseIpv6("2001:DB8:0:0:0:0:0:1")).toBe(0x20010db8000000000000000000000001n);
    expect(parseIpv6("1::")).toBe(1n << 112n);
    expect(parseIpv6("::ffff:192.0.2.1")).toBe(0xffffc0000201n);
    expect(parseIpv6("1:2:3:4:5:6:7:8")).toBe(0x00010002000300040005000600070008n);
  });
  test("RFC 5952 formatting", () => {
    const cases: [string, string][] = [
      ["2001:0db8:0000:0000:0000:0000:0000:0001", "2001:db8::1"],
      ["2001:db8:0:0:1:0:0:1", "2001:db8::1:0:0:1"], // first of equal runs
      ["2001:db8:0:1:1:1:1:1", "2001:db8:0:1:1:1:1:1"], // single zero group not compressed
      ["2001:0:0:1:0:0:0:1", "2001:0:0:1::1"], // longest run
      ["2001:DB8::AB", "2001:db8::ab"],
      ["0:0:0:0:0:0:0:0", "::"],
      ["0:0:0:0:0:0:0:1", "::1"],
      ["1:0:0:0:0:0:0:0", "1::"],
      ["::ffff:c000:201", "::ffff:192.0.2.1"],
      ["2001:db8:ffff::", "2001:db8:ffff::"],
    ];
    for (const [input, out] of cases) {
      const v = parseIpv6(input);
      expect(v).not.toBeNull();
      expect(formatIp(v!)).toBe(out);
    }
  });
  test("rejections", () => {
    for (const s of [
      "",
      ":",
      ":::",
      "1:::2",
      "1::2::3",
      "1:2:3:4:5:6:7:8:9",
      "1:2:3:4:5:6:7",
      "1:2:3:4:5:6:7::8",
      "12345::",
      "g::1",
      ":1::",
      "1::2:",
      "fe80::1%eth0",
      "::1.2.3",
      "1.2.3.4::",
      "::ffff:256.0.0.1",
      "2001:db8::/32",
    ]) {
      expect(parseIpv6(s)).toBeNull();
    }
  });
});

describe("parseIp / family", () => {
  test("dispatch", () => {
    expect(parseIp("10.0.0.1")).toBe(0x0a000001);
    expect(parseIp("::1")).toBe(1n);
    expect(parseIp("nope")).toBeNull();
    expect(afOf(1)).toBe(4);
    expect(afOf(1n)).toBe(6);
  });
  test("ordering puts v4 before v6", () => {
    expect(compareIp(5, 1n)).toBeLessThan(0);
    expect(compareIp(1n, 5)).toBeGreaterThan(0);
    expect(compareIp(1, 2)).toBeLessThan(0);
    expect(compareIp(3n, 3n)).toBe(0);
  });
  test("ipAdd", () => {
    expect(ipAdd(parseIp("10.0.0.255")!, 1)).toBe(parseIp("10.0.1.0")!);
    expect(ipAdd(parseIp("2001:db8::ffff")!, 1)).toBe(parseIp("2001:db8::1:0")!);
  });
});

describe("prefixes", () => {
  test("parse and host bits", () => {
    expect(parsePrefix("203.0.113.0/24")).toEqual({ addr: 0xcb007100, len: 24 });
    expect(parsePrefix("203.0.113.1/24")).toBeNull();
    expect(parseCidr("203.0.113.1/24")).toEqual({ addr: 0xcb007101, len: 24 });
    expect(hasHostBits(0xcb007101, 24)).toBe(true);
    expect(hasHostBits(0xcb007100, 24)).toBe(false);
    expect(prefixOf(0xcb007101, 24)).toEqual({ addr: 0xcb007100, len: 24 });
    expect(parsePrefix("0.0.0.0/0")).toEqual({ addr: 0, len: 0 });
    expect(parsePrefix("10.0.0.0/33")).toBeNull();
    expect(parsePrefix("10.0.0.0")).toBeNull();
    expect(parsePrefix("10.0.0.0/08")).toBeNull();
    expect(parsePrefix("2001:db8::/32")).toEqual({ addr: 0x20010db8n << 96n, len: 32 });
    expect(parsePrefix("2001:db8::1/32")).toBeNull();
    expect(parsePrefix("::/129")).toBeNull();
    expect(formatPrefix(p("2001:db8:100::/48"))).toBe("2001:db8:100::/48");
    expect(formatPrefix(p("128.0.0.0/1"))).toBe("128.0.0.0/1");
    expect(prefixOf(parseIp("2001:db8::1")!, 127)).toEqual(p("2001:db8::/127"));
    expect(prefixOf(0xffffffff, 0)).toEqual({ addr: 0, len: 0 });
  });
  test("containment", () => {
    expect(prefixContains(p("10.0.0.0/8"), parseIp("10.255.0.1")!)).toBe(true);
    expect(prefixContains(p("10.0.0.0/8"), parseIp("11.0.0.1")!)).toBe(false);
    expect(prefixContains(p("0.0.0.0/0"), 0xffffffff)).toBe(true);
    expect(prefixContains(p("0.0.0.0/0"), 1n)).toBe(false);
    expect(prefixContains(p("::/0"), 1n)).toBe(true);
    expect(prefixCovers(p("10.0.0.0/8"), p("10.1.0.0/16"))).toBe(true);
    expect(prefixCovers(p("10.0.0.0/8"), p("10.0.0.0/8"))).toBe(true);
    expect(prefixCovers(p("10.1.0.0/16"), p("10.0.0.0/8"))).toBe(false);
    expect(prefixCovers(p("2001:db8::/32"), p("2001:db8:100::/48"))).toBe(true);
    expect(prefixCovers(p("::/0"), p("0.0.0.0/0"))).toBe(false);
  });
  test("ordering and keys", () => {
    const list = ["2001:db8::/32", "10.0.0.0/16", "10.0.0.0/8", "9.0.0.0/8", "::/0"].map(p);
    list.sort(comparePrefix);
    expect(list.map(formatPrefix)).toEqual(["9.0.0.0/8", "10.0.0.0/8", "10.0.0.0/16", "::/0", "2001:db8::/32"]);
    expect(prefixKey({ addr: 0x0a000000, len: 8 })).not.toBe(prefixKey({ addr: 0x0a000000n, len: 8 }));
    expect(prefixKey(p("10.0.0.0/8"))).toBe(prefixKey({ addr: 0x0a000000, len: 8 }));
  });
  test("prefix ranges", () => {
    const r = { prefix: p("203.0.113.0/24"), ge: 24, le: 32 };
    expect(prefixRangeMatches(r, p("203.0.113.0/24"))).toBe(true);
    expect(prefixRangeMatches(r, p("203.0.113.128/25"))).toBe(true);
    expect(prefixRangeMatches(r, p("203.0.112.0/23"))).toBe(false);
    expect(prefixRangeMatches({ prefix: p("203.0.113.0/24"), ge: 24, le: 24 }, p("203.0.113.0/25"))).toBe(false);
    expect(prefixRangeMatches({ prefix: p("0.0.0.0/0"), ge: 0, le: 32 }, p("2001:db8::/32"))).toBe(false);
  });
});

describe("allocator", () => {
  test("/31 point-to-point blocks", () => {
    const a = createAllocator(p("198.51.100.0/24"));
    expect(formatPrefix(a.next(31))).toBe("198.51.100.0/31");
    expect(formatPrefix(a.next(31))).toBe("198.51.100.2/31");
    expect(formatPrefix(a.next(30))).toBe("198.51.100.4/30");
    expect(formatPrefix(a.next(31))).toBe("198.51.100.8/31");
    expect(formatPrefix(a.next(29))).toBe("198.51.100.16/29");
  });
  test("/127 blocks", () => {
    const a = createAllocator(p("2001:db8:ffff::/64"));
    expect(formatPrefix(a.next(127))).toBe("2001:db8:ffff::/127");
    expect(formatPrefix(a.next(127))).toBe("2001:db8:ffff::2/127");
    expect(formatPrefix(a.next(64 + 1))).toBe("2001:db8:ffff:0:8000::/65");
  });
  test("exhaustion and bad lengths throw", () => {
    const a = createAllocator(p("10.0.0.0/30"));
    a.next(31);
    a.next(31);
    expect(() => a.next(31)).toThrow();
    expect(() => createAllocator(p("10.0.0.0/30")).next(29)).toThrow();
    expect(() => createAllocator(p("10.0.0.0/30")).next(33)).toThrow();
  });
});
