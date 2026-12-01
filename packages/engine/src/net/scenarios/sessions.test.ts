import { describe, expect, test } from "bun:test";
import { computeNetwork } from "../compute.ts";
import { compileAll, miniWorld } from "../testkit.ts";
import type { NetState } from "../types.ts";

/** r1 (AS65001) – r2 (AS65002) over a /31; r2 – r3 (AS65002) internal. */
const world = () =>
  miniWorld({
    routers: [
      { name: "r1", asn: 65001, lo4: "10.0.0.1", lo6: "fd00::1" },
      { name: "r2", asn: 65002, lo4: "10.0.0.2", lo6: "fd00::2" },
      { name: "r3", asn: 65002, lo4: "10.0.0.3", lo6: "fd00::3" },
    ],
    links: [
      { a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31", v6: "fd00:1::/127" },
      { a: "r2:eth1", b: "r3:eth0", v4: "10.1.0.2/31", v6: "fd00:1::2/127" },
    ],
  });

const bgp = (name: string, body: string) => `protocol bgp ${name} {\n${body}\n}\n`;
const ebgp = (local: number, nbr: string, as: number, extra = "", ch = "ipv4 { import all; export none; };") =>
  `  local as ${local};\n  neighbor ${nbr} as ${as};\n  ${extra}\n  ${ch}`;
const OSPF = `
protocol ospf v2 o4 {
  ipv4 { import all; };
  area 0 { interface "lo" { stub yes; }; interface "eth1", "eth0" { type ptp; }; };
}`;

function state(net: NetState, router: number, proto: string) {
  const s = net.sessions.find((x) => x.router === router && x.proto === proto);
  if (!s) throw new Error(`no session ${proto} on router ${router}`);
  return s;
}
const short = (net: NetState, router: number, proto: string) => {
  const s = state(net, router, proto);
  return `${s.state} ${s.info}`.trim();
};

function run(confs: Record<string, string>) {
  const w = world();
  return computeNetwork(w, compileAll(w, confs));
}

describe("BGP sessions", () => {
  test("eBGP over a directly connected /31 → Established", () => {
    const net = run({ r1: bgp("p", ebgp(65001, "10.1.0.1", 65002)), r2: bgp("p", ebgp(65002, "10.1.0.0", 65001)) });
    expect(state(net, 0, "p")).toEqual({
      router: 0, proto: "p", peerRouter: 1, peerProto: "p", state: "Established", info: "", ibgp: false, families: [4],
      routesImported: { 4: 0, 6: 0 }, routesExported: { 4: 0, 6: 0 },
    });
    expect(short(net, 1, "p")).toBe("Established");
  });

  test("nobody owns the neighbour address → Connect, No route to host", () => {
    const net = run({ r1: bgp("p", ebgp(65001, "10.1.0.9", 65002)) });
    expect(short(net, 0, "p")).toBe("Connect Socket: No route to host");
    expect(state(net, 0, "p").peerRouter).toBeNull();
  });

  test("owner not reachable → Connect, No route to host", () => {
    const net = run({ r1: bgp("p", ebgp(65001, "10.0.0.3", 65002, "multihop;")), r3: bgp("p", ebgp(65002, "10.1.0.0", 65001, "multihop;")) });
    expect(short(net, 0, "p")).toBe("Connect Socket: No route to host");
  });

  test("peer owns the address but has no matching protocol → Active, Connection refused", () => {
    const net = run({ r1: bgp("p", ebgp(65001, "10.1.0.1", 65002)), r2: bgp("p", ebgp(65002, "10.1.0.4", 65001)) });
    expect(short(net, 0, "p")).toBe("Active Socket: Connection refused");
    expect(short(net, 1, "p")).toBe("Connect Socket: No route to host");
  });

  test("not directly connected and no multihop → Connect, No route to host", () => {
    const r2 = `protocol static { ipv4; route 10.0.0.1/32 via 10.1.0.0; }\n${OSPF.replace("ipv4 { import all; };", "ipv4 { import all; export all; };")}`;
    const r3 = OSPF;
    const confs = {
      r1: `protocol static { ipv4; route 10.0.0.3/32 via 10.1.0.1; }\n${bgp("p", ebgp(65001, "10.0.0.3", 65002, "source address 10.0.0.1;"))}`,
      r2,
      r3: r3 + bgp("p", ebgp(65002, "10.0.0.1", 65001, "source address 10.0.0.3; multihop;")),
    };
    expect(short(run(confs), 0, "p")).toBe("Connect Socket: No route to host");
    confs.r1 = confs.r1.replace("source address 10.0.0.1;", "source address 10.0.0.1; multihop 2;");
    expect(short(run(confs), 0, "p")).toBe("Established");
    // TTL 1 cannot cross r2.
    confs.r1 = confs.r1.replace("multihop 2;", "multihop 1;");
    expect(short(run(confs), 0, "p")).toBe("Connect Socket: No route to host");
  });

  test("ASN mismatch → Idle, Bad peer AS on both ends (BIRD error classes)", () => {
    const net = run({ r1: bgp("p", ebgp(65001, "10.1.0.1", 65009)), r2: bgp("p", ebgp(65002, "10.1.0.0", 65001)) });
    expect(short(net, 0, "p")).toBe("Idle BGP Error: Bad peer AS");
    expect(short(net, 1, "p")).toBe("Idle Received: Bad peer AS");
  });

  test("password mismatch → Connect, Authentication failed", () => {
    const net = run({ r1: bgp("p", ebgp(65001, "10.1.0.1", 65002, `password "a";`)), r2: bgp("p", ebgp(65002, "10.1.0.0", 65001, `password "b";`)) });
    expect(short(net, 0, "p")).toBe("Connect Error: Authentication failed");
    expect(short(net, 1, "p")).toBe("Connect Error: Authentication failed");
    const ok = run({ r1: bgp("p", ebgp(65001, "10.1.0.1", 65002, `password "a";`)), r2: bgp("p", ebgp(65002, "10.1.0.0", 65001, `password "a";`)) });
    expect(short(ok, 0, "p")).toBe("Established");
  });

  test("a down link takes the session down", () => {
    const w = miniWorld({
      routers: [{ name: "r1", asn: 65001, lo4: "10.0.0.1" }, { name: "r2", asn: 65002, lo4: "10.0.0.2" }],
      links: [{ a: "r1:eth0", b: "r2:eth0", v4: "10.1.0.0/31", up: false }],
    });
    const net = computeNetwork(w, compileAll(w, { r1: bgp("p", ebgp(65001, "10.1.0.1", 65002)), r2: bgp("p", ebgp(65002, "10.1.0.0", 65001)) }));
    expect(short(net, 0, "p")).toBe("Connect Socket: No route to host");
  });

  test("iBGP between loopbacks with multihop and OSPF → Established; without OSPF → Connect", () => {
    const ibgp = (me: number, peer: number) => `  local as 65002;\n  neighbor 10.0.0.${peer} as 65002;\n  source address 10.0.0.${me};\n  multihop;\n  ipv4 { import all; export none; };`;
    const net = run({ r2: OSPF + bgp("i", ibgp(2, 3)), r3: OSPF + bgp("i", ibgp(3, 2)) });
    expect(state(net, 1, "i")).toMatchObject({ state: "Established", ibgp: true, peerRouter: 2 });
    const bare = run({ r2: bgp("i", ibgp(2, 3)), r3: bgp("i", ibgp(3, 2)) });
    expect(short(bare, 1, "i")).toBe("Connect Socket: No route to host");
  });

  test("families negotiated only when both ends have the channel", () => {
    const both = "ipv4 { import all; export none; };\n  ipv6 { import all; export none; };";
    const net = run({
      r1: bgp("p", ebgp(65001, "10.1.0.1", 65002, "", both)),
      r2: bgp("p", ebgp(65002, "10.1.0.0", 65001, "", "ipv6 { import all; export none; };")),
    });
    expect(state(net, 0, "p").families).toEqual([6]);
    const two = run({ r1: bgp("p", ebgp(65001, "10.1.0.1", 65002, "", both)), r2: bgp("p", ebgp(65002, "10.1.0.0", 65001, "", both)) });
    expect(state(two, 1, "p").families).toEqual([4, 6]);
  });
});

describe("IX sessions", () => {
  const ix = (rs: boolean) =>
    miniWorld({
      routers: [
        { name: "a", asn: 65001, lo4: "10.0.0.1" },
        { name: "b", asn: 65002, lo4: "10.0.0.2" },
        { name: "rs", asn: 64999, lo4: "10.0.0.9" },
      ],
      ixes: [{
        name: "IX", lan4: "198.18.0.0/24", lan6: "fd99::/64",
        ...(rs ? { rs: { asn: 64998, addr4: "198.18.0.1", addr6: "fd99::1" } } : {}),
        members: [
          { port: "a:eth0", v4: "198.18.0.10", v6: "fd99::10" },
          { port: "b:eth0", v4: "198.18.0.20", v6: "fd99::20" },
          { port: "rs:eth0", v4: "198.18.0.2", v6: "fd99::2" },
        ],
      }],
    });

  test("route-server style session: the peer router owns the LAN address", () => {
    const w = ix(false);
    const net = computeNetwork(w, compileAll(w, {
      a: bgp("rs1", ebgp(65001, "198.18.0.2", 64999)),
      rs: bgp("ca", ebgp(64999, "198.18.0.10", 65001)) + bgp("cb", ebgp(64999, "198.18.0.20", 65002)),
      b: bgp("rs1", ebgp(65002, "198.18.0.2", 64999)),
    }));
    expect(state(net, 0, "rs1")).toMatchObject({ state: "Established", peerRouter: 2, peerProto: "ca" });
    expect(state(net, 2, "cb")).toMatchObject({ state: "Established", peerRouter: 1, peerProto: "rs1" });
  });

  test("the IX route server of the world answers members; an IX outage drops the session", () => {
    const w = ix(true);
    const confs = compileAll(w, { a: bgp("rs", ebgp(65001, "198.18.0.1", 64998)), b: bgp("rs", ebgp(65002, "198.18.0.1", 64000)) });
    const net = computeNetwork(w, confs);
    expect(state(net, 0, "rs")).toMatchObject({ state: "Established", peerRouter: null, peerProto: null, families: [4] });
    expect(short(net, 1, "rs")).toBe("Idle BGP Error: Bad peer AS");
    expect(short(computeNetwork(w, confs, { ixDown: [0] }), 0, "rs")).toBe("Connect Socket: No route to host");
  });
});
