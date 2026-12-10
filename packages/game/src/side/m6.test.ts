/** M6 Task 5: side stories 4–6, RFC 7999 blackholing at the upstreams and scrubbing orders. */
import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { computeNet, forward, formatPrefix, parseIp } from "@bgp-tycoon/net";
import { ARCHETYPES, Player } from "../balance/player.ts";
import { edit, netOf } from "../business/testkit.ts";
import { addWorkingDays } from "../calendar.ts";
import { decodeState } from "../codec.ts";
import { blackholedText, SCRUB_FEE } from "../ddos/index.ts";
import { createGame, type GameEngine } from "../engine.ts";
import { m2Done } from "../playkit.ts";
import type { GameState } from "../state.ts";
import { startSideStory, type SideStory, type SideStoryId } from "./index.ts";
import { EMERGENCY_SCRUB } from "./m6.ts";

/** Open play with two live customers, run by the cautious player; neither scheduled faults nor stories start by themselves. */
const FIXTURE = (() => {
  const g = m2Done(5);
  edit(g, (s) => {
    s.faults.start = Number.MAX_SAFE_INTEGER;
    s.faults.nextDay = Number.MAX_SAFE_INTEGER;
  });
  const p = new Player(g, ARCHETYPES.cautious);
  for (let i = 0; i < 200 && g.businessView().customers.filter((c) => c.state === "live").length < 2; i++) p.day();
  return g.save();
})();

function game(): GameEngine {
  const g = createGame();
  g.load(FIXTURE);
  return g;
}

const state = (g: GameEngine): GameState => decodeState(g.save());
const begin = (g: GameEngine, id: SideStoryId): SideStory => {
  const st = edit(g, (s) => startSideStory(s, id));
  if (!st) throw new Error(`${id} did not start`);
  return st;
};
const story = (g: GameEngine, id: SideStoryId) => g.sideStories().find((x) => x.id === id)!;
const subjects = (g: GameEngine) => g.view().mail.map((m) => english(m.subject));
const lastSubject = (g: GameEngine) => subjects(g).at(-1);
const mailBody = (g: GameEngine, subject: string) => english(g.view().mail.findLast((m) => english(m.subject) === subject)!.body);
const sh = (g: GameEngine, dev: string, line: string): string => {
  g.shell(dev, "t", "");
  return g.shell(dev, "t", line).output;
};
/** Today's Monitor load on the link whose key contains `dev`, busier direction. */
const load = (g: GameEngine, dev: string) => {
  const l = Object.entries(g.monitorView().samples.at(-1)!.links).find(([k]) => k.split("|").some((end) => end.startsWith(`${dev}:`)))![1];
  return Math.max(l.ab, l.ba);
};

