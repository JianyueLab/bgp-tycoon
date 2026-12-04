import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { ARCHETYPES, Player } from "../balance/player.ts";
import { firstHost } from "../business/customers.ts";
import { customerFlows } from "../business/flows.ts";
import { CANCEL_LATE_DAYS } from "../business/provisioning.ts";
import { marketRate } from "../business/sales.ts";
import { edit, netOf } from "../business/testkit.ts";
import { CAST } from "../cast.ts";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState, type GameEngine } from "../engine.ts";
import { addFault } from "../faults/index.ts";
import { storyHint } from "../hints.ts";
import { freePanelPort } from "../ix/story.ts";
import { fromCto, send } from "../mail.ts";
import { apply, cable, m2Done, panel, port, remoteHands, snippetFiles, subjects, waitTickets } from "../playkit.ts";
import { settlePhysical } from "../physical.ts";
import type { GameState } from "../state.ts";
import { dualReachable, potatoOf, previousChapterEnd, setCircuitCut, upCircuits } from "./index.ts";
import { START_DELAY } from "./story.ts";

const SEED = 11;
const state = (g: GameEngine): GameState => decodeState(g.save());
const step = (g: GameEngine) => state(g).ch6.step;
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

/**
 * M2 by script and the M3 story by a competent player; chapters 4 and 5 are played in their own tests, so here
 * chapter 4's last mail is sent and chapter 5's review is marked graded today. Random faults are switched off: the
 * chapter brings its own fault.
 */
