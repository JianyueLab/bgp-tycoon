import { describe, expect, test } from "bun:test";
import type { OspfLsdb } from "@bgp-tycoon/net";
import { pfx } from "@bgp-tycoon/net/lab";
import { fixtureHost, stubNet } from "../testing/fixture.ts";
import { labNetwork } from "../testing/network.ts";
import { appliedBird, disableAfterErrors } from "./apply.ts";
import { newSession } from "./host.ts";
import { runShell } from "./shell.ts";

/** A shell on r1 of the lab network whose network is recomputed after each applying command. */
function lab() {
  const world = labNetwork();
  const session = newSession();
  let net = world.view();
  const run = (line: string, day = 1): string => {
    const res = runShell(world.host, session, line, net, { day, installedDay: 1 });
    if (res.effects.some((e) => e.kind === "applied" || e.kind === "enable" || e.kind === "clearBgp")) net = world.view();
    return res.output;
  };
  return { world, run };
}

const row = (out: string, name: string): string => out.split("\n").find((l) => l.startsWith(`${name} `)) ?? "";

describe("birdc disable, enable, restart, reload", () => {
  test("disable takes a protocol down and withdraws its routes; enable brings it back", () => {
    const { world, run } = lab();
    expect(run("ip route")).toContain("192.0.2.0/24 via 198.51.100.0");
    expect(run("birdc disable upstream_a")).toBe("BIRD 2.15 ready.\nupstream_a: disabled");
    expect(world.host.fs["/run/bird/disabled"]).toBe("upstream_a\n");
    expect(row(run("birdc show protocols"), "upstream_a")).toMatch(/^upstream_a\s+BGP\s+---\s+down\s+09:00:00$/);
    expect(run("birdc show protocols all upstream_a")).toContain("  BGP state:          Down");
    expect(run("ip route")).not.toContain("192.0.2.0/24");
    expect(run("birdc disable upstream_a")).toBe("BIRD 2.15 ready.\nupstream_a: already disabled");
    expect(run("birdc enable upstream_a")).toBe("BIRD 2.15 ready.\nupstream_a: enabled");
    expect(world.host.fs["/run/bird/disabled"]).toBeUndefined();
    expect(run("ip route")).toContain("192.0.2.0/24 via 198.51.100.0");
    expect(world.host.fs["/var/log/bird.log"]).toContain("<INFO> Disabling protocol upstream_a\n<INFO> Enabling protocol upstream_a\n");
  });

  test("disable works on any protocol: a static protocol's routes go", () => {
    const { run } = lab();
    expect(run("birdc disable static1")).toBe("BIRD 2.15 ready.\nstatic1: disabled");
    expect(run("ip route")).not.toContain("blackhole 203.0.113.0/24");
    expect(row(run("birdc show protocols"), "static1")).toMatch(/\sdown\s/);
  });

  test("a successful configure enables every disabled protocol, as BIRD 2.15 does", () => {
    const { world, run } = lab();
    run("birdc disable all");
    expect(world.host.fs["/run/bird/disabled"]!.split("\n").filter(Boolean)).toHaveLength(11);
    run("birdc configure");
    expect(world.host.fs["/run/bird/disabled"]).toBeUndefined();
    expect(row(run("birdc show protocols"), "upstream_a")).toMatch(/\sup\s/);
  });

  test("restart resets the protocol's Since; reload prints reloading for up protocols only", () => {
    const { world, run } = lab();
    expect(run("birdc restart upstream_a6", 3)).toBe("BIRD 2.15 ready.\nupstream_a6: restarted");
    expect(world.host.fs["/var/log/bird.log"]).toContain("<INFO> Restarting protocol upstream_a6");
    expect(row(run("birdc show protocols", 3), "upstream_a6")).toMatch(/\s09:00:00\s/);
    expect(row(run("birdc show protocols", 4), "upstream_a6")).toMatch(/\s2026-01-07\s/);
    expect(row(run("birdc show protocols", 4), "upstream_a")).toMatch(/\s00:00:00\s/);
    expect(run("birdc reload in upstream_a")).toBe("BIRD 2.15 ready.\nupstream_a: reloading");
    expect(run("birdc reload upstream_b")).toBe("BIRD 2.15 ready.");
    run("birdc disable upstream_a");
    expect(run("birdc reload out upstream_a")).toBe("BIRD 2.15 ready.\nupstream_a: already disabled");
    expect(run("birdc restart upstream_a")).toBe("BIRD 2.15 ready.\nupstream_a: already disabled");
  });

  test("disable and enable reset the protocol's Since", () => {
    const { run } = lab();
    run("birdc disable upstream_a", 3);
    expect(row(run("birdc show protocols", 3), "upstream_a")).toMatch(/\sdown\s+09:00:00/);
    run("birdc enable upstream_a", 4);
    expect(row(run("birdc show protocols", 4), "upstream_a")).toMatch(/\sup\s+09:00:00/);
  });
});

