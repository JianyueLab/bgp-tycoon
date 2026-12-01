import { describe, expect, test } from "bun:test";
import {
  compareIp,
  comparePrefix,
  containsIp,
  containsPrefix,
  formatIp,
  formatPrefix,
  ipAdd,
  ipEquals,
  IpError,
  isLinkLocal,
  maxLen,
  parseIp,
  parsePrefix,
  prefixEquals,
  prefixOf,
} from "./ip.ts";

describe("IPv4", () => {
  test("parses a dotted quad", () => {
    expect(parseIp("192.0.2.1")).toEqual({ af: 4, v: 3221225985 });
    expect(parseIp("255.255.255.255")).toEqual({ af: 4, v: 0xffffffff });
  });
  test.each(["256.0.0.1", "1.2.3", "01.2.3.4", "1.2.3.4.5", "", "1.2.3.-4", "1..2.3", " 1.2.3.4"])("rejects %p", (t) => {
    expect(() => parseIp(t)).toThrow(IpError);
  });
});

describe("IPv6", () => {
  const fmt = (t: string) => formatIp(parseIp(t));
  test("RFC 5952 formatting", () => {
    expect(fmt("2001:db8:0:0:1:0:0:1")).toBe("2001:db8::1:0:0:1");
    expect(fmt("2001:0db8:0000:0000:0000:0000:0002:0001")).toBe("2001:db8::2:1");
    expect(fmt("::")).toBe("::");
    expect(fmt("::1")).toBe("::1");
    expect(fmt("2001:db8:0:1:1:1:1:1")).toBe("2001:db8:0:1:1:1:1:1");
    expect(fmt("FE80::1")).toBe("fe80::1");
    expect(fmt("1:0:0:2:0:0:0:3")).toBe("1:0:0:2::3");
  });
  test("embedded IPv4", () => {
    expect(parseIp("::ffff:192.0.2.1")).toEqual(parseIp("::ffff:c000:201"));
  });
  test.each(["2001:db8:::1", "1::2::3", "2001:db8::12345", "1:2:3:4:5:6:7:8:9", "1:2:3:4:5:6:7", ":1::", "g::1", "::1.2.3", "1:2:3:4:5:6:7::8"])(
    "rejects %p",
    (t) => {
      expect(() => parseIp(t)).toThrow(IpError);
    },
  );
});

test("round trip", () => {
  const xs = [
    "0.0.0.0", "10.0.0.1", "192.0.2.1", "198.51.100.255", "203.0.113.7", "255.255.255.255", "172.16.0.1", "100.64.0.1", "1.1.1.1", "8.8.4.4",
    "::", "::1", "2001:db8::1", "fe80::1", "2001:db8::1:0:0:1", "2001:db8:0:1:1:1:1:1", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", "1::", "2001:db8:1:2:3:4:5:6", "::ffff:c000:201",
  ];
  for (const x of xs) expect(formatIp(parseIp(x))).toBe(x);
});

