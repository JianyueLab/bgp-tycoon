import { expect, test } from "bun:test";
import { Allocator, linkLocal, linkPair } from "./alloc.ts";
import { formatIp, formatPrefix, IpError, isLinkLocal, parsePrefix } from "./ip.ts";

const P = (t: string) => parsePrefix(t);

test("sequential v4 carving", () => {
  const a = new Allocator(P("198.51.100.0/24"));
  expect(formatPrefix(a.block)).toBe("198.51.100.0/24");
  expect([1, 2, 3].map(() => formatPrefix(a.next(31)))).toEqual(["198.51.100.0/31", "198.51.100.2/31", "198.51.100.4/31"]);
  expect(formatPrefix(a.next(32))).toBe("198.51.100.6/32");
  expect(formatPrefix(a.next(32))).toBe("198.51.100.7/32");
  expect(formatPrefix(a.next(30))).toBe("198.51.100.8/30");
});

test("aligned skip and lowest free", () => {
  const a = new Allocator(P("10.0.0.0/24"));
  expect(formatPrefix(a.next(31))).toBe("10.0.0.0/31");
  expect(formatPrefix(a.next(30))).toBe("10.0.0.4/30");
  expect(formatPrefix(a.next(31))).toBe("10.0.0.2/31");
  expect(formatPrefix(a.next(24 + 0 + 1))).toBe("10.0.0.128/25");
});

test("exhaustion and bad lengths", () => {
  const a = new Allocator(P("10.0.0.0/30"));
  a.next(31);
  a.next(31);
  expect(() => a.next(31)).toThrow(IpError);
  expect(() => a.next(32)).toThrow("exhausted");
  expect(() => a.next(29)).toThrow(IpError);
  expect(() => a.next(33)).toThrow(IpError);
});

test("reserve", () => {
  const a = new Allocator(P("10.0.0.0/24"));
  a.reserve(P("10.0.0.0/30"));
  expect(formatPrefix(a.next(31))).toBe("10.0.0.4/31");
  expect(() => a.reserve(P("10.0.0.4/32"))).toThrow(IpError);
  expect(() => a.reserve(P("10.0.0.0/23"))).toThrow(IpError);
  expect(() => a.reserve(P("10.0.1.0/24"))).toThrow(IpError);
  expect(() => a.reserve(P("2001:db8::/64"))).toThrow(IpError);
});

test("v6 carving", () => {
  const a = new Allocator(P("2001:db8::/48"));
  expect(formatPrefix(a.next(127))).toBe("2001:db8::/127");
  expect(formatPrefix(a.next(127))).toBe("2001:db8::2/127");
  expect(formatPrefix(a.next(128))).toBe("2001:db8::4/128");
  expect(formatPrefix(a.next(64))).toBe("2001:db8:0:1::/64");
});

test("linkPair", () => {
  expect(linkPair(P("198.51.100.4/31")).map(formatIp)).toEqual(["198.51.100.4", "198.51.100.5"]);
  expect(linkPair(P("2001:db8::2/127")).map(formatIp)).toEqual(["2001:db8::2", "2001:db8::3"]);
  expect(() => linkPair(P("10.0.0.0/30"))).toThrow(IpError);
  expect(() => linkPair(P("2001:db8::/126"))).toThrow(IpError);
});

test("linkLocal", () => {
  const a = linkLocal(1);
  expect(isLinkLocal(a)).toBe(true);
  expect(formatIp(a).startsWith("fe80::")).toBe(true);
  expect(linkLocal(1)).toEqual(a);
  expect(linkLocal(2)).not.toEqual(a);
});
