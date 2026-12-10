import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { computeNet, formatIp, type IpAddr } from "@bgp-tycoon/net";
import { ip } from "@bgp-tycoon/net/lab";
import { golden, goldenFiles, readText } from "../testing/golden.ts";
import { labNetwork, SYNTHETIC } from "../testing/network.ts";
import { newSession, type Effect } from "./host.ts";
import { netView, sessionInfo } from "./net-adapter.ts";
import { linkLocal } from "./netview.ts";
import { runShell } from "./shell.ts";

const DIR = join(import.meta.dir, "../golden/net");

const effectText = (e: Effect): string => `@ ${JSON.stringify(e, (k, v: unknown) => (k === "dst" ? formatIp(v as IpAddr) : v))}`;
const addrs = (hops: { addr: IpAddr | null }[]) => hops.map((h) => (h.addr === null ? null : formatIp(h.addr)));

/** Transcript goldens against a computed network (`testing/network.ts`); applying a config recomputes it. */
describe("network transcripts", () => {
  for (const path of goldenFiles(DIR, ".txt")) {
    test(path.slice(DIR.length + 1), () => {
      const commands = readText(path)
        .split("\n")
        .filter((l) => l.startsWith("$ "))
        .map((l) => l.slice(2));
      const world = labNetwork();
      const session = newSession();
      let net = world.view();
      const out: string[] = [];
      for (const c of commands) {
        const res = runShell(world.host, session, c, net);
        out.push(`$ ${c}`, ...(res.output === "" ? [] : [res.output]), ...res.effects.map(effectText));
        if (res.effects.some((e) => e.kind === "applied")) net = world.view();
      }
      const actual = `${out.join("\n")}\n`;
      expect(actual).toBe(golden(path, actual));
    });
  }
});

describe("netView", () => {
  test("sessions carry BIRD-style reasons and route counts", () => {
    const v = labNetwork().view();
    expect(v.sessions()).toEqual([
      { name: "upstream_a", state: "Established", info: "", neighborId: ip("198.51.100.64") as number, localAs: 64512, localAddr: ip("198.51.100.1"), routes: [{ af: 4, imported: 4, filtered: 0, exported: [expect.anything()], preferred: 4, limitHit: [] }] },
      { name: "upstream_a6", state: "Established", info: "", neighborId: ip("198.51.100.64") as number, localAs: 64512, localAddr: ip("2001:db8:ffff::1"), routes: [{ af: 6, imported: 3, filtered: 0, exported: [expect.anything()], preferred: 3, limitHit: [] }] },
      { name: "upstream_b", state: "Active", info: "Received: Bad peer AS", badPeerAs: true, neighborId: null, localAs: 64512, localAddr: ip("198.51.100.3"), routes: [] },
    ]);
    expect(sessionInfo({ code: "badPeerAs", side: "local", as: 64999 })).toBe("Error: Bad peer AS: 64999");
    expect(sessionInfo({ code: "noRoute" })).toBe("Socket: No route to host");
  });

  test("OSPFv3 neighbours are shown by link-local address", () => {
    const world = labNetwork();
    const v = world.view();
    const r2eth1 = v.ospfNeighbors().find((n) => n.version === 3)!;
    // r2 is the fourth device, eth1 its first interface
    expect(r2eth1.addr).toBe(linkLocal("52:54:00:00:04:01"));
    expect(formatIp(r2eth1.addr)).toBe("fe80::5054:ff:fe00:401");
    expect(v.ospfNeighbors().find((n) => n.version === 2)!.addr).toBe(ip("10.0.0.1"));
  });

  test("trace: synthetic routers before the remote, RTT from link latencies there and back", () => {
    const t = labNetwork().view().trace(ip("192.0.2.1"));
    expect(t.outcome).toBe("reached");
    expect(addrs(t.hops)).toEqual(["198.51.100.0", "100.64.1.1", "100.64.2.1", "192.0.2.1"]);
    // r1–a 0.5 ms, synthetic 2 + 3 ms, a–rema 1 ms; replies come straight back over the same links
    expect(t.hops.map((h) => h.rttMs)).toEqual([1.04, 5.04, 11.04, 13.04]);
    expect(SYNTHETIC.rema).toHaveLength(2);
  });

  test("trace: hops whose replies cannot come back stay silent", () => {
    const world = labNetwork();
    // a stops announcing its link net: rema's replies to 198.51.100.1 die in rema's aggregate blackhole
    world.lab.cfg("a").originate = [];
    const t = world.view().trace(ip("192.0.2.1"));
    expect(t.outcome).toBe("timeout");
    expect(addrs(t.hops)).toEqual(["198.51.100.0", null, null]);
  });

  test("trace: blackhole beyond the first hop is a timeout, no route at the source is noRoute", () => {
    const v = labNetwork().view();
    expect(v.trace(ip("192.0.2.77"))).toMatchObject({ outcome: "timeout" });
    expect(addrs(v.trace(ip("192.0.2.77")).hops)).toEqual(["198.51.100.0", "100.64.1.1", "100.64.2.1"]);
    expect(v.trace(ip("198.18.0.1"))).toEqual({ outcome: "noRoute", hops: [] });
    expect(v.trace(ip("203.0.113.1"))).toMatchObject({ outcome: "reached", hops: [{ addr: ip("203.0.113.1") }] });
  });

  test("an unknown device has an empty view", () => {
    const world = labNetwork();
    const v = netView(computeNet(world.lab.topology, world.lab.configs), "nope");
    expect([v.ifaces(), v.routes(), v.sessions(), v.ospfNeighbors()]).toEqual([[], [], [], []]);
  });
});
