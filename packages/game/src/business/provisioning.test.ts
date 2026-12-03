import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { formatPrefix, type NetState } from "@bgp-tycoon/net";
import { decodeState, encodeState } from "../codec.ts";
import type { DcAction, End } from "../dc/index.ts";
import { createGame, type GameEngine } from "../engine.ts";
import type { Quote } from "../finance/contracts.ts";
import type { GameState } from "../state.ts";
import { registryAct } from "../registry/index.ts";
import { kit, namesOf } from "../playkit.ts";
import { misannounce } from "./leaks.ts";
import { foreign } from "./provisioning.ts";
import { announceWith, applyConfig, customerBird, customerNetwork, edit, injectEnquiry, netOf } from "./testkit.ts";

const GOOD: Quote = { portMbps: 1000, commitMbps: 200, commitRate: 5, burstRate: 7, termMonths: 12, deliveryDays: 15 };
const subjects = (g: GameEngine) => g.view().mail.map((m) => english(m.subject));
const customer = (g: GameEngine) => g.businessView().customers[0]!;
const ribHas = (net: NetState, dev: string, prefix: string, peerAs?: number) =>
  (net.rib.get(dev) ?? []).some((r) => formatPrefix(r.prefix) === prefix && (peerAs === undefined || r.bgp?.peerAs === peerAs));

/** The first customer's cross-connect order. */
const custXc = (g: GameEngine) => g.dcView().dc.crossConnects.find((x) => x.to === "customer:c1")!.id;

function until(g: GameEngine, done: () => boolean, max = 15): void {
  for (let i = 0; i < max && !done(); i++) g.endDay();
  expect(done()).toBe(true);
}

/** A fresh game with the first upstream configured, LR optics and cables ordered, and a hosting enquiry for 200 Mbps. */
function withEnquiry(seed = 5): { g: GameEngine; enquiry: string } {
  const g = createGame();
  g.newGame(seed);
  const k = kit(g);
  applyConfig(g, k.r1, { "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": k.birdA() });
  g.order(namesOf(g).site, [
    { item: { kind: "optic", optic: "SFP+-10G-LR" }, qty: 2 },
    { item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 2 },
  ]);
  return { g, enquiry: injectEnquiry(g, "hosting", 200) };
}

/** Quoted, signed, LOA sent, cross-connect ordered and cabled to the first router's eth4. Returns the contract id. */
function toCabled(g: GameEngine, enquiry: string, q: Quote = GOOD): string {
  g.quote(enquiry, q);
  g.endDay();
  const contract = customer(g).contract!;
  g.sendLoa(contract);
  const n = namesOf(g);
  const xc = custXc(g);
  g.dcAct({ kind: "crossConnect", xc, panelPort: { panel: n.panels[0]!, port: 5 } });
  until(g, () => g.dcView().tickets.every((t) => t.done) && g.dcView().orders.every((o) => o.delivered));
  // Remote hands may land it one port over: patch to wherever it really is.
  const landed = g.dcView().dc.crossConnects.find((x) => x.id === xc)!.panelPort!;
  const port = (dev: string, p: string): End => ({ kind: "port", dev, port: p });
  const acts: DcAction[] = [
    { kind: "insertOptic", dev: n.routers[0]!, port: "eth4", optic: "SFP+-10G-LR" },
    { kind: "cable", id: "cc1", a: port(n.routers[0]!, "eth4"), b: { kind: "panel", ...landed }, fibre: "SMF", lengthM: 3 },
  ];
  for (const a of acts) g.dcAct(a);
  return contract;
}

function configure(g: GameEngine, opts: { filter: boolean; announce?: boolean }): void {
  const k = kit(g);
  const bird = k.birdA().replace(/filter announce \{[^\n]*\}/, announceWith(namesOf(g), opts.announce ? [1] : [])) + customerBird(namesOf(g), 1, opts);
  applyConfig(g, k.r1, { "/etc/systemd/network/40-eth4.network": customerNetwork(1, "eth4"), "/etc/bird/bird.conf": bird });
}