describe("BGP options in birdc and the log", () => {
  test("disable after error: Bad peer AS takes the protocol down with the error until enabled", () => {
    const { world, run } = lab();
    world.host.fs["/etc/bird/bird.conf"] = world.host.fs["/etc/bird/bird.conf"]!.replace("protocol bgp upstream_b { local as 64512;", "protocol bgp upstream_b { local as 64512; disable after error;");
    run("birdc configure");
    expect(disableAfterErrors(world.host, world.view())).toBe(true);
    expect(world.host.fs["/run/bird/disabled"]).toBe("upstream_b\tReceived: Bad peer AS\n");
    expect(row(run("birdc show protocols"), "upstream_b")).toMatch(/^upstream_b\s+BGP\s+---\s+down\s+00:00:00\s+Received: Bad peer AS$/);
    expect(disableAfterErrors(world.host, world.view())).toBe(false);
    run("birdc enable upstream_b");
    expect(world.host.fs["/run/bird/disabled"]).toBeUndefined();
  });

  test("a passive session that is not up shows Passive", () => {
    const host = fixtureHost();
    const out = runShell(host, newSession(), "birdc show protocols", stubNet({ sessions: () => [{ name: "upstream_a", state: "Idle", info: "", neighborId: null, routes: [], passive: true }] })).output;
    expect(row(out, "upstream_a")).toMatch(/^upstream_a\s+BGP\s+---\s+start\s+00:00:00\s+Passive$/);
  });

  test("a passive session with an error shows Passive and the error", () => {
    const host = fixtureHost();
    const out = runShell(host, newSession(), "birdc show protocols", stubNet({ sessions: () => [{ name: "upstream_a", state: "Idle", info: "Error: Bad peer AS: 64999", neighborId: null, routes: [], passive: true, badPeerAs: true }] })).output;
    expect(row(out, "upstream_a")).toMatch(/^upstream_a\s+BGP\s+---\s+start\s+00:00:00\s+Passive {7}Error: Bad peer AS: 64999$/);
  });

  test("disable after error: a passive session takes the Bad peer AS NOTIFICATION it received as an error", () => {
    const { world, run } = lab();
    world.host.fs["/etc/bird/bird.conf"] = world.host.fs["/etc/bird/bird.conf"]!.replace("protocol bgp upstream_b { local as 64512;", "protocol bgp upstream_b { local as 64512; passive; disable after error;");
    run("birdc configure");
    expect(row(run("birdc show protocols"), "upstream_b")).toMatch(/^upstream_b\s+BGP\s+---\s+start\s+00:00:00\s+Passive {7}Received: Bad peer AS$/);
    expect(disableAfterErrors(world.host, world.view())).toBe(true);
    expect(world.host.fs["/run/bird/disabled"]).toBe("upstream_b\tReceived: Bad peer AS\n");
  });
});

describe("birdc show ospf neighbors", () => {
  test("priority and state/position columns", () => {
    const out = runShell(fixtureHost(), newSession(), "birdc show ospf neighbors", stubNet()).output;
    expect(out).toBe("BIRD 2.15 ready.\nThere is no OSPF protocol running");
    const host = labNetwork().host;
    host.fs["/etc/bird/bird.conf"] = host.fs["/etc/bird/bird.conf"]!.replace('protocol ospf v2 core { area 0 { interface "eth2";', 'protocol ospf v2 core { area 0 { interface "eth2" { priority 5; };');
    const s = newSession();
    expect(runShell(host, s, "birdc configure", stubNet()).output.split("\n").at(-1)).toBe("Reconfigured");
    expect(appliedBird(host)!.ospf.find((o) => o.version === 2)!.areas[0]!.ifaces.find((i) => i.name === "eth2")).toMatchObject({ priority: 5 });
    const ospfView = stubNet({ ospfNeighbors: () => [{ version: 2, routerId: 0x0a0000ff, iface: "eth2", addr: 0x0a000001, state: "2-Way", priority: 0, role: "Other" }] });
    expect(runShell(host, s, "birdc show ospf neighbors core", ospfView).output.split("\n").at(-1)).toBe("10.0.0.255  \t  0\t2-Way/Other   \t30.000\teth2       10.0.0.1");
  });
});