describe("prefixes", () => {
  test("parse and format", () => {
    expect(parsePrefix("10.0.0.0/8")).toEqual({ af: 4, v: 0x0a000000, len: 8 });
    expect(() => parsePrefix("10.0.0.1/8")).toThrow(IpError);
    expect(formatPrefix(parsePrefix("10.0.0.1/8", { normalize: true }))).toBe("10.0.0.0/8");
    expect(() => parsePrefix("10.0.0.0/33")).toThrow(IpError);
    expect(() => parsePrefix("10.0.0.0")).toThrow(IpError);
    expect(() => parsePrefix("10.0.0.0/08")).toThrow(IpError);
    expect(formatPrefix(parsePrefix("2001:db8::/32"))).toBe("2001:db8::/32");
    expect(() => parsePrefix("2001:db8::/129")).toThrow(IpError);
    expect(formatPrefix(parsePrefix("0.0.0.0/0"))).toBe("0.0.0.0/0");
    expect(formatPrefix(parsePrefix("::/0"))).toBe("::/0");
  });
  test("prefixOf", () => {
    expect(formatPrefix(prefixOf(parseIp("10.1.2.3"), 16))).toBe("10.1.0.0/16");
    expect(formatPrefix(prefixOf(parseIp("2001:db8:1:2::5"), 48))).toBe("2001:db8:1::/48");
    expect(formatPrefix(prefixOf(parseIp("1.2.3.4"), 0))).toBe("0.0.0.0/0");
    expect(() => prefixOf(parseIp("1.2.3.4"), 33)).toThrow(IpError);
  });
  test("containment", () => {
    const p8 = parsePrefix("10.0.0.0/8");
    expect(containsIp(p8, parseIp("10.255.0.1"))).toBe(true);
    expect(containsIp(p8, parseIp("11.0.0.0"))).toBe(false);
    expect(containsIp(parsePrefix("0.0.0.0/0"), parseIp("1.2.3.4"))).toBe(true);
    expect(containsIp(parsePrefix("::/0"), parseIp("1.2.3.4"))).toBe(false);
    expect(containsIp(parsePrefix("2001:db8::/32"), parseIp("2001:db8:ffff::1"))).toBe(true);
    expect(containsPrefix(p8, parsePrefix("10.1.0.0/16"))).toBe(true);
    expect(containsPrefix(p8, p8)).toBe(true);
    expect(containsPrefix(parsePrefix("10.1.0.0/16"), p8)).toBe(false);
    expect(containsPrefix(parsePrefix("0.0.0.0/0"), p8)).toBe(true);
    expect(containsPrefix(parsePrefix("::/0"), p8)).toBe(false);
    expect(containsPrefix(parsePrefix("::/0"), parsePrefix("2001:db8::/32"))).toBe(true);
  });
  test("equality", () => {
    expect(ipEquals(parseIp("::1"), parseIp("0::0:1"))).toBe(true);
    expect(ipEquals(parseIp("0.0.0.1"), parseIp("::1"))).toBe(false);
    expect(prefixEquals(parsePrefix("10.0.0.0/8"), parsePrefix("10.0.0.0/8"))).toBe(true);
    expect(prefixEquals(parsePrefix("10.0.0.0/8"), parsePrefix("10.0.0.0/9"))).toBe(false);
  });
});

test("ordering", () => {
  const ips = ["2001:db8::1", "10.0.0.2", "::1", "10.0.0.1", "1.0.0.0"];
  expect(ips.map(parseIp).sort(compareIp).map(formatIp)).toEqual(["1.0.0.0", "10.0.0.1", "10.0.0.2", "::1", "2001:db8::1"]);
  const ps = ["2001:db8::/32", "10.0.0.0/16", "10.0.0.0/8", "::/0", "9.0.0.0/8", "2001:db8::/48"];
  expect(ps.map((p) => parsePrefix(p)).sort(comparePrefix).map(formatPrefix)).toEqual([
    "9.0.0.0/8", "10.0.0.0/8", "10.0.0.0/16", "::/0", "2001:db8::/32", "2001:db8::/48",
  ]);
});

test("ipAdd", () => {
  expect(formatIp(ipAdd(parseIp("10.0.0.255"), 1))).toBe("10.0.1.0");
  expect(formatIp(ipAdd(parseIp("2001:db8::ffff"), 1))).toBe("2001:db8::1:0");
  expect(() => ipAdd(parseIp("255.255.255.255"), 1)).toThrow(IpError);
  expect(() => ipAdd(parseIp("0.0.0.0"), -1)).toThrow(IpError);
  expect(() => ipAdd(parseIp("ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"), 1)).toThrow(IpError);
});

test("maxLen and isLinkLocal", () => {
  expect(maxLen(4)).toBe(32);
  expect(maxLen(6)).toBe(128);
  expect(isLinkLocal(parseIp("fe80::1"))).toBe(true);
  expect(isLinkLocal(parseIp("febf::1"))).toBe(true);
  expect(isLinkLocal(parseIp("fec0::1"))).toBe(false);
  expect(isLinkLocal(parseIp("169.254.3.4"))).toBe(true);
  expect(isLinkLocal(parseIp("169.255.0.1"))).toBe(false);
});
