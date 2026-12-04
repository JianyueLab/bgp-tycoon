import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { ARCHETYPES, Player } from "../balance/player.ts";
import { edit, netOf } from "../business/testkit.ts";
import { CAST } from "../cast.ts";
import { unlockSecondCity } from "../city/index.ts";
import { decodeState } from "../codec.ts";
import { acqTarget, unlockAcquisition } from "../acq/index.ts";
import { boardStats } from "../board/review.ts";
import { makeOffer, startDeal, submitReport } from "../deal/index.ts";
import { createGame, type GameEngine } from "../engine.ts";
import { storyHint } from "../hints.ts";
import { fromCto, send } from "../mail.ts";
import { apply, cable, m2Done, panel, port, remoteHands, snippetFiles, subjects } from "../playkit.ts";
import type { GameState } from "../state.ts";
import { customersDown, customersMoved, gradeOf, PREVIOUS_CHAPTER_DONE, prefixGaps, START_DELAY } from "./index.ts";

const SEED = 11;
const state = (g: GameEngine): GameState => decodeState(g.save());
const step = (g: GameEngine) => state(g).ch7.step;
const snippet = (g: GameEngine, id: string) => english(storyHint(state(g), id).snippet);
const lastMail = (g: GameEngine, subject: string) => g.view().mail.findLast((m) => english(m.subject) === subject);
/** A day of the chapter's player, who answers every side story with Decline the morning it arrives. */
const endDay = (g: GameEngine) => {
  g.endDay();
  for (const st of g.sideStories()) if (st.state === "active") g.declineSideStory(st.id);
};
const days = (g: GameEngine, max: number, done: () => boolean) => {
  for (let i = 0; i < max && !done(); i++) endDay(g);
  expect(done()).toBe(true);
};

/** What the player types on a vendor-x router: one line at a time, failing on any error. */
function cli(g: GameEngine, dev: string, lines: string[]): void {
  for (const l of lines) {
    const out = g.shell(dev, "t", l).output;
    if (/error|syntax|not supported|unknown command|missing/i.test(out)) throw new Error(`${dev} ${l}: ${out}`);
  }
}

/** The vendor-x blocks of a snippet (`# <dev>: configure` up to a blank line), typed in configuration mode. */
function typeVx(g: GameEngine, text: string): string[] {
  const devs: string[] = [];
  for (const block of text.split("\n\n")) {
    const m = /^# (\S+): configure\n([\s\S]*)$/.exec(block.trim());
    if (!m) continue;
    cli(g, m[1]!, ["configure", ...m[2]!.split("\n"), "exit"]);
    devs.push(m[1]!);
  }
  return devs;
}

/** Start and end (exclusive) of the block that starts at `head` in `conf`, braces balanced. */
function blockAt(conf: string, head: string): [number, number] {
  const i = conf.indexOf(head);
  expect(i).toBeGreaterThanOrEqual(0);
  let depth = 0;
  let j = conf.indexOf("{", i);
  for (; j < conf.length; j++) {
    if (conf[j] === "{") depth++;
    else if (conf[j] === "}" && --depth === 0) break;
  }
  return [i, j + 1];
}
const replaceBlock = (conf: string, head: string, text: string): string => {
  const [i, j] = blockAt(conf, head);
  return conf.slice(0, i) + text + conf.slice(j);
};
const bird = (g: GameEngine, dev: string) => g.readFile(dev, "/etc/bird/bird.conf")!;

/**
 * M2 by script and the M3 story by a competent player; chapters 4 to 6 are marked done by state edit (each is played
 * in its own test): the second city is unlocked and chapter 6's last mail is sent today. Random faults are off and the
 * company has the cash for the purchase.
 */