describe("birdc show interfaces and show ospf", () => {
  test("show interfaces summary: the first address of each family", () => {
    const { run } = lab();
    expect(run("birdc show interfaces summary")).toBe(
      [
        "BIRD 2.15 ready.",
        "Interface  State  IPv4 address       IPv6 address",
        "lo         up     127.0.0.1/8        2001:db8:100::1/128",
        "eth1       up     198.51.100.1/31    2001:db8:ffff::1/127",
        "eth2       up     10.0.0.0/31        fd00::/127",
        "eth3       up     198.51.100.3/31",
      ].join("\n"),
    );
  });

  test("show interfaces: flags, MTU, and every address with its opposite end and scope", () => {
    const { run } = lab();
    const out = run("birdc show interfaces").split("\n");
    expect(out.slice(1, 7)).toEqual([
      "lo up (index=1)",
      "\tMultiAccess AdminUp LinkUp Loopback Ignored MTU=65536",
      "\t127.0.0.1/8 (Preferred, scope host)",
      "\t203.0.113.1/32 (scope univ)",
      "\t2001:db8:100::1/128 (Preferred, scope univ)",
      "\t::1/128 (scope host)",
    ]);
    const eth2 = out.indexOf("eth2 up (index=3)");
    expect(out.slice(eth2 + 1, eth2 + 5)).toEqual([
      "\tMultiAccess Broadcast Multicast AdminUp LinkUp MTU=1500",
      "\t10.0.0.0/31 (Preferred, opposite 10.0.0.1, scope site)",
      "\tfd00::/127 (Preferred, opposite fd00::1, scope site)",
      "\tfe80::5054:ff:fe00:102/64 (Preferred, scope link)",
    ]);
  });

  test("no device protocol: BIRD knows no interface", () => {
    const { world, run } = lab();
    world.host.fs["/etc/bird/bird.conf"] = world.host.fs["/etc/bird/bird.conf"]!.replace("protocol device {}\n", "");
    run("birdc configure");
    expect(run("birdc show interfaces")).toBe("BIRD 2.15 ready.");
  });

  test("show ospf interface: in interface index order; a loopback is an nbma stub", () => {
    const { run } = lab();
    expect(run("birdc show ospf interface core")).toBe(
      [
        "BIRD 2.15 ready.",
        "core:",
        "Interface lo (203.0.113.1/32)",
        "\tType: nbma",
        "\tArea: 0.0.0.0 (0)",
        "\tState: Waiting (stub)",
        "\tPriority: 1",
        "\tCost: 10",
        "\tECMP weight: 1",
        "\tHello timer: 10",
        "\tPoll timer: 20",
        "\tWait timer: 40",
        "\tDead timer: 40",
        "\tRetransmit timer: 5",
        "\tDesignated router (ID): 0.0.0.0",
        "\tDesignated router (IP): 0.0.0.0",
        "\tBackup designated router (ID): 0.0.0.0",
        "\tBackup designated router (IP): 0.0.0.0",
        "Interface eth2 (10.0.0.0/31)",
        "\tType: ptp",
        "\tArea: 0.0.0.0 (0)",
        "\tState: PtP",
        "\tPriority: 1",
        "\tCost: 10",
        "\tECMP weight: 1",
        "\tHello timer: 10",
        "\tWait timer: 40",
        "\tDead timer: 40",
        "\tRetransmit timer: 5",
      ].join("\n"),
    );
    expect(run("birdc show ospf interface")).toContain("\tRetransmit timer: 5\n\ncore6:\nInterface eth2 (IID 0)\n");
    expect(run("birdc show ospf interface nope")).toBe("BIRD 2.15 ready.\nnope: no such OSPF protocol");
    expect(run("birdc show ospf interface upstream_a")).toBe("BIRD 2.15 ready.\nupstream_a: Not a OSPF protocol");
  });

  test("a disabled OSPF protocol is not up, and an unnamed command skips it", () => {
    const { run } = lab();
    run("birdc disable core");
    expect(run("birdc show ospf interface core")).toBe("BIRD 2.15 ready.\ncore: is not up");
    expect(run("birdc show ospf interface")).toStartWith("BIRD 2.15 ready.\ncore6:\n");
    expect(run("birdc show ospf state core")).toBe("BIRD 2.15 ready.\ncore: is not up");
    expect(run("birdc show ospf state")).toStartWith("BIRD 2.15 ready.\n\narea 0.0.0.0\n\n\trouter 10.255.0.2\n");
  });

  test("show ospf state takes exactly one protocol and prints no protocol header", () => {
    const { run } = lab();
    expect(run("birdc show ospf state")).toBe("BIRD 2.15 ready.\nThere are multiple OSPF protocols running");
    expect(run("birdc show ospf topology upstream_a")).toBe("BIRD 2.15 ready.\nupstream_a: Not a OSPF protocol");
    expect(runShell(fixtureHost(), newSession(), "birdc show ospf state", stubNet()).output).toBe("BIRD 2.15 ready.\nThere is no OSPF protocol running");
    const state = run("birdc show ospf state core");
    expect(state).toStartWith("BIRD 2.15 ready.\n\narea 0.0.0.0\n\n\trouter 10.255.0.2\n");
    expect(state).toContain("\trouter 203.0.113.1\n\t\tdistance 0\n\t\trouter 10.255.0.2 metric 10\n\t\tstubnet 10.0.0.0/31 metric 10\n\t\tstubnet 203.0.113.1/32 metric 0");
    expect(run("birdc show ospf topology core")).not.toContain("stubnet");
  });

  test("show ospf state: network nodes follow every router node", () => {
    const host = labNetwork().host;
    const net = { kind: "network", prefix: pfx("10.0.0.0/24"), dr: 0x0a000001, drIface: 3, metric: 10 } as const;
    const v2: OspfLsdb = {
      dev: "r1",
      version: 2,
      area: 0,
      routers: [
        { id: 0x0a000001, distance: 0, links: [net, { kind: "stubnet", prefix: pfx("203.0.113.1/32"), metric: 0 }] },
        { id: 0x0a000002, distance: 10, links: [net, { kind: "xnetwork", prefix: pfx("10.9.0.0/16"), metric: 20 }] },
      ],
      networks: [{ prefix: pfx("10.0.0.0/24"), dr: 0x0a000001, drIface: 3, distance: 10, routers: [0x0a000001, 0x0a000002], addresses: [] }],
    };
    const v3: OspfLsdb = {
      ...v2,
      version: 3,
      routers: v2.routers.map((r) => ({ ...r, links: [{ ...net, prefix: null }] })),
      networks: [{ ...v2.networks[0]!, prefix: null, addresses: [pfx("fd00::/64")] }],
    };
    const view = stubNet({ ospfLsdb: () => [v2, v3] });
    const show = (cmd: string) => runShell(host, newSession(), `birdc ${cmd}`, view).output;
    expect(show("show ospf state core")).toBe(
      [
        "BIRD 2.15 ready.",
        "",
        "area 0.0.0.0",
        "",
        "\trouter 10.0.0.1",
        "\t\tdistance 0",
        "\t\tnetwork 10.0.0.0/24 metric 10",
        "\t\tstubnet 203.0.113.1/32 metric 0",
        "",
        "\trouter 10.0.0.2",
        "\t\tdistance 10",
        "\t\tnetwork 10.0.0.0/24 metric 10",
        "\t\txnetwork 10.9.0.0/16 metric 20",
        "",
        "\tnetwork 10.0.0.0/24",
        "\t\tdr 10.0.0.1",
        "\t\tdistance 10",
        "\t\trouter 10.0.0.1",
        "\t\trouter 10.0.0.2",
      ].join("\n"),
    );
    expect(show("show ospf topology core")).not.toMatch(/stubnet|xnetwork/);
    expect(show("show ospf state core6")).toBe(
      [
        "BIRD 2.15 ready.",
        "",
        "area 0.0.0.0",
        "",
        "\trouter 10.0.0.1",
        "\t\tdistance 0",
        "\t\tnetwork [10.0.0.1-3] metric 10",
        "",
        "\trouter 10.0.0.2",
        "\t\tdistance 10",
        "\t\tnetwork [10.0.0.1-3] metric 10",
        "",
        "\tnetwork [10.0.0.1-3]",
        "\t\tdistance 10",
        "\t\trouter 10.0.0.1",
        "\t\trouter 10.0.0.2",
        "\t\taddress fd00::/64",
      ].join("\n"),
    );
    expect(show("show ospf topology core6")).not.toContain("address");
  });
});

