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

describe("BGP add-paths in BIRD (spec §3)", () => {
  /** rr (AS65000, r2) learns 192.0.2.0/24 from a and b and sends r1 (its client) every path when r1 receives them. */
  function reflector(r1Channel: string) {
    const lab = new Lab();
    lab.device("r1", 65000, "10.255.0.1");
    lab.device("r2", 65000, "10.255.0.2");
    lab.device("a", 64600);
    lab.device("b", 64700);
    lab.link("r1:eth1", "r2:eth1");
    lab.iface("r2:eth1", "10.0.0.1/31");
    lab.peer("a:eth1", "r2:eth2", "198.51.100.0/31");
    lab.peer("b:eth1", "r2:eth3", "198.51.100.2/31");
    lab.session("r2", "r1", "10.0.0.0", 65000, { rrClient: true, families: [{ af: 4, import: { kind: "all" }, export: { kind: "all" }, nextHopSelf: true, addPaths: "tx" }] });
    lab.announce("a", "192.0.2.0/24");
    lab.announce("b", "192.0.2.0/24");
    return withR1(lab, `protocol bgp rr { local as 65000; neighbor 10.0.0.1 as 65000; ipv4 { import all; export none; ${r1Channel} }; }`);
  }

  test("both paths arrive with their path ids; show protocols all lists the ADD-PATH capability", () => {
    const run = reflector("add paths rx;");
    const out = run("birdc show route 192.0.2.0/24 all");
    expect(out).toContain("\tType: BGP univ\n\tBGP.path_id: 1\n");
    expect(out).toContain("\tType: BGP univ\n\tBGP.path_id: 2\n");
    expect(run("birdc show protocols all rr")).toContain("    Local capabilities\n      ADD-PATH\n        RX: ipv4\n        TX:\n    Neighbor capabilities\n      ADD-PATH\n        RX:\n        TX: ipv4\n");
    expect(reflector("")("birdc show route 192.0.2.0/24 all")).not.toContain("BGP.path_id");
  });

  test("add paths is a channel option", () => {
    const r = compile("protocol bgp a { local as 1; neighbor 10.0.0.1 as 2; ipv4 { add paths on; }; ipv6 { add paths tx; }; }");
    expect(r.ok && r.config.bgp!.sessions[0]!.families.map((f) => f.addPaths)).toEqual(["both", "tx"]);
    expect(error("protocol bgp a { local as 1; neighbor 10.0.0.1 as 2; add paths on; }")).toBe("2:54 'add paths' is a channel option in BIRD 2; put it inside ipv4 { … } or ipv6 { … }");
  });
});

describe("dynamic and link-local neighbours, default bgp_local_pref (spec §3)", () => {
  test("syntax: neighbor range, dynamic name, link-local with %iface or interface, default bgp_local_pref", () => {
    const r = compile(`protocol bgp edge { local as 65000; neighbor range 10.0.0.0/16 as 65010; dynamic name "cust"; dynamic name digits 2; default bgp_local_pref 150; ipv4 { import all; export none; }; }
protocol bgp ll { local as 65000; neighbor fe80::1%eth1 as 65020; ipv6 { import all; export none; }; }
protocol bgp ll2 { local as 65000; neighbor fe80::2 as 65000; interface "eth2"; ipv6 { import all; export none; }; }`);
    if (!r.ok) throw new Error(r.error.message);
    const [edge, ll, ll2] = r.config.bgp!.sessions;
    expect([edge!.range, edge!.dynamicName, edge!.defaultLocalPref]).toEqual([{ addr: 0x0a000000, len: 16 }, "cust", 150]);
    expect([ll!.iface, ll2!.iface, ll2!.multihop]).toEqual(["eth1", "eth2", false]);
  });

  test("errors", () => {
    expect(error("protocol bgp a { local as 1; neighbor fe80::1 as 2; ipv6; }")).toBe("2:14 Link-local neighbor address requires specified interface");
    expect(error("protocol bgp a { local as 1; neighbor fe80::1%eth1 as 2; multihop; ipv6; }")).toBe("2:14 Multihop BGP cannot be used with link-local addresses");
    expect(error("protocol bgp a { local as 1; neighbor fe80::1%eth1 as 2; ipv4; }")).toBe("2:58 IPv4 channel on a link-local session: not supported by the game");
    expect(error("protocol bgp a { local as 1; neighbor 10.0.0.1 as 2; default bgp_med 10; }")).toBe("2:62 default bgp_med: not supported by the game");
  });

  test("spawned sessions follow the configured protocols in show protocols; the listener is Passive", () => {
    const lab = new Lab();
    lab.device("r1", 65000, "10.255.0.1");
    lab.device("r2", 65010, "10.255.0.2");
    lab.link("r1:eth1", "r2:eth1");
    lab.iface("r2:eth1", "10.0.0.1/31");
    lab.session("r2", "r1", "10.0.0.0", 65000);
    const run = withR1(lab, `protocol bgp edge { local as 65000; neighbor range 10.0.0.0/24 as 65010; ipv4 { import all; export none; }; }`);
    const out = run("birdc show protocols");
    expect(out).toMatch(/\nedge\s+BGP\s+---\s+start\s+\S+\s+Passive\n/);
    expect(out).toMatch(/\ndynbgp1\s+BGP\s+---\s+up\s+\S+\s+Established$/);
    expect(run("birdc show protocols all dynbgp1")).toContain("    Neighbor address: 10.0.0.1\n    Neighbor AS:      65010\n");
  });
});
