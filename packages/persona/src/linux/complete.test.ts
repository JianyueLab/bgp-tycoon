import { describe, expect, test } from "bun:test";
import { fixtureHost } from "../testing/fixture.ts";
import { completeShell } from "./complete.ts";
import { newSession } from "./host.ts";

describe("completeShell", () => {
  const host = fixtureHost();
  const s = newSession("en", "r1");
  const c = (line: string, hosts: string[] = []) => completeShell(host, s, line, hosts);

  test("command names, then each command's table, then paths", () => {
    expect(c("bir")).toEqual(["birdc"]);
    expect(c("birdc ")).toEqual(["show", "configure", "enable", "disable", "restart", "reload", "down"]);
    expect(c("birdc re")).toEqual(["restart", "reload"]);
    expect(c("birdc show p")).toEqual(["protocols"]);
    expect(c("birdc enable up")).toEqual(["upstream_a", "upstream_b"]);
    expect(c("birdc show route /etc/b")).toEqual(["/etc/bird/"]);
    expect(c("birdc show ")).toEqual(["protocols", "route", "status", "interfaces", "ospf", "memory"]);
    expect(c("birdc show ospf ")).toEqual(["interface", "neighbors", "state", "topology"]);
    expect(c("birdc show interfaces ")).toEqual(["summary"]);
    expect(c("birdc reload ")).toEqual(["in", "out", "device1", "direct1", "static1", "upstream_a", "upstream_b"]);
    expect(c("birdc reload in up")).toEqual(["upstream_a", "upstream_b"]);
    expect(c("birdc disable up")).toEqual(["upstream_a", "upstream_b"]);
    expect(c("systemctl st")).toEqual(["start", "stop", "status"]);
    expect(c("systemctl status ")).toEqual(["bird.service", "systemd-networkd.service"]);
    expect(c("ip -br a")).toEqual(["addr"]);
    expect(c("ip route ")).toEqual(["show", "get", "add", "del", "replace"]);
    expect(c("ip link s")).toEqual(["show"]);
    expect(c("networkctl r")).toEqual(["reload", "reconfigure"]);
    expect(c("networkctl status e")).toEqual(["eth1", "eth2"]);
    expect(c("cat /etc/b")).toEqual(["/etc/bird/"]);
    expect(c("vi n")).toEqual(["notes.txt"]);
  });

  test("ssh completes root@ and host names", () => {
    const hosts = ["br1.ald1.example", "cr1.ald1.example"];
    expect(c("ssh ", hosts)).toEqual([...hosts, "root@"]);
    expect(c("ssh ro", hosts)).toEqual(["root@"]);
    expect(c("ssh root@c", hosts)).toEqual(["root@cr1.ald1.example"]);
  });
});
