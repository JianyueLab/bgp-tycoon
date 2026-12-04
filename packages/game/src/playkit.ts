/** Scripted playthroughs of the M1 and M2 stories for tests: what a player writes and clicks. Not used by the game. */
import { english, tx } from "@bgp-tycoon/i18n";
import { decodeState } from "./codec.ts";
import type { DcAction, DcState, End } from "./dc/index.ts";
import { createGame, type GameEngine } from "./engine.ts";
import { secondUpstreamPort } from "./scenario.ts";
import { playerConfigs } from "./testing.ts";
import { loopback } from "./world.ts";
import type { WorldNames } from "./world/names.ts";

export const step = (g: GameEngine) => decodeState(g.save()).scenario.step;
/** The loaded game's world names. */
export const namesOf = (g: GameEngine): WorldNames => decodeState(g.save()).names;
/** Story configs and router ids of the loaded game. */
export const kit = (g: GameEngine) => playerConfigs(namesOf(g));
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

/**
 * A level-3 snippet's files: sections under `# <dev>: <path>` or `# <path>` headers (whole files) and
 * `# <dev>: add to <path>` (appended to the device's file). Other sections (DCIM, portal steps) are skipped.
 */
export function snippetFiles(g: GameEngine, snippet: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  let target: { dev: string; path: string; add: boolean } | null = null;
  let body: string[] = [];
  const flush = () => {
    if (!target) return;
    const files = (out[target.dev] ??= {});
    const text = `${body.join("\n").trim()}\n`;
    files[target.path] = target.add ? `${files[target.path] ?? g.readFile(target.dev, target.path) ?? ""}\n${text}` : text;
  };
  for (const line of snippet.split("\n")) {
    if (!line.startsWith("# ")) {
      body.push(line);
      continue;
    }
    flush();
    body = [];
    const m = /^# (?:([a-z][a-z0-9.-]*): )?(add to )?(\/[^\s,]+)(?:,.*)?$/.exec(line);
    target = m ? { dev: m[1] ?? namesOf(g).routers[0]!, path: m[3]!, add: m[2] !== undefined } : null;
  }
  flush();
  return out;
}

/** Ends days until a mail with `subject` arrives (at most 15); throws if it does not. */
export function until(g: GameEngine, subject: string): void {
  for (let i = 0; i < 15 && !subjects(g).includes(subject); i++) g.endDay();
  check(subjects(g).includes(subject), `no mail "${subject}"`);
}

/** The remote hands technician's work checked against what was asked; returns the actions still wrong. */
function wrong(dc: DcState, acts: readonly DcAction[]): DcAction[] {
  const portOf = (dev: string, p: string) => dc.devices.find((d) => d.id === dev)?.ports.find((x) => x.name === p);
  const key = (e: End) => JSON.stringify(e);
  return acts.filter((a) => {
    if (a.kind === "insertOptic") return portOf(a.dev, a.port)?.optic !== a.optic;
    if (a.kind === "cable") return !dc.cables.some((c) => (key(c.a) === key(a.a) && key(c.b) === key(a.b)) || (key(c.a) === key(a.b) && key(c.b) === key(a.a)));
    if (a.kind === "power") return dc.devices.find((d) => d.id === a.dev)?.psus[a.psu] !== a.feed;
    return false;
  });
}

/** Ends days (with `day`, End day by default) until every remote hands ticket is done (at most 6). */
export function waitTickets(g: GameEngine, day: () => void = () => g.endDay()): void {
  for (let i = 0; i < 6 && decodeState(g.save()).tickets.some((t) => !t.done); i++) day();
}

/**
 * Has remote hands do `acts` on router `dev`, then checks the work as a player would and has every mistake undone
 * (stray optics in ports that were empty removed, wrong patches pulled) and the job ordered again until it is right.
 * Days pass with `day` (End day by default; the balance players work theirs).
 */
