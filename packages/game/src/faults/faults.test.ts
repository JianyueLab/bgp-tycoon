/**
 * The fault engine (M5 Task 2): every fault kind changes the simulated network in a way the player can see in the
 * Terminal, Monitor or DCIM; customers report symptoms only; tickets close only once the simulation shows the problem
 * gone, whether the player repaired it, routed around it, or the responsible party fixed it after a supplier ticket.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";

// These tests simulate weeks of play; CI runners are slower than dev machines.
setDefaultTimeout(30_000);
import { english } from "@bgp-tycoon/i18n";
import { ARCHETYPES, Player } from "../balance/player.ts";
import type { ServiceTicket } from "../business/types.ts";
import { edit } from "../business/testkit.ts";
import { streamRand } from "../calendar.ts";
import { decodeState, encodeState } from "../codec.ts";
import { LOS_DBM } from "../dc/catalogue.ts";
import { createGame, newState, type GameEngine } from "../engine.ts";
import { settlePhysical } from "../physical.ts";
import { cable, m2Done, port } from "../playkit.ts";
import type { GameState } from "../state.ts";
import { businessMorning } from "../business/index.ts";
import { faultsStrike, injectFault, KINDS, ramp, RAMP_DAYS, type Fault, type FaultKind } from "./index.ts";
import { symptomText, type Report } from "./kinds.ts";

const STOCK = [
  { dc: "", item: { kind: "optic" as const, optic: "SFP+-10G-LR" as const }, qty: 4 },
  { dc: "", item: { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 }, qty: 4 },
];

/**
 * Open play with two live customers (a hosting company and the vendor-x enterprise) on both upstreams and spare optics
 * and patch cables in the datacenter, run by the balance tests' cautious player. With `schedule: false` the fault
 * schedule is held off, so only the faults a test injects happen.
 */
function live(schedule: boolean): { g: GameEngine; p: Player } {
  const g = m2Done(5);
  if (!schedule)
    edit(g, (s) => {
      s.faults.start = 1;
      s.faults.nextDay = Number.MAX_SAFE_INTEGER;
    });
  const p = new Player(g, ARCHETYPES.cautious);
  for (let i = 0; i < 200 && g.businessView().customers.filter((c) => c.state === "live").length < 2; i++) p.day();
  // A side story that started on the way would hold a customer (and its own fault): decline it.
  for (const st of g.sideStories()) if (st.state === "active") g.declineSideStory(st.id);
  edit(g, (s) => s.dc.inventory.push(...STOCK.map((l) => ({ ...l, dc: s.names.site }))));
  return { g, p };
}

const FIXTURE = live(false).g.save();

function game(): GameEngine {
  const g = createGame();
  g.load(FIXTURE);
  return g;
}

const state = (g: GameEngine): GameState => decodeState(g.save());

/** A fault of `kind` strikes now (the DC state settles, as when the schedule draws it). */
function strike(g: GameEngine, kind: FaultKind): Fault {
  const f = edit(g, (s) => {
    const x = injectFault(s, kind, streamRand({ state: 7 }));
    settlePhysical(s);
    return x;
  });
  if (!f) throw new Error(`${kind} cannot strike the fixture`);
  return f;
}

const faultNow = (g: GameEngine, f: Fault): Fault => state(g).faults.faults.find((x) => x.id === f.id)!;
const ticketOf = (g: GameEngine, f: Fault): ServiceTicket | undefined => g.ticketsView().find((t) => t.id === faultNow(g, f).ticket);
const sample = (g: GameEngine) => g.monitorView().samples.at(-1)!;
const sh = (g: GameEngine, dev: string, line: string): string => {
  g.shell(dev, "t", "");
  return g.shell(dev, "t", line).output;
};
const firstHost = (prefix: string) => prefix.replace(/\.0\/\d+$/, ".1");