function chapter5Done(): GameEngine {
  const g = m2Done(SEED);
  const player = new Player(g, { ...ARCHETYPES.cautious, sells: false });
  for (let i = 0; i < 80 && g.businessView().story < 5; i++) player.day();
  expect(g.businessView().story).toBe(5);
  edit(g, (s) => {
    s.ix.story = 7;
    send(s, { thread: "ix-join", subject: tx("mail.ch4.done.subject", { short: s.names.ix.short }), ...fromCto(s, tx("mail.ch4.done.body", { pct: 40, short: s.names.ix.short, finance: CAST.finance.name })) });
    s.ch5.step = 8;
    s.ch5.upstream = s.names.upstreams[0]!.id;
    s.ch5.other = s.names.upstreams[1]!.id;
    s.ch5.victim = s.business.customers[0]!.id;
    s.ch5.times = { hijackStart: { day: s.day - 2, minute: 600 }, leakStart: { day: s.day - 2, minute: 640 }, hijackEnd: { day: s.day - 1, minute: 600 }, leakEnd: { day: s.day - 1, minute: 640 } };
    s.ch5.rfo = true;
    s.ch5.review = {
      day: s.day,
      input: { causes: [], timeline: {}, actions: [], improvements: [], summary: "" },
      points: { cause: 0, timeline: 0, actions: 0, improvements: 0 },
      score: 0,
      grade: "D",
      wrong: { causes: [], timeline: [], actions: [], improvements: [] },
    };
    s.faults.nextDay = 1_000_000;
  });
  return g;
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

/** `conf` with the block that starts at `head` replaced by `text`. */
function replaceBlock(conf: string, head: string, text: string): string {
  const [i, j] = blockAt(conf, head);
  return conf.slice(0, i) + text + conf.slice(j);
}

const blockOf = (conf: string, head: string): string => conf.slice(...blockAt(conf, head));

const bird = (g: GameEngine, dev: string) => g.readFile(dev, "/etc/bird/bird.conf")!;

/** Upstream `id`'s maintenance day is today: its port is shut, as on the morning of a planned window. */
function shutForMaintenance(s: GameState, id: string): void {
  s.business.supplierMaintenance.push({ upstream: id, day: s.day });
  s.world.ai.find((d) => d.id === id)!.config.interfaces.find((i) => i.name === "eth1")!.up = false;
}

/** Cold potato by MED towards the dual-homed customer: lower on the home leg, higher on the second city's. */
function coldPotato(g: GameEngine, home: string, router: string): void {
  const text = snippet(g, "city-potato");
  const near = /filter med_near \{[^\n]*\}/.exec(text)![0];
  const far = /filter med_far \{[^\n]*\}/.exec(text)![0];
  const [homeSession, citySession] = [/above protocol bgp (cust_c\d+)$/m.exec(text)![1]!, /above protocol bgp (cust_c\d+_b)$/m.exec(text)![1]!];
  for (const [dev, session, filter, name] of [[home, homeSession, near, "med_near"], [router, citySession, far, "med_far"]] as const) {
    const conf = bird(g, dev);
    const head = `protocol bgp ${session} {`;
    const block = blockOf(conf, head);
    apply(g, dev, { "/etc/bird/bird.conf": replaceBlock(conf, head, `${filter}\n${block.replace(/ipv4 \{(.*?)export all;/, `ipv4 {$1export filter ${name};`)}`) });
  }
}

describe("chapter 6: second city", () => {
  test("played end to end with the guided-mode references: router, circuit, backbone, upstream, dual-homed customer, cold potato, a cut", () => {
    const g = chapter5Done();
    const n = state(g).names;
    const end = previousChapterEnd(state(g))!;
    expect(end).toBe(g.view().day);

    // Four months of open play later: the city opens, the finance lead sets a budget, sales brings a customer for both cities.
    days(g, START_DELAY + 1, () => step(g) === 1);
    expect(g.view().day).toBe(end + START_DELAY);
    let s = state(g);
    const city = s.city2!;
    const cn = city.names;
    const budget = lastMail(g, `Budget for ${cn.city}`)!;
    expect(english(budget.from)).toContain(CAST.finance.name);
    const dual = s.business.customers.find((c) => c.id === s.ch6.customer)!;
    expect(dual.dual).toBe(cn.site);
    expect(dual.site).toBeUndefined();
    expect(english(lastMail(g, `A deal in two cities: ${dual.name}`)!.from)).toContain(CAST.sales.name);
    const start = lastMail(g, `Our second city: ${cn.city}`)!;
    expect(start.hint?.id).toBe("city-gear");
    const enquiry = s.business.enquiries.find((e) => e.customer === dual.id)!;
    expect(english(g.view().mail.find((m) => m.action?.kind === "quote" && m.action.enquiry === enquiry.id)!.body)).toContain(`${n.dc.name} and ${cn.dc.name}, one circuit in each`);
    // A fair quote: the customer signs the next working day.
    const rate = Math.round(marketRate(enquiry.demandMbps) * 85) / 100;
    g.quote(enquiry.id, { portMbps: 1000, commitMbps: enquiry.demandMbps, commitRate: rate, burstRate: Math.round(rate * 130) / 100, termMonths: enquiry.requestedTermMonths, deliveryDays: enquiry.requestedDays });

    // 1. A router in the second city: shipped there, racked and powered by remote hands.
    const gear = snippet(g, "city-gear");
    const router = /install (\S+) in (\S+), U20/.exec(gear)!;
    expect(router[1]).toBe(`br1.${cn.site}`);
    const r2 = router[1]!;
    const lr = { kind: "optic" as const, optic: "SFP+-10G-LR" as const };
    const smf = { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 };
    g.order(cn.site, [{ item: { kind: "device", model: "r-small" }, qty: 1 }, { item: lr, qty: 4 }, { item: smf, qty: 4 }]);
    g.order(n.site, [{ item: lr, qty: 4 }, { item: smf, qty: 4 }]);
    days(g, 8, () => state(g).orders.every((o) => o.delivered));
    expect(g.dcAct({ kind: "install", dev: r2, model: "r-small", rack: router[2]!, u: 20 }).kind).toBe("ticket");
    days(g, 6, () => state(g).dc.devices.some((d) => d.id === r2 && d.rack !== null));
    expect(step(g)).toBe(1);
    remoteHands(g, r2, [
      { kind: "power", dev: r2, psu: 0, feed: "A" },
      { kind: "power", dev: r2, psu: 1, feed: "B" },
    ]);
    endDay(g);
    expect(step(g)).toBe(2);
    expect(lastMail(g, `Re: Our second city: ${cn.city} — a long-haul circuit`)?.hint?.id).toBe("city-circuit");
    // The customer signed meanwhile; both LOAs go out, one to each datacenter.
    const signed = state(g).business.customers.find((c) => c.id === dual.id)!;
    expect(signed.contract).not.toBeNull();
    g.sendLoa(signed.contract!);
    const xcs = state(g).dc.crossConnects.filter((x) => x.to === `customer:${dual.id}` || x.to === `customer:${dual.id}:b`);
    expect(xcs.map((x) => x.dc)).toEqual([n.site, cn.site]);

    // 2. The quickest carrier's circuit.
    const carrier = [...city.carriers].sort((a, b) => a.leadDays - b.leadDays)[0]!;
    expect(snippet(g, "city-circuit")).toContain(`portal.${carrier.domain}`);
    g.carrierOrder(carrier.short, "10G");
    // The order itself moves the chapter on, without waiting for the morning.
    expect(step(g)).toBe(3);
    endDay(g);
    const circuit = state(g).city2!.circuits[0]!;

    // 3. Patch both ends and configure the backbone with the reference: OSPF and iBGP across the cities.
    const core = snippet(g, "city-core");
    const [home, homePort] = /optic SFP\+-10G-LR in (\S+) (\S+), cable/.exec(core)!.slice(1) as [string, string];
    const cityPort = new RegExp(`optic SFP\\+-10G-LR in ${r2.replaceAll(".", "\\.")} (\\S+), cable`).exec(core)![1]!;
    s = state(g);
    const pa = s.dc.crossConnects.find((x) => x.id === circuit.xcA)!.panelPort!;
    const pb = s.dc.crossConnects.find((x) => x.id === circuit.xcB)!.panelPort!;
    const u = city.upstream;
    g.dcAct({ kind: "insertOptic", dev: home, port: homePort, optic: "SFP+-10G-LR" });
    g.dcAct(cable("lh1a", port(home, homePort), panel(pa.panel, pa.port)));
    remoteHands(g, r2, [
      { kind: "insertOptic", dev: r2, port: cityPort, optic: "SFP+-10G-LR" },
      cable("lh1b", port(r2, cityPort), panel(pb.panel, pb.port)),
      { kind: "insertOptic", dev: r2, port: u.playerIface, optic: "SFP+-10G-LR" },
      cable("upC", port(r2, u.playerIface), panel(cn.panels[0]!, 1)),
    ]);
    const files = snippetFiles(g, snippet(g, "city-core"));
    const ospfLine = /inside area 0 of protocol ospf\n(.*)\n/.exec(core)![1]!;
    files[home]!["/etc/bird/bird.conf"] = files[home]!["/etc/bird/bird.conf"]!.replace("area 0 {", `area 0 { ${ospfLine}`);
    expect(Object.keys(files)).toContain(r2);
    for (const [dev, f] of Object.entries(files)) apply(g, dev, f);
    expect(step(g)).toBe(3);
    // Dark until the carrier hands the circuit over; then OSPF and iBGP come up across it.
    days(g, 40, () => step(g) === 4);
    expect(state(g).city2!.circuits[0]!.delivered).not.toBeNull();
    expect(g.shell(r2, "t", "birdc show ospf neighbors").output).toContain("Full");
    expect(g.shell(r2, "t", "birdc show protocols").output).toMatch(/ibgp_\S+\s+BGP\s+---\s+up\s+\S+\s+Established/);
    expect(lastMail(g, `Re: Our second city — ${u.short}`)?.hint?.id).toBe("city-upstream");

    // 4. The second city's upstream on the router there.
    for (const [dev, f] of Object.entries(snippetFiles(g, snippet(g, "city-upstream")))) apply(g, dev, f);
    expect(step(g)).toBe(5);
    expect(g.shell(r2, "t", "birdc show protocols").output).toMatch(new RegExp(`${u.id}\\s+BGP\\s+---\\s+up\\s+\\S+\\s+Established`));
    expect(lastMail(g, `Re: Our second city — ${dual.name} on both legs`)?.hint?.id).toBe("city-dual");

    // 5. The customer's two circuits: cross-connects onto free panel ports, patches, sessions on both legs.
    const dualRef = snippet(g, "city-dual");
    const [legHome, legPort] = /optic SFP\+-10G-LR in (\S+) (\S+) and in/.exec(dualRef)!.slice(1) as [string, string];
    const [xcA, xcB] = [xcs.find((x) => x.dc === n.site)!.id, xcs.find((x) => x.dc === cn.site)!.id];
    expect(dualRef).toContain(`deliver ${xcA} at home and ${xcB} in the second city`);
    g.dcAct({ kind: "crossConnect", xc: xcA, panelPort: freePanelPort(state(g), legHome) });
    g.dcAct({ kind: "crossConnect", xc: xcB, panelPort: { panel: cn.panels[1]!, port: 12 } });
    waitTickets(g);
    for (let i = 0; i < 4; i++) {
      // A cross-connect that landed next to its port stays where it is; one that never landed is ordered again.
      const x = state(g).dc.crossConnects;
      if (x.find((c) => c.id === xcA)!.panelPort && x.find((c) => c.id === xcB)!.panelPort) break;
      for (const [id, pp] of [[xcA, freePanelPort(state(g), legHome)], [xcB, { panel: cn.panels[1]!, port: 12 }]] as const) if (!x.find((c) => c.id === id)!.panelPort) g.dcAct({ kind: "crossConnect", xc: id, panelPort: pp });
      waitTickets(g);
    }
    s = state(g);
    const landedA = s.dc.crossConnects.find((x) => x.id === xcA)!.panelPort!;
    const landedB = s.dc.crossConnects.find((x) => x.id === xcB)!.panelPort!;
    g.dcAct({ kind: "insertOptic", dev: legHome, port: legPort, optic: "SFP+-10G-LR" });
    g.dcAct(cable("dualA", port(legHome, legPort), panel(landedA.panel, landedA.port)));
    remoteHands(g, r2, [{ kind: "insertOptic", dev: r2, port: "eth2", optic: "SFP+-10G-LR" }, cable("dualB", port(r2, "eth2"), panel(landedB.panel, landedB.port))]);
    g.asSetSet([...state(g).registry.asSet.members, dual.asn]);
    const announce = /filter announce \{[\s\S]*?\n\}/.exec(dualRef)![0];
    const dualFiles = snippetFiles(g, dualRef);
    for (const dev of [...new Set([...n.routers.filter((r) => state(g).world.devices.some((d) => d.id === r)), r2])]) {
      const f = dualFiles[dev] ?? {};
      const conf = f["/etc/bird/bird.conf"] ?? bird(g, dev);
      apply(g, dev, { ...f, "/etc/bird/bird.conf": replaceBlock(conf, "filter announce {", announce) });
    }
    days(g, 4, () => step(g) === 6);
    expect(state(g).business.customers.find((c) => c.id === dual.id)!.state).toBe("live");
    expect(lastMail(g, "Re: Our second city — hot or cold potato")?.hint?.id).toBe("city-potato");

    // 6. As configured, the second city leaves through home by local-pref, but nothing steers the customer: no choice yet.
    expect(potatoOf(state(g), netOf(g))).toBeNull();
    const atPotato = g.save();
    coldPotato(g, legHome, r2);
    expect(step(g)).toBe(7);
    expect(state(g).ch6.potato).toBe("cold");
    expect(english(lastMail(g, "Re: Our second city — ready for a cut?")!.body)).toContain("cold potato");

    // 7. The cut: one circuit, so the backbone goes; the customer stays reachable through each city's upstreams.
    days(g, 5, () => subjects(g).includes(`Circuit ${circuit.id} is down`));
    expect(lastMail(g, `Circuit ${circuit.id} is down`)?.hint?.id).toBe("city-drill");
    expect(upCircuits(state(g))).toEqual([]);
    expect(g.mapView().links.find((l) => l.longHaul)?.up).toBe(false);
    expect(dualReachable(state(g), netOf(g))).toBe(true);
    // An unrelated upstream problem during the cut (an upstream filters the customer by mistake) is not the drill's.
    const beforeFilter = g.save();
    edit(g, (x) => void addFault(x, "upstream-filter", { upstream: n.upstreams[0]!.id, victim: dual.id }));
    expect(dualReachable(state(g), netOf(g))).toBe(true);
    g.load(beforeFilter);
    // Nor is a home upstream's maintenance day: its port is shut, so nobody reaches the customer through it.
    for (const up of n.upstreams) {
      edit(g, (x) => shutForMaintenance(x, up.id));
      expect(dualReachable(state(g), netOf(g))).toBe(true);
      g.load(beforeFilter);
    }
    expect(g.supplierParties().map((p) => p.id)).toEqual(expect.arrayContaining([u.id, carrier.short]));
    const st = g.raiseSupplierTicket(carrier.short, null, `Circuit ${circuit.id} down, loss of light at both ends`);
    expect(st.id).toMatch(new RegExp(`^${carrier.short}-\\d{4}$`));
    days(g, 4, () => step(g) === 8);
    expect(state(g).faults.faults.find((f) => f.kind === "longhaul-cut")?.state).toBe("fixed");
    expect(subjects(g)).toContain(english(tx("mail.supplierTicket.fixedSubject", { id: st.id })));
    const done = english(lastMail(g, `Re: Our second city: ${cn.city} — done`)!.body);
    expect(done).toContain("each city's upstreams carried its own leg");
    expect(done).toContain("running cold potato");
    expect(english(lastMail(g, `${cn.city}: the first numbers`)!.from)).toContain(CAST.finance.name);
    expect(upCircuits(state(g))).toHaveLength(1);
    expect(decodeState(encodeState(state(g))).ch6.step).toBe(8);

    // Branch: the customer's prefix missing from the second city's announcements fails the cut; fixed, the next one passes.
    g.load(atPotato);
    const announced = bird(g, r2);
    apply(g, r2, { "/etc/bird/bird.conf": replaceBlock(announced, "filter announce {", "filter announce { if source = RTS_STATIC then accept; reject; }") });
    coldPotato(g, legHome, r2);
    expect(step(g)).toBe(7);
    days(g, 5, () => state(g).ch6.drill !== null);
    expect(dualReachable(state(g), netOf(g))).toBe(false);
    days(g, 10, () => subjects(g).includes(`Re: Our second city — ${dual.name} went dark`));
    expect(state(g).ch6.step).toBe(7);
    apply(g, r2, { "/etc/bird/bird.conf": replaceBlock(bird(g, r2), "filter announce {", announce) });
    days(g, 6, () => state(g).ch6.drill !== null);
    expect(dualReachable(state(g), netOf(g))).toBe(true);
    // Nobody tells the carrier this time: the splice takes longer, and the customer still never notices.
    days(g, 10, () => step(g) === 8);

    // Branch: hot potato by local-pref, from the reference: the second city leaves through its own upstream.
    g.load(atPotato);
    const hot = /replace the \S+ sessions\n([\s\S]*?)\n\nCold potato/.exec(snippet(g, "city-potato"))![1]!;
    const withoutV6 = replaceBlock(bird(g, r2), `protocol bgp ${u.id}6 {`, "");
    apply(g, r2, { "/etc/bird/bird.conf": replaceBlock(withoutV6, `protocol bgp ${u.id} {`, hot) });
    expect(step(g)).toBe(7);
    expect(state(g).ch6.potato).toBe("hot");
    expect(g.shell(r2, "t", `birdc show route for ${n.probe4} all`).output.split("\n").slice(0, 8).join("\n")).toContain(`BGP.as_path: ${u.asn}`);

    // Branch: cold potato configured on a home upstream's maintenance day. Routes go around the shut upstream whatever
    // the policy, so nothing is judged until the next morning, when the port is back.
    for (const up of n.upstreams) {
      g.load(atPotato);
      edit(g, (x) => shutForMaintenance(x, up.id));
      coldPotato(g, legHome, r2);
      expect(step(g)).toBe(6);
      endDay(g);
      expect(step(g)).toBe(7);
      expect(state(g).ch6.potato).toBe("cold");
    }

    // Branch: two diverse circuits keep the backbone up through the cut.
    g.load(atPotato);
    const second = city.carriers.find((k) => k.short !== carrier.short)!;
    g.carrierOrder(second.short, "10G");
    const c2 = state(g).city2!.circuits[1]!;
    s = state(g);
    const p2a = s.dc.crossConnects.find((x) => x.id === c2.xcA)!.panelPort!;
    const p2b = s.dc.crossConnects.find((x) => x.id === c2.xcB)!.panelPort!;
    const homePort2 = s.dc.devices.find((d) => d.id === home)!.ports.findLast((p) => p.optic === null && !s.dc.cables.some((c) => [c.a, c.b].some((e) => e.kind === "port" && e.dev === home && e.port === p.name)))!.name;
    g.dcAct({ kind: "insertOptic", dev: home, port: homePort2, optic: "SFP+-10G-LR" });
    g.dcAct(cable("lh2a", port(home, homePort2), panel(p2a.panel, p2a.port)));
    remoteHands(g, r2, [{ kind: "insertOptic", dev: r2, port: "eth4", optic: "SFP+-10G-LR" }, cable("lh2b", port(r2, "eth4"), panel(p2b.panel, p2b.port))]);
    const net2 = (iface: string, v4: string, v6: string) => `[Match]\nName=${iface}\n\n[Network]\nAddress=${v4}\nAddress=${v6}\n`;
    apply(g, home, { [`/etc/systemd/network/60-${homePort2}.network`]: net2(homePort2, "10.0.14.0/31", "fd00:14::/127"), "/etc/bird/bird.conf": bird(g, home).replace("area 0 {", `area 0 { interface "${homePort2}" { cost 100; };`) });
    apply(g, r2, { "/etc/systemd/network/30-eth4.network": net2("eth4", "10.0.14.1/31", "fd00:14::1/127"), "/etc/bird/bird.conf": bird(g, r2).replace("area 0 {", 'area 0 { interface "eth4" { cost 100; };') });
    days(g, 40, () => upCircuits(state(g)).length === 2);
    coldPotato(g, legHome, r2);
    expect(step(g)).toBe(7);
    days(g, 5, () => state(g).ch6.drill !== null);
    expect(upCircuits(state(g)).map((c) => c.id)).toEqual([c2.id]);
    expect(g.shell(r2, "t", "birdc show protocols").output).toMatch(/ibgp_\S+\s+BGP\s+---\s+up\s+\S+\s+Established/);
    g.raiseSupplierTicket(carrier.short, null, "Circuit down");
    days(g, 4, () => step(g) === 8);
    expect(english(lastMail(g, `Re: Our second city: ${cn.city} — done`)!.body)).toContain("The second circuit carried the backbone the whole time");

    // Traffic: the dual-homed customer hears from every upstream. A customer in the second city exchanges its traffic
    // with the city's upstream while the backbone is up, and is hauled from home without it.
    s = state(g);
    const [a, b] = n.upstreams;
    const to = (id: string) => customerFlows(s).filter((f) => f.dst === firstHost(s.business.customers.find((c) => c.id === id)!.prefix4)).map((f) => f.src);
    expect(to(dual.id)).toEqual([a!.remote, b!.remote, u.remote]);
    const moved = s.business.customers.find((c) => c.id === dual.id)!;
    moved.site = cn.site;
    delete moved.dual;
    expect(to(dual.id)).toEqual([u.remote]);
    for (const c of s.city2!.circuits) setCircuitCut(s, c.id, true);
    settlePhysical(s);
    expect(to(dual.id)).toEqual([a!.remote, b!.remote]);
  }, 240_000);

  test("the dual-homed customer waits through a late delivery instead of cancelling, so the chapter can still finish", () => {
    const g = chapter5Done();
    days(g, START_DELAY + 1, () => step(g) === 1);
    const s = state(g);
    const dual = s.business.customers.find((c) => c.id === s.ch6.customer)!;
    const enquiry = s.business.enquiries.find((e) => e.customer === dual.id)!;
    const rate = Math.round(marketRate(enquiry.demandMbps) * 85) / 100;
    g.quote(enquiry.id, { portMbps: 1000, commitMbps: enquiry.demandMbps, commitRate: rate, burstRate: Math.round(rate * 130) / 100, termMonths: enquiry.requestedTermMonths, deliveryDays: enquiry.requestedDays });
    const customer = () => state(g).business.customers.find((c) => c.id === dual.id)!;
    days(g, 3, () => customer().contract !== null);
    const contract = () => state(g).finance.contracts.find((k) => k.id === customer().contract)!;
    const rep = g.businessView().reputation;
    // Nothing delivered, well past the late days after which any other customer cancels.
    days(g, 150, () => contract().lateDays >= CANCEL_LATE_DAYS + 5);
    expect(customer().state).not.toBe("churned");
    expect(contract().end).toBeGreaterThan(g.view().day);
    expect(g.businessView().reputation).toBeLessThan(rep);
  }, 240_000);

  test("a new game has no chapter 6; it waits for the previous chapter; a save with a bad chapter 6 state is refused", () => {
    const s = newState(SEED);
    expect(s.ch6).toEqual({ step: 0, customer: null, potato: null, drill: null, drillDay: null });
    expect(previousChapterEnd(s)).toBeNull();
    const g = createGame();
    g.newGame(SEED);
    for (let i = 0; i < 5; i++) endDay(g);
    expect(step(g)).toBe(0);
    s.ch6.step = 9 as 8;
    expect(() => decodeState(encodeState(s))).toThrow("the chapter 6 step is malformed");
    const t = newState(SEED);
    t.ch6.step = 3;
    expect(() => decodeState(encodeState(t))).toThrow("the chapter 6 state is malformed");
    const old = newState(SEED) as unknown as Record<string, unknown>;
    delete old.ch6;
    expect(decodeState(encodeState(old as never)).ch6.step).toBe(0);
  });
});