describe("sales and provisioning", () => {
  test("quote → signed → LOA → cross-connect → cabled → configured → live, on the real network", () => {
    const { g, enquiry } = withEnquiry();
    const n = namesOf(g);
    const r1 = n.routers[0]!;
    const own = n.customers[0]!;
    expect(english(g.view().mail.at(-1)!.subject)).toBe("Enquiry: 200 Mbps IP transit with BGP");
    expect(g.view().mail.at(-1)).toMatchObject({ action: { kind: "quote", enquiry } });
    const name = customer(g).name;
    expect(customer(g)).toMatchObject({ id: "c1", asn: own.asn, prefix4: own.prefix4, state: "prospect", stage: null });

    g.quote(enquiry, GOOD);
    expect(customer(g).state).toBe("quoted");
    expect(() => g.quote(enquiry, GOOD)).toThrow("is quoted");
    g.endDay();
    const c = customer(g);
    expect(c).toMatchObject({ state: "signed", stage: "signed", device: "cust-c1" });
    expect(english(g.view().mail.at(-1)!.subject)).toBe(`Signed: 1000 Mbps transit (${c.contract})`);
    expect(g.view().mail.at(-1)).toMatchObject({ action: { kind: "sendLoa", contract: c.contract } });
    const k = g.financeView().contracts.find((x) => x.id === c.contract)!;
    expect(k).toMatchObject({ party: "customer", counterparty: name, device: "cust-c1", commitMbps: 200, penaltyPerDay: 25, live: null });
    expect(g.ticketsView()[0]).toMatchObject({ type: "provisioning", customer: "c1", state: "open", dueDay: k.deliveryDue });

    g.sendLoa(c.contract!);
    expect(() => g.sendLoa(c.contract!)).toThrow("already sent");
    expect(customer(g)).toMatchObject({ state: "provisioning", stage: "loaSent", link4: "10.255.1.0/31", peer4: "10.255.1.1", peer6: "fd00:c:1::1" });
    const xc = custXc(g);
    expect(g.dcView().dc.crossConnects.find((x) => x.id === xc)).toEqual({ id: xc, dc: n.site, to: "customer:c1", panelPort: null });
    // The customer's route objects and ROAs are in the IRR under its own ASN.
    const reg = decodeState(g.save()).registry;
    expect(reg.routes.filter((r) => r.holder === "c1")).toEqual([
      { prefix: own.prefix4, origin: own.asn, holder: "c1" },
      { prefix: own.prefix6, origin: own.asn, holder: "c1" },
    ]);

    g.dcAct({ kind: "crossConnect", xc, panelPort: { panel: n.panels[0]!, port: 5 } });
    expect(customer(g).stage).toBe("xcOrdered");
    expect(g.ticketsView()[0]!.state).toBe("waiting");
    until(g, () => g.dcView().tickets.every((t) => t.done) && g.dcView().orders.every((o) => o.delivered));
    const landed = g.dcView().dc.crossConnects.find((x) => x.id === xc)!.panelPort!;
    // The datacenter is done: the ticket waits on the player again.
    expect(g.ticketsView()[0]).toMatchObject({ state: "open" });
    expect(english(g.ticketsView()[0]!.log.at(-1)!.text)).toBe(`Cross-connect delivered on ${landed.panel} port ${landed.port}: patch it to a router port`);
    g.dcAct({ kind: "insertOptic", dev: r1, port: "eth4", optic: "SFP+-10G-LR" });
    expect(customer(g).stage).toBe("xcOrdered");
    g.dcAct({ kind: "cable", id: "cc1", a: { kind: "port", dev: r1, port: "eth4" }, b: { kind: "panel", ...landed }, fibre: "SMF", lengthM: 3 });
    expect(customer(g).stage).toBe("cabled");
    expect(g.dcView().links.find((l) => l.key === ["customer:c1", `${r1}:eth4`].sort().join("|"))).toMatchObject({ up: true });
    expect(english(g.view().mail.at(-1)!.subject)).toBe(`Our BGP details (AS${own.asn})`);
    expect(english(g.view().mail.at(-1)!.body)).toContain("10.255.1.1");

    configure(g, { filter: true });
    const day = g.view().day;
    expect(customer(g)).toMatchObject({ stage: "configured", state: "live", filtered: true });
    expect(g.financeView().contracts.find((x) => x.id === c.contract)!.live).toBe(day);
    expect(g.ticketsView()[0]).toMatchObject({ state: "resolved", resolvedDay: day });
    const net = netOf(g);
    expect(ribHas(net, r1, own.prefix4, own.asn)).toBe(true);
    expect(ribHas(net, r1, own.prefix6, own.asn)).toBe(true);
    expect(ribHas(net, "cust-c1", n.upstreams[0]!.specific4)).toBe(true);

    g.endDay();
    expect(customer(g).stage).toBe("live");
    expect(subjects(g).at(-1)).toBe(`We are live (${c.contract})`);
    expect(g.businessView().reputation).toBeCloseTo(0.53);
    // Customer traffic is sampled on its link for 95th-percentile billing.
    const sample = g.monitorView().samples.at(-1)!;
    const link = Object.entries(sample.links).find(([key]) => key.includes("cust-c1"))!;
    expect(link[1].capacity).toBe(1000);
    expect(link[1].ab + link[1].ba).toBeGreaterThan(0);
  });

  test("customer prefixes reach the upstream only once the player's as-set lists the customer's ASN", () => {
    const { g, enquiry } = withEnquiry();
    toCabled(g, enquiry);
    configure(g, { filter: true, announce: true });
    const n = namesOf(g);
    const [up, own] = [n.upstreams[0]!.id, n.customers[0]!];
    expect(ribHas(netOf(g), up, own.prefix4)).toBe(false);
    edit(g, (s) => registryAct(s, { kind: "setAsSet", members: [own.asn] }));
    expect(ribHas(netOf(g), up, own.prefix4, n.asn)).toBe(true);
    expect(ribHas(netOf(g), up, own.prefix6, n.asn)).toBe(true);
  });

  test("an as-set change in the RIR portal is checked against the business at once", () => {
    const { g, enquiry } = withEnquiry();
    toCabled(g, enquiry);
    // Configured without the customer's ASN in the as-set: live, but not yet visible upstream.
    configure(g, { filter: true, announce: true });
    edit(g, (s) => Object.assign(s.business, { story: 3, storyCustomer: "c1" }));
    g.asSetSet([namesOf(g).customers[0]!.asn]);
    expect(english(g.view().mail.at(-1)!.subject)).toBe("We are visible worldwide");
    expect(decodeState(g.save()).business.story).toBe(4);
  });

  test("a counter-offer can be accepted once", () => {
    const { g, enquiry } = withEnquiry();
    g.quote(enquiry, { ...GOOD, commitRate: 6.6, burstRate: 8 });
    g.endDay();
    const e = g.businessView().enquiries[0]!;
    expect(e).toMatchObject({ state: "countered", counter: { commitRate: 5.94, burstRate: 7.2 } });
    expect(g.view().mail.at(-1)!.action).toEqual({ kind: "acceptCounter", enquiry });
    const k = g.acceptCounter(enquiry);
    expect(k).toMatchObject({ party: "customer", commitRate: 5.94 });
    expect(customer(g).stage).toBe("signed");
    expect(() => g.acceptCounter(enquiry)).toThrow("no counter-offer");
  });

  test("an expensive quote is declined; an unanswered enquiry expires", () => {
    const { g, enquiry } = withEnquiry();
    g.quote(enquiry, { ...GOOD, commitRate: 12, deliveryDays: 40 });
    g.endDay();
    expect(g.businessView().enquiries[0]!.state).toBe("declined");
    expect(customer(g).state).toBe("churned");
    const other = injectEnquiry(g, "eyeball", 300);
    until(g, () => g.businessView().enquiries.find((x) => x.id === other)!.state === "expired", 20);
  });

  test("late delivery: daily penalty, reputation and a breached provisioning ticket", () => {
    const { g, enquiry } = withEnquiry();
    g.quote(enquiry, { ...GOOD, deliveryDays: 1 });
    g.endDay();
    const contract = customer(g).contract!;
    const due = g.financeView().contracts.find((x) => x.id === contract)!.deliveryDue;
    until(g, () => g.view().day >= due + 3);
    const penalties = g.financeView().ledger.filter((l) => english(l.label) === `Late delivery penalty: ${customer(g).name}`);
    expect(penalties.length).toBeGreaterThan(0);
    expect(penalties.every((l) => l.amount === -25)).toBe(true);
    expect(g.businessView().reputation).toBeLessThan(0.5);
    expect(g.ticketsView()[0]).toMatchObject({ type: "provisioning", breached: true, state: "open" });
  });

  test("a customer never delivered cancels after 20 late working days; penalties and reputation stop", () => {
    const { g, enquiry } = withEnquiry();
    g.quote(enquiry, { ...GOOD, deliveryDays: 1 });
    g.endDay();
    const id = customer(g).contract!;
    const late = () => g.financeView().contracts.find((x) => x.id === id)!.lateDays;
    until(g, () => g.view().mail.some((m) => english(m.subject) === `Cancelled: ${id}`), 40);
    expect(late()).toBe(20);
    const day = g.view().day;
    expect(customer(g).state).toBe("churned");
    expect(g.financeView().contracts.find((x) => x.id === id)!.end).toBe(day - 1);
    expect(g.ticketsView().find((t) => t.type === "provisioning")).toMatchObject({ state: "resolved" });
    const penalties = () => g.financeView().ledger.filter((l) => english(l.label) === `Late delivery penalty: ${customer(g).name}`).length;
    const [paid, rep] = [penalties(), g.businessView().reputation];
    for (let i = 0; i < 10; i++) g.endDay();
    expect([penalties(), late(), g.businessView().reputation]).toEqual([paid, 20, rep]);
  });

  test("a customer filtered in IPv4 only leaks an IPv6 prefix", () => {
    const { g, enquiry } = withEnquiry();
    toCabled(g, enquiry);
    // The IPv4 session is filtered; the IPv6 one accepts everything.
    const n = namesOf(g);
    const k = kit(g);
    const own = n.customers[0]!;
    const bird = k.birdA() + customerBird(n, 1).replace(`import where net ~ [ ${own.prefix6} ]`, "import all");
    applyConfig(g, k.r1, { "/etc/systemd/network/40-eth4.network": customerNetwork(1, "eth4"), "/etc/bird/bird.conf": bird });
    expect(customer(g).filtered).toBe(false);
    expect(edit(g, (s) => misannounce(s, s.business.customers[0]!))).toBe(true);
    const leak = foreign(n)[6];
    expect(customer(g).misannounce).toBe(leak);
    expect(ribHas(netOf(g), k.r1, leak, own.asn)).toBe(true);
    expect(g.ticketsView()[0]).toMatchObject({ type: "security" });
    expect(english(g.ticketsView()[0]!.subject)).toBe(`Route leak: AS${own.asn} announces ${leak}`);
  });

  test("a mis-announcement gets in only without an import filter; filtering resolves the security ticket", () => {
    const filtered = withEnquiry();
    toCabled(filtered.g, filtered.enquiry);
    configure(filtered.g, { filter: true });
    expect(edit(filtered.g, (s) => misannounce(s, s.business.customers[0]!))).toBe(false);

    const { g, enquiry } = withEnquiry();
    toCabled(g, enquiry);
    configure(g, { filter: false });
    expect(customer(g).filtered).toBe(false);
    expect(edit(g, (s) => misannounce(s, s.business.customers[0]!))).toBe(true);
    const n = namesOf(g);
    const leak = foreign(n)[4];
    expect(ribHas(netOf(g), n.routers[0]!, leak, n.customers[0]!.asn)).toBe(true);
    expect(g.businessView().securityMarks).toBe(1);
    const t = g.ticketsView()[0]!;
    expect(t).toMatchObject({ type: "security", priority: "high", state: "open", customer: "c1" });
    expect(english(g.view().mail.at(-1)!.subject)).toBe(`Hijack of our ${leak} through AS${n.asn}`);
    expect(g.view().mail.at(-1)).toMatchObject({ action: { kind: "ticket", ticket: t.id } });

    configure(g, { filter: true });
    expect(ribHas(netOf(g), n.routers[0]!, leak)).toBe(false);
    expect(g.ticketsView()[0]).toMatchObject({ id: t.id, state: "resolved" });
    expect(customer(g).filtered).toBe(true);
  });

  test("business state survives save and load; a damaged customer is refused", () => {
    const { g, enquiry } = withEnquiry();
    toCabled(g, enquiry);
    const data = g.save();
    const h = createGame();
    h.load(data);
    expect(h.businessView()).toEqual(g.businessView());
    expect(h.ticketsView()).toEqual(g.ticketsView());
    const s = decodeState(data);
    (s.business.customers[0] as { stage: string }).stage = "teleported";
    expect(() => decodeState(encodeState(s))).toThrow("save is damaged: a customer is malformed");
    const t = decodeState(data);
    t.business.customers[0]!.contract = "C-99";
    expect(() => decodeState(encodeState(t))).toThrow("a customer's contract is missing");
    const m = decodeState(data);
    (m.mail.at(-1) as { action: unknown }).action = { kind: "teleport" };
    expect(() => decodeState(encodeState(m))).toThrow("a mail message is malformed");
    const r = decodeState(data);
    r.registry.routes.push({ prefix: "nope", origin: 1, holder: "self" });
    expect(() => decodeState(encodeState(r))).toThrow("an IRR route object is malformed");
  });
});