/** The player's end of the link to a customer router or upstream: router and interface. */
function ourEnd(g: GameEngine, dev: string): { dev: string; iface: string; key: string } {
  const s = state(g);
  const l = s.world.topology.links.find((x) => x.b.dev === dev && s.world.devices.some((d) => d.id === x.a.dev))!;
  return { dev: l.a.dev, iface: l.a.iface, key: `${l.a.dev}:${l.a.iface}|${l.b.dev}:${l.b.iface}` };
}

/** Ends days until `done` holds (at most `max`). */
function until(g: GameEngine, done: () => boolean, max = 10): void {
  for (let i = 0; i < max && !done(); i++) g.endDay();
  expect(done()).toBe(true);
}

/** Raises a supplier ticket and ends days until the party answered; returns the answer's subject. */
function supplierTicket(g: GameEngine, party: string, ticket: string | null): string {
  const st = g.raiseSupplierTicket(party, ticket, "Customers report a problem, please check your side.");
  until(g, () => g.supplierTickets().find((x) => x.id === st.id)!.state !== "open");
  return english(g.view().mail.findLast((m) => m.thread === `supplier-${st.id}`)!.subject);
}

/** The ticket carries the customer's symptom and nothing about the cause. */
function symptomOnly(t: ServiceTicket, f: Fault): void {
  const text = `${english(t.subject)} ${english(t.body)}`;
  expect(text).not.toMatch(/unplug|optic|PDU|feed|filter|congest|hijack|leak|MTU|typo|attack(er)? from|degrad/i);
  if (f.actor) expect(text).not.toContain(f.actor.name);
  if (f.kind === "customer-wrong-as") expect(text).not.toContain(String(f.value));
}

/** Replaces `from` with `to` in a router's bird.conf and applies it. */
function editBird(g: GameEngine, dev: string, from: string | RegExp, to: string): void {
  const conf = g.readFile(dev, "/etc/bird/bird.conf")!;
  const next = conf.replace(from, to);
  expect(next).not.toBe(conf);
  g.writeFile(dev, "/etc/bird/bird.conf", next);
  expect(sh(g, dev, "birdc configure")).toContain("Reconfigured");
}