describe("birdc show route PREFIX and count", () => {
  test("count prints routes shown, routes in the table and networks, per table, with a total", () => {
    const { run } = lab();
    const out = run("birdc show route count").split("\n");
    expect(out[0]).toBe("BIRD 2.15 ready.");
    expect(out[1]).toMatch(/^(\d+) of \1 routes for \d+ networks in table master4$/);
    expect(out[2]).toMatch(/^(\d+) of \1 routes for \d+ networks in table master6$/);
    expect(out[3]).toMatch(/^Total: \d+ of \d+ routes for \d+ networks in 2 tables$/);
    expect(run("birdc show route table master6 count").split("\n")).toHaveLength(2);
  });

  test("routes and networks count the whole table; only shown routes depend on the protocol (rt-show.c rt_counter, show_counter)", () => {
    const { run } = lab();
    const listed = run("birdc show route protocol upstream_a").split("\n").filter((l) => l.includes("[upstream_a ")).length;
    const table = run("birdc show route table master4 count").split("\n")[1]!;
    const [, total, nets] = table.match(/^\d+ of (\d+) routes for (\d+) networks in table master4$/)!;
    // upstream_a has only an IPv4 channel, so only master4 is counted, and one table needs no total.
    expect(run("birdc show route protocol upstream_a count")).toBe(`BIRD 2.15 ready.\n${listed} of ${total} routes for ${nets} networks in table master4`);
    expect(run("birdc show route export upstream_a count").split("\n")).toHaveLength(2);
  });

  test("with filtered, routes and networks count only the filtered routes", () => {
    const { world, run } = lab();
    world.host.fs["/etc/bird/bird.conf"] = world.host.fs["/etc/bird/bird.conf"]!.replace(
      "ipv4 { import all; export filter to_upstream; }",
      "ipv4 { import keep filtered; import where net != 64.0.0.0/2; export filter to_upstream; }",
    );
    run("birdc configure");
    expect(run("birdc show route filtered count")).toBe(
      "BIRD 2.15 ready.\n1 of 1 routes for 1 networks in table master4\n0 of 0 routes for 0 networks in table master6\nTotal: 1 of 1 routes for 1 networks in 2 tables",
    );
  });

  test("an address or prefix with count prints no counters, only Network not found when nothing matches", () => {
    const { run } = lab();
    expect(run("birdc show route 192.0.2.0/24 count")).toBe("BIRD 2.15 ready.");
    expect(run("birdc show route for 2001:db8:aaaa::1 count")).toBe("BIRD 2.15 ready.");
    expect(run("birdc show route for 200.0.0.1 count")).toBe("BIRD 2.15 ready.\nNetwork not found");
    expect(run("birdc show route 192.0.2.0/25 count")).toBe("BIRD 2.15 ready.\nNetwork not found");
  });

  test("a bare prefix is an exact match (BIRD's r_args); a bare address is a syntax error", () => {
    const { run } = lab();
    expect(run("birdc show route 192.0.2.0/25")).toBe("BIRD 2.15 ready.\nNetwork not found");
    expect(run("birdc show route for 192.0.2.0/25")).toContain("192.0.2.0/24");
    expect(run("birdc show route 192.0.2.0/24")).toContain("192.0.2.0/24");
    expect(run("birdc show route 192.0.2.1")).toBe("BIRD 2.15 ready.\nsyntax error, unexpected '192.0.2.1'");
  });
});

