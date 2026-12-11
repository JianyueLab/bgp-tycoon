import { describe, expect, test } from "bun:test";
import { computeNet } from "@bgp-tycoon/net";
import { Lab } from "@bgp-tycoon/net/lab";
import { birdConfigure, networkdReload } from "./apply.ts";
import { compileBird } from "./bird/compile.ts";
import { newSession, type LinuxHost } from "./host.ts";
import { netView } from "./net-adapter.ts";
import { runShell } from "./shell.ts";

const ctx = { ifaces: ["eth1", "eth2"], interfaces: [{ name: "eth1", up: true, mtu: 1500, addrs: [{ addr: 0x0a000000, len: 31 }] }] };
const compile = (body: string) => compileBird(`router id 10.255.0.1;\n${body}\n`, ctx);
const error = (body: string): string => {
  const r = compile(body);
  return r.ok ? "compiled" : `${r.error.line}:${r.error.col} ${r.error.message}`;
};

/** r1 (files: `bird` holds its BGP protocols) with `lab` around it, cabled r1:eth1 – r2:eth1 (10.0.0.0/31). */
function withR1(lab: Lab, bird: string, network = "[Match]\nName=eth1\n\n[Network]\nAddress=10.0.0.0/31\n") {
  const host: LinuxHost = {
    ifaces: ["eth1"],
    fs: { "/etc/systemd/network/10-eth1.network": network, "/etc/bird/bird.conf": `router id 10.255.0.1;\nprotocol device {}\nprotocol kernel { ipv4 { export all; }; }\nprotocol kernel { ipv6 { export all; }; }\n${bird}\n` },
    applied: null,
  };
  if (!networkdReload(host, []).ok) throw new Error("networkd");
  const r = birdConfigure(host, [], false);
  if (!r.ok) throw new Error(JSON.stringify(r));
  lab.configs.r1 = host.applied!;
  const view = netView(computeNet(lab.topology, lab.configs), "r1");
  const session = newSession();
  return (line: string) => runShell(host, session, line, view).output;
}

describe("BGP confederations in BIRD (spec §3)", () => {
  test("confederation and confederation member compile; errors", () => {
    const r = compile("protocol bgp a { local as 65001; confederation 64512; confederation member yes; neighbor 10.0.0.1 as 65002; }\nprotocol bgp b { local as 65001; confederation 64512; neighbor 10.0.0.3 as 64700; }");
    if (!r.ok) throw new Error(r.error.message);
    expect(r.config.bgp!.confederation).toBe(64512);
    expect(r.config.bgp!.sessions.map((s) => s.confedMember ?? false)).toEqual([true, false]);
    expect(error("protocol bgp a { local as 65001; confederation member; neighbor 10.0.0.1 as 65002; }")).toBe("2:14 Confederation ID must be set for member sessions");
    expect(error("protocol bgp a { local as 65001; confederation 1; neighbor 10.0.0.1 as 65002; }\nprotocol bgp b { local as 65001; confederation 2; neighbor 10.0.0.3 as 65003; }")).toBe("3:34 different confederations on one router: not supported by the game");
  });

  test("routes from a member AS show the confederation segment in parentheses", () => {
    const lab = new Lab();
    lab.device("r1", 65001, "10.255.0.1");
    lab.device("r2", 65002, "10.255.0.2");
    lab.link("r1:eth1", "r2:eth1");
    lab.iface("r2:eth1", "10.0.0.1/31");
    lab.session("r2", "r1", "10.0.0.0", 65001, { confedMember: true });
    lab.cfg("r2").bgp!.confederation = 64512;
    lab.announce("r2", "192.0.2.0/24");
    const run = withR1(lab, "protocol bgp m { local as 65001; confederation 64512; confederation member; neighbor 10.0.0.1 as 65002; ipv4 { import all; export none; }; }");
    expect(run("birdc show route 192.0.2.0/24 all")).toContain("192.0.2.0/24         unicast [m 00:00:00] * (100) [AS65002?]\n\tvia 10.0.0.1 on eth1\n\tType: BGP univ\n\tBGP.origin: Incomplete\n\tBGP.as_path: (65002)\n");
  });
});
