import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { ARCHETYPES, Player } from "../balance/player.ts";
import { edit, netOf } from "../business/testkit.ts";
import { CAST } from "../cast.ts";
import { decodeState, encodeState } from "../codec.ts";
import { newState, type GameEngine } from "../engine.ts";
import { storyHint } from "../hints.ts";
import { apply, m2Done, namesOf, snippetFiles, subjects } from "../playkit.ts";
import type { GameState } from "../state.ts";
import { peeringShare, SHARE_DAYS, SHARE_TARGET } from "./index.ts";
import { ixFilters } from "./hints.ts";
import { selectiveMember, START_DELAY, suggestedPeers, transitPreferred } from "./story.ts";

const SEED = 11;
const state = (g: GameEngine): GameState => decodeState(g.save());
const chapter = (g: GameEngine) => state(g).ix.story;
const snippet = (g: GameEngine, id: string) => english(storyHint(state(g), id).snippet);
const lastMail = (g: GameEngine, subject: string) => g.view().mail.findLast((m) => english(m.subject) === subject)!;
const hintOf = (g: GameEngine, subject: string) => lastMail(g, subject).hint?.id;

/** M2 by script, then a competent player's working days until the M3 story's first invoice; it stops selling there. */
function m3Done(): { g: GameEngine; day: () => void } {
  const g = m2Done(SEED);
  const archetype = { ...ARCHETYPES.cautious };
  const player = new Player(g, archetype);
  for (let i = 0; i < 80 && g.businessView().story < 5; i++) player.day();
  expect(g.businessView().story).toBe(5);
  archetype.sells = false;
  return { g, day: () => player.day() };
}