describe("6. DDoS extortion: blackhole at the upstream or buy scrubbing", () => {
  /** The story started and played to the attack's morning. */
  function attacked() {
    const g = game();
    const st = begin(g, "ddos-extortion");
    while (g.view().day < addWorkingDays(st.day, 3)) g.endDay();
    const s = state(g);
    const link = s.world.topology.links.find((l) => l.a.dev === st.device || l.b.dev === st.device)!;
    const router = link.a.dev === st.device ? link.b.dev : link.a.dev;
    const customer = s.business.customers.find((c) => c.id === st.customer)!;
    return { g, st, router, customer, addr: st.prefix!.replace("/32", "") };
  }

  /** The player's reference fix: a static /32 discard route, sent to the upstreams tagged BLACKHOLE. */
  function blackhole(g: GameEngine, router: string, addr: string, community = "(65535, 666)") {
    const conf = g.readFile(router, "/etc/bird/bird.conf")!.replace("filter announce { ", `filter announce { if net = ${addr}/32 then bgp_community.add(${community}); `);
    g.writeFile(router, "/etc/bird/bird.conf", `${conf}\nprotocol static ddos { ipv4; route ${addr}/32 blackhole; }\n`);
    return sh(g, router, "birdc configure");
  }

  test("the threat and the CTO's advice come first; days later a flood fills the upstream port and the customer's link", () => {
    const g = game();
    const st = begin(g, "ddos-extortion");
    const s = state(g);
    const c = s.business.customers.find((x) => x.id === st.customer)!;
    expect(subjects(g).slice(-2)).toEqual([`Pay or ${c.name} goes offline`, `Extortion mail about ${c.name}: don't pay`]);
    expect(english(g.view().mail.at(-2)!.from)).toMatch(/^.+ <contact@[a-z]+\.cc>$/);
    expect(mailBody(g, `Extortion mail about ${c.name}: don't pay`)).toContain("65535:666");
    expect(g.view().mail.at(-1)!.action).toEqual({ kind: "sideStory", story: "ddos-extortion" });
    g.endDay();
    expect(load(g, st.device!)).toBeLessThan(900);
    const { g: hit, router, customer, addr } = attacked();
    expect(subjects(hit)).toContain(`Our link is full and ${addr} is unreachable`);
    expect(subjects(hit)).toContain(`Volumetric attack towards ${addr}`);
    expect(load(hit, st.device!)).toBeGreaterThanOrEqual(990);
    expect(load(hit, customer.device!)).toBeGreaterThan(load(g, customer.device!) + 400);
    expect(story(hit, "ddos-extortion")).toMatchObject({ state: "active", step: 1 });
    // A discard route on our own router is no fix: the upstream's port stays full.
    const conf = hit.readFile(router, "/etc/bird/bird.conf")!;
    hit.writeFile(router, "/etc/bird/bird.conf", `${conf}\nprotocol static ddos { ipv4; route ${addr}/32 blackhole; }\n`);
    sh(hit, router, "birdc configure");
    expect(sh(hit, router, `birdc show route for ${addr}`)).toContain("blackhole");
    hit.endDay();
    expect(story(hit, "ddos-extortion").state).toBe("active");
    expect(load(hit, st.device!)).toBeGreaterThanOrEqual(990);
  });

  test("a /32 tagged 65535:666 makes the upstream discard the flood: done, the address dark, everything else up", () => {
    const { g, st, router, customer, addr } = attacked();
    // The wrong community: the upstream's filter drops the /32 like any other more-specific.
    blackhole(g, router, addr, "(65535, 667)");
    expect(blackholedText(state(g), netOf(g), st.device!)).toEqual([]);
    expect(story(g, "ddos-extortion").state).toBe("active");
    edit(g, (s) => {
      const d = s.world.devices.find((x) => x.id === router)!;
      d.fs["/etc/bird/bird.conf"] = d.fs["/etc/bird/bird.conf"]!.replace("(65535, 667)", "(65535, 666)");
    });
    sh(g, router, "birdc configure");
    expect(sh(g, router, `birdc show route all for ${addr}/32 export ${st.device}`)).toContain("\tBGP.community: (65535,666)");
    expect(blackholedText(state(g), netOf(g), st.device!)).toEqual([`${addr}/32`]);
    const s = state(g);
    const u = s.names.upstreams.find((x) => x.id === st.device)!;
    const net = netOf(g);
    // The upstream tags the /32 NO_EXPORT, so its BGP keeps it inside the upstream's AS. Its only other BGP neighbour,
    // the core router, shares that AS: move the core router into an AS of its own. The upstream's discard route alone
    // also stops the export, so route the stored configs without it to check the BGP side.
    const split = state(g);
    split.world.topology.devices.find((d) => d.id === u.remote)!.asn = 64999;
    split.world.ai.find((d) => d.id === u.remote)!.config.bgp!.localAs = 64999;
    split.world.ai.find((d) => d.id === u.id)!.config.bgp!.sessions.find((x) => x.name === "core")!.peerAs = 64999;
    const bgpOnly = computeNet(split.world.topology, Object.fromEntries([...split.world.devices.map((d) => [d.id, d.applied]), ...split.world.ai.map((d) => [d.id, d.config])]));
    const learnt = (dev: string, prefix: string) => (bgpOnly.rib.get(dev) ?? []).filter((r) => r.source === "bgp" && formatPrefix(r.prefix) === prefix).map((r) => r.bgp!.asPath);
    expect(learnt(u.id, `${addr}/32`)).toEqual([[s.names.asn]]);
    expect(learnt(u.remote, customer.prefix4)).toEqual([[u.asn, s.names.asn, customer.asn]]);
    expect(learnt(u.remote, `${addr}/32`)).toEqual([]);
    const trace = forward(net, u.remote, parseIp(addr)!);
    expect([trace.outcome, trace.hops.at(-1)!.dev]).toEqual(["blackhole", u.id]);
    expect(forward(net, u.remote, parseIp(customer.prefix4.replace(/0\/24$/, "1"))!).outcome).toBe("delivered");
    expect(story(g, "ddos-extortion")).toMatchObject({ state: "done", choice: "blackhole" });
    expect(subjects(g).slice(-2)).toEqual(["The attack is under control", "The attackers gave up"]);
    expect(mailBody(g, "The attack is under control")).toContain(`apart from ${addr}`);
    g.endDay();
    expect(load(g, st.device!)).toBeLessThan(900);
  });

  test("BLACKHOLE on the customer's whole /24 is not honoured: upstreams discard host routes only", () => {
    const { g, st, router, customer } = attacked();
    const conf = g.readFile(router, "/etc/bird/bird.conf")!.replace("filter announce { ", `filter announce { if net = ${customer.prefix4} then bgp_community.add((65535, 666)); `);
    g.writeFile(router, "/etc/bird/bird.conf", conf);
    sh(g, router, "birdc configure");
    expect(sh(g, router, `birdc show route all for ${customer.prefix4} export ${st.device}`)).toContain("\tBGP.community: (65535,666)");
    expect(blackholedText(state(g), netOf(g), st.device!)).toEqual([]);
    const u = state(g).names.upstreams.find((x) => x.id === st.device)!;
    expect(forward(netOf(g), u.remote, parseIp(customer.prefix4.replace(/0\/24$/, "1"))!).outcome).toBe("delivered");
    expect(story(g, "ddos-extortion").state).toBe("active");
  });

  test("scrubbing from the upstream that carries the flood ends it; from the other upstream it does nothing", () => {
    const { g, st, addr } = attacked();
    const s = state(g);
    const other = s.names.upstreams.find((u) => u.id !== st.device)!;
    const c = s.business.customers.find((x) => x.id === st.customer)!;
    const cash = g.view().cash;
    g.orderScrubbing(other.id, c.prefix4);
    expect(story(g, "ddos-extortion").state).toBe("active");
    expect(() => g.orderScrubbing(other.id, c.prefix4)).toThrow(`scrubbing for ${c.prefix4} already runs until day ${g.view().day + 6}`);
    expect(() => g.orderScrubbing(st.device!, "8.8.8.0/24")).toThrow("8.8.8.0/24 is not in your or a live customer's IPv4 space");
    expect(() => g.orderScrubbing("nope", c.prefix4)).toThrow("no cabled upstream nope");
    const order = g.orderScrubbing(st.device!, c.prefix4);
    expect(order).toMatchObject({ id: "SCR-0002", upstream: st.device, prefix: c.prefix4, day: g.view().day, until: g.view().day + 6 });
    expect(g.view().cash).toBe(cash - 2 * SCRUB_FEE);
    expect(subjects(g)).toContain(`Scrubbing SCR-0002 active for ${c.prefix4}`);
    expect(story(g, "ddos-extortion")).toMatchObject({ state: "done", choice: "scrub" });
    expect(mailBody(g, "The attack is under control")).toContain(`${addr} included`);
    expect(g.scrubbingView()).toMatchObject({ fee: SCRUB_FEE, days: 7, orders: [{ id: "SCR-0002" }, { id: "SCR-0001" }] });
    const again = createGame();
    again.load(g.save());
    expect(again.scrubbingView()).toEqual(g.scrubbingView());
  });

  test("doing nothing fails it at the deadline with a reputation hit; declining buys emergency scrubbing", () => {
    const { g } = attacked();
    const rep = g.businessView().reputation;
    for (let i = 0; i < 8 && story(g, "ddos-extortion").state === "active"; i++) g.endDay();
    expect(story(g, "ddos-extortion").state).toBe("failed");
    expect(subjects(g)).toContain("Three days under attack");
    expect(g.businessView().reputation).toBeLessThan(rep);

    const d = game();
    const st = begin(d, "ddos-extortion");
    const cash = d.view().cash;
    d.declineSideStory("ddos-extortion");
    expect(lastSubject(d)).toBe(`I ordered scrubbing from ${state(d).names.upstreams.find((u) => u.id === st.device)!.name}`);
    expect(d.view().cash).toBe(cash - EMERGENCY_SCRUB);
    const c = state(d).business.customers.find((x) => x.id === st.customer)!;
    expect(d.scrubbingView().orders).toEqual([{ id: "SCR-0001", upstream: st.device!, prefix: c.prefix4, day: st.day, until: st.deadline }]);
    while (d.view().day <= addWorkingDays(st.day, 3)) d.endDay();
    expect(load(d, st.device!)).toBeLessThan(900);
  });
});

