/** M6 Task 5, side story 5: temporary transit for an IX member, and the leak that ends it. */
import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { forward } from "@bgp-tycoon/net";
import { ARCHETYPES, Player } from "../balance/player.ts";
import { edit, netOf } from "../business/testkit.ts";
import { firstHost } from "../business/customers.ts";
import { decodeState } from "../codec.ts";
import { createGame, type GameEngine } from "../engine.ts";
import { lanHost, memberId, playerLan } from "../ix/model.ts";
import { freePanelPort, freeSfpPort, suggestedPeers } from "../ix/story.ts";
import { m2Done } from "../playkit.ts";
import type { GameState } from "../state.ts";
import type { IxMemberName } from "../world/names.ts";
import { startSideStory, type SideStoryId } from "./index.ts";
import { TRANSIT_FEE } from "./m6.ts";

const state = (g: GameEngine): GameState => decodeState(g.save());
const subjects = (g: GameEngine) => g.view().mail.map((m) => english(m.subject));
const story = (g: GameEngine, id: SideStoryId) => g.sideStories().find((x) => x.id === id)!;
const sh = (g: GameEngine, dev: string, line: string): string => {
  g.shell(dev, "t", "");
  return g.shell(dev, "t", line).output;
};

/** BIRD sessions with a member in both families, with the given import and export clauses. */
const sessions = (s: GameState, m: IxMemberName, imp: { 4: string; 6: string }, exp: string) => {
  const peer = lanHost(s.names, m.host);
  return `
protocol bgp ix_m { local as ${s.names.asn}; neighbor ${peer.v4} as ${m.asn}; ipv4 { ${imp[4]}; ${exp}; }; }
protocol bgp ix_m6 { local as ${s.names.asn}; neighbor ${peer.v6} as ${m.asn}; ipv6 { ${imp[6]}; ${exp}; }; }
`;
};

/**
 * Open play with two live customers (stories off), then an IX port on a free router port, patched and live, and a
 * bilateral session in both families with an open member: what a player has after chapter 4.
 */
const FIXTURE = (() => {
  const g = m2Done(5);
  edit(g, (s) => {
    s.faults.start = Number.MAX_SAFE_INTEGER;
    s.faults.nextDay = Number.MAX_SAFE_INTEGER;
  });
  const p = new Player(g, ARCHETYPES.cautious);
  for (let i = 0; i < 200 && g.businessView().customers.filter((c) => c.state === "live").length < 2; i++) p.day();
  const s = state(g);
  const at = freeSfpPort(s)!;
  g.order(s.names.site, [
    { item: { kind: "optic", optic: "SFP+-10G-LR" }, qty: 1 },
    { item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 1 },
  ]);
  const xc = g.ixApplyPort(at.dev, at.iface, "10G").port!.xc;
  g.dcAct({ kind: "crossConnect", xc, panelPort: freePanelPort(s, at.dev) });
  for (let i = 0; i < 15 && !(g.dcView().tickets.every((t) => t.done) && g.dcView().orders.every((o) => o.delivered)); i++) g.endDay();
  const landed = g.dcView().dc.crossConnects.find((x) => x.id === xc)!.panelPort!;
  g.dcAct({ kind: "insertOptic", dev: at.dev, port: at.iface, optic: "SFP+-10G-LR" });
  g.dcAct({ kind: "cable", id: "c-ix", a: { kind: "port", dev: at.dev, port: at.iface }, b: { kind: "panel", ...landed }, fibre: "SMF", lengthM: 3 });
  g.endDay();
  const m = suggestedPeers(state(g))[0]!;
  g.ixRequestPeering(m.asn);
  for (let i = 0; i < 6 && g.ixView().requests.some((r) => r.status === "pending"); i++) g.endDay();
  const t = state(g);
  const lan = playerLan(t.names, t.ix.port!.host);
  g.writeFile(at.dev, `/etc/systemd/network/40-${at.iface}.network`, `[Match]\nName=${at.iface}\n\n[Network]\nAddress=${lan.v4}\nAddress=${lan.v6}\n`);
  sh(g, at.dev, "networkctl reload");
  const theirs = { 4: `import where net ~ [ ${m.prefix4} ]`, 6: `import where net ~ [ ${m.prefix6} ]` };
  g.writeFile(at.dev, "/etc/bird/bird.conf", g.readFile(at.dev, "/etc/bird/bird.conf") + sessions(t, m, theirs, "export filter announce"));
  sh(g, at.dev, "birdc configure");
  return g.save();
})();