describe("physical faults: the player repairs them in DCIM", () => {
  test("unplugged patch: the port loses its cable and the session drops; plugging it back closes the ticket", () => {
    const g = game();
    const f = strike(g, "patch-unplugged");
    const [dev, p] = f.port!.split(":") as [string, string];
    expect(g.dcView().dc.cables.some((c) => c.id === f.patch!.id)).toBe(false);
    g.endDay();
    const sessions = Object.entries(sample(g).sessions).filter(([k]) => k.startsWith(`bgp:${dev}:cust_${f.customer}`));
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every(([, v]) => v !== "Established")).toBe(true);
    const t = ticketOf(g, f)!;
    expect(t).toMatchObject({ type: "fault", state: "open", customer: f.customer, priority: "high" });
    expect(english(t.body)).toContain("has had no link since this morning");
    symptomOnly(t, f);
    expect(g.view().mail.at(-1)!.action).toEqual({ kind: "ticket", ticket: t.id });
    g.endDay();
    expect(ticketOf(g, f)!.state).toBe("open");
    g.dcAct(cable(f.patch!.id, port(dev, p), f.patch!.far));
    expect(ticketOf(g, f)!.state).toBe("resolved");
    expect(faultNow(g, f).state).toBe("fixed");
    expect(english(g.view().mail.at(-1)!.subject)).toContain("— fixed");
  });

  test("failed optic: LOS on the port; a new patch does not help, a new optic does (the dead one is binned)", () => {
    const g = game();
    const f = strike(g, "optic-failed");
    const [dev, p] = f.port!.split(":") as [string, string];
    g.endDay();
    expect(sample(g).rx[f.port!]).toBe(LOS_DBM);
    expect(g.monitorView().alerts.some((a) => a.rule === "optical-los" && a.target === f.port && a.state === "firing")).toBe(true);
    const t = ticketOf(g, f)!;
    expect(t.state).toBe("open");
    symptomOnly(t, f);
    // Swap the patch cable: still dark.
    const old = g.dcView().dc.cables.find((c) => [c.a, c.b].some((e) => e.kind === "port" && e.dev === dev && e.port === p))!;
    g.dcAct({ kind: "uncable", cable: old.id });
    g.dcAct(cable(`${old.id}-b`, old.a, old.b));
    expect(ticketOf(g, f)!.state).toBe("open");
    const optics = () => g.dcView().dc.inventory.filter((l) => l.item.kind === "optic").reduce((n, l) => n + l.qty, 0);
    const before = optics();
    g.dcAct({ kind: "removeOptic", dev, port: p });
    expect(optics()).toBe(before);
    g.dcAct({ kind: "insertOptic", dev, port: p, optic: "SFP+-10G-LR" });
    expect(ticketOf(g, f)!.state).toBe("resolved");
    expect(faultNow(g, f).state).toBe("fixed");
  });

  test("degrading patch: rx falls every day; the customer reports errors; a new optic does not help, a new patch does", () => {
    const g = game();
    const f = strike(g, "optic-degrade");
    const rx: number[] = [];
    for (let i = 0; i < 10 && !faultNow(g, f).ticket; i++) {
      g.endDay();
      rx.push(sample(g).rx[f.port!]!);
    }
    expect(rx.length).toBeGreaterThan(1);
    expect(rx.every((x, i) => i === 0 || x < rx[i - 1]!)).toBe(true);
    expect(g.monitorView().alerts.some((a) => (a.rule === "optical-abnormal" || a.rule === "optical-los") && a.target === f.port)).toBe(true);
    const t = ticketOf(g, f)!;
    expect(t.state).toBe("open");
    symptomOnly(t, f);
    const [dev, p] = f.port!.split(":") as [string, string];
    // The damaged frames show as receive errors on our port.
    const rxErrors = () => Number(sh(g, dev, `ip -s link show dev ${p}`).split("\n")[3]!.trim().split(/\s+/)[2]);
    expect(rxErrors()).toBeGreaterThan(0);
    g.dcAct({ kind: "removeOptic", dev, port: p });
    g.dcAct({ kind: "insertOptic", dev, port: p, optic: "SFP+-10G-LR" });
    expect(ticketOf(g, f)!.state).toBe("open");
    const old = g.dcView().dc.cables.find((c) => c.id === f.cable)!;
    g.dcAct({ kind: "uncable", cable: old.id });
    g.dcAct(cable(old.id, old.a, old.b));
    expect(ticketOf(g, f)!.state).toBe("resolved");
    expect(faultNow(g, f).state).toBe("fixed");
    g.endDay();
    expect(sample(g).rx[f.port!]!).toBeGreaterThan(rx[0]!);
    expect(rxErrors()).toBe(0);
  });

  test("a player's physical fault outlives a customer who leaves; a customer's own fault goes with them", () => {
    const g = game();
    const physical = strike(g, "optic-degrade");
    const own = strike(g, "customer-saturation");
    edit(g, (s) => {
      for (const id of [physical.customer, own.customer]) if (id) s.business.customers.find((c) => c.id === id)!.state = "churned";
    });
    g.endDay();
    expect(faultNow(g, physical).state).toBe("active");
    expect(faultNow(g, own).state).toBe("expired");
  });

  test("PDU trip: the feed goes dark; dual-fed routers ride it out unnoticed until a PSU goes too; resetting the feed fixes it", () => {
    const g = game();
    const f = strike(g, "pdu-trip");
    g.endDay();
    expect(sample(g).feeds[f.feed!]!.live).toBe(false);
    expect(g.monitorView().alerts.some((a) => a.rule === "pdu-trip" && a.target === f.feed && a.state === "firing")).toBe(true);
    expect(faultNow(g, f).ticket).toBeNull();
    const [rack, feed] = f.feed!.split(":") as [string, "A" | "B"];
    const router = g.dcView().dc.devices.find((d) => d.rack === rack && d.psus.includes(feed))!;
    g.dcAct({ kind: "power", dev: router.id, psu: router.psus.findIndex((x) => x !== feed), feed: null });
    const t = ticketOf(g, f)!;
    expect(t.state).toBe("open");
    symptomOnly(t, f);
    g.dcAct({ kind: "resetFeed", rack, feed });
    expect(faultNow(g, f).state).toBe("fixed");
    expect(ticketOf(g, f)!.state).toBe("resolved");
  });
});

