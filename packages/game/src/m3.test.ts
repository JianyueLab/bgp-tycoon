import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { formatPrefix, type NetState } from "@bgp-tycoon/net";
import { ARCHETYPES, Player } from "./balance/player.ts";
import { netOf } from "./business/testkit.ts";
import { decodeState } from "./codec.ts";
import type { GameEngine } from "./engine.ts";
import { m2Done, namesOf, subjects } from "./playkit.ts";
import type { WorldNames } from "./world/names.ts";

const STOCK = [
  { item: { kind: "optic" as const, optic: "SFP+-10G-LR" as const }, qty: 4 },
  { item: { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 }, qty: 4 },
];

/** A competent scripted player: the balance tests' cautious archetype. */
const competent = (g: GameEngine) => new Player(g, ARCHETYPES.cautious);

const story = (g: GameEngine) => g.businessView().story;
/** The upstream device has `prefix` from the player's AS. */
const fromUs = (net: NetState, n: WorldNames, dev: string, prefix: string) => (net.rib.get(dev) ?? []).some((r) => r.bgp?.peerAs === n.asn && formatPrefix(r.prefix) === prefix);

describe("M3 story", () => {
  test("hosting enquiry → signed → LOA, cross-connect, cabling → IRR, session and filter → live, visible, invoiced", () => {
    const g = m2Done(11);
    const n = namesOf(g);
    expect(story(g)).toBe(0);
    g.endDay();
    expect(subjects(g).slice(-2)).toEqual(["Time to sell: our first customer", "Enquiry: 200 Mbps IP transit with BGP"]);
    expect(story(g)).toBe(1);
    const enquiry = g.businessView().enquiries[0]!;
    expect(g.view().mail.at(-1)!.action).toEqual({ kind: "quote", enquiry: enquiry.id });
    expect(g.businessView().customers[0]).toMatchObject({ name: n.recurring.hosting, kind: "hosting", demandMbps: 200 });

    // 1. Quote at the market price.
    g.order(n.site, STOCK);
    g.quote(enquiry.id, { portMbps: 1000, commitMbps: 200, commitRate: 6, burstRate: 7.8, termMonths: 12, deliveryDays: 15 });
    g.endDay();
    if (g.businessView().enquiries[0]!.state === "countered") g.acceptCounter(enquiry.id);
    expect(story(g)).toBe(2);
    expect(subjects(g)).toContain(`Re: Time to sell — ${n.recurring.hosting} signed`);

    // 2. LOA, cross-connect, cabling.
    const player = competent(g);
    for (let i = 0; i < 10 && g.businessView().customers[0]!.stage !== "cabled"; i++) {
      player.provisioning();
      if (g.businessView().customers[0]!.stage !== "cabled") g.endDay();
    }
    const c = g.businessView().customers[0]!;
    expect(c.stage).toBe("cabled");
    expect(subjects(g).at(-1)).toBe(`Our BGP details (AS${c.asn})`);

    // 3. Their IRR data is registered under their own ASN; add it to our as-set; session with a filter.
    const reg = decodeState(g.save()).registry;
    expect(reg.routes.filter((r) => r.origin === c.asn).map((r) => r.prefix)).toEqual([c.prefix4, c.prefix6]);
    // Their space has no ROAs: we sign those as their sponsoring LIR (chapter 5).
    expect(reg.roas.filter((r) => r.asn === c.asn)).toEqual([]);
    player.configure();
    expect(g.businessView().customers[0]).toMatchObject({ state: "live", stage: "configured", filtered: true });
    // 4. Billing has started; their prefixes are visible through upstream A, and through B via r2's iBGP.
    expect(story(g)).toBe(4);
    expect(subjects(g).slice(-2)).toEqual([`Re: Time to sell — ${n.recurring.hosting} is live`, "We are visible worldwide"]);
    const net = netOf(g);
    for (const p of [c.prefix4, c.prefix6]) for (const up of n.upstreams) expect(fromUs(net, n, up.id, p)).toBe(true);
    const k = g.financeView().contracts.find((x) => x.id === c.contract)!;
    expect(k.live).toBe(g.view().day);
    g.endDay();
    expect(subjects(g)).toContain(`We are live (${k.id})`);

    // 5. The first invoice a month later.
    for (let i = 0; i < 30 && story(g) < 5; i++) player.day();
    expect(story(g)).toBe(5);
    const bill = g.financeView().bills.find((b) => b.contract === k.id)!;
    expect(bill.total).toBeGreaterThan(0);
    expect(english(bill.lines[0]!.label)).toStartWith(`Commit 200 Mbps × $`);
    expect(subjects(g)).toContain(`Our first invoice: ${bill.id}`);
    // The CTO writes on the day the invoice is issued, not the day after.
    expect(g.view().mail.find((m) => english(m.subject) === `Our first invoice: ${bill.id}`)!.day).toBe(bill.day);
  });

  test("a lost story enquiry brings another hosting company the next morning", () => {
    const g = m2Done(11);
    const n = namesOf(g);
    g.endDay();
    const first = g.businessView().enquiries[0]!;
    g.quote(first.id, { portMbps: 1000, commitMbps: 200, commitRate: 12, burstRate: 15, termMonths: 24, deliveryDays: 40 });
    g.endDay();
    expect(g.businessView().enquiries[0]!.state).toBe("declined");
    g.endDay();
    expect(story(g)).toBe(1);
    expect(subjects(g).slice(-2)).toEqual([`Re: Time to sell: ${n.recurring.hosting} went elsewhere`, "Enquiry: 200 Mbps IP transit with BGP"]);
    expect(g.businessView().customers[1]).toMatchObject({ kind: "hosting", state: "prospect" });
    expect(decodeState(g.save()).business.storyCustomer).toBe("c2");
  });

  test("a story customer that cancels a late delivery brings another hosting company", () => {
    const g = m2Done(11);
    const n = namesOf(g);
    g.endDay();
    g.quote(g.businessView().enquiries[0]!.id, { portMbps: 1000, commitMbps: 200, commitRate: 6, burstRate: 7.8, termMonths: 12, deliveryDays: 15 });
    g.endDay();
    expect(story(g)).toBe(2);
    for (let i = 0; i < 60 && !subjects(g).includes(`Re: Time to sell: ${n.recurring.hosting} went elsewhere`); i++) g.endDay();
    expect(subjects(g)).toContain("Cancelled: C-3");
    expect(story(g)).toBe(1);
    expect(decodeState(g.save()).business.storyCustomer).toBe("c2");
  });

  test("60 days of open play with a competent player: no errors, customers live and billed, the network holds", () => {
    const g = m2Done(11);
    const n = namesOf(g);
    const player = competent(g);
    g.endDay();
    for (let i = 0; i < 25 && story(g) < 3; i++) player.day();
    expect(story(g)).toBeGreaterThanOrEqual(3);
    const start = g.view().day;
    for (let i = 0; i < 60; i++) player.day();
    expect(g.view().day).toBe(start + 60);
    expect(g.view().gameOver).toBe(false);

    const b = g.businessView();
    const live = b.customers.filter((c) => c.state === "live");
    expect(live.length).toBeGreaterThanOrEqual(2);
    expect(b.story).toBe(5);
    expect(b.securityMarks).toBe(0);
    expect(live.every((c) => c.filtered === true)).toBe(true);
    // Every live customer's sessions are up (on whichever router has its port) and its prefixes reach upstream A.
    const net = netOf(g);
    for (const c of live) {
      expect(net.sessions.filter((x) => n.routers.includes(x.dev) && x.peerDev === c.device).map((x) => x.state)).toEqual(["Established", "Established"]);
      // iBGP carries both families, so a customer on the second router reaches the first upstream (on the first) in IPv4 and IPv6.
      expect(fromUs(net, n, n.upstreams[0]!.id, c.prefix4)).toBe(true);
      expect(fromUs(net, n, n.upstreams[0]!.id, c.prefix6)).toBe(true);
    }
    // Customers are invoiced; open play brought more than enquiries.
    const f = g.financeView();
    expect(f.bills.filter((x) => x.party === "customer").length).toBeGreaterThanOrEqual(2);
    expect(f.pnl.at(-2)!.revenue).toBeGreaterThan(0);
    // Whether that pays is for the balance tests (balance/balance.test.ts).
    const tickets = g.ticketsView();
    expect(tickets.filter((t) => t.type === "provisioning").every((t) => t.state === "resolved" || t.dueDay >= g.view().day - 1)).toBe(true);
    expect(tickets.filter((t) => t.type === "fault" && t.opened < g.view().day - 10).every((t) => t.state === "resolved")).toBe(true);
    expect(tickets.some((t) => t.type === "fault")).toBe(true);
    expect(b.reputation).toBeGreaterThanOrEqual(0.5);
    // Saves still load.
    expect(() => decodeState(g.save())).not.toThrow();
  });
});