describe("4. a competitor undercuts a renewal", () => {
  /** A live customer's contract ending `days` from today, so its renewal comes up 30 days earlier. */
  function renewing(days = 40) {
    const g = game();
    const id = edit(g, (s) => {
      const c = s.business.customers.find((x) => x.state === "live")!;
      const k = s.finance.contracts.find((x) => x.id === c.contract)!;
      k.end = s.day + days;
      return c.id;
    });
    const s = state(g);
    const c = s.business.customers.find((x) => x.id === id)!;
    return { g, c, k: () => state(g).finance.contracts.find((x) => x.id === c.contract)! };
  }
  const competitor = (g: GameEngine) => /from (.+)$/.exec(subjects(g).find((x) => x.startsWith("Renewal of "))!)![1]!;

  test("only shortly before a renewal comes up; the customer forwards the offer, sales lays out the options", () => {
    const early = renewing(80);
    expect(edit(early.g, (s) => startSideStory(s, "competitor-undercut"))).toBeNull();
    const { g, c, k } = renewing();
    const before = k();
    const st = begin(g, "competitor-undercut");
    expect(st.customer).toBe(c.id);
    const name = competitor(g);
    expect(subjects(g).slice(-2)).toEqual([`Renewal of ${before.id}: an offer from ${name}`, `${c.name} may leave us for ${name}`]);
    const sales = g.view().mail.at(-1)!;
    expect(sales.action).toEqual({ kind: "sideStory", story: "competitor-undercut" });
    expect(english(sales.from)).toContain("Tomás Reyes");
    const rate = Math.round(before.commitRate * 0.8 * 100) / 100;
    expect(english(sales.body)).toContain(`$${rate.toFixed(2)} commit`);
    expect(() => g.chooseSideStory("competitor-undercut", "cheaper")).toThrow("side story competitor-undercut has no answer cheaper");
  });

  test("matching renews at the competitor's price: margin down, reputation up, no renewal mail later", () => {
    const { g, k } = renewing();
    const before = k();
    begin(g, "competitor-undercut");
    const rep = g.businessView().reputation;
    g.chooseSideStory("competitor-undercut", "match");
    const after = k();
    expect(story(g, "competitor-undercut")).toMatchObject({ state: "done", choice: "match" });
    expect([after.commitRate, after.burstRate, after.termMonths]).toEqual([Math.round(before.commitRate * 80) / 100, Math.round(before.burstRate * 80) / 100, before.termMonths]);
    expect(after.end).toBe(before.end + before.termMonths * 28);
    expect(subjects(g).slice(-2)).toEqual([`We stay: ${before.id} renewed`, `Margin on ${before.id}`]);
    expect(english(g.view().mail.at(-1)!.from)).toContain("Priya Raman");
    expect(g.businessView().reputation).toBeGreaterThan(rep);
    expect(() => g.chooseSideStory("competitor-undercut", "improve")).toThrow("side story competitor-undercut has ended");
    for (let i = 0; i < 12; i++) g.endDay();
    expect(subjects(g)).not.toContain(`Renewal of ${before.id}`);
  });

  test("improving the terms: half the discount for twice the term", () => {
    const { g, k } = renewing();
    const before = k();
    begin(g, "competitor-undercut");
    g.chooseSideStory("competitor-undercut", "improve");
    const after = k();
    expect([after.commitRate, after.termMonths]).toEqual([Math.round(before.commitRate * 90) / 100, before.termMonths * 2]);
    expect(after.end).toBe(before.end + 2 * before.termMonths * 28);
    expect(lastSubject(g)).toBe(`Margin on ${before.id}`);
  });

  test("letting them go: no renewal offer, and they leave when the contract ends; silence also loses them, with a worse name", () => {
    const { g, c, k } = renewing();
    const end = k().end;
    begin(g, "competitor-undercut");
    g.declineSideStory("competitor-undercut");
    expect(lastSubject(g)).toBe(`We are moving to ${competitor(g)}`);
    while (g.view().day <= end) g.endDay();
    expect(subjects(g)).not.toContain(`Renewal of ${k().id}`);
    expect(g.businessView().customers.find((x) => x.id === c.id)!.state).toBe("churned");

    const idle = renewing();
    begin(idle.g, "competitor-undercut");
    const rep = idle.g.businessView().reputation;
    for (let i = 0; i < 9 && story(idle.g, "competitor-undercut").state === "active"; i++) idle.g.endDay();
    expect(story(idle.g, "competitor-undercut").state).toBe("failed");
    expect(subjects(idle.g)).toContain(`No answer, so we signed with ${competitor(idle.g)}`);
    expect(idle.g.businessView().reputation).toBeLessThan(rep);
  });
});

