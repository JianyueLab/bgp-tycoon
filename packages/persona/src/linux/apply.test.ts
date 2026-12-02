import { describe, expect, test } from "bun:test";
import { formatPrefix } from "@bgp-tycoon/net";
import { describeInterfaces } from "../testing/describe.ts";
import { BIRD_CONF, ETH1_NETWORK, stubNet } from "../testing/fixture.ts";
import { newSession, type LinuxHost } from "./host.ts";
import { runShell } from "./shell.ts";

const blank = (): LinuxHost => ({
  ifaces: ["eth1", "eth2"],
  fs: { "/etc/hostname": "r1.city1\n", "/etc/systemd/network/10-eth1.network": ETH1_NETWORK, "/etc/bird/bird.conf": BIRD_CONF },
  applied: null,
});

const sh = (host: LinuxHost) => {
  const session = newSession();
  return (line: string) => runShell(host, session, line, stubNet());
};

describe("networkctl reload", () => {
  test("applies the .network files and snapshots them under /run", () => {
    const host = blank();
    const res = sh(host)("networkctl reload");
    expect(res).toEqual({ output: "", effects: [{ kind: "applied", what: "networkd" }] });
    expect(describeInterfaces(host.applied!.interfaces)).toEqual(["eth1 up mtu 1500 198.51.100.1/31 2001:db8:ffff::1/127"]);
    expect(host.applied!.hostname).toBe("r1.city1");
    expect(host.fs["/run/systemd/network/10-eth1.network"]).toBe(ETH1_NETWORK);
  });

  test("on error prints diagnostics and keeps the previous configuration", () => {
    const host = blank();
    const run = sh(host);
    run("networkctl reload");
    const before = structuredClone(host.applied);
    host.fs["/etc/systemd/network/10-eth1.network"] = "[Match]\nName=eth1\n[Network]\nAddress=198.51.100.300/31\n";
    host.fs["/etc/systemd/network/20-eth2.network"] = "[Match]\nName=eth2\n[Network]\nAddress=198.51.100.3/31\n";
    const res = run("networkctl reload");
    expect(res.output).toBe(
      "/etc/systemd/network/10-eth1.network:4: Invalid Address= '198.51.100.300/31'.\nConfiguration not reloaded; the previous network configuration is still active.",
    );
    expect(res.effects).toEqual([]);
    expect(host.applied).toEqual(before);
    expect(host.fs["/run/systemd/network/20-eth2.network"]).toBeUndefined();
  });

  test("a deleted file disappears from the snapshot", () => {
    const host = blank();
    const run = sh(host);
    host.fs["/etc/systemd/network/20-eth2.network"] = "[Match]\nName=eth2\n[Network]\nAddress=198.51.100.3/31\n";
    run("networkctl reload");
    delete host.fs["/etc/systemd/network/20-eth2.network"];
    run("networkctl reload");
    expect(host.fs["/run/systemd/network/20-eth2.network"]).toBeUndefined();
    expect(host.applied!.interfaces.map((i) => i.name)).toEqual(["eth1"]);
  });
});