describe("faults in someone else's network: a supplier ticket to the right party, or routing around", () => {
  test("upstream session reset: refused in birdc; the wrong upstream finds nothing (and charges), the right one fixes it", () => {
    const g = game();
    const f = strike(g, "upstream-session-reset");
    const s = state(g);
    const u = s.names.upstreams.find((x) => x.id === f.upstream)!;
    const other = s.names.upstreams.find((x) => x !== u)!;
    const us = ourEnd(g, u.id);
    expect(sh(g, us.dev, `birdc show protocols ${u.id}`)).toContain("Socket: Connection refused");
    g.endDay();
    expect(sample(g).sessions[`bgp:${us.dev}:${u.id}`]).not.toBe("Established");
    const t = ticketOf(g, f)!;
    expect(english(t.subject)).toContain(`Cannot reach ${u.target4}`);
    symptomOnly(t, f);
    const cash = g.view().cash;
    expect(supplierTicket(g, other.id, t.id)).toMatch(/No fault found$/);
    expect(g.financeView().ledger.some((e) => e.amount === -150 && english(e.label).startsWith(`No-fault-found fee: ${other.name}`))).toBe(true);
    expect(g.view().cash).toBeLessThan(cash);
    expect(ticketOf(g, f)!.state).toBe("open");
    expect(supplierTicket(g, u.id, t.id)).toMatch(/Fault found and fixed$/);
    expect(faultNow(g, f).state).toBe("fixed");
    expect(sh(g, us.dev, `birdc show protocols ${u.id}`)).toContain("Established");
    expect(ticketOf(g, f)!.state).toBe("resolved");
    expect(ticketOf(g, f)!.log.map((l) => english(l.text))).toEqual(expect.arrayContaining([`${u.name} found and fixed a fault on their side (ticket ${g.supplierTickets()[0]!.id})`]));
  });

  test("upstream filter: the victim's inbound traffic from that upstream disappears from Monitor until the upstream fixes it", () => {
    const twin = game();
    twin.endDay();
    const g = game();
    const f = strike(g, "upstream-filter");
    g.endDay();
    const victim = state(g).business.customers.find((c) => c.id === f.victim)!;
    const link = ourEnd(g, victim.device!).key;
    // Same day, same demand: only the fault differs.
    expect(sample(g).links[link]!.ab).toBeLessThan(0.7 * sample(twin).links[link]!.ab);
    const t = ticketOf(g, f)!;
    expect(english(t.subject)).toBe(`${victim.name}: Part of the Internet cannot reach us`);
    symptomOnly(t, f);
    expect(supplierTicket(g, f.upstream!, t.id)).toMatch(/Fault found and fixed$/);
    expect(ticketOf(g, f)!.state).toBe("resolved");
  });

  test("upstream congestion: traceroute shows the delay inside the upstream and Monitor less traffic from it", () => {
    const twin = game();
    twin.endDay();
    const g = game();
    const f = strike(g, "upstream-congestion");
    const u = state(g).names.upstreams.find((x) => x.id === f.upstream)!;
    const us = ourEnd(g, u.id);
    const rtt = (e: GameEngine) => sh(e, us.dev, `traceroute -n ${u.target4}`).split("\n").filter((l) => /^ *\d+ +\d/.test(l)).map((l) => Number(l.trim().split(/\s+/)[2]));
    const [calm, busy] = [rtt(twin), rtt(g)];
    expect(busy[1]! - calm[1]!).toBeLessThan(5);
    expect(busy[2]! - calm[2]!).toBeGreaterThan(80);
    g.endDay();
    expect(sample(g).links[us.key]!.ba).toBeLessThan(sample(twin).links[us.key]!.ba);
    const t = ticketOf(g, f)!;
    expect(english(t.subject)).toContain("crawl");
    symptomOnly(t, f);
    expect(supplierTicket(g, u.id, t.id)).toMatch(/Fault found and fixed$/);
    expect(ticketOf(g, f)!.state).toBe("resolved");
  });

  test("customer wrong AS: birdc says Bad peer AS; accepting the wrong AS does not bring them back, their fix does", () => {
    const g = game();
    const f = strike(g, "customer-wrong-as");
    const c = state(g).business.customers.find((x) => x.id === f.customer)!;
    const us = ourEnd(g, c.device!);
    const proto = `cust_${c.id}`;
    expect(sh(g, us.dev, `birdc show protocols all ${proto}`)).toContain(`Bad peer AS: ${f.value}`);
    g.endDay();
    const t = ticketOf(g, f)!;
    expect(english(t.subject)).toContain("We are offline");
    symptomOnly(t, f);
    // Peering with the typo: the session comes up, but the upstreams' IRR filters drop the wrong origin.
    editBird(g, us.dev, `neighbor ${c.peer4} as ${c.asn};`, `neighbor ${c.peer4} as ${f.value};`);
    expect(sh(g, us.dev, `birdc show protocols ${proto}`)).toContain("Established");
    expect(ticketOf(g, f)!.state).toBe("open");
    editBird(g, us.dev, `neighbor ${c.peer4} as ${f.value};`, `neighbor ${c.peer4} as ${c.asn};`);
    expect(supplierTicket(g, c.id, t.id)).toMatch(/Fault found and fixed$/);
    expect(ticketOf(g, f)!.state).toBe("resolved");
  });

  test("customer extra prefix: harmless behind an import filter; without it the other customer is cut off until the filter is back", () => {
    const g = game();
    const f = strike(g, "customer-extra-prefix");
    const s = state(g);
    const c = s.business.customers.find((x) => x.id === f.customer)!;
    const victim = s.business.customers.find((x) => x.id === f.victim)!;
    g.endDay();
    expect(faultNow(g, f).ticket).toBeNull();
    const us = ourEnd(g, c.device!);
    const filter = `import where net ~ [ ${c.prefix4} ]`;
    const open = "import filter { accept; }";
    editBird(g, us.dev, filter, open);
    const t = ticketOf(g, f)!;
    expect(t.customer).toBe(victim.id);
    expect(english(t.subject)).toBe(`${victim.name}: Nobody can reach ${firstHost(victim.prefix4)}`);
    symptomOnly(t, f);
    const route = sh(g, us.dev, `birdc show route for ${firstHost(victim.prefix4)}`);
    expect(route).toContain(`[AS${c.asn}?]`);
    editBird(g, us.dev, open, filter);
    expect(ticketOf(g, f)!.state).toBe("resolved");
    expect(faultNow(g, f).state).toBe("active");
  });

  test("customer MTU: large pings vanish, small ones pass; matching the MTU on our side closes the ticket", () => {
    const twin = game();
    twin.endDay();
    const g = game();
    const f = strike(g, "customer-mtu");
    const c = state(g).business.customers.find((x) => x.id === f.customer)!;
    const us = ourEnd(g, c.device!);
    expect(sh(g, us.dev, `ping -c 2 -M do -s 1472 ${c.peer4}`)).toContain("100% packet loss");
    expect(sh(g, us.dev, `ping -c 2 -M do -s ${f.value! - 28} ${c.peer4}`)).toContain(" 0% packet loss");
    expect(sh(twin, us.dev, `ping -c 2 -M do -s 1472 ${c.peer4}`)).toContain(" 0% packet loss");
    g.endDay();
    expect(sample(g).links[us.key]!.ab).toBeLessThan(0.5 * sample(twin).links[us.key]!.ab);
    // The network model loses the large frames towards the customer's smaller MTU; monitoring shows the loss.
    expect(sample(g).links[us.key]!.loss).toEqual({ ab: 70, ba: 0 });
    expect(sample(twin).links[us.key]!.loss).toBeUndefined();
    const t = ticketOf(g, f)!;
    expect(english(t.subject)).toContain("Large transfers stall");
    symptomOnly(t, f);
    const file = `/etc/systemd/network/40-${us.iface}.network`;
    g.writeFile(us.dev, file, `${g.readFile(us.dev, file)}\n[Link]\nMTUBytes=${f.value}\n`);
    sh(g, us.dev, "networkctl reload");
    expect(sh(g, us.dev, `ping -c 2 -M do -s ${f.value! - 28} ${c.peer4}`)).toContain(" 0% packet loss");
    expect(ticketOf(g, f)!.state).toBe("resolved");
    // Matched on our side, the customer keeps the new router's MTU: no flip when they would have noticed by themselves.
    expect(faultNow(g, f).state).toBe("fixed");
    for (let i = 0; i < 14; i++) g.endDay();
    expect(state(g).business.customers.find((x) => x.id === c.id)!.mtu).toBe(f.value!);
    // Both ends agree: a big echo is fragmented and its reply fits back (with the customer back on 1500 it would not).
    expect(sh(g, us.dev, `ping -c 2 -s 1472 ${c.peer4}`)).toContain(" 0% packet loss");
    expect(sh(g, us.dev, `ping -c 2 -M do -s ${f.value! - 28} ${c.peer4}`)).toContain(" 0% packet loss");
    expect(g.ticketsView().filter((x) => x.customer === c.id && x.type === "fault" && x.state !== "resolved")).toEqual([]);
  });

  test("customer saturation: Monitor shows their port full until they act on a ticket", () => {
    const g = game();
    const f = strike(g, "customer-saturation");
    const c = state(g).business.customers.find((x) => x.id === f.customer)!;
    const us = ourEnd(g, c.device!);
    g.endDay();
    const l = sample(g).links[us.key]!;
    expect(Math.max(l.ab, l.ba)).toBeGreaterThanOrEqual(0.99 * l.capacity);
    expect(g.monitorView().alerts.some((a) => a.rule === "link-utilisation" && a.target === us.key && a.state === "firing")).toBe(true);
    const t = ticketOf(g, f)!;
    symptomOnly(t, f);
    expect(supplierTicket(g, c.id, t.id)).toMatch(/Fault found and fixed$/);
    expect(ticketOf(g, f)!.state).toBe("resolved");
    g.endDay();
    const after = sample(g).links[us.key]!;
    expect(Math.max(after.ab, after.ba)).toBeLessThan(0.5 * after.capacity);
  });

  test("remote hijack: birdc shows the customer's space as /25s from a stranger's AS; the upstream carrying it filters it", () => {
    const g = game();
    const f = strike(g, "remote-hijack");
    const s = state(g);
    const c = s.business.customers.find((x) => x.id === f.customer)!;
    const other = s.names.upstreams.find((x) => x.id !== f.upstream)!;
    const us = ourEnd(g, c.device!);
    const route = sh(g, us.dev, `birdc show route for ${firstHost(c.prefix4)} all`);
    expect(route).toContain(`${c.prefix4.replace(/\/24$/, "/25")}`);
    expect(route).toContain(`[AS${f.actor!.asn}?]`);
    g.endDay();
    const t = ticketOf(g, f)!;
    symptomOnly(t, f);
    expect(supplierTicket(g, other.id, t.id)).toMatch(/No fault found$/);
    expect(supplierTicket(g, f.upstream!, t.id)).toMatch(/Fault found and fixed$/);
    expect(ticketOf(g, f)!.state).toBe("resolved");
  });

  test("route leak: another network's /25s arrive through the wrong upstream; that upstream filters the leak, not the owner", () => {
    const g = game();
    const f = strike(g, "route-leak");
    const s = state(g);
    const leaked = s.names.upstreams.find((x) => x.id === f.victim)!;
    const via = s.names.upstreams.find((x) => x.id === f.upstream)!;
    const us = ourEnd(g, via.id);
    const route = sh(g, us.dev, `birdc show route for ${leaked.target4} all`);
    expect(route).toContain(`BGP.as_path: ${via.asn} ${f.actor!.asn} ${leaked.asn}`);
    g.endDay();
    const t = ticketOf(g, f)!;
    expect(english(t.subject)).toContain(`Cannot reach ${leaked.target4}`);
    symptomOnly(t, f);
    expect(supplierTicket(g, leaked.id, t.id)).toMatch(/No fault found$/);
    expect(supplierTicket(g, via.id, t.id)).toMatch(/Fault found and fixed$/);
    expect(ticketOf(g, f)!.state).toBe("resolved");
    expect(sh(g, us.dev, `birdc show route for ${leaked.target4} all`)).not.toContain(String(f.actor!.asn));
  });

  test("DDoS: the customer's port and the upstream's link fill; a local blackhole is not enough, the upstream's filter is", () => {
    const g = game();
    const f = strike(g, "ddos");
    const s = state(g);
    const c = s.business.customers.find((x) => x.id === f.customer)!;
    const cust = ourEnd(g, c.device!);
    const up = ourEnd(g, f.upstream!);
    g.endDay();
    const fill = (key: string) => Math.max(sample(g).links[key]!.ab, sample(g).links[key]!.ba) / sample(g).links[key]!.capacity;
    expect(fill(up.key)).toBeGreaterThanOrEqual(0.99);
    expect(fill(cust.key)).toBeGreaterThan(0.6);
    const t = ticketOf(g, f)!;
    expect(english(t.subject)).toBe(`${c.name}: Under attack: ${c.prefix4.replace(/0\/24$/, "10")}`);
    symptomOnly(t, f);
    // Dropping the attacked address on every router frees the customer's port, not the upstream link it arrives on.
    for (const d of s.world.devices) editBird(g, d.id, `route ${s.names.prefix4} blackhole;`, `route ${s.names.prefix4} blackhole; route ${c.prefix4.replace(/0\/24$/, "10")}/32 blackhole;`);
    expect(ticketOf(g, f)!.state).toBe("open");
    expect(supplierTicket(g, f.upstream!, t.id)).toMatch(/Fault found and fixed$/);
    expect(ticketOf(g, f)!.state).toBe("resolved");
  });
});

