import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { compileSet } from "@bgp-tycoon/persona";
import { customerConfig, customerVxSnippet, generateCustomerDevice, newCustomer } from "./business/customers.ts";
import { enquiryKind } from "./business/generator.ts";
import { applyConfig, customerBird, customerNetwork, injectEnquiry, netOf } from "./business/testkit.ts";
import { decodeState } from "./codec.ts";
import { DEVICE_MODELS, type DcAction, type End } from "./dc/index.ts";
import { createGame, newState, type GameEngine } from "./engine.ts";
import type { Quote } from "./finance/contracts.ts";
import { apply, cable, core, m2Done, panel, port, r2Bird, until } from "./playkit.ts";
import { birdA, ETH1_NETWORK, LO_NETWORK } from "./testing.ts";

/** What the player types on r3: one line at a time, failing on any error. */
function cli(g: GameEngine, dev: string, lines: string[]): string[] {
  return lines.map((l) => {
    const out = g.shell(dev, "t", l).output;
    if (/error|syntax|not supported|unknown command/.test(out)) throw new Error(`${dev} ${l}: ${out}`);
    return out;
  });
}

const R3_CONFIG = [
  "configure",
  "set interfaces xe-0/0/0 unit 0 family inet address 10.0.13.1/31",
  "set interfaces lo0 unit 0 family inet address 203.0.113.3/32",
  "set routing-options autonomous-system 64512",
  "set protocols ospf area 0 interface xe-0/0/0",
  "set protocols ospf area 0 interface lo0 passive",
  "edit protocols bgp group core",
  "set type internal",
  "set local-address 203.0.113.3",
  "set neighbor 203.0.113.1",
  "set neighbor 203.0.113.2",
  "top",
  "commit and-quit",
];

/** iBGP from a linux-bird router (`me` 1 or 2) to r3's loopback. */
const ibgp3 = (me: 1 | 2) => `
protocol bgp ibgp3 { local as 64512; neighbor 203.0.113.3 as 64512; source address 203.0.113.${me}; ipv4 { import all; export all; next hop self; }; }
`;

/** M2 done, then a vx-edge racked as r3 in rack 2 and cabled to r1 eth4 through p1/p2 port 13. */
function r3Racked(): GameEngine {
  const g = m2Done(11);
  g.order("city1", [
    { item: { kind: "device", model: "vx-edge" }, qty: 1 },
    { item: { kind: "optic", optic: "SFP+-10G-LR" }, qty: 2 },
    { item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 3 },
  ]);
  until(g, "Order o2 delivered");
  const acts: DcAction[] = [
    { kind: "install", dev: "r3", model: "vx-edge", rack: "rack2", u: 30 },
    { kind: "power", dev: "r3", psu: 0, feed: "A" },
    { kind: "power", dev: "r3", psu: 1, feed: "B" },
    { kind: "insertOptic", dev: "r1", port: "eth4", optic: "SFP+-10G-LR" },
    { kind: "insertOptic", dev: "r3", port: "xe-0/0/0", optic: "SFP+-10G-LR" },
    cable("c5", port("r1", "eth4"), panel("p1", 13)),
    cable("c6", panel("p1", 13), panel("p2", 13)),
    cable("c7", panel("p2", 13), port("r3", "xe-0/0/0")),
  ];
  for (const a of acts) g.dcAct(a);
  return g;
}

