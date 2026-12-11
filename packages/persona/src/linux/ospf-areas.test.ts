import { describe, expect, test } from "bun:test";
import { computeNet } from "@bgp-tycoon/net";
import { Lab } from "@bgp-tycoon/net/lab";
import { birdConfigure, networkdReload } from "./apply.ts";
import { compileBird } from "./bird/compile.ts";
import { birdEvents } from "./birdlog.ts";
import { newSession, type LinuxHost } from "./host.ts";
import { netView } from "./net-adapter.ts";
import { runShell } from "./shell.ts";

/** r1 (files, `ospf` is its OSPF protocol body) and r2 on eth1; r2 redistributes 198.51.100.0/24 in area `r2Area`. */
function pair(ospf: string, r2Area: { id: number; type?: "stub" | "nssa" } = { id: 0 }) {
  const lab = new Lab();
  lab.device("r1", 65000, "10.255.0.1");
  lab.device("r2", 65000, "10.255.0.2");
  lab.link("r1:eth1", "r2:eth1");
  lab.iface("r2:eth1", "10.0.0.1/31");
  lab.iface("r2:lo", "10.255.0.2/32");
  lab.ospf("r2:eth1", 2, 10, { area: r2Area.id });
  lab.ospf("r2:lo", 2, 0, { passive: true, area: r2Area.id });
  if (r2Area.type) lab.cfg("r2").ospf[0]!.areas[0]!.type = r2Area.type;
  lab.static("r2", "198.51.100.0/24", null, true);
  lab.cfg("r2").ospf[0]!.export = { kind: "all" };
  const host: LinuxHost = {
    ifaces: ["eth1"],
    fs: {
      "/etc/systemd/network/10-eth1.network": "[Match]\nName=eth1\n\n[Network]\nAddress=10.0.0.0/31\n",
      "/etc/bird/bird.conf": `router id 10.255.0.1;\nprotocol device {}\nprotocol kernel { ipv4 { export all; }; }\nprotocol ospf v2 core { ${ospf} }\n`,
    },
    applied: null,
  };
  if (!networkdReload(host, []).ok) throw new Error("networkd");
  const r = birdConfigure(host, [], false);
  if (!r.ok) throw new Error(JSON.stringify(r));
  lab.configs.r1 = host.applied!;
  const view = netView(computeNet(lab.topology, lab.configs), "r1");
  const session = newSession();
  return { run: (line: string) => runShell(host, session, line, view).output, events: () => birdEvents(host.applied, view) };
}

describe("OSPF externals in birdc (spec §2)", () => {
  test("show route prints E2 with both metrics; show route all the OSPF attributes", () => {
    const { run } = pair('area 0 { interface "eth1"; };');
    expect(run("birdc show route 198.51.100.0/24")).toBe("BIRD 2.15 ready.\nTable master4:\n198.51.100.0/24      unicast [core 00:00:00] * E2 (150/10/10000) [10.255.0.2]\n\tvia 10.0.0.1 on eth1");
    expect(run("birdc show route 198.51.100.0/24 all")).toContain("\tType: OSPF-E2 univ\n\tOSPF.metric1: 10\n\tOSPF.metric2: 10000\n\tOSPF.tag: 0x00000000\n\tOSPF.router_id: 10.255.0.2");
    expect(run("birdc show ospf state")).toContain("\t\tstubnet 10.255.0.2/32 metric 0\n\t\texternal 198.51.100.0/24 metric2 10000");
    expect(run("birdc show route where source = RTS_OSPF_EXT2")).toContain("198.51.100.0/24");
  });

  test("an area type mismatch: no neighbour, and BIRD logs the dropped hellos", () => {
    const { run, events } = pair('area 1 { stub; interface "eth1"; };', { id: 1 });
    expect(run("birdc show ospf neighbors")).toBe("BIRD 2.15 ready.\ncore:\nRouter ID   \tPri\t     State     \tDTime\tInterface  Router IP");
    expect(events().state).toContain("<RMT> core: Bad HELLO packet from nbr 10.255.0.2 on eth1 - area type mismatch (2)");
  });

  test("a stub area gets the ABR's default route instead of externals", () => {
    const { run } = pair('area 1 { stub yes; interface "eth1"; };', { id: 1, type: "stub" });
    expect(run("birdc show route 198.51.100.0/24")).toBe("BIRD 2.15 ready.\nNetwork not found");
  });
});

describe("OSPF area options", () => {
  const ctx = { ifaces: ["eth1"], interfaces: [{ name: "eth1", up: true, mtu: 1500, addrs: [{ addr: 0x0a000000, len: 31 }] }] };
  const compile = (body: string) => compileBird(`router id 10.255.0.1;\nprotocol static { ipv4; route 192.0.2.0/24 blackhole; }\nprotocol ospf v2 o { ${body} }\n`, ctx);
  const error = (body: string): string => {
    const r = compile(body);
    return r.ok ? "compiled" : `${r.error.line}:${r.error.col} ${r.error.message}`;
  };

  test("stub, nssa, summary, default cost, translator, export filters", () => {
    const r = compile('ipv4 { export where source = RTS_STATIC; }; area 1 { nssa; summary yes; default cost 50; translator yes; translator stability 40; interface "eth1"; };');
    if (!r.ok) throw new Error(r.error.message);
    const o = r.config.ospf[0]!;
    expect(o.areas[0]).toEqual({ id: 1, ifaces: [{ name: "eth1", cost: 10, passive: false }], type: "nssa", summary: true, defaultCost: 50, translator: true });
    expect(o.export?.kind).toBe("program");
    expect(o.name).toBe("o");
    const s = compile('area 2 { stub; interface "eth1"; };');
    expect(s.ok && s.config.ospf[0]!.areas[0]!.type).toBe("stub");
  });

  test("errors", () => {
    expect(error('area 0 { stub; interface "eth1"; };')).toBe("3:31 Backbone area cannot be stub/NSSA");
    expect(error('area 1 { nssa; default nssa yes; interface "eth1"; };')).toBe("3:45 default nssa: not supported by the game");
    expect(error('area 1 { stub; default cost2 10; interface "eth1"; };')).toBe("3:45 default cost2: not supported by the game");
  });
});