describe("kernel routes from networkd", () => {
  test("a [Route] shows as proto static, wins over BIRD by prefix length, and goes with a reload that drops it", () => {
    const { world, run } = lab();
    world.host.fs["/etc/systemd/network/30-eth3.network"] += "\n[Route]\nDestination=192.0.2.0/25\nGateway=198.51.100.2\n";
    run("networkctl reload");
    expect(run("ip route")).toContain("192.0.2.0/25 via 198.51.100.2 dev eth3 proto static");
    expect(run("ip route get 192.0.2.1").split("\n")[0]).toBe("192.0.2.1 via 198.51.100.2 dev eth3 src 198.51.100.3 uid 0");
    world.host.fs["/etc/systemd/network/30-eth3.network"] = world.host.fs["/etc/systemd/network/30-eth3.network"]!.replace(/\n\[Route\][\s\S]*$/, "\n");
    run("networkctl reload");
    expect(run("ip route")).not.toContain("proto static");
  });
});

describe("ip route selectors and edits (spec 3.1)", () => {
  test("selectors filter as iproute2 does and leave out what they fix", () => {
    const { run } = lab();
    expect(run("ip route show dev eth2")).toBe(["10.0.0.0/31 proto kernel scope link src 10.0.0.0", "10.255.0.2/32 via 10.0.0.1 proto bird metric 32"].join("\n"));
    expect(run("ip route show proto kernel").split("\n")).toEqual([
      "10.0.0.0/31 dev eth2 scope link src 10.0.0.0",
      "198.51.100.0/31 dev eth1 scope link src 198.51.100.1",
      "198.51.100.2/31 dev eth3 scope link src 198.51.100.3",
      "203.0.113.1/32 dev lo scope link src 203.0.113.1",
    ]);
    expect(run("ip route show via 198.51.100.0").split("\n")).toEqual(["0.0.0.0/2 dev eth1 proto bird metric 32", "64.0.0.0/2 dev eth1 proto bird metric 32", "192.0.2.0/24 dev eth1 proto bird metric 32"]);
    expect(run("ip route show scope link").split("\n")).toContain("10.0.0.0/31 dev eth2 proto kernel src 10.0.0.0");
    expect(run("ip route show 192.0.2.0/24")).toBe("192.0.2.0/24 via 198.51.100.0 dev eth1 proto bird metric 32");
    expect(run("ip route show 192.0.2.0/25")).toBe("");
    expect(run("ip route show match 192.0.2.1")).toBe("192.0.2.0/24 via 198.51.100.0 dev eth1 proto bird metric 32");
    expect(run("ip route show root 198.51.100.0/24").split("\n")).toEqual(["198.51.100.0/31 dev eth1 proto kernel scope link src 198.51.100.1", "198.51.100.2/31 dev eth3 proto kernel scope link src 198.51.100.3"]);
    expect(run("ip route show table all")).toBe(run("ip route"));
    expect(run("ip route show table local")).toBe("");
    expect(run("ip route show proto boot")).toBe("");
    expect(run("ip -6 route show dev eth2")).toBe(["fd00::/127 proto kernel metric 256 pref medium", "fe80::/64 proto kernel metric 256 pref medium"].join("\n"));
    expect(run("ip route show dev eth9")).toBe('Cannot find device "eth9"');
    expect(run("ip route show proto foo")).toBe('Error: argument "foo" is wrong: "protocol" value is invalid');
    expect(run("ip route show nonsense")).toBe('Error: any valid prefix is expected rather than "nonsense".');
  });

  test("add, replace and del runtime routes; a networkd reload drops them", () => {
    const { run } = lab();
    expect(run("ip route add 192.0.2.0/25 via 198.51.100.2")).toBe("");
    expect(run("ip route show proto static")).toBe("192.0.2.0/25 via 198.51.100.2 dev eth3");
    expect(run("ip route add 192.0.2.0/25 via 198.51.100.2")).toBe("RTNETLINK answers: File exists");
    expect(run("ip route add 192.0.2.0/25 via 198.51.100.2 metric 10")).toBe("");
    expect(run("ip route replace 192.0.2.0/25 via 198.51.100.0")).toBe("");
    expect(run("ip route show 192.0.2.0/25").split("\n")).toEqual(["192.0.2.0/25 via 198.51.100.0 dev eth1 proto static", "192.0.2.0/25 via 198.51.100.2 dev eth3 proto static metric 10"]);
    expect(run("ip route get 192.0.2.1").split("\n")[0]).toBe("192.0.2.1 via 198.51.100.0 dev eth1 src 198.51.100.1 uid 0");
    expect(run("ip route del 192.0.2.0/25 metric 10")).toBe("");
    expect(run("ip route del 192.0.2.0/24")).toBe("RTNETLINK answers: No such process");
    expect(run("ip -6 route add 2001:db8:dead::/48 dev eth2")).toBe("");
    expect(run("ip -6 route show proto static")).toBe("2001:db8:dead::/48 dev eth2 metric 1024 pref medium");
    run("networkctl reload");
    expect(run("ip route show proto static")).toBe("");
    expect(run("ip -6 route show proto static")).toBe("");
  });

  test("the family of `default` and of the destination follows -4/-6, else the gateway", () => {
    const { run } = lab();
    expect(run("ip -6 route add default via fd00::1")).toBe("");
    expect(run("ip -6 route show proto static")).toBe("default via fd00::1 dev eth2 metric 1024 pref medium");
    expect(run("ip route show proto static")).toBe("");
    expect(run("ip -6 route del default")).toBe("");
    expect(run("ip route add default via fd00::1")).toBe("");
    expect(run("ip -6 route show proto static")).toBe("default via fd00::1 dev eth2 metric 1024 pref medium");
    expect(run("ip -6 route del default via fd00::1")).toBe("");
    expect(run("ip -6 route add default dev eth2")).toBe("");
    expect(run("ip route show proto static")).toBe("");
    expect(run("ip -6 route show proto static")).toBe("default dev eth2 metric 1024 pref medium");
    expect(run("ip route del default")).toBe("RTNETLINK answers: No such process");
    expect(run("ip -4 route add 2001:db8::/32 dev eth1")).toBe('Error: inet prefix is expected rather than "2001:db8::/32".');
    expect(run("ip -6 route add 10.9.0.0/16 dev eth1")).toBe('Error: inet6 prefix is expected rather than "10.9.0.0/16".');
    expect(run("ip -6 route add 2001:db8::/32 via 10.0.0.1")).toBe('Error: inet6 address is expected rather than "10.0.0.1".');
  });

  test("errors as iproute2 and the kernel print them", () => {
    const { world, run } = lab();
    expect(run("ip route add 10.9.0.0/16 via 192.0.2.9")).toBe("Error: Nexthop has invalid gateway.");
    expect(run("ip route add 10.9.0.0/16 via 10.0.0.1 dev eth1")).toBe("Error: Nexthop has invalid gateway.");
    expect(run("ip route add 10.9.0.0/16 dev eth9")).toBe('Cannot find device "eth9"');
    expect(run("ip route add 10.9.0.1/16 via 10.0.0.1")).toBe("Error: Invalid prefix for given prefix length.");
    expect(run("ip route add 10.9.0.0/16 via 10.0.0.1 metric x")).toBe('Error: argument "x" is wrong: "metric" value is invalid');
    expect(run("ip route add 10.9.0.0/16 via")).toBe('Command line is not complete. Try option "help"');
    expect(run("ip route add 10.9.0.0/16 via 10.0.0.1 onlink")).toBe('Error: either "to" is duplicate, or "onlink" is a garbage.');
    expect(run("ip route add 10.9.0.0/16")).toBe("RTNETLINK answers: No such device");
    world.host.fs["/etc/systemd/network/30-eth3.network"] += "\n[Link]\nActivationPolicy=down\n";
    run("networkctl reload");
    expect(run("ip route add 10.9.0.0/16 dev eth3")).toBe("Error: Nexthop device is not up.");
  });
});

