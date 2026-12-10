import { describe, expect, test } from "bun:test";
import { formatPrefix } from "@bgp-tycoon/net";
import { describeInterfaces } from "../testing/describe.ts";
import { BIRD_CONF, ETH1_NETWORK, stubNet } from "../testing/fixture.ts";
import { KERNEL_WARNING, kernelWarning } from "./apply.ts";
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
    host.fs["/etc/bird/bird.conf"] = `${BIRD_CONF}\nprotocol babel { }\n`;
    expect(run("birdc configure").output.split("\n").at(-1)).toBe("/etc/bird/bird.conf:27:10 protocol babel: not supported by the game");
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

  test("a configuration with BGP and no kernel protocol warns in the BIRD log", () => {
    const host = blank();
    const run = sh(host);
    run("networkctl reload");
    run("birdc configure");
    expect(host.fs["/var/log/bird.log"]!.trimEnd().split("\n").at(-1)).toBe(KERNEL_WARNING);
    expect(kernelWarning(host)).toBe(KERNEL_WARNING);
    host.fs["/etc/bird/bird.conf"] += "protocol kernel { ipv4 { export all; }; }\n";
    run("birdc configure");
    expect(host.fs["/var/log/bird.log"]!.trimEnd().split("\n").at(-1)).toBe("<INFO> Reconfigured");
    expect(kernelWarning(host)).toBeNull();
  });
});

describe("birdc configure with include", () => {
  const PEER_A = "protocol bgp upstream_a {\n  local as 64512;\n  neighbor 198.51.100.0 as 64600;\n  ipv4 { import all; export none; };\n}\n";
  const included = (): LinuxHost => {
    const host = blank();
    host.fs["/etc/bird/bird.conf"] = 'router id 203.0.113.1;\nprotocol device {}\ninclude "peers/*.conf";\n';
    host.fs["/etc/bird/peers/a.conf"] = PEER_A;
    return host;
  };

  test("applies the included files and snapshots each under /run/bird/include", () => {
    const host = included();
    const run = sh(host);
    run("networkctl reload");
    expect(run("birdc configure").output.split("\n").at(-1)).toBe("Reconfigured");
    expect(host.applied!.bgp?.sessions.map((s) => s.name)).toEqual(["upstream_a"]);
    expect(host.fs["/run/bird/include/etc/bird/peers/a.conf"]).toBe(PEER_A);
  });

  test("a later reload and birdc show use the applied included files, not later edits", () => {
    const host = included();
    const run = sh(host);
    run("networkctl reload");
    run("birdc configure");
    host.fs["/etc/bird/peers/a.conf"] = "this is broken";
    host.fs["/etc/bird/peers/b.conf"] = PEER_A.replaceAll("upstream_a", "upstream_b").replace("198.51.100.0 as 64600", "198.51.100.2 as 64700");
    run("networkctl reload");
    expect(host.applied!.bgp?.sessions.map((s) => s.name)).toEqual(["upstream_a"]);
    expect(run("birdc show protocols").output).toContain("upstream_a");
    expect(run("birdc show protocols").output).not.toContain("upstream_b");
  });

  test("an error in an included file names that file; reconfiguring drops files no longer included", () => {
    const host = included();
    const run = sh(host);
    run("networkctl reload");
    run("birdc configure");
    host.fs["/etc/bird/peers/a.conf"] = PEER_A.replace("local as 64512;", "local as 64512");
    const err = "/etc/bird/peers/a.conf:3:3 syntax error, unexpected 'neighbor', expecting ';'";
    expect(run("birdc configure").output.split("\n").at(-1)).toBe(err);
    expect(host.fs["/var/log/bird.log"]!.trimEnd().split("\n").at(-1)).toBe(`<ERR> ${err}`);
    expect(host.fs["/run/bird/include/etc/bird/peers/a.conf"]).toBe(PEER_A);
    run("rm -r /etc/bird/peers");
    expect(run("birdc configure").output.split("\n").at(-1)).toBe("Reconfigured");
    expect(host.fs["/run/bird/include/etc/bird/peers/a.conf"]).toBeUndefined();
    expect(host.applied!.bgp).toBeNull();
  });
});