describe("birdc configure", () => {
  test("applies the routing half and keeps interfaces", () => {
    const host = blank();
    const run = sh(host);
    run("networkctl reload");
    const res = run("birdc configure");
    expect(res.output).toBe("BIRD 2.15 ready.\nReading configuration from /etc/bird/bird.conf\nReconfigured");
    expect(res.effects).toEqual([{ kind: "applied", what: "bird" }]);
    const cfg = host.applied!;
    expect(cfg.bgp?.sessions.map((s) => s.name)).toEqual(["upstream_a", "upstream_b"]);
    expect(cfg.originate.map(formatPrefix)).toEqual(["198.51.100.0/31", "203.0.113.0/24", "2001:db8:ffff::/127"]);
    expect(cfg.interfaces.map((i) => i.name)).toEqual(["eth1"]);
    expect(host.fs["/run/bird/bird.conf"]).toBe(BIRD_CONF);
  });

  test("on error prints a BIRD-style diagnostic, logs it, and keeps the previous config", () => {
    const host = blank();
    const run = sh(host);
    run("networkctl reload");
    run("birdc configure");
    const before = structuredClone(host.applied);
    host.fs["/etc/bird/bird.conf"] = BIRD_CONF.replace("local as 64512;\n  neighbor 198.51.100.0 as 64600;", "local as 64512\n  neighbor 198.51.100.0 as 64600;");
    const res = run("birdc configure");
    expect(res.output).toBe("BIRD 2.15 ready.\nReading configuration from /etc/bird/bird.conf\n/etc/bird/bird.conf:14:3 syntax error, unexpected 'neighbor', expecting ';'");
    expect(res.effects).toEqual([]);
    expect(host.applied).toEqual(before);
    expect(host.fs["/run/bird/bird.conf"]).toBe(BIRD_CONF);
    expect(host.fs["/var/log/bird.log"]!.trimEnd().split("\n").at(-1)).toBe("<ERR> /etc/bird/bird.conf:14:3 syntax error, unexpected 'neighbor', expecting ';'");
    expect(run("systemctl reload bird").output).toBe(
      'Job for bird.service failed because the control process exited with error code.\nSee "systemctl status bird.service" for details.',
    );
    expect(run("systemctl status bird").output).toContain("<ERR> /etc/bird/bird.conf:14:3 syntax error");
  });

  test("unsupported constructs are reported as such and keep the previous config", () => {
    const host = blank();
    const run = sh(host);
    run("networkctl reload");
    run("birdc configure");
    host.fs["/etc/bird/bird.conf"] = `${BIRD_CONF}\nprotocol rpki { }\n`;
    expect(run("birdc configure").output.split("\n").at(-1)).toBe("/etc/bird/bird.conf:27:10 protocol rpki: not supported by the game");
    expect(host.fs["/run/bird/bird.conf"]).toBe(BIRD_CONF);
  });

  test("configure check validates without applying", () => {
    const host = blank();
    const run = sh(host);
    run("networkctl reload");
    const res = run("birdc configure check");
    expect(res.output.split("\n").at(-1)).toBe("Configuration OK");
    expect(res.effects).toEqual([]);
    expect(host.fs["/run/bird/bird.conf"]).toBeUndefined();
    expect(host.applied!.bgp).toBeNull();
  });

  test("missing bird.conf", () => {
    const host = blank();
    delete host.fs["/etc/bird/bird.conf"];
    expect(sh(host)("birdc configure").output.split("\n").at(-1)).toBe("Unable to open configuration file /etc/bird/bird.conf: No such file or directory");
  });

  test("without router id BIRD needs an applied IPv4 interface address", () => {
    const host = blank();
    host.fs["/etc/bird/bird.conf"] = "protocol device {}\nprotocol direct { ipv4; ipv6; }\n";
    const run = sh(host);
    expect(run("birdc configure").output.split("\n").at(-1)).toBe("/etc/bird/bird.conf:1:1 Cannot determine router ID, please configure it manually");
    run("networkctl reload");
    run("birdc configure");
    expect(host.applied!.routerId).toBe(0xc6336401);
    expect(host.applied!.originate.map(formatPrefix)).toEqual(["198.51.100.0/31", "2001:db8:ffff::/127"]);
    // A later networkctl reload recompiles the applied BIRD config against the new interfaces.
    host.fs["/etc/systemd/network/20-eth2.network"] = "[Match]\nName=eth2\n[Network]\nAddress=192.0.2.9/31\n";
    run("networkctl reload");
    expect(host.applied!.routerId).toBe(0xc0000209);
    expect(host.applied!.originate.map(formatPrefix)).toEqual(["192.0.2.8/31", "198.51.100.0/31", "2001:db8:ffff::/127"]);
  });

  test("a host applied without a networkd snapshot keeps its interfaces", () => {
    const host = blank();
    host.applied = {
      hostname: "r1.city1",
      routerId: 0,
      interfaces: [{ name: "eth1", up: true, mtu: 1500, addrs: [{ addr: 0xc6336401, len: 31 }] }],
      statics: [],
      ospf: [],
      bgp: null,
      originate: [],
      originateOspf: false,
    };
    expect(sh(host)("birdc configure").output.split("\n").at(-1)).toBe("Reconfigured");
    expect(describeInterfaces(host.applied.interfaces)).toEqual(["eth1 up mtu 1500 198.51.100.1/31"]);
    expect(host.applied.bgp?.sessions.map((s) => s.name)).toEqual(["upstream_a", "upstream_b"]);
  });

  test("a networkd reload that leaves no IPv4 address keeps the running router id and birdc show working", () => {
    const host = blank();
    host.fs["/etc/bird/bird.conf"] = "protocol device {}\nprotocol direct { ipv4; ipv6; }\n";
    const run = sh(host);
    run("networkctl reload");
    run("birdc configure");
    const id = host.applied!.routerId;
    host.fs["/etc/systemd/network/10-eth1.network"] = "[Match]\nName=eth1\n[Network]\nAddress=2001:db8:ffff::1/127\n";
    run("networkctl reload");
    expect(host.applied!.routerId).toBe(id);
    expect(host.applied!.originate.map(formatPrefix)).toEqual(["2001:db8:ffff::/127"]);
    expect(run("birdc show protocols").output.split("\n").slice(2).map((l) => l.split(/\s+/)[0])).toEqual(["device1", "direct1"]);
    // A new configure has no address to take a router id from.
    expect(run("birdc configure").output.split("\n").at(-1)).toBe("/etc/bird/bird.conf:1:1 Cannot determine router ID, please configure it manually");
  });
});