function chapter6Done(): GameEngine {
  const g = m2Done(SEED);
  const player = new Player(g, { ...ARCHETYPES.cautious, sells: false });
  for (let i = 0; i < 80 && g.businessView().story < 5; i++) player.day();
  expect(g.businessView().story).toBe(5);
  edit(g, (s) => {
    s.ix.story = 7;
    s.ch5.step = 8;
    s.ch5.upstream = s.names.upstreams[0]!.id;
    s.ch5.other = s.names.upstreams[1]!.id;
    s.ch5.victim = s.business.customers[0]!.id;
    s.ch5.times = { hijackStart: { day: s.day - 2, minute: 600 }, leakStart: { day: s.day - 2, minute: 640 }, hijackEnd: { day: s.day - 1, minute: 600 }, leakEnd: { day: s.day - 1, minute: 640 } };
    s.ch5.rfo = true;
    s.ch5.review = { day: s.day, input: { causes: [], timeline: {}, actions: [], improvements: [], summary: "" }, points: { cause: 0, timeline: 0, actions: 0, improvements: 0 }, score: 0, grade: "D", wrong: { causes: [], timeline: [], actions: [], improvements: [] } };
    const city = unlockSecondCity(s);
    s.ch6.step = 8;
    s.ch6.customer = s.business.customers[0]!.id;
    send(s, { thread: "city-plan", subject: tx("mail.ch6.done.subject", { city: city.names.city }), ...fromCto(s, tx("mail.ch6.done.body", { name: "", mode: "backbone", potato: "hot", finance: CAST.finance.name })) });
    s.faults.nextDay = 1_000_000;
    s.cash = 3_000_000;
  });
  return g;
}