describe("damaged business saves are refused", () => {
  const { g, enquiry } = withEnquiry();
  toCabled(g, enquiry);
  const data = g.save();
  const refuse = (message: string, damage: (s: GameState) => void) => {
    const s = decodeState(data);
    damage(s);
    expect(() => decodeState(encodeState(s))).toThrow(message);
  };
  const c = (s: GameState) => s.business.customers[0]!;

  test("a quote the engine would refuse", () =>
    refuse("an enquiry is malformed", (s) => {
      s.business.enquiries[0]!.quote = { ...s.business.enquiries[0]!.quote!, commitRate: -1 };
    }));
  test("a customer id not of the form c<n>", () => refuse("a customer is malformed", (s) => void (c(s).id = "x1")));
  test("a stage without a contract", () =>
    refuse("a customer is malformed", (s) => {
      s.business.customers.push({ ...c(s), id: "c2", contract: null, stage: "signed" });
    }));
  test("a contract owned by two customers", () => refuse("a customer contract has no single customer", (s) => void s.business.customers.push({ ...c(s), id: "c2" })));
  test("a customer contract owned by nobody", () =>
    refuse("a customer contract has no single customer", (s) => {
      Object.assign(c(s), { contract: null, stage: null });
    }));
  test("a fault ticket without a customer", () =>
    refuse("a service ticket is malformed", (s) => {
      s.business.tickets.push({ ...s.business.tickets[0]!, id: "T-9", type: "fault", customer: null });
    }));
  test("link and peer addresses that do not parse", () => {
    refuse("a customer is malformed", (s) => void (c(s).link4 = "10.255.1.0"));
    refuse("a customer is malformed", (s) => void (c(s).peer6 = "fd00::zz"));
  });
});
