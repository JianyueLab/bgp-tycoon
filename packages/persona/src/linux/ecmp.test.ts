import { describe, expect, test } from "bun:test";
import { computeNet } from "@bgp-tycoon/net";
import { Lab } from "@bgp-tycoon/net/lab";
import { birdConfigure, networkdReload } from "./apply.ts";
import { compileBird } from "./bird/compile.ts";
import { newSession, type LinuxHost } from "./host.ts";
import { netView } from "./net-adapter.ts";
import { runShell } from "./shell.ts";

const net = (name: string, addrs: string[]) => `[Match]\nName=${name}\n\n[Network]\n${addrs.map((a) => `Address=${a}\n`).join("")}`;

/** r1 (files) reaches r4's loopback over r2 (eth1) and over r3 (eth2), every link cost 10. */
function square(ospfExtra = "", statics = "") {
  const lab = new Lab();
  lab.device("r1", 64512, "10.255.0.1");
  for (const n of [2, 3, 4]) {
    lab.device(`r${n}`, 64512, `10.255.0.${n}`);
    lab.iface(`r${n}:lo`, `10.255.0.${n}/32`);
    lab.ospf(`r${n}:lo`, 2, 0, { passive: true });
  }
  lab.link("r1:eth1", "r2:eth1");
  lab.link("r1:eth2", "r3:eth1");
  lab.iface("r2:eth1", "10.0.0.1/31");
  lab.iface("r3:eth1", "10.0.1.1/31");
  lab.p2p("r2:eth2", "r4:eth1", "10.0.2.0/31");
  lab.p2p("r3:eth2", "r4:eth2", "10.0.3.0/31");
  for (const end of ["r2:eth1", "r3:eth1", "r2:eth2", "r3:eth2", "r4:eth1", "r4:eth2"]) lab.ospf(end, 2);
  const host: LinuxHost = {
    ifaces: ["eth1", "eth2"],
    fs: {
      "/etc/hostname": "r1\n",
      "/etc/systemd/network/05-lo.network": net("lo", ["10.255.0.1/32"]),
      "/etc/systemd/network/10-eth1.network": net("eth1", ["10.0.0.0/31"]),
      "/etc/systemd/network/20-eth2.network": net("eth2", ["10.0.1.0/31"]),
      "/etc/bird/bird.conf": `router id 10.255.0.1;
protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol static { ipv4; ${statics} }
protocol ospf v2 core { ${ospfExtra} area 0 { interface "eth1", "eth2"; interface "lo" { stub; }; }; }
`,
    },
    applied: null,
  };
  if (!networkdReload(host, []).ok) throw new Error("networkd");
  const applied = birdConfigure(host, [], false);
  if (!applied.ok) throw new Error(JSON.stringify(applied));
  const session = newSession();
  const view = () => {
    lab.configs.r1 = host.applied!;
    return netView(computeNet(lab.topology, lab.configs), "r1");
  };
  let v = view();
  const run = (line: string): string => {
    const res = runShell(host, session, line, v);
    if (res.effects.some((e) => e.kind === "applied")) v = view();
    return res.output;
  };
  return { run };
}