describe("chapter 7: the acquisition", () => {
  test("played end to end with the guided-mode references: proposal, report, offer, closing, migration, retirement", () => {
    const g = chapter6Done();
    const end = state(g).mail.findLast((m) => m.subject.key === PREVIOUS_CHAPTER_DONE)!.day;

    // A few mornings later: the CEO proposes, the seller opens the data room, the finance lead opens the deal.
    days(g, START_DELAY + 3, () => step(g) === 1);
    expect(g.view().day).toBeGreaterThanOrEqual(end + START_DELAY);
    let s = state(g);
    const a = s.acq!;
    const n = a.names;
    const proposal = lastMail(g, `A proposal: buying ${n.name}`)!;
    expect(english(proposal.from)).toContain("Eleanor Whitfield");
    expect(proposal.hint?.id).toBe("ch7-diligence");
    const inbox = subjects(g);
    expect(inbox.indexOf(`A proposal: buying ${n.name}`)).toBeLessThan(inbox.lastIndexOf(english(tx("mail.acq.dataRoom.subject", { target: n.name }))));
    expect(g.dealView()!.phase).toBe("diligence");
    expect(g.shell(a.routers[0]!.id, "t", "configure").output).toContain("permission denied");

    // Due diligence: every real finding, nothing else.
    const kinds = [...new Set(a.flaws.map((f) => f.kind))];
    g.submitReport({ findings: kinds, notes: {} });
    expect(step(g)).toBe(2);
    expect(lastMail(g, `Re: A proposal: buying ${n.name} — the offer`)?.hint?.id).toBe("ch7-offer");

    // The offer at their asking price, half on a loan: accepted, closed, handed over.
    const ask = g.dealView()!.ask;
    const loan = Math.floor(ask / 2);
    expect(g.makeOffer(ask, { cash: ask - loan, loan }).answer).toBe("accept");
    expect(step(g)).toBe(3);
    s = state(g);
    expect(s.acq!.owned).toBe(s.day);
    expect(s.world.devices.map((d) => d.id)).toEqual(expect.arrayContaining(a.routers.map((r) => r.id)));
    expect(lastMail(g, `Migrating ${n.name}`)?.hint?.id).toBe("ch7-interconnect");
    const [e1, e2] = a.routers.map((r) => r.id) as [string, string];
    const P = s.registry.asn;
    const T = n.asn;

    // 1. Interconnect: optics to both sites, the quickest carrier's circuit, both ends patched; addresses and eBGP.
    const lr = { kind: "optic" as const, optic: "SFP+-10G-LR" as const };
    const smf = { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 };
    g.order(n.site, [{ item: lr, qty: 2 }, { item: smf, qty: 2 }]);
    g.order(s.names.site, [{ item: lr, qty: 2 }, { item: smf, qty: 2 }]);
    const city = s.city2!;
    const carrier = [...city.carriers].sort((x, y) => x.leadDays - y.leadDays)[0]!;
    expect(snippet(g, "ch7-interconnect")).toContain(`portal.${carrier.domain}`);
    const routes = g.carrierView()[0]!.routes.map((r) => r.route);
    expect(routes).toEqual(["city", "home-acq", "city-acq"]);
    g.carrierOrder(carrier.short, "10G", "home-acq");
    days(g, 8, () => state(g).orders.every((o) => o.delivered));
    const ref = snippet(g, "ch7-interconnect");
    const [home, homePort] = /optic SFP\+-10G-LR in (\S+) (\S+), cable/.exec(ref)!.slice(1) as [string, string];
    s = state(g);
    const circuit = s.city2!.circuits.find((c) => c.route === "home-acq")!;
    const pa = s.dc.crossConnects.find((x) => x.id === circuit.xcA)!.panelPort!;
    const pb = s.dc.crossConnects.find((x) => x.id === circuit.xcB)!.panelPort!;
    expect(pb.panel).toBe(n.panel);
    g.dcAct({ kind: "insertOptic", dev: home, port: homePort, optic: "SFP+-10G-LR" });
    g.dcAct(cable("acq1a", port(home, homePort), panel(pa.panel, pa.port)));
    remoteHands(g, e1, [{ kind: "insertOptic", dev: e1, port: "xe-0/0/45", optic: "SFP+-10G-LR" }, cable("acq1b", port(e1, "xe-0/0/45"), panel(pb.panel, pb.port))]);
    for (const [dev, f] of Object.entries(snippetFiles(g, snippet(g, "ch7-interconnect")))) apply(g, dev, f);
    expect(typeVx(g, snippet(g, "ch7-interconnect"))).toEqual([e1]);
    expect(step(g)).toBe(3);
    // Dark until the carrier hands the circuit over; then the two ASNs talk across it.
    days(g, 30, () => step(g) === 4);
    expect(g.shell(home, "t", "birdc show protocols").output).toMatch(new RegExp(`acq_${n.site}\\s+BGP\\s+---\\s+up\\s+\\S+\\s+Established`));
    expect(g.shell(e1, "t", "show bgp summary").output).toContain(String(P));
    expect(lastMail(g, `Re: Migrating ${n.name} — local-as`)?.hint?.id).toBe("ch7-local-as");
    const atLocalAs = g.save();

    // 2. Our AS on their routers, local-as towards the customers; the link sessions become iBGP.
    const localAs = snippet(g, "ch7-local-as");
    expect(typeVx(g, localAs)).toEqual([e1, e2]);
    const homeBgp = /replace protocol bgp \S+ and \S+\n([\s\S]*)$/.exec(localAs)![1]!;
    const [v4, v6] = homeBgp.split("\n\n") as [string, string];
    let conf = replaceBlock(bird(g, home), `protocol bgp acq_${n.site} {`, v4);
    conf = replaceBlock(conf, `protocol bgp acq_${n.site}_6 {`, v6);
    apply(g, home, { "/etc/bird/bird.conf": conf });
    expect(customersMoved(state(g), state(g).acq!, netOf(g))).toBe(true);
    expect(step(g)).toBe(5);
    const nb = a.customers.find((c) => c.router === e2)!;
    expect(g.shell(e2, "t", `show bgp neighbor ${nb.link4.replace(/\d+\/31$/, (x) => String(Number(x.split("/")[0]) + 1))}`).output).toMatch(new RegExp(`Local AS: ${T} Local System AS: ${P}`));
    expect(lastMail(g, `Re: Migrating ${n.name} — the backbone`)?.hint?.id).toBe("ch7-backbone");

    // 3. The backbone: OSPF on the interconnect, iBGP between the loopbacks.
    const backbone = snippet(g, "ch7-backbone");
    const ospfLine = /inside area 0 of protocol ospf\n(.*)\n/.exec(backbone)![1]!;
    const files = snippetFiles(g, backbone);
    files[home]!["/etc/bird/bird.conf"] = files[home]!["/etc/bird/bird.conf"]!.replace("area 0 {", `area 0 { ${ospfLine}`);
    for (const [dev, f] of Object.entries(files)) apply(g, dev, f);
    typeVx(g, backbone);
    expect(step(g)).toBe(6);
    expect(g.shell(e1, "t", "show ospf neighbor").output).toContain("Full");
    expect(lastMail(g, `Re: Migrating ${n.name} — prefixes and the old AS`)?.hint?.id).toBe("ch7-prefixes");

    // 4. Prefixes from our AS: ROAs, route objects and the as-set, the announce filter; the next morning, the old ones go.
    const prefixes = snippet(g, "ch7-prefixes");
    g.roaAdd(n.prefix4, 22, P);
    g.roaAdd(n.prefix6, 32, P);
    g.routeAdd(n.prefix4, P);
    g.routeAdd(n.prefix6, P);
    g.asSetSet([...state(g).registry.asSet.members, ...a.customers.map((c) => c.asn)]);
    const announce = /replace filter announce\n(filter announce \{[\s\S]*?\n\})/.exec(prefixes)![1]!;
    apply(g, home, { "/etc/bird/bird.conf": replaceBlock(bird(g, home), "filter announce {", announce) });
    expect(prefixGaps(state(g), state(g).acq!, netOf(g))).toContain("oldAs");
    endDay(g);
    s = state(g);
    for (const r of s.registry.roas.filter((x) => x.asn === T)) g.roaRemove(r.prefix, r.maxLen, r.asn);
    for (const r of s.registry.routes.filter((x) => x.origin === T)) g.routeRemove(r.prefix, r.origin);
    typeVx(g, /The next morning:\n([\s\S]*)$/.exec(prefixes)![1]!);
    expect(prefixGaps(state(g), state(g).acq!, netOf(g))).toEqual([]);
    expect(step(g)).toBe(7);
    expect(lastMail(g, `Re: Migrating ${n.name} — retire AS${T}`)?.hint?.id).toBe("ch7-retire");

    // 5. The old AS back to the registry, notice on their upstream contract.
    g.asnReturn(T);
    const transit = g.financeView().noticeable;
    expect(transit).toHaveLength(1);
    g.giveNotice(transit[0]!);
    expect(step(g)).toBe(8);
    s = state(g);
    expect(s.ch7.outages).toEqual([]);
    expect(s.ch7.grade).toBe("A");
    expect(s.board.finalDay).not.toBeNull();
    expect(english(lastMail(g, `Re: Migrating ${n.name} — done`)!.body)).toContain("grade A");
    expect(english(lastMail(g, `${n.name} is ours`)!.from)).toContain("Eleanor Whitfield");
    expect(customersDown(s, s.acq!, netOf(g))).toEqual([]);

    // The board's final review picks the ending; the game goes on in free play.
    const finalDay = s.board.finalDay!;
    days(g, finalDay - s.day + 1, () => g.view().ending !== null);
    expect(g.view().day).toBe(finalDay);
    g.continueFreePlay();

    // The notice: no renewal, and the day after the term their cross-connect is ceased.
    const k = s.finance.contracts.find((x) => x.id === transit[0])!;
    days(g, Math.max(1, k.end - g.view().day + 2), () => !state(g).dc.crossConnects.some((x) => x.id === a.upstream.spec.xc));
    expect(subjects(g)).toContain(`Contract ${k.id}: service ceased`);
    expect(customersDown(state(g), state(g).acq!, netOf(g))).toEqual([]);

    // Branch: the AS changed on the first router alone, without local-as: its customer sessions drop, and its iBGP
    // with the second router too, which loses the transit. The morning counts every customer.
    g.load(atLocalAs);
    cli(g, e1, ["configure", `set routing-options autonomous-system ${P}`, "commit", "exit"]);
    endDay(g);
    s = state(g);
    const down = a.customers.length;
    expect(s.ch7.outages.length).toBe(down);
    expect(subjects(g)).toContain(`${n.name}: ${down} customers are down`);
    expect(gradeOf(s.ch7.outages.length)).not.toBe("A");
  }, 240_000);
});