export function remoteHands(g: GameEngine, dev: string, acts: readonly DcAction[], day: () => void = () => g.endDay()): void {
  const fitted = new Set(decodeState(g.save()).dc.devices.find((d) => d.id === dev)?.ports.flatMap((p) => (p.optic ? [p.name] : [])) ?? []);
  const ports = new Set([...fitted, ...acts.flatMap((a) => (a.kind === "insertOptic" ? [a.port] : []))]);
  for (let round = 0; round < 8; round++) {
    const todo = wrong(decodeState(g.save()).dc, acts);
    if (todo.length === 0) break;
    for (const a of todo) check(g.dcAct(a).kind === "ticket", `${a.kind} on ${dev} is not a remote hands job`);
    waitTickets(g, day);
    const dc = decodeState(g.save()).dc;
    for (const p of dc.devices.find((d) => d.id === dev)!.ports) if (p.optic && !ports.has(p.name)) g.dcAct({ kind: "removeOptic", dev, port: p.name });
    for (const a of wrong(dc, acts)) if (a.kind === "cable" && dc.cables.some((c) => c.id === a.id)) g.dcAct({ kind: "uncable", cable: a.id });
    waitTickets(g, day);
  }
  check(wrong(decodeState(g.save()).dc, acts).length === 0, `remote hands on ${dev} still wrong`);
}

/** The latest remote hands ticket's id. */
export const lastTicket = (g: GameEngine): string => decodeState(g.save()).tickets.at(-1)!.id;
/** Ends days until the latest remote hands ticket's done mail arrives. */
export const untilTicketDone = (g: GameEngine): void => until(g, english(tx("mail.rh.doneSubject", { ticket: lastTicket(g) })));

/** The second router's story mail subject. */
export const secondRouterSubject = (n: WorldNames) => english(tx("mail.secondRouter.subject", { router: n.routers[1]! }));

export const ETH3 = (k: 0 | 1) => `[Match]\nName=eth3\n\n[Network]\nAddress=10.0.12.${k}/31\nAddress=fd00:12::${k}/127\n`;
/** The second router's loopback networkd file. */
export const r2Lo = (n: WorldNames) => {
  const lo = loopback(n, 2);
  return `[Match]\nName=lo\n\n[Network]\nAddress=${lo.v4}/32\nAddress=${lo.v6}/128\n`;
};
export const core = (n: WorldNames, me: 1 | 2, opts: { loopbacks?: boolean } = {}) => {
  const peer = opts.loopbacks === false ? (me === 1 ? "10.0.12.1" : "10.0.12.0") : loopback(n, 3 - me).v4;
  const source = opts.loopbacks === false ? "" : `source address ${loopback(n, me).v4}; `;
  return `
protocol direct { ipv4; ipv6; interface "lo"; }
protocol ospf v2 core { area 0 { interface "eth3"; interface "lo" { stub; }; }; }
protocol bgp ibgp { local as ${n.asn}; neighbor ${peer} as ${n.asn}; ${source}ipv4 { import all; export all; next hop self; }; }
`;
};
/** The second router's bird.conf base: its router id, statics and announce filter, no upstream. */
const r2Base = (n: WorldNames) => playerConfigs(n).base.replace(/router id [^;]+;/, `router id ${loopback(n, 2).v4};`);
/** The second router's bird.conf: core plus the second upstream preferred by local-pref. */
export const r2Bird = (n: WorldNames) => {
  const ab = playerConfigs(n).birdAB(200);
  const bSessions = ab.slice(ab.indexOf(`\nprotocol bgp ${n.upstreams[1]!.id} {`));
  return r2Base(n) + bSessions + core(n, 2);
};

/** M1 played to the end (step 5). */
export function m1Done(seed: number): GameEngine {
  const g = createGame();
  g.newGame(seed);
  const k = kit(g);
  apply(g, k.r1, { "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": k.birdA() });
  g.shell(k.r1, "t", `traceroute ${k.a.target4}`);
  g.endDay();
  apply(g, k.r1, { "/etc/systemd/network/20-eth2.network": k.ETH2_NETWORK, "/etc/bird/bird.conf": k.birdAB(200) });
  check(step(g) === 5, "M1 did not finish");
  return g;
}