describe("systemctl restart (spec 3.2)", () => {
  test("restart bird logs the stop and the start, enables every disabled protocol and resets Since", () => {
    const { world, run } = lab();
    run("birdc disable upstream_a");
    expect(run("systemctl restart bird", 3)).toBe("");
    expect(world.host.fs["/run/bird/disabled"]).toBeUndefined();
    const log = world.host.fs["/var/log/bird.log"]!.trimEnd().split("\n");
    // A freshly started daemon logs no reconfiguration and enables nothing: its protocols simply start.
    expect(log.slice(log.indexOf("<INFO> Shutting down"))).toEqual(["<INFO> Shutting down", "<FATAL> Shutdown completed", "<INFO> Started"]);
    expect(row(run("birdc show protocols", 3), "upstream_a")).toMatch(/^upstream_a\s+BGP\s+---\s+up\s+09:00:00\s+Established$/);
    expect(row(run("birdc show protocols", 4), "device1")).toMatch(/\s2026-01-07\s*$/);
  });

  test("reload keeps Since and logs no restart", () => {
    const { world, run } = lab();
    run("systemctl reload bird", 3);
    expect(world.host.fs["/var/log/bird.log"]).not.toContain("Shutting down");
    expect(row(run("birdc show protocols", 3), "device1")).toMatch(/\s00:00:00\s*$/);
  });

  test("a restart with a broken file fails like reload and keeps BIRD running", () => {
    const { world, run } = lab();
    world.host.fs["/etc/bird/bird.conf"] += "protocol bogus {}\n";
    expect(run("systemctl restart bird")).toBe('Job for bird.service failed because the control process exited with error code.\nSee "systemctl status bird.service" for details.');
    expect(world.host.fs["/var/log/bird.log"]).not.toContain("Shutting down");
    expect(row(run("birdc show protocols"), "upstream_a")).toMatch(/\sup\s/);
  });

  test("restart systemd-networkd re-applies the files and drops runtime routes", () => {
    const { run } = lab();
    run("ip route add 192.0.2.0/25 via 198.51.100.2");
    expect(run("systemctl restart systemd-networkd")).toBe("");
    expect(run("ip route show proto static")).toBe("");
  });
});

