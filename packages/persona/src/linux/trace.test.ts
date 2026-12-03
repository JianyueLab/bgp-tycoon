import { expect, test } from "bun:test";
import { parseIp } from "@bgp-tycoon/net";
import { fixtureHost, stubNet } from "../testing/fixture.ts";
import { newSession } from "./host.ts";
import type { TraceView } from "./netview.ts";
import { runShell } from "./shell.ts";

/** A two-link path whose far router takes at most 1400-byte frames, and whose middle router sends on at 1300. */
const PATH: TraceView = {
  outcome: "reached",
  hops: [
    { addr: parseIp("198.51.100.0"), rttMs: 0.5 },
    { addr: parseIp("192.0.2.1"), rttMs: 1.5 },
  ],
  mtus: [
    { egress: 1500, ingress: 1500, from: null },
    { egress: 1300, ingress: 1400, from: parseIp("198.51.100.0") },
  ],
};

const ping = (line: string, mtus: NonNullable<TraceView["mtus"]> = PATH.mtus!) => runShell(fixtureHost(), newSession(), line, stubNet({ trace: () => ({ ...PATH, mtus }) })).output;

test("ping -s sizes the echo request; -M do keeps the don't-fragment bit", () => {
  expect(ping("ping -c 1 -s 1200 192.0.2.1")).toContain("PING 192.0.2.1 (192.0.2.1) 1200(1228) bytes of data.\n1208 bytes from 192.0.2.1: icmp_seq=1");
  // Without DF the sender and the middle router fragment; 1300-byte pieces fit the far end.
  expect(ping("ping -c 1 -s 3000 192.0.2.1")).toContain("1 received");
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
