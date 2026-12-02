import { describe, expect, test } from "bun:test";
import { decodeState } from "./codec.ts";
import type { DcAction, End } from "./dc/index.ts";
import { createGame, type GameEngine } from "./engine.ts";
import { birdA, birdAB, ETH1_NETWORK, ETH2_NETWORK, LO_NETWORK } from "./testing.ts";

const step = (g: GameEngine) => decodeState(g.save()).scenario.step;
const subjects = (g: GameEngine) => g.view().mail.map((m) => m.subject);
const port = (dev: string, p: string): End => ({ kind: "port", dev, port: p });
const panel = (id: string, p: number): End => ({ kind: "panel", panel: id, port: p });
const cable = (id: string, a: End, b: End): DcAction => ({ kind: "cable", id, a, b, fibre: "SMF", lengthM: 3 });

function apply(g: GameEngine, dev: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) g.writeFile(dev, path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) {
    const out = g.shell(dev, "t", cmd).output;
    if (/error|not reloaded/i.test(out)) throw new Error(`${dev} ${cmd}: ${out}`);
  }
}

/** Ends days until a mail with `subject` arrives (at most 15). */
function until(g: GameEngine, subject: string): void {
  for (let i = 0; i < 15 && !subjects(g).includes(subject); i++) g.endDay();
  expect(subjects(g)).toContain(subject);
}

const ETH3 = (n: 0 | 1) => `[Match]\nName=eth3\n\n[Network]\nAddress=10.0.12.${n}/31\nAddress=fd00:12::${n}/127\n`;
const R2_LO = LO_NETWORK.replace("203.0.113.1/32", "203.0.113.2/32").replace("2001:db8:100::1/128", "2001:db8:100::2/128");
const core = (me: 1 | 2, opts: { loopbacks?: boolean } = {}) => {
  const peer = opts.loopbacks === false ? (me === 1 ? "10.0.12.1" : "10.0.12.0") : `203.0.113.${3 - me}`;
  const source = opts.loopbacks === false ? "" : `source address 203.0.113.${me}; `;
  return `
protocol direct { ipv4; ipv6; interface "lo"; }
protocol ospf v2 core { area 0 { interface "eth3"; interface "lo" { stub; }; }; }
protocol bgp ibgp { local as 64512; neighbor ${peer} as 64512; ${source}ipv4 { import all; export all; next hop self; }; }
`;
};
/** r2's bird.conf: core plus upstream B preferred by local-pref. */
const r2Bird = () =>
  birdAB(200)
    .replace("router id 203.0.113.1;", "router id 203.0.113.2;")
    .replace(/protocol bgp upstream_a \{[^}]*\{[^}]*\};\s*\}\s*protocol bgp upstream_a6 \{[^}]*\{[^}]*\};\s*\}/, "") + core(2);

/** M1 played to the end (step 5). */
function m1Done(seed: number): GameEngine {
  const g = createGame();
  g.newGame(seed);
  apply(g, "r1", { "/etc/systemd/network/05-lo.network": LO_NETWORK, "/etc/systemd/network/10-eth1.network": ETH1_NETWORK, "/etc/bird/bird.conf": birdA() });
  g.shell("r1", "t", "traceroute 192.0.2.1");
  g.endDay();
  apply(g, "r1", { "/etc/systemd/network/20-eth2.network": ETH2_NETWORK, "/etc/bird/bird.conf": birdAB(200) });
  expect(step(g)).toBe(5);
  return g;
}

const ORDER = [
  { item: { kind: "device" as const, model: "r-small" as const }, qty: 1 },
  { item: { kind: "optic" as const, optic: "SFP+-10G-LR" as const }, qty: 3 },
  { item: { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 }, qty: 4 },
];