describe("VLANs and bonds on a Linux router (spec 3.3)", () => {
  test("a VLAN to upstream A: ip link, ping, networkctl, BIRD's interfaces", () => {
    const { world, run } = lab();
    world.lab.iface("a:eth1.100", "10.1.0.1/31").vlan = { parent: "eth1", id: 100 };
    world.host.fs["/etc/systemd/network/15-eth1.100.netdev"] = "[NetDev]\nName=eth1.100\nKind=vlan\n\n[VLAN]\nId=100\n";
    world.host.fs["/etc/systemd/network/10-eth1.network"] += "VLAN=eth1.100\n";
    world.host.fs["/etc/systemd/network/16-eth1.100.network"] = "[Match]\nName=eth1.100\n\n[Network]\nAddress=10.1.0.0/31\n";
    expect(run("networkctl reload")).toBe("");
    expect(run("ip link show dev eth1.100")).toBe(["5: eth1.100@eth1: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc noqueue state UP group default qlen 1000", "    link/ether 52:54:00:00:01:01 brd ff:ff:ff:ff:ff:ff"].join("\n"));
    expect(run("ip -br addr show dev eth1.100").split(/\s+/).slice(0, 3)).toEqual(["eth1.100@eth1", "UP", "10.1.0.0/31"]);
    expect(run("ping -c 1 10.1.0.1")).toContain("1 received");
    expect(run("networkctl")).toMatch(/^\s*5 eth1\.100\s+vlan\s+routable\s+configured$/m);
    expect(run("birdc show interfaces summary")).toContain("eth1.100   up     10.1.0.0/31");
    expect(world.host.fs["/run/systemd/network/15-eth1.100.netdev"]).toBe(world.host.fs["/etc/systemd/network/15-eth1.100.netdev"]);
  });

  test("a VLAN is a device for ip route dev, ping -I and OSPF's interface order", () => {
    const { world, run } = lab();
    world.lab.iface("a:eth1.100", "10.1.0.1/31").vlan = { parent: "eth1", id: 100 };
    world.host.fs["/etc/systemd/network/15-eth1.100.netdev"] = "[NetDev]\nName=eth1.100\nKind=vlan\n\n[VLAN]\nId=100\n";
    world.host.fs["/etc/systemd/network/10-eth1.network"] += "VLAN=eth1.100\n";
    world.host.fs["/etc/systemd/network/16-eth1.100.network"] = "[Match]\nName=eth1.100\n\n[Network]\nAddress=10.1.0.0/31\n";
    world.host.fs["/etc/bird/bird.conf"] = world.host.fs["/etc/bird/bird.conf"]!.replace('protocol ospf v2 core { area 0 { interface "eth2";', 'protocol ospf v2 core { area 0 { interface "eth2"; interface "eth1.100";');
    expect(run("networkctl reload")).toBe("");
    expect(run("birdc configure")).toContain("Reconfigured");
    expect(run("ip route add 192.0.2.128/25 via 10.1.0.1 dev eth1.100")).toBe("");
    expect(run("ip route show dev eth1.100")).toContain("192.0.2.128/25 via 10.1.0.1");
    expect(run("ping -c 1 -I eth1.100 10.1.0.1")).toContain("1 received");
    const order = [...run("birdc show ospf interface core").matchAll(/^Interface (\S+)/gm)].map((m) => m[1]);
    expect(order).toEqual(["lo", "eth2", "eth1.100"]);
  });

  test("a bond on eth2: MASTER and SLAVE flags, the bond answers", () => {
    const { world, run } = lab();
    world.host.fs["/etc/systemd/network/25-bond0.netdev"] = "[NetDev]\nName=bond0\nKind=bond\n";
    world.host.fs["/etc/systemd/network/20-eth2.network"] = "[Match]\nName=eth2\n\n[Network]\nBond=bond0\n";
    world.host.fs["/etc/systemd/network/26-bond0.network"] = "[Match]\nName=bond0\n\n[Network]\nAddress=10.0.0.0/31\n";
    expect(run("networkctl reload")).toBe("");
    expect(run("ip link show dev eth2").split("\n")[0]).toBe("3: eth2: <BROADCAST,MULTICAST,SLAVE,UP,LOWER_UP> mtu 1500 qdisc fq_codel master bond0 state UP group default qlen 1000");
    expect(run("ip link show dev bond0")).toBe(["5: bond0: <BROADCAST,MULTICAST,MASTER,UP,LOWER_UP> mtu 1500 qdisc noqueue state UP group default qlen 1000", "    link/ether 52:54:00:00:01:02 brd ff:ff:ff:ff:ff:ff"].join("\n"));
    expect(run("ping -c 1 10.0.0.1")).toContain("1 received");
    expect(run("networkctl")).toMatch(/^\s*3 eth2\s+ether\s+enslaved\s+configured$/m);
    expect(run("birdc show interfaces")).toContain("eth2 up (index=3 master=bond0)");
  });
});