describe("chapter 4: join the IX", () => {
  test("played end to end with the guided-mode references: port, cross-connect, route servers, bilateral peering, local-pref, share, savings", () => {
    const { g, day } = m3Done();
    const n = namesOf(g);
    const short = n.ix.short;

    // The finance lead worries about transit, the CTO proposes the IX, a month of open play after the first invoice.
    for (let i = 0; i < START_DELAY + 3 && chapter(g) === 0; i++) day();
    expect(chapter(g)).toBe(1);
    const bills = g.view().mail.find((m) => english(m.subject).startsWith("Our transit bills: "))!;
    expect(english(bills.from)).toContain(CAST.finance.name);
    for (const u of n.upstreams) expect(english(bills.body)).toContain(u.name);
    const start = `Peering at ${short}: let's join the IX`;
    expect(subjects(g)).toContain(start);
    expect(hintOf(g, start)).toBe("ix-apply");

    // 1. Apply for a port where the reference says.
    const applied = /Router\s+(\S+)\n\s+Port\s+(\S+)\n\s+Speed\s+(\S+)/.exec(snippet(g, "ix-apply"))!;
    expect(english(lastMail(g, start).body)).toContain(`${applied[1]} ${applied[2]} is free`);
    g.ixApplyPort(applied[1]!, applied[2]!, applied[3] as "10G");
    expect(chapter(g)).toBe(2);
    const port = state(g).ix.port!;
    expect(subjects(g).slice(-2)).toEqual([`${short} port application: 10G`, `Re: Peering at ${short} — patch ${port.xc}`]);
    expect(hintOf(g, `Re: Peering at ${short} — patch ${port.xc}`)).toBe("ix-patch");

    // 2. The cross-connect onto the panel port the reference picks, an optic and a cable; live the next morning.
    const patch = /(\S+) port (\d+): deliver (\S+) here/.exec(snippet(g, "ix-patch"))!;
    expect(patch[3]).toBe(port.xc);
    g.order(n.site, [
      { item: { kind: "optic", optic: "SFP+-10G-LR" }, qty: 1 },
      { item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 1 },
    ]);
    g.dcAct({ kind: "crossConnect", xc: port.xc, panelPort: { panel: patch[1]!, port: Number(patch[2]) } });
    for (let i = 0; i < 10 && !(g.dcView().tickets.every((t) => t.done) && g.dcView().orders.every((o) => o.delivered)); i++) day();
    const landed = g.dcView().dc.crossConnects.find((x) => x.id === port.xc)!.panelPort!;
    g.dcAct({ kind: "insertOptic", dev: port.dev, port: port.iface, optic: "SFP+-10G-LR" });
    g.dcAct({ kind: "cable", id: "c-ix", a: { kind: "port", dev: port.dev, port: port.iface }, b: { kind: "panel", ...landed }, fibre: "SMF", lengthM: 3 });
    expect(chapter(g)).toBe(2);
    day();
    expect(chapter(g)).toBe(3);
    expect(subjects(g)).toContain(`${short} port is live`);
    expect(hintOf(g, `Re: Peering at ${short} — route servers`)).toBe("ix-rs");

    // 3. Route-server sessions without a filter come up but do not count: the CTO asks for one.
    const files = snippetFiles(g, snippet(g, "ix-rs"))[port.dev]!;
    const open = files["/etc/bird/bird.conf"]!.replace(/import filter ix_in[46];/g, "import all;");
    apply(g, port.dev, { ...files, "/etc/bird/bird.conf": open });
    expect(chapter(g)).toBe(3);
    expect(subjects(g).at(-1)).toBe(`Re: Peering at ${short} — filter the route servers`);
    // With the reference's filters the step is done: four sessions Established, members' routes in.
    apply(g, port.dev, files);
    expect(chapter(g)).toBe(4);
    const net = netOf(g);
    for (const k of [1, 2]) for (const name of [`${short.toLowerCase()}_rs${k}`, `${short.toLowerCase()}_rs${k}_v6`]) expect(net.sessions.find((x) => x.dev === port.dev && x.name === name)?.state).toBe("Established");

    // 4. Bilateral requests: the suggested open members accept, the selective one declines a network this small.
    const peers = suggestedPeers(state(g));
    const selective = selectiveMember(state(g))!;
    expect(english(lastMail(g, `Re: Peering at ${short} — bilateral sessions`).body)).toContain(`${selective.name} (AS${selective.asn})`);
    for (const m of [...peers, selective]) g.ixRequestPeering(m.asn);
    for (let i = 0; i < 5 && g.ixView().requests.some((r) => r.status === "pending"); i++) day();
    const out = g.ixView().requests.filter((r) => r.direction === "out");
    expect(out.map((r): [number, string] => [r.asn, r.status])).toEqual([...peers.map((m): [number, string] => [m.asn, "accepted"]), [selective.asn, "declined"]]);
    expect(english(out.at(-1)!.reason!)).toBe("your traffic is below their threshold");
    const declined = lastMail(g, `Peering with ${selective.name}: declined`);
    expect(english(declined.from)).toContain(`peering@`);
    expect(english(declined.body)).toContain("Peering Coordinator");
    expect(english(declined.body)).toContain(`${selective.minMbps} Mbps`);
    expect(chapter(g)).toBe(4);
    for (const [dev, f] of Object.entries(snippetFiles(g, snippet(g, "ix-bilateral")))) apply(g, dev, f);
    expect(chapter(g)).toBe(5);

    // 5. The members' prefixes also come over transit, where the second upstream's local-pref 200 wins.
    const example = transitPreferred(state(g), netOf(g))!;
    expect(example).not.toBeNull();
    const before = g.shell(port.dev, "t", `birdc show route for ${example} all`).output;
    // The best route (first) comes from the second upstream with local-pref 200; the IX routes have 100.
    expect(before.split("\n").slice(0, 8).join("\n")).toContain(`BGP.as_path: ${n.upstreams[1]!.asn} `);
    expect(before).toContain("BGP.local_pref: 200");
    const conf = g.readFile(port.dev, "/etc/bird/bird.conf")!.replace(ixFilters(n), ixFilters(n, 300));
    expect(conf).toContain("bgp_local_pref = 300;");
    expect(snippet(g, "ix-localpref")).toContain(ixFilters(n, 300));
    apply(g, port.dev, { "/etc/bird/bird.conf": conf });
    expect(chapter(g)).toBe(6);
    expect(transitPreferred(state(g), netOf(g))).toBeNull();
    expect(english(lastMail(g, `Re: Peering at ${short} — watch the share`).body)).toContain(`at least ${Math.round(SHARE_TARGET * 100)}%`);

    // 6. The share holds for five days: the finance lead mails the savings, the CTO closes the chapter.
    const share = state(g).monitor.samples.at(-1)!.day;
    for (let i = 0; i < SHARE_DAYS + 3 && chapter(g) < 7; i++) day();
    expect(chapter(g)).toBe(7);
    const s = state(g);
    const last = s.monitor.samples.slice(-SHARE_DAYS);
    expect(last.every((x) => x.day > share && peeringShare(s, x) >= SHARE_TARGET)).toBe(true);
    const savings = lastMail(g, `Transit after ${short}: the numbers`);
    expect(english(savings.from)).toContain(CAST.finance.name);
    const body = english(savings.body);
    for (const u of n.upstreams) expect(body).toMatch(new RegExp(`${u.name}: \\d+ Mbps → \\d+ Mbps \\(commit 600 Mbps\\), worth \\$[\\d,]+ a month`));
    expect(body).toMatch(/we (come out|are still) \$[\d,]+ a month (ahead|behind)/);
    // Transit carries less than before the port: each upstream's 95th percentile fell.
    for (const m of body.matchAll(/: (\d+) Mbps → (\d+) Mbps/g)) expect(Number(m[2])).toBeLessThan(Number(m[1]));
    expect(subjects(g).at(-1)).toBe(`Re: Peering at ${short} — done`);
    // The IX port carries the members' traffic in Monitor.
    const ixLink = Object.entries(last.at(-1)!.links).find(([k]) => k.startsWith(`${port.dev}:${port.iface}|`))![1];
    expect(Math.max(ixLink.ab, ixLink.ba)).toBeGreaterThan(100);
    // The Map shows the player's IX link to the fabric with that traffic, and the exchange's site lit.
    const map = g.mapView();
    const fabric = `${short.toLowerCase()}-fabric`;
    const mapLink = map.links.find((l) => l.a.dev === port.dev && l.a.iface === port.iface && l.b.dev === fabric)!;
    expect(mapLink).toMatchObject({ up: true, capacity: 10_000 });
    expect(mapLink.ba).toBeGreaterThan(100);
    expect(map.sites.find((x) => x.id === "ix")!.connected).toBe(true);
    expect(map.sessions.filter((x) => x.peerDev === `${short.toLowerCase()}-rs1`).map((x) => x.state)).toEqual(["Established", "Established"]);
    // The IX config survived the player's days, and the save round-trips.
    expect(g.readFile(port.dev, "/etc/bird/bird.conf")).toContain("bgp_local_pref = 300;");
    expect(decodeState(encodeState(s)).ix.story).toBe(7);

    // Optional: the selective member is worth asking again once traffic reaches its threshold.
    edit(g, (x) => {
      x.names.ix.members.find((m) => m.asn === selective.asn)!.minMbps = 100;
    });
    day();
    expect(subjects(g)).toContain(`Ask ${selective.name} again?`);
    g.ixRequestPeering(selective.asn);
    for (let i = 0; i < 4 && !subjects(g).includes(`Peering with ${selective.name}: accepted`); i++) day();
    expect(subjects(g)).toContain(`Peering with ${selective.name}: accepted`);
  }, 60_000);

  test("a new game starts before chapter 4; a save with a chapter step out of range is refused", () => {
    const s = newState(SEED);
    expect(s.ix.story).toBe(0);
    s.ix.story = 8 as 7;
    expect(() => decodeState(encodeState(s))).toThrow("the chapter 4 step is malformed");
  });
});