describe("schedule and supplier tickets", () => {
  test("no faults before open play; the same seed strikes the same faults", () => {
    const s = newState(4);
    for (let i = 0; i < 120; i++) {
      s.day += 1;
      businessMorning(s);
      faultsStrike(s);
    }
    expect(s.faults).toMatchObject({ start: null, nextDay: null, faults: [] });
    const run = () => {
      const { g, p } = live(true);
      for (let i = 0; i < 120; i++) p.day();
      return state(g).faults;
    };
    const a = run();
    expect(a.faults.length).toBeGreaterThan(2);
    expect(encodeState({ faults: a } as unknown as GameState)).toBe(encodeState({ faults: run() } as unknown as GameState));
  });

  test("difficulty ramps with game time: simple faults first, harder and more frequent ones later", () => {
    const { g, p } = live(true);
    for (let i = 0; i < 300; i++) p.day();
    const s = state(g);
    const start = s.faults.start!;
    const tierAt = (day: number) => {
      const r = Math.min(1, (day - start) / RAMP_DAYS);
      return r < 1 / 3 ? 1 : r < 2 / 3 ? 2 : 3;
    };
    // Faults the schedule drew; side stories bring their own (the slow-internet customer's MTU).
    const storied = new Set(s.side.stories.map((x) => x.fault));
    const faults = s.faults.faults.filter((f) => !storied.has(f.id));
    expect(faults.every((f) => KINDS[f.kind].tier <= tierAt(f.day))).toBe(true);
    expect(faults.filter((f) => f.day - start < RAMP_DAYS / 3).every((f) => KINDS[f.kind].tier === 1)).toBe(true);
    expect(faults.some((f) => KINDS[f.kind].tier === 3)).toBe(true);
    const early = faults.filter((f) => f.day - start < 84).length;
    const late = faults.filter((f) => f.day - start >= RAMP_DAYS && f.day - start < RAMP_DAYS + 84).length;
    expect(late).toBeGreaterThan(early);
    expect(ramp(s)).toBe(1);
    // A competent player keeps up: every ticket a fault opened is closed again, nearly all within the SLA.
    const tickets = s.business.tickets.filter((t) => t.fault !== null && t.opened < s.day - 10);
    expect(tickets.every((t) => t.state === "resolved")).toBe(true);
    expect(tickets.filter((t) => t.breached).length).toBeLessThanOrEqual(Math.ceil(tickets.length / 5));
  }, 30_000);

  test("supplier tickets: unknown parties and a second open ticket are refused; the answer mail offers another ticket", () => {
    const g = game();
    const n = state(g).names;
    expect(() => g.raiseSupplierTicket("nobody", null, "x")).toThrow("nobody: no upstream or customer with that id");
    const st = g.raiseSupplierTicket(n.upstreams[0]!.id, null, "  Please check our session.  ");
    expect(st).toMatchObject({ party: n.upstreams[0]!.id, state: "open", note: "Please check our session.", ticket: null });
    expect(st).not.toHaveProperty("fault");
    expect(g.view().mail.at(-1)!.action).toEqual({ kind: "supplierTicket", party: n.upstreams[0]!.id });
    expect(() => g.raiseSupplierTicket(n.upstreams[0]!.id, null, "again")).toThrow(`ticket ${st.id} with ${n.upstreams[0]!.name} is still open`);
    expect(() => g.raiseSupplierTicket(n.upstreams[1]!.id, "T-999", "x")).toThrow("no ticket T-999");
    // The save keeps faults and supplier tickets.
    strike(g, "upstream-filter");
    const again = createGame();
    again.load(g.save());
    expect(state(again).faults).toEqual(state(g).faults);
    expect(again.supplierTickets()).toEqual(g.supplierTickets());
  });

  test("a supplier's own checks end the fault long after the SLA if nobody raises a ticket", () => {
    const g = game();
    const f = strike(g, "upstream-session-reset");
    until(g, () => faultNow(g, f).state !== "active", 15);
    expect(faultNow(g, f).state).toBe("expired");
    const t = ticketOf(g, f)!;
    expect(t.breached).toBe(true);
    expect(t.state).toBe("resolved");
    expect(g.view().mail.some((m) => english(m.subject) === "Reason for outage: problem on our side resolved")).toBe(true);
  });
});

describe("symptom text", () => {
  test("a long-haul cut is reported without blaming the customer's maintenance", () => {
    const s = newState(3);
    const customer = { name: "Acme", id: "c1", prefix4: "198.51.100.0/24" } as unknown as Report["customer"];
    const text = (kind: FaultKind) => english(symptomText(s, { kind, value: null } as unknown as Fault, { customer, symptom: "offline", upstream: null }).body);
    expect(text("customer-wrong-as")).toContain("maintenance");
    expect(text("longhaul-cut")).not.toContain("maintenance");
    expect(text("longhaul-cut")).toContain("we changed nothing");
  });
});