/** Steps 5 → 7: r2 ordered, racked dual-fed (or not), lit to r1 through p1 and p2. */
function r2Racked(seed: number, feeds: ["A" | "B", "A" | "B"] = ["A", "B"]): GameEngine {
  const g = m1Done(seed);
  g.endDay();
  expect(subjects(g).at(-1)).toBe("A second router: r2");
  expect(step(g)).toBe(6);
  g.order("city1", ORDER);
  until(g, "Order o1 delivered");
  const acts: DcAction[] = [
    { kind: "install", dev: "r2", model: "r-small", rack: "rack2", u: 20 },
    { kind: "power", dev: "r2", psu: 0, feed: feeds[0] },
    { kind: "power", dev: "r2", psu: 1, feed: feeds[1] },
    { kind: "insertOptic", dev: "r1", port: "eth3", optic: "SFP+-10G-LR" },
    { kind: "insertOptic", dev: "r2", port: "eth3", optic: "SFP+-10G-LR" },
    { kind: "insertOptic", dev: "r2", port: "eth2", optic: "SFP+-10G-LR" },
    cable("c1", port("r1", "eth3"), panel("p1", 12)),
    cable("c2", panel("p1", 12), panel("p2", 12)),
    cable("c3", panel("p2", 12), port("r2", "eth3")),
  ];
  for (const a of acts) g.dcAct(a);
  return g;
}

/** Steps 7 → 8: OSPF and iBGP between the loopbacks. */
function coreUp(g: GameEngine): void {
  apply(g, "r1", { "/etc/systemd/network/30-eth3.network": ETH3(0), "/etc/bird/bird.conf": birdAB(200) + core(1) });
  apply(g, "r2", { "/etc/systemd/network/05-lo.network": R2_LO, "/etc/systemd/network/30-eth3.network": ETH3(1), "/etc/bird/bird.conf": birdA().replace("router id 203.0.113.1;", "router id 203.0.113.2;").replace(/protocol bgp upstream_a[\s\S]*$/, "") + core(2) });
}

/** r1's eth2 once B has moved: addresses gone, port shut (the game has no `rm`). */
const ETH2_SHUT = "[Match]\nName=eth2\n\n[Link]\nActivationPolicy=down\n";

/** Step 8 player work: patch p2:1 to r2 eth2, move eth2 and the B sessions to r2. */
function moveB(g: GameEngine): void {
  g.dcAct(cable("c4", panel("p2", 1), port("r2", "eth2")));
  apply(g, "r1", { "/etc/systemd/network/20-eth2.network": ETH2_SHUT, "/etc/bird/bird.conf": birdA() + core(1) });
  apply(g, "r2", { "/etc/systemd/network/20-eth2.network": ETH2_NETWORK, "/etc/bird/bird.conf": r2Bird() });
}

function toMaintenance(g: GameEngine): number {
  const day = decodeState(g.save()).scenario.maintenanceDay!;
  while (g.view().day < day) g.endDay();
  return day;
}