export const ORDER = [
  { item: { kind: "device" as const, model: "r-small" as const }, qty: 1 },
  { item: { kind: "optic" as const, optic: "SFP+-10G-LR" as const }, qty: 3 },
  { item: { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 }, qty: 4 },
];

/** Steps 5 → 7: the second router ordered, racked dual-fed (or not), lit to the first through both panels. */
export function r2Racked(seed: number, feeds: ["A" | "B", "A" | "B"] = ["A", "B"]): GameEngine {
  const g = m1Done(seed);
  g.endDay();
  const n = namesOf(g);
  const [r1, r2] = n.routers as [string, string];
  const [p1, p2] = n.panels as [string, string];
  check(subjects(g).at(-1) === secondRouterSubject(n) && step(g) === 6, "M2 did not start");
  g.order(n.site, ORDER);
  until(g, "Order o1 delivered");
  const acts: DcAction[] = [
    { kind: "install", dev: r2, model: "r-small", rack: n.racks[1]!, u: 20 },
    { kind: "power", dev: r2, psu: 0, feed: feeds[0] },
    { kind: "power", dev: r2, psu: 1, feed: feeds[1] },
    { kind: "insertOptic", dev: r1, port: "eth3", optic: "SFP+-10G-LR" },
    { kind: "insertOptic", dev: r2, port: "eth3", optic: "SFP+-10G-LR" },
    { kind: "insertOptic", dev: r2, port: "eth2", optic: "SFP+-10G-LR" },
    cable("c1", port(r1, "eth3"), panel(p1, 12)),
    cable("c2", panel(p1, 12), panel(p2, 12)),
    cable("c3", panel(p2, 12), port(r2, "eth3")),
  ];
  for (const a of acts) g.dcAct(a);
  return g;
}

/** Steps 7 → 8: OSPF and iBGP between the loopbacks. */
export function coreUp(g: GameEngine): void {
  const n = namesOf(g);
  const k = playerConfigs(n);
  apply(g, k.r1, { "/etc/systemd/network/30-eth3.network": ETH3(0), "/etc/bird/bird.conf": k.birdAB(200) + core(n, 1) });
  apply(g, k.r2, { "/etc/systemd/network/05-lo.network": r2Lo(n), "/etc/systemd/network/30-eth3.network": ETH3(1), "/etc/bird/bird.conf": r2Base(n) + core(n, 2) });
}

/** The first router's eth2 once the second upstream has moved: addresses gone, port shut (the game has no `rm`). */
export const ETH2_SHUT = "[Match]\nName=eth2\n\n[Link]\nActivationPolicy=down\n";

/** Step 8 player work: patch the second panel's port 1 to the second router's eth2, move eth2 and the sessions there. */
export function moveB(g: GameEngine): void {
  const n = namesOf(g);
  const k = playerConfigs(n);
  g.dcAct(cable("c4", panel(n.panels[1]!, 1), port(k.r2, "eth2")));
  apply(g, k.r1, { "/etc/systemd/network/20-eth2.network": ETH2_SHUT, "/etc/bird/bird.conf": k.birdA() + core(n, 1) });
  apply(g, k.r2, { "/etc/systemd/network/20-eth2.network": k.ETH2_NETWORK, "/etc/bird/bird.conf": r2Bird(n) });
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
  untilTicketDone(g);
  // The story's cross-connect lands one port over: move it where it belongs. A correction can go wrong too (one in
  // ten remote hands jobs does): order another until it is right.
  const n = namesOf(g);
  for (let i = 2; i < 6 && step(g) === 8; i++) {
    g.dcAct({ kind: "crossConnect", xc: n.upstreams[1]!.xc, panelPort: secondUpstreamPort(n) });
    untilTicketDone(g);
  }
  check(step(g) === 9, "the second upstream did not come up on the second router");
  toMaintenance(g);
  g.endDay();
  check(step(g) === 10, "M2 did not finish");
  return g;
}
