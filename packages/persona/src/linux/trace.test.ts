import { expect, test } from "bun:test";
import { parseIp } from "@bgp-tycoon/net";
import { fixtureHost, stubNet } from "../testing/fixture.ts";
import { newSession } from "./host.ts";
import type { TraceView } from "./netview.ts";
import { runShell } from "./shell.ts";

/** A two-link path whose second link (from the middle router on) carries at most 1300-byte frames. */
const PATH: TraceView = {
  outcome: "reached",
  hops: [
    { addr: parseIp("198.51.100.0"), rttMs: 0.5 },
    { addr: parseIp("192.0.2.1"), rttMs: 1.5 },
  ],
  mtus: [
    { egress: 1500, ingress: 1500, from: null },
    { egress: 1300, ingress: 1300, from: parseIp("198.51.100.0") },
  ],
};

const ping = (line: string, mtus: NonNullable<TraceView["mtus"]> = PATH.mtus!) => runShell(fixtureHost(), newSession(), line, stubNet({ trace: () => ({ ...PATH, mtus }) })).output;

test("ping -s sizes the echo request; -M do keeps the don't-fragment bit", () => {
  expect(ping("ping -c 1 -s 1200 192.0.2.1")).toContain("PING 192.0.2.1 (192.0.2.1) 1200(1228) bytes of data.\n1208 bytes from 192.0.2.1: icmp_seq=1");
  // Without DF the sender and the middle router fragment; 1300-byte pieces fit the far end, and the reply fits back.
  expect(ping("ping -c 1 -M dont -s 3000 192.0.2.1")).toContain("1 received");
  // With DF the middle router refuses to fragment and says so.
  expect(ping("ping -c 1 -M do -s 1400 192.0.2.1")).toContain("From 198.51.100.0 icmp_seq=1 Frag needed and DF set (mtu = 1300)");
  expect(ping("ping -c 1 -M do -s 1600 192.0.2.1")).toContain("ping: local error: message too long, mtu=1500");
  expect(ping("ping -c 1 -M probe -s 1600 192.0.2.1")).toContain("+1 errors, 100% packet loss");
  expect(ping("ping -M sometimes 192.0.2.1")).toBe("ping: invalid -M argument: sometimes");
  expect(ping("ping -s 70000 192.0.2.1")).toBe("ping: invalid argument: '70000': out of range: 0 <= value <= 65507");
});

test("an MTU mismatch drops big frames without a word, small ones pass", () => {
  const mismatch = [{ egress: 1500, ingress: 1400, from: null }];
  expect(ping("ping -c 2 -M do -s 1472 192.0.2.1", mismatch)).toContain("2 packets transmitted, 0 received, 100% packet loss");
  expect(ping("ping -c 2 -s 1472 192.0.2.1", mismatch)).toContain("0 received");
  expect(ping("ping -c 2 -M do -s 1372 192.0.2.1", mismatch)).toContain("2 received, 0% packet loss");
});

test("default ping (-M want) sets DF: the first big echo learns the path MTU, later ones fragment at the sender", () => {
  const out = ping("ping -c 3 -s 1400 192.0.2.1");
  expect(out).toContain("From 198.51.100.0 icmp_seq=1 Frag needed and DF set (mtu = 1300)");
  expect(out).toContain("1408 bytes from 192.0.2.1: icmp_seq=2");
  expect(out).toContain("3 packets transmitted, 2 received, +1 errors, 33% packet loss");
  // -M do learns too, but then refuses locally; -M probe ignores what was learned.
  const strict = ping("ping -c 2 -M do -s 1400 192.0.2.1");
  expect(strict).toContain("icmp_seq=1 Frag needed and DF set (mtu = 1300)");
  expect(strict).toContain("ping: local error: message too long, mtu=1300");
  expect(ping("ping -c 2 -M probe -s 1400 192.0.2.1")).toContain("icmp_seq=2 Frag needed and DF set (mtu = 1300)");
});

test("IPv6 routers never fragment: even -M dont gets Packet too big", () => {
  const v6 = { ...PATH, hops: [{ addr: parseIp("2001:db8::"), rttMs: 0.5 }, { addr: parseIp("2001:db8:1::1"), rttMs: 1.5 }], mtus: [PATH.mtus![0]!, { ...PATH.mtus![1]!, from: parseIp("2001:db8::") }] };
  const out = runShell(fixtureHost(), newSession(), "ping -c 2 -M dont -s 1400 2001:db8:1::1", stubNet({ trace: () => v6 })).output;
  expect(out).toContain("From 2001:db8:: icmp_seq=1 Packet too big: mtu=1300");
  expect(out).toContain("From 2001:db8:: icmp_seq=2 Packet too big: mtu=1300");
});

test("the echo reply crosses the same mismatch backwards: from the small end, big pings vanish too", () => {
  const smallEnd = [{ egress: 1400, ingress: 1500, from: null }];
  // The request is fragmented to 1400 and arrives; the 1500-byte reply is dropped at our 1400-byte port.
  expect(ping("ping -c 2 -s 1472 192.0.2.1", smallEnd)).toContain("2 packets transmitted, 0 received, 100% packet loss");
  expect(ping("ping -c 2 -s 1372 192.0.2.1", smallEnd)).toContain("2 received, 0% packet loss");
});

test("ip -s link: counters survive losing carrier, marginal light counts receive errors; ip -s addr has none", () => {
  const base = stubNet().ifaces();
  const run = (line: string, eth2Admin = true) =>
    runShell(fixtureHost(), newSession(), line, stubNet({ ifaces: () => [{ ...base[0]!, marginal: true }, { ...base[1]!, admin: eth2Admin }, base[2]!] })).output;
  const rx = (dev: string, eth2Admin = true) => run(`ip -s link show dev ${dev}`, eth2Admin).split("\n")[3]!.trim().split(/\s+/).map(Number);
  // eth1: carrier, damaged frames.
  expect(rx("eth1")[2]).toBeGreaterThan(0);
  // eth2: up, no carrier: what it received before stays counted, no new errors.
  expect(rx("eth2")[1]).toBeGreaterThan(0);
  expect(rx("eth2")[2]).toBe(0);
  // eth2 never brought up.
  expect(rx("eth2", false)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(run("ip -s addr show dev eth1")).not.toContain("RX:");
});
