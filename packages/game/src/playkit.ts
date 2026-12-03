/** Scripted playthroughs of the M1 and M2 stories for tests: what a player writes and clicks. Not used by the game. */
import { english } from "@bgp-tycoon/i18n";
import { decodeState } from "./codec.ts";
import type { DcAction, End } from "./dc/index.ts";
import { createGame, type GameEngine } from "./engine.ts";
import { birdA, birdAB, ETH1_NETWORK, ETH2_NETWORK, LO_NETWORK } from "./testing.ts";

export const step = (g: GameEngine) => decodeState(g.save()).scenario.step;
/** Subjects of every message, rendered in English. */
export const subjects = (g: GameEngine) => g.view().mail.map((m) => english(m.subject));
export const port = (dev: string, p: string): End => ({ kind: "port", dev, port: p });
export const panel = (id: string, p: number): End => ({ kind: "panel", panel: id, port: p });
export const cable = (id: string, a: End, b: End): DcAction => ({ kind: "cable", id, a, b, fibre: "SMF", lengthM: 3 });

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
}

/** Writes files and applies them; throws on a configuration error. */
export function apply(g: GameEngine, dev: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) g.writeFile(dev, path, text);
  for (const cmd of ["networkctl reload", "birdc configure"]) {
    const out = g.shell(dev, "t", cmd).output;
    if (/error|not reloaded/i.test(out)) throw new Error(`${dev} ${cmd}: ${out}`);
  }
}

/** Ends days until a mail with `subject` arrives (at most 15); throws if it does not. */
export function until(g: GameEngine, subject: string): void {
  for (let i = 0; i < 15 && !subjects(g).includes(subject); i++) g.endDay();
  check(subjects(g).includes(subject), `no mail "${subject}"`);
}

export const ETH3 = (n: 0 | 1) => `[Match]\nName=eth3\n\n[Network]\nAddress=10.0.12.${n}/31\nAddress=fd00:12::${n}/127\n`;
export const R2_LO = LO_NETWORK.replace("203.0.113.1/32", "203.0.113.2/32").replace("2001:db8:100::1/128", "2001:db8:100::2/128");
export const core = (me: 1 | 2, opts: { loopbacks?: boolean } = {}) => {
  const peer = opts.loopbacks === false ? (me === 1 ? "10.0.12.1" : "10.0.12.0") : `203.0.113.${3 - me}`;
  const source = opts.loopbacks === false ? "" : `source address 203.0.113.${me}; `;
  return `
protocol direct { ipv4; ipv6; interface "lo"; }
protocol ospf v2 core { area 0 { interface "eth3"; interface "lo" { stub; }; }; }
protocol bgp ibgp { local as 64512; neighbor ${peer} as 64512; ${source}ipv4 { import all; export all; next hop self; }; }
`;
};
/** r2's bird.conf: core plus upstream B preferred by local-pref. */
export const r2Bird = () =>
  birdAB(200)
    .replace("router id 203.0.113.1;", "router id 203.0.113.2;")
    .replace(/protocol bgp upstream_a \{[^}]*\{[^}]*\};\s*\}\s*protocol bgp upstream_a6 \{[^}]*\{[^}]*\};\s*\}/, "") + core(2);

/** M1 played to the end (step 5). */
export function m1Done(seed: number): GameEngine {
  const g = createGame();
  g.newGame(seed);
  apply(g, "r1", { "/etc/systemd/network/05-lo.network": LO_NETWORK, "/etc/systemd/network/10-eth1.network": ETH1_NETWORK, "/etc/bird/bird.conf": birdA() });
  g.shell("r1", "t", "traceroute 192.0.2.1");
  g.endDay();
  apply(g, "r1", { "/etc/systemd/network/20-eth2.network": ETH2_NETWORK, "/etc/bird/bird.conf": birdAB(200) });
  check(step(g) === 5, "M1 did not finish");
  return g;
}

export const ORDER = [
  { item: { kind: "device" as const, model: "r-small" as const }, qty: 1 },
  { item: { kind: "optic" as const, optic: "SFP+-10G-LR" as const }, qty: 3 },
  { item: { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 }, qty: 4 },
];

/** Steps 5 → 7: r2 ordered, racked dual-fed (or not), lit to r1 through p1 and p2. */
export function r2Racked(seed: number, feeds: ["A" | "B", "A" | "B"] = ["A", "B"]): GameEngine {
  const g = m1Done(seed);
  g.endDay();
  check(subjects(g).at(-1) === "A second router: r2" && step(g) === 6, "M2 did not start");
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
export function coreUp(g: GameEngine): void {
  apply(g, "r1", { "/etc/systemd/network/30-eth3.network": ETH3(0), "/etc/bird/bird.conf": birdAB(200) + core(1) });
  apply(g, "r2", { "/etc/systemd/network/05-lo.network": R2_LO, "/etc/systemd/network/30-eth3.network": ETH3(1), "/etc/bird/bird.conf": birdA().replace("router id 203.0.113.1;", "router id 203.0.113.2;").replace(/protocol bgp upstream_a[\s\S]*$/, "") + core(2) });
}

/** r1's eth2 once B has moved: addresses gone, port shut (the game has no `rm`). */
export const ETH2_SHUT = "[Match]\nName=eth2\n\n[Link]\nActivationPolicy=down\n";

/** Step 8 player work: patch p2:1 to r2 eth2, move eth2 and the B sessions to r2. */
export function moveB(g: GameEngine): void {
  g.dcAct(cable("c4", panel("p2", 1), port("r2", "eth2")));
  apply(g, "r1", { "/etc/systemd/network/20-eth2.network": ETH2_SHUT, "/etc/bird/bird.conf": birdA() + core(1) });
  apply(g, "r2", { "/etc/systemd/network/20-eth2.network": ETH2_NETWORK, "/etc/bird/bird.conf": r2Bird() });
}

/** Ends days up to the planned maintenance day; returns it. */
export function toMaintenance(g: GameEngine): number {
  const day = decodeState(g.save()).scenario.maintenanceDay!;
  while (g.view().day < day) g.endDay();
  return day;
}

/** The whole M2 story played well, ending the morning M2 finishes (step 10). */
export function m2Done(seed: number): GameEngine {
  const g = r2Racked(seed);
  coreUp(g);
  moveB(g);
  until(g, "Remote hands rh1: done");
  // The story's cross-connect lands one port over: move it where it belongs. A correction can go wrong too (one in
  // ten remote hands jobs does): order another until it is right.
  for (let n = 2; n < 6 && step(g) === 8; n++) {
    g.dcAct({ kind: "crossConnect", xc: "xc-upb", panelPort: { panel: "p2", port: 1 } });
    until(g, `Remote hands rh${n}: done`);
  }
  check(step(g) === 9, "upstream B did not come up on r2");
  toMaintenance(g);
  g.endDay();
  check(step(g) === 10, "M2 did not finish");
  return g;
}