describe("vendor-x in the game", () => {
  test("the catalogue sells the vx-edge, whose model decides its personality", () => {
    const vx = createGame();
    vx.newGame(1);
    const entry = vx.catalogue().find((e) => e.item.kind === "device" && e.item.model === "vx-edge");
    expect(entry).toBeDefined();
    expect(DEVICE_MODELS["vx-edge"]).toMatchObject({ heightU: 1, persona: "vendor-x" });
    expect(DEVICE_MODELS["vx-edge"].ports.filter((p) => p.type === "SFP+")).toHaveLength(48);
    expect(DEVICE_MODELS["vx-edge"].ports.filter((p) => p.type === "QSFP28").map((p) => p.name)).toEqual(["et-0/0/48", "et-0/0/49", "et-0/0/50", "et-0/0/51", "et-0/0/52", "et-0/0/53"]);
    expect(DEVICE_MODELS["r-small"].persona).toBe("linux-bird");
  });

  test("a vx-edge joins linux-bird routers over OSPF and iBGP and reaches the Internet", () => {
    const g = r3Racked();
    expect(g.view().devices.map((d) => d.hostname)).toEqual(["r1.city1", "r2.city1", "r3.city1"]);
    const s = decodeState(g.save());
    expect(s.world.devices.find((d) => d.id === "r3")).toMatchObject({ persona: "vendor-x", fs: {}, applied: null });

    // The terminal opens a vendor-x CLI.
    expect(g.shell("r3", "t", "")).toEqual({ output: "", effects: [], prompt: "noc@r3> " });
    cli(g, "r3", R3_CONFIG);
    expect(g.shell("r3", "t", "").prompt).toBe("noc@r3> ");

    const eth4 = "[Match]\nName=eth4\n\n[Network]\nAddress=10.0.13.0/31\n";
    const r1Core = core(1).replace('interface "eth3";', 'interface "eth3"; interface "eth4";');
    apply(g, "r1", { "/etc/systemd/network/40-eth4.network": eth4, "/etc/bird/bird.conf": birdA() + r1Core + ibgp3(1) });
    apply(g, "r2", { "/etc/bird/bird.conf": r2Bird() + ibgp3(2) });

    const [ospf] = cli(g, "r3", ["show ospf neighbor"]);
    expect(ospf).toMatch(/10\.0\.13\.0\s+xe-0\/0\/0\.0\s+Full\s+203\.0\.113\.1/);
    const [summary] = cli(g, "r3", ["show bgp summary"]);
    expect(summary).toContain("Down peers: 0");
    expect(summary).toMatch(/203\.0\.113\.1\s+64512.*Establ/);
    expect(summary).toMatch(/203\.0\.113\.2\s+64512.*Establ/);
    // Upstream A's network is r3's way out, learned over iBGP from r1 (next hop self) and reached over OSPF.
    const [route] = cli(g, "r3", ["show route 192.0.2.1"]);
    expect(route).toMatch(/192\.0\.2\.0\/24\s+\*\[BGP\/170\] 00:00:00, localpref 100, from 203\.0\.113\.1/);
    expect(route).toContain("via xe-0/0/0.0");
    // From the link address replies get lost (nobody routes 10.0.13.0/31 back); from the loopback they return.
    const [lost, trace] = cli(g, "r3", ["traceroute 192.0.2.1", "traceroute 192.0.2.1 source 203.0.113.3"]);
    expect(lost!.split("\n").at(-1)).toMatch(/\* \* \*$/);
    expect(trace!.split("\n").at(-1)).toContain("192.0.2.1 (192.0.2.1)");
    expect(g.shell("r1", "t", "birdc show protocols").output).toMatch(/ibgp3\s+BGP\s+---\s+up/);

    // Save and load keep r3's committed configuration and history.
    const saved = g.save();
    g.load(saved);
    expect(g.shell("r3", "t", "show system commit").output.split("\n")).toHaveLength(2);
    expect(g.shell("r3", "t", "show bgp summary").output).toContain("Down peers: 0");
  });

  test("an unconfirmed commit confirmed is rolled back the next morning after its last day, with a mail", () => {
    const g = r3Racked();
    cli(g, "r3", R3_CONFIG);
    cli(g, "r3", ["configure", "set interfaces xe-0/0/0 disable", "commit confirmed 1", "exit"]);
    expect(g.shell("r3", "t", "show interfaces terse xe-0/0/0").output).toContain("xe-0/0/0                down  down");
    g.endDay();
    expect(english(g.view().mail.at(-1)!.subject)).toBe("r3: commit confirmed was not confirmed, rolled back");
    // Admin up again; the link stays down only because r1's eth4 is not configured in this test.
    expect(g.shell("r3", "t", "show interfaces terse xe-0/0/0").output).toContain("xe-0/0/0                up    down");
    expect(g.shell("r3", "t", "show configuration interfaces xe-0/0/0").output).not.toContain("disable");
  });

  test("tab completion on a vendor-x device offers CLI words", () => {
    const g = r3Racked();
    expect(g.complete("r3", "t", "sh")).toEqual(["show"]);
    g.shell("r3", "t", "configure");
    expect(g.complete("r3", "t", "set prot")).toEqual(["protocols"]);
  });

  test("configuring r3 through the Editor: file edit, write, load set, commit", () => {
    const g = r3Racked();
    expect(g.shell("r3", "t", "file edit r3.set").effects).toEqual([{ kind: "openEditor", devId: "r3", path: "/var/tmp/r3.set", readOnly: false }]);
    expect(() => g.writeFile("r3", "/etc/bird/bird.conf", "x")).toThrow("read-only or no such directory");
    g.writeFile("r3", "/var/tmp/r3.set", R3_CONFIG.filter((l) => l.startsWith("set ")).join("\n").replace("set type internal", "set protocols bgp group core type internal").replace("set local-address", "set protocols bgp group core local-address").replaceAll("set neighbor", "set protocols bgp group core neighbor"));
    cli(g, "r3", ["configure", "load set r3.set", "commit and-quit"]);
    expect(g.shell("r3", "t", "show bgp summary").output).toContain("203.0.113.1");
    const h = createGame();
    h.load(g.save());
    expect(h.readFile("r3", "/var/tmp/r3.set")).toContain("set protocols bgp group core neighbor 203.0.113.2");
  });

  type Saved = { world: { devices: { id: string; persona: string; applied: unknown; vx?: { committed: string; history: string[] } }[] } };
  const r3Of = (s: Saved) => s.world.devices.find((d) => d.id === "r3")!;

  test("a save with a broken vendor-x configuration is refused", () => {
    const g = r3Racked();
    const s = JSON.parse(g.save()) as Saved;
    r3Of(s).vx!.committed = "set protocols nonsense\n";
    expect(() => g.load(JSON.stringify(s))).toThrow(/r3: a vendor-x configuration does not read back/);
  });

  test("a save whose committed or earlier vendor-x configuration does not compile is refused", () => {
    const g = r3Racked();
    cli(g, "r3", R3_CONFIG);
    const noPeerAs = "set protocols bgp group x type external\nset protocols bgp group x neighbor 192.0.2.9\n";
    const s = JSON.parse(g.save()) as Saved;
    r3Of(s).vx!.committed = noPeerAs;
    expect(() => g.load(JSON.stringify(s))).toThrow("r3: a committed vendor-x configuration does not compile");
    const t = JSON.parse(g.save()) as Saved;
    r3Of(t).vx!.history = [noPeerAs];
    expect(() => g.load(JSON.stringify(t))).toThrow("r3: a committed vendor-x configuration does not compile");
  });

  test("a vendor-x running config is rebuilt from the committed one on load", () => {
    const g = r3Racked();
    cli(g, "r3", R3_CONFIG);
    const good = decodeState(g.save()).world.devices.find((d) => d.id === "r3")!.applied;
    const s = JSON.parse(g.save()) as Saved;
    r3Of(s).applied = { hostname: "evil" };
    expect(decodeState(JSON.stringify(s)).world.devices.find((d) => d.id === "r3")!.applied).toEqual(good);
    r3Of(s).applied = null;
    expect(() => decodeState(JSON.stringify(s))).toThrow("device r3 has no running config");
  });

  test("vendor-x state on a linux-bird device is refused", () => {
    const g = r3Racked();
    const s = JSON.parse(g.save()) as Saved;
    s.world.devices.find((d) => d.id === "r1")!.vx = { committed: "", history: [] };
    expect(() => g.load(JSON.stringify(s))).toThrow("device r1 is not a vendor-x device but has vendor-x state");
  });
});