/**
 * Chapter 7 at its last step by state edit: the target bought at its asking price, its routers on our AS and the
 * old AS's registry objects gone, so the old AS can be returned. Returns the game and the old AS.
 */
function atRetire(): { g: GameEngine; old: number } {
  const g = createGame();
  g.newGame(8);
  const old = edit(g, (s) => {
    s.cash = 5_000_000;
    s.faults.nextDay = 1_000_000;
    const a = unlockAcquisition(s);
    startDeal(s, acqTarget(s)!);
    submitReport(s, { findings: [], notes: {} });
    s.ch7.step = 2;
    s.ch7.start = s.day;
    makeOffer(s, s.deal!.ask, { cash: s.deal!.ask, loan: 0 });
    expect(s.ch7.step as number).toBe(3);
    s.ch7.step = 7;
    s.registry.routes = s.registry.routes.filter((r) => r.origin !== a.names.asn);
    s.registry.roas = s.registry.roas.filter((r) => r.asn !== a.names.asn);
    return a.names.asn;
  });
  const s = state(g);
  for (const r of s.acq!.routers) cli(g, r.id, ["configure", `set routing-options autonomous-system ${s.registry.asn}`, "commit", "exit"]);
  return { g, old };
}
const transitOf = (s: GameState) => s.finance.contracts.find((k) => s.deal!.contracts.includes(k.id) && k.device === s.acq!.upstream.spec.id)!;