describe("ECMP display (spec §1)", () => {
  test("ip route prints iproute2's nexthop lines; birdc one via line per next hop", () => {
    const { run } = square();
    expect(run("ip route show 10.255.0.4/32")).toBe("10.255.0.4/32 proto bird metric 32\n\tnexthop via 10.0.0.1 dev eth1 weight 1\n\tnexthop via 10.0.1.1 dev eth2 weight 1");
    expect(run("birdc show route 10.255.0.4/32")).toBe("BIRD 2.15 ready.\nTable master4:\n10.255.0.4/32        unicast [core 00:00:00] * I (150/20) [10.255.0.4]\n\tvia 10.0.0.1 on eth1 weight 1\n\tvia 10.0.1.1 on eth2 weight 1");
    expect(run("ip route show dev eth2")).toContain("10.255.0.4/32 proto bird metric 32\n\tnexthop via 10.0.0.1 dev eth1 weight 1");
  });

  test("ecmp no keeps one next hop; ecmp weight shows in the route and in show ospf interface", () => {
    expect(square("ecmp no;").run("ip route show 10.255.0.4/32")).toBe("10.255.0.4/32 via 10.0.0.1 dev eth1 proto bird metric 32");
    const { run } = square();
    expect(run("birdc show ospf interface")).toContain("\tCost: 10\n\tECMP weight: 1\n\tHello timer: 10");
    expect(square("ecmp no;").run("birdc show ospf interface")).not.toContain("ECMP weight");
  });

  test("a static route over two gateways with weights", () => {
    const { run } = square("", "route 192.0.2.0/24 via 10.0.1.1 via 10.0.0.1 weight 2;");
    expect(run("ip route show 192.0.2.0/24")).toBe("192.0.2.0/24 proto bird metric 32\n\tnexthop via 10.0.0.1 dev eth1 weight 2\n\tnexthop via 10.0.1.1 dev eth2 weight 1");
    expect(square("", "route 192.0.2.0/24 multipath via 10.0.1.1 via 10.0.0.1;").run("birdc show route 192.0.2.0/24")).toContain("\tvia 10.0.0.1 on eth1 weight 1\n\tvia 10.0.1.1 on eth2 weight 1");
  });

  test("ip route add with nexthop groups", () => {
    const { run } = square();
    expect(run("ip route add 198.18.0.0/15 nexthop via 10.0.0.1 nexthop via 10.0.1.1 dev eth2 weight 3")).toBe("");
    expect(run("ip route show 198.18.0.0/15")).toBe("198.18.0.0/15 proto static\n\tnexthop via 10.0.0.1 dev eth1 weight 1\n\tnexthop via 10.0.1.1 dev eth2 weight 3");
    expect(run("ip route add 198.20.0.0/16 nexthop via 10.0.0.1 nexthop via 10.9.9.9")).toBe("Error: Nexthop has invalid gateway.");
    expect(run("ip route add 198.20.0.0/16 nexthop via 10.0.0.1 weight 300")).toBe('Error: argument "300" is wrong: "weight" is invalid');
    expect(run("ip route del 198.18.0.0/15")).toBe("");
    expect(run("ip route show 198.18.0.0/15")).toBe("");
  });
});

describe("ECMP configuration", () => {
  const ctx = { ifaces: ["eth1", "eth2"], interfaces: [{ name: "eth1", up: true, mtu: 1500, addrs: [{ addr: 0x0a000000, len: 31 }] }] };
  const compile = (body: string) => compileBird(`router id 10.255.0.1;\n${body}\n`, ctx);
  const error = (body: string): string => {
    const r = compile(body);
    return r.ok ? "compiled" : `${r.error.line}:${r.error.col} ${r.error.message}`;
  };

  test("OSPF ECMP: on with limit 16 by default, ecmp no, ecmp limit", () => {
    const ecmp = (opt: string) => {
      const r = compile(`protocol ospf { ${opt} area 0 { interface "eth1" { ecmp weight 4; }; }; }`);
      return r.ok ? [r.config.ospf[0]!.ecmp, r.config.ospf[0]!.areas[0]!.ifaces[0]!.weight] : r.error.message;
    };
    expect(ecmp("")).toEqual([16, 4]);
    expect(ecmp("ecmp no;")).toEqual([1, 4]);
    expect(ecmp("ecmp yes limit 4;")).toEqual([4, 4]);
    expect(error('protocol ospf { area 0 { interface "eth1" { ecmp weight 0; }; }; }')).toBe("2:57 ECMP weight must be in range 1-256");
  });

  test("merge paths in a kernel protocol; refused elsewhere", () => {
    const r = compile("protocol kernel { ipv4 { export all; merge paths yes limit 4; }; }");
    expect(r.ok && r.config.kernel[4]).toEqual({ export: { kind: "all" }, mergePaths: 4 });
    const p = compile("protocol kernel { merge paths on; ipv4 { export all; }; }");
    expect(p.ok && p.config.kernel[4]).toEqual({ export: { kind: "all" }, mergePaths: 16 });
    expect(error("protocol kernel { ipv4 { merge paths yes limit 300; }; }")).toBe("2:48 Merge paths limit must be in range 1-255");
    expect(error("protocol bgp { local as 1; neighbor 10.0.0.1 as 2; ipv4 { merge paths yes; }; }")).toBe("2:59 merge paths outside a kernel protocol: not supported by the game");
  });

  test("static gateways and weights", () => {
    const r = compile("protocol static { ipv4; route 192.0.2.0/24 via 10.0.0.1 via 10.0.0.3 weight 2; }");
    expect(r.ok && r.config.statics[0]!.multipath).toEqual([
      { via: 0x0a000001, weight: 1 },
      { via: 0x0a000003, weight: 2 },
    ]);
    expect(error("protocol static { ipv4; route 192.0.2.0/24 via 10.0.0.1 weight 257; }")).toBe("2:64 Weight must be in range 1-256");
  });
});