describe("6. a supplier ticket during the attack", () => {
  test("the upstream carrying the flood confirms it and offers RTBH or scrubbing, free; the other finds no fault", () => {
    const g = game();
    const st = begin(g, "ddos-extortion");
    while (g.view().day < addWorkingDays(st.day, 3)) g.endDay();
    const s = state(g);
    const c = s.business.customers.find((x) => x.id === st.customer)!;
    const other = s.names.upstreams.find((u) => u.id !== st.device)!;
    const t = g.raiseSupplierTicket(st.device!, null, "Our customer's link is full.");
    g.endDay();
    const answer = g.view().mail.find((m) => english(m.subject) === `[${t.id}] Volumetric attack in progress`)!;
    expect(answer).toBeDefined();
    const body = english(answer.body);
    expect(body).toContain(`towards ${st.prefix!.replace("/32", "")}`);
    expect(body).toContain("BLACKHOLE community 65535:666");
    expect(body).toContain(`DDoS protection for ${c.prefix4}`);
    expect(body).not.toContain("no fault");
    expect(g.supplierTickets().find((x) => x.id === t.id)!.state).toBe("advised");
    expect(state(g).ledger.some((e) => e.day === g.view().day && e.amount < 0 && english(e.label).includes(t.id))).toBe(false);
    const n = g.raiseSupplierTicket(other.id, null, "Do you see an attack?");
    g.endDay();
    expect(g.supplierTickets().find((x) => x.id === n.id)!.state).toBe("noFault");
  });
});