describe("chapter 7: retiring the old AS", () => {
  test("returning the old AS after the notice finishes the chapter at once", () => {
    const { g, old } = atRetire();
    g.giveNotice(g.financeView().noticeable[0]!);
    expect(step(g)).toBe(7);
    g.asnReturn(old);
    expect(step(g)).toBe(8);
    expect(state(g).ch7.done.retired).toBe(g.view().day);
    expect(state(g).board.finalDay).not.toBeNull();
  });

  test("a bought upstream contract that ended counts as retired; its cross-connect is ceased the next morning", () => {
    const { g, old } = atRetire();
    edit(g, (s) => {
      transitOf(s).end = s.day - 1;
    });
    expect(g.financeView().noticeable).toEqual([]);
    g.asnReturn(old);
    expect(step(g)).toBe(8);
    const s = state(g);
    expect(s.dc.crossConnects.some((x) => x.id === s.acq!.upstream.spec.xc)).toBe(true);
    endDay(g);
    expect(state(g).dc.crossConnects.some((x) => x.id === s.acq!.upstream.spec.xc)).toBe(false);
    expect(subjects(g)).toContain(`Contract ${transitOf(s).id}: service ceased`);
  });

  test("after an earlier ending the CEO announces no final review", () => {
    const { g, old } = atRetire();
    const ending = edit(g, (s) => (s.board.ending = { kind: "replaced", day: s.day - 1, buyer: null, stats: boardStats(s) }));
    g.giveNotice(g.financeView().noticeable[0]!);
    g.asnReturn(old);
    expect(step(g)).toBe(8);
    const s = state(g);
    expect(s.board.finalDay).toBeNull();
    expect(s.board.ending).toEqual(ending);
    expect(s.mail.map((m) => m.subject.key)).toContain("mail.ch7.done.subject");
    expect(s.mail.map((m) => m.subject.key)).not.toContain("mail.ch7.ceoDone.subject");
  });
});