function game() {
  const g = createGame();
  g.load(FIXTURE);
  const s = state(g);
  const m = s.names.ix.members.find((x) => s.ix.requests.some((r) => r.asn === x.asn && r.status === "accepted"))!;
  return { g, m, dev: s.ix.port!.dev, s };
}

/** The member's router reaches every cabled upstream's network. */
const memberReaches = (g: GameEngine, s: GameState, m: IxMemberName) => s.names.upstreams.map((u) => forward(netOf(g), memberId(s.names, m), firstHost(u.specific4)).outcome);

/** Replaces the member sessions in the router's bird.conf. */
function reconfigure(g: GameEngine, s: GameState, m: IxMemberName, dev: string, imp: { 4: string; 6: string }, exp: string) {
  const conf = g.readFile(dev, "/etc/bird/bird.conf")!;
  g.writeFile(dev, "/etc/bird/bird.conf", conf.slice(0, conf.indexOf("\nprotocol bgp ix_m ")) + sessions(s, m, imp, exp));
  return sh(g, dev, "birdc configure");
}

const begin = (g: GameEngine) => {
  const st = edit(g, (s) => startSideStory(s, "ix-transit"));
  if (!st) throw new Error("ix-transit did not start");
  return st;
};

describe("5. temporary transit for an IX member", () => {
  test("it needs a bilateral peer; the member's coordinator asks, and its side already takes a full table", () => {
    const { g, m, dev, s } = game();
    const conf = g.readFile(dev, "/etc/bird/bird.conf")!;
    g.writeFile(dev, "/etc/bird/bird.conf", conf.slice(0, conf.indexOf("\nprotocol bgp ix_m ")));
    sh(g, dev, "birdc configure");
    expect(edit(g, (x) => startSideStory(x, "ix-transit"))).toBeNull();
    g.writeFile(dev, "/etc/bird/bird.conf", conf);
    sh(g, dev, "birdc configure");
    expect(story(g, "ix-transit")).toBeUndefined();
    const st = begin(g);
    expect(st.device).toBe(memberId(s.names, m));
    expect(subjects(g).at(-1)).toBe(`Temporary transit for AS${m.asn}?`);
    const offer = g.view().mail.at(-1)!;
    expect(offer.action).toEqual({ kind: "sideStory", story: "ix-transit" });
    expect(english(offer.from)).toContain(`peering@`);
    expect(english(offer.body)).toContain(`${m.prefix4} and ${m.prefix6}`);
    // Without our full table the member reaches nothing beyond the IX.
    expect(memberReaches(g, s, m)).toEqual(["noRoute", "noRoute"]);
  });

  test("a full table out and only their prefixes in carries them through the period: paid, reputation up", () => {
    const { g, m, dev, s } = game();
    begin(g);
    // A full table, but everything accepted from them: not done yet.
    expect(reconfigure(g, s, m, dev, { 4: "import all", 6: "import all" }, "export all")).toContain("Reconfigured");
    expect(memberReaches(g, s, m)).toEqual(["delivered", "delivered"]);
    expect(story(g, "ix-transit").step).toBe(0);
    reconfigure(g, s, m, dev, { 4: `import where net ~ [ ${m.prefix4} ]`, 6: `import where net ~ [ ${m.prefix6} ]` }, "export all");
    expect(story(g, "ix-transit").step).toBe(1);
    const cash = g.view().cash;
    const rep = g.businessView().reputation;
    for (let i = 0; i < 10 && story(g, "ix-transit").state === "active"; i++) g.endDay();
    expect(story(g, "ix-transit").state).toBe("done");
    expect(subjects(g)).toContain("Transit no longer needed: thank you");
    expect(state(g).ledger.some((e) => english(e.label) === `Temporary transit: ${m.name}` && e.amount === TRANSIT_FEE)).toBe(true);
    expect(g.view().cash).toBeGreaterThan(cash);
    expect(g.businessView().reputation).toBeGreaterThan(rep);
    // The arrangement is over: the member takes only our IRR prefixes again.
    expect(memberReaches(g, s, m)).toEqual(["noRoute", "noRoute"]);
  });

  test("their prefixes in our announce filter leak to the upstreams: a security mark and two angry mails", () => {
    const { g, m, dev, s } = game();
    begin(g);
    reconfigure(g, s, m, dev, { 4: `import where net ~ [ ${m.prefix4} ]`, 6: `import where net ~ [ ${m.prefix6} ]` }, "export all");
    const marks = state(g).business.securityMarks;
    const conf = g.readFile(dev, "/etc/bird/bird.conf")!.replace("filter announce { ", `filter announce { if net ~ [ ${m.prefix4} ] then accept; if net ~ [ ${m.prefix6} ] then accept; `);
    g.writeFile(dev, "/etc/bird/bird.conf", conf);
    expect(sh(g, dev, "birdc configure")).toContain("Reconfigured");
    expect(story(g, "ix-transit")).toMatchObject({ state: "failed" });
    expect(story(g, "ix-transit").choice).toMatch(/^leak:\d+$/);
    const leakedTo = Number(story(g, "ix-transit").choice!.slice(5));
    const u = s.names.upstreams.find((x) => x.asn === leakedTo)!;
    expect(u).toBeDefined();
    expect(state(g).business.securityMarks).toBe(marks + 1);
    expect(subjects(g).slice(-2)).toEqual([`Route leak from AS${s.names.asn}: ${m.prefix4}`, "You are leaking our prefixes"]);
    expect(english(g.view().mail.at(-2)!.body)).toContain(`AS path ${s.names.asn} ${m.asn}`);
  });

  test("declining, or no full table by the deadline", () => {
    const { g } = game();
    begin(g);
    g.declineSideStory("ix-transit");
    expect(subjects(g).at(-1)).toBe("Understood");
    const late = game();
    begin(late.g);
    const rep = late.g.businessView().reputation;
    for (let i = 0; i < 14 && story(late.g, "ix-transit").state === "active"; i++) late.g.endDay();
    expect(story(late.g, "ix-transit").state).toBe("failed");
    expect(subjects(late.g)).toContain("We found transit elsewhere");
    expect(late.g.businessView().reputation).toBeLessThan(rep);
  });

  test("the offer names our AS, with no placeholder left", () => {
    const { g, s } = game();
    begin(g);
    const body = english(g.view().mail.at(-1)!.body);
    expect(body).toContain(`AS${s.names.asn}`);
    expect(body).not.toContain("{");
  });

  test("transit that stops after it started, or opens the import again, fails at once and is not paid", () => {
    for (const broken of [
      (g: GameEngine, s: GameState, m: IxMemberName, dev: string) => reconfigure(g, s, m, dev, { 4: `import where net ~ [ ${m.prefix4} ]`, 6: `import where net ~ [ ${m.prefix6} ]` }, "export filter announce"),
      (g: GameEngine, s: GameState, m: IxMemberName, dev: string) => reconfigure(g, s, m, dev, { 4: "import all", 6: "import all" }, "export all"),
    ]) {
      const { g, m, dev, s } = game();
      begin(g);
      reconfigure(g, s, m, dev, { 4: `import where net ~ [ ${m.prefix4} ]`, 6: `import where net ~ [ ${m.prefix6} ]` }, "export all");
      expect(story(g, "ix-transit").step).toBe(1);
      g.endDay();
      const cash = g.view().cash;
      broken(g, s, m, dev);
      expect(story(g, "ix-transit")).toMatchObject({ state: "failed", choice: "broke" });
      expect(subjects(g).at(-1)).toBe("We are ending the transit");
      expect(g.view().cash).toBe(cash);
      expect(state(g).ledger.some((e) => english(e.label) === `Temporary transit: ${m.name}`)).toBe(false);
    }
  });
});