describe("the enterprise-vx customer", () => {
  test("the first enterprise prospect is the vendor-x customer, and only the first", () => {
    const s = newState(3);
    expect(enquiryKind(s, "hosting")).toBe("hosting");
    expect(enquiryKind(s, "enterprise")).toBe("enterprise-vx");
    newCustomer(s, "enterprise-vx", 100, 0);
    expect(enquiryKind(s, "enterprise")).toBe("enterprise");
  });

  test("the first enterprise enquiry is the vendor-x customer; its router runs its own snippet", () => {
    const s = newState(3);
    const c = newCustomer(s, "enterprise-vx", 100, 0);
    generateCustomerDevice(s, c);
    const snippet = customerVxSnippet(c);
    const compiled = compileSet(snippet, { hostname: "x" });
    expect(compiled.ok).toBe(true);
    const cfg = customerConfig(c);
    expect(cfg.interfaces.map((i) => i.name)).toEqual(["xe-0/0/0", "lo"]);
    expect(cfg.bgp?.sessions.map((x) => `${x.name} AS${x.peerAs}`)).toEqual(["transit-1 AS64512", "transit-2 AS64512"]);
    expect(s.world.topology.devices.find((d) => d.id === c.device)?.ifaces).toEqual(["xe-0/0/0"]);
    // Churn disables its port; a mis-announcement adds a discard route that its export policy sends.
    expect(customerConfig(c, false).interfaces[0]!.up).toBe(false);
    expect(customerConfig({ ...c, misannounce: "192.0.2.0/25" }).statics.map((x) => x.blackhole)).toEqual([true, true, true]);
  });

  test("provisioning: the BGP details mail carries the Junos snippet and the customer goes live against linux-bird", () => {
    const GOOD: Quote = { portMbps: 1000, commitMbps: 100, commitRate: 5, burstRate: 7, termMonths: 12, deliveryDays: 15 };
    const g = createGame();
    g.newGame(5);
    applyConfig(g, "r1", { "/etc/systemd/network/05-lo.network": LO_NETWORK, "/etc/systemd/network/10-eth1.network": ETH1_NETWORK, "/etc/bird/bird.conf": birdA() });
    g.order("city1", [
      { item: { kind: "optic", optic: "SFP+-10G-LR" }, qty: 2 },
      { item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 2 },
    ]);
    const enquiry = injectEnquiry(g, "enterprise-vx", 100);
    g.quote(enquiry, GOOD);
    g.endDay();
    const c = g.businessView().customers[0]!;
    expect(c.kind).toBe("enterprise-vx");
    g.sendLoa(c.contract!);
    g.dcAct({ kind: "crossConnect", xc: "xc-cust-c1", panelPort: { panel: "p1", port: 5 } });
    for (let i = 0; i < 15 && !(g.dcView().tickets.every((t) => t.done) && g.dcView().orders.every((o) => o.delivered)); i++) g.endDay();
    const landed = g.dcView().dc.crossConnects.find((x) => x.id === "xc-cust-c1")!.panelPort!;
    const p = (dev: string, name: string): End => ({ kind: "port", dev, port: name });
    g.dcAct({ kind: "insertOptic", dev: "r1", port: "eth4", optic: "SFP+-10G-LR" });
    g.dcAct({ kind: "cable", id: "cc1", a: p("r1", "eth4"), b: { kind: "panel", ...landed }, fibre: "SMF", lengthM: 3 });
    expect(g.dcView().links.find((l) => l.key.includes("customer:c1"))).toMatchObject({ up: true });

    const details = g.view().mail.find((m) => english(m.subject) === `Our BGP details (AS${c.asn})`)!;
    const body = english(details.body);
    expect(body).toContain("Our router is a vx-edge (vendor-x)");
    expect(body).toContain("  set protocols bgp group transit peer-as 64512");
    expect(body).toContain("  set protocols bgp group transit neighbor 10.255.1.0");

    applyConfig(g, "r1", { "/etc/systemd/network/40-eth4.network": customerNetwork(1, "eth4"), "/etc/bird/bird.conf": birdA() + customerBird(1) });
    const net = netOf(g);
    expect(net.sessions.filter((x) => x.dev === "cust-c1").map((x) => `${x.name} ${x.state}`)).toEqual(["transit-1 Established", "transit-2 Established"]);
    expect(g.businessView().customers[0]).toMatchObject({ state: "live", stage: "configured", filtered: true });
  });
});
