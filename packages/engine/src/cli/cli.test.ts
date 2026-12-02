import { describe, expect, test } from "bun:test";
import { computeNetwork } from "../net/compute.ts";
import { compileAll, miniWorld, rid } from "../net/testkit.ts";
import { runCommand } from "./index.ts";

/** r1 (AS65001) – eBGP – r2 (AS65002) – OSPF + iBGP – r3 (AS65002); r1 also has a session to nobody. */
const world = miniWorld({
  routers: [
    { name: "r1", asn: 65001, lo4: "10.0.0.1" },
    { name: "r2", asn: 65002, lo4: "10.0.0.2" },
    { name: "r3", asn: 65002, lo4: "10.0.0.3" },
  ],
  links: [
    { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31", v6: "fd01::/127" },
    { a: "r2:eth1", b: "r3:eth0", v4: "10.1.0.2/31", up: true },
  ],
});
const confs = {
  r1:
    "router id 10.0.0.1;\nprotocol device {}\n" +
    "protocol static origin { ipv4; route 192.0.2.0/24 blackhole; route 198.51.100.0/24 blackhole; }\n" +
    "protocol bgp up { local as 65001; neighbor 10.1.0.1 as 65002; ipv4 { import all; export all; }; }\n" +
    "protocol bgp ghost { local as 65001; neighbor 10.9.9.9 as 65009; ipv4 { import all; export all; }; }\n",
  r2:
    "router id 10.0.0.2;\nprotocol device {}\nprotocol direct { ipv4; interface \"lo\"; }\n" +
    "protocol ospf v2 o4 { ipv4 { import all; }; area 0 { interface \"lo\" { stub yes; }; interface \"eth1\" { type ptp; cost 5; }; }; }\n" +
    "filter tag { bgp_community.add((65002, 3)); bgp_local_pref = 50; accept; }\n" +
    "protocol bgp cust { local as 65002; neighbor 10.1.0.0 as 65001; ipv4 { import filter tag; export none; }; }\n" +
    "protocol bgp ib { local as 65002; neighbor 10.0.0.3 as 65002; source address 10.0.0.2; multihop; ipv4 { import all; export all; next hop self; }; }\n",
  r3:
    "router id 10.0.0.3;\nprotocol device {}\nprotocol direct { ipv4; interface \"lo\"; }\n" +
    "protocol ospf v2 o4 { ipv4 { import all; }; area 0 { interface \"lo\" { stub yes; }; interface \"eth0\" { type ptp; cost 5; }; }; }\n" +
    "protocol bgp ib { local as 65002; neighbor 10.0.0.2 as 65002; source address 10.0.0.3; multihop; ipv4 { import all; export all; }; }\n",
};
for (const [name, text] of Object.entries(confs)) world.routers[rid(world, name)]!.configs = { "bird.conf": text };
const net = computeNetwork(world, compileAll(world, confs));
const r1 = rid(world, "r1");
const r2 = rid(world, "r2");
const r3 = rid(world, "r3");
const run = (router: number, line: string) => runCommand(net, world, router, line);

describe("show protocols", () => {
  test("BIRD column layout, config order", () => {
    const lines = run(r2, "show protocols").split("\n");
    expect(lines[0]).toMatch(/^Name\s+Proto\s+Table\s+State\s+Since\s+Info$/);
    const names = lines.slice(1).filter(Boolean).map((l) => l.split(/\s+/)[0]);
    expect(names).toEqual(["device1", "direct1", "o4", "cust", "ib"]);
    const col = (h: string) => lines[0]!.indexOf(h);
    const cust = lines.find((l) => l.startsWith("cust"))!;
    expect(cust.slice(col("Proto")).split(/\s+/).slice(0, 3)).toEqual(["BGP", "master4", "up"]);
    expect(cust.slice(col("Info"))).toBe("Established");
    expect(lines.find((l) => l.startsWith("o4"))!.slice(col("Info"))).toBe("Running");
    expect(lines.find((l) => l.startsWith("device1"))!.slice(col("Proto")).split(/\s+/).slice(0, 3)).toEqual(["Device", "---", "up"]);
  });

  test("down sessions show state and reason", () => {
    const out = run(r1, "show protocols");
    expect(out).toMatch(/^ghost\s+BGP\s+master4\s+start\s+\S+\s+Connect\s+Socket: No route to host$/m);
  });

  test("show protocols all <name> adds details", () => {
    const out = run(r2, "show protocols all cust");
    expect(out).toMatch(/^cust\s+BGP/m);
    expect(out).not.toMatch(/^ib\s/m);
    expect(out).toContain("Neighbor address: 10.1.0.0");
    expect(out).toContain("Neighbor AS:      65001");
    expect(out).toMatch(/Routes:\s+2 imported, 0 exported/);
  });

  test("abbreviations", () => {
    expect(run(r2, "sh pro")).toBe(run(r2, "show protocols"));
  });
});

describe("show route", () => {
  test("lines: prefix unicast [proto since] * (pref) [ASni] via ip on iface", () => {
    const out = run(r2, "show route");
    expect(out.split("\n")[0]).toBe("Table master4:");
    expect(out).toMatch(/^10\.0\.0\.3\/32\s+unicast \[o4 \S+\] \* \(150\/15\) via 10\.1\.0\.3 on eth1$/m);
    expect(out).toMatch(/^\s+unicast \[ib \S+ from 10\.0\.0\.3\] \(100\/15\) \[i\] via 10\.1\.0\.3 on eth1$/m);
    expect(out).toMatch(/^10\.0\.0\.2\/32\s+unicast \[direct1 \S+\] \* \(240\) dev lo$/m);
  });

  test("blackhole routes", () => {
    expect(run(r1, "show route")).toMatch(/^192\.0\.2\.0\/24\s+blackhole \[origin \S+\] \* \(200\)$/m);
  });

  test("show route all prints BGP attributes", () => {
    const out = run(r2, "show route all 192.0.2.0/24");
    expect(out).toContain("\tBGP.as_path: 65001\n");
    expect(out).toContain("\tBGP.next_hop: 10.1.0.0\n");
    expect(out).toContain("\tBGP.local_pref: 50\n");
    expect(out).toMatch(/\tBGP\.community: \(65002,3\)$/m);
    expect(out).toContain("\tBGP.origin: IGP\n");
  });

  test("iBGP route on r3 via next hop self", () => {
    expect(run(r3, "show route 192.0.2.0/24")).toMatch(/^192\.0\.2\.0\/24\s+unicast \[ib \S+ from 10\.0\.0\.2\] \* \(100\/15\) \[AS65001i\] via 10\.1\.0\.2 on eth0$/m);
  });

  test("for <ip> picks the longest match", () => {
    const out = run(r2, "show route for 192.0.2.77");
    expect(out).toMatch(/^192\.0\.2\.0\/24 /m);
    expect(out.split("\n").filter((l) => /^\d/.test(l))).toHaveLength(1);
    expect(run(r2, "show route for 10.0.0.3")).toMatch(/^10\.0\.0\.3\/32 /m);
    expect(run(r2, "show route for 203.0.113.1")).toBe("Network not found");
  });

  test("protocol filter and counts", () => {
    const out = run(r2, "show route protocol cust");
    expect(out.split("\n").filter((l) => /^\d/.test(l)).map((l) => l.split(" ")[0])).toEqual(["192.0.2.0/24", "198.51.100.0/24"]);
    expect(run(r2, "show route count")).toMatch(/^\d+ of \d+ routes for \d+ networks in table master4$/m);
  });

  test("table master4|master6", () => {
    expect(run(r1, "show route table master4")).toMatch(/^Table master4:$/m);
    expect(run(r1, "show route table master4")).not.toContain("master6");
    expect(run(r1, "show route table master6 for 192.0.2.1")).toBe("Network not found");
    expect(run(r1, "show route table master")).toBe("syntax error, unexpected master");
  });
});

describe("show ospf neighbors, show interfaces", () => {
  test("ospf neighbours", () => {
    const out = run(r2, "show ospf neighbors");
    expect(out).toContain("o4:");
    expect(out).toMatch(/^Router ID\s+Pri\s+State\s+DTime\s+Interface\s+Router IP$/m);
    expect(out).toMatch(/^10\.0\.0\.3\s+1\s+Full\/PtP\s+\S+\s+eth1\s+10\.1\.0\.3$/m);
  });

  test("ospf state: routers of the area by distance with adjacency costs", () => {
    const out = run(r2, "show ospf state o4");
    expect(out).toBe(["o4:", "", "area 0.0.0.0", "", "\trouter 10.0.0.2", "\t\tdistance 0", "\t\trouter 10.0.0.3 metric 5", "", "\trouter 10.0.0.3", "\t\tdistance 5", "\t\trouter 10.0.0.2 metric 5"].join("\n"));
    expect(run(r2, "sh o s nope")).toBe("syntax error, unexpected nope");
  });

  test("interfaces with addresses and state", () => {
    const out = run(r1, "show interfaces");
    expect(out).toMatch(/^lo up \(index=1\)$/m);
    expect(out).toMatch(/^eth0 up \(index=2\)$/m);
    expect(out).toContain("\t10.1.0.0/31 (Preferred, opposite 10.1.0.1, scope site)");
    expect(out).toContain("\tfd01::/127 (Preferred, scope global)");
  });
});

describe("errors", () => {
  test("unknown command", () => {
    expect(run(r1, "frobnicate")).toBe("syntax error, unexpected frobnicate");
    expect(run(r1, "show bananas")).toBe("syntax error, unexpected bananas");
    expect(run(r1, "show route for")).toBe("syntax error, unexpected end of line");
    expect(run(r1, "show route for 1.2.3.999")).toBe("syntax error, unexpected 1.2.3.999");
  });

  test("help lists every command", () => {
    const out = run(r1, "help");
    for (const c of ["show protocols", "show route", "table master4|master6", "show ospf neighbors", "show ospf state", "show interfaces"]) expect(out).toContain(c);
    expect(run(r1, "help me")).toBe("syntax error, unexpected me");
  });

  test("empty line", () => {
    expect(run(r1, "   ")).toBe("");
  });
});