describe("M2 story", () => {
  test("the whole story: r2, OSPF + iBGP, B moved by a wrong cross-connect found and fixed, maintenance passes", () => {
    const g = r2Racked(11);
    expect(step(g)).toBe(7);
    expect(subjects(g).at(-1)).toBe("Re: A second router: r2");
    expect(g.view().devices.map((d) => d.hostname)).toEqual(["r1.city1", "r2.city1"]);

    coreUp(g);
    expect(step(g)).toBe(8);
    expect(subjects(g).at(-1)).toBe("Re: A second router: r2 — move Upstream B");
    expect(g.dcView().tickets).toEqual([expect.objectContaining({ id: "rh1", done: false })]);

    moveB(g);
    until(g, "Remote hands rh1: done");
    expect(step(g)).toBe(8);
    // The alert: r2's eth2 is patched to p2 port 1, where nothing arrived. r1's B sessions were removed on purpose: no alert.
    const firing = (rule: string) => g.monitorView().alerts.filter((a) => a.rule === rule && a.state === "firing").map((a) => a.target);
    expect(firing("optical-los")).toEqual(["r2:eth2"]);
    expect(firing("session-down")).toEqual([]);
    expect(g.view().alert).toBe(true);
    // DCIM shows where it really landed: p2 port 2, while our patch is on port 1.
    const v = g.dcView();
    expect(v.dc.crossConnects.find((x) => x.id === "xc-upb")?.panelPort).toEqual({ panel: "p2", port: 2 });
    expect(v.links.some((l) => l.key.includes("r2:eth2"))).toBe(false);

    const fix = g.dcAct({ kind: "crossConnect", xc: "xc-upb", panelPort: { panel: "p2", port: 1 } });
    expect(fix).toMatchObject({ kind: "ticket", id: "rh2" });
    until(g, "Remote hands rh2: done");
    expect(g.dcView().links.find((l) => l.key === "r2:eth2|upstream:B")).toMatchObject({ up: true });
    expect(step(g)).toBe(9);
    expect(firing("optical-los")).toEqual([]);
    expect(firing("session-down")).toEqual([]);
    const day = decodeState(g.save()).scenario.maintenanceDay!;
    expect(subjects(g).at(-1)).toBe(`Planned maintenance: PDU feed A, day ${day}`);
    expect(g.dcView().maintenance).toEqual([
      { rack: "rack1", feed: "A", day },
      { rack: "rack2", feed: "A", day },
    ]);

    toMaintenance(g);
    expect(g.dcView().links.every((l) => l.up)).toBe(true);
    expect(g.dcView().power.feeds.filter((f) => f.feed === "A").every((f) => f.maintenance && !f.live)).toBe(true);
    g.endDay();
    expect(step(g)).toBe(10);
    expect(subjects(g).slice(-2)).toEqual(["Re: Planned maintenance: PDU feed A — completed", "Two routers, two feeds, two upstreams"]);
  });

  test("a single-fed r2 is hit by the maintenance", () => {
    const g = r2Racked(11);
    coreUp(g);
    moveB(g);
    until(g, "Remote hands rh1: done");
    g.dcAct({ kind: "crossConnect", xc: "xc-upb", panelPort: { panel: "p2", port: 1 } });
    until(g, "Remote hands rh2: done");
    expect(step(g)).toBe(9);
    g.dcAct({ kind: "power", dev: "r2", psu: 1, feed: "A" });
    g.endDay();
    expect(g.monitorView().alerts.some((a) => a.rule === "single-fed" && a.target === "r2" && a.state === "firing")).toBe(true);
    toMaintenance(g);
    expect(g.dcView().links.find((l) => l.key === "r1:eth3|r2:eth3")).toMatchObject({ up: false, reason: "unpowered" });
    expect(g.monitorView().alerts.some((a) => a.rule === "session-down" && a.target === "bgp:r1:ibgp" && a.state === "firing")).toBe(true);
    g.endDay();
    expect(step(g)).toBe(10);
    expect(subjects(g).at(-1)).toBe("PDU maintenance took routers down");
    expect(g.view().mail.at(-1)?.body).toContain("took r2 offline");
  });

  test("wrong setups keep steps open", () => {
    // Single-fed r2 does not finish step 6; fixing the feed does.
    const g = r2Racked(11, ["A", "A"]);
    expect(step(g)).toBe(6);
    g.dcAct({ kind: "power", dev: "r2", psu: 1, feed: "B" });
    expect(step(g)).toBe(7);
    // iBGP between link addresses instead of loopbacks does not finish step 7.
    apply(g, "r1", { "/etc/systemd/network/30-eth3.network": ETH3(0), "/etc/bird/bird.conf": birdAB(200) + core(1, { loopbacks: false }) });
    apply(g, "r2", { "/etc/systemd/network/05-lo.network": R2_LO, "/etc/systemd/network/30-eth3.network": ETH3(1), "/etc/bird/bird.conf": birdA().replace("router id 203.0.113.1;", "router id 203.0.113.2;").replace(/protocol bgp upstream_a[\s\S]*$/, "") + core(2, { loopbacks: false }) });
    expect(g.shell("r1", "t", "birdc show protocols").output).toMatch(/ibgp\s+BGP\s+---\s+up/);
    expect(step(g)).toBe(7);
  });
});
