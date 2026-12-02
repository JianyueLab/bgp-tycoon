import { describe, expect, test } from "bun:test";
import { formatPrefix, type NetState } from "@bgp-tycoon/net";
import { marketRate } from "./business/sales.ts";
import { announceWith, customerBird, customerNetwork, edit, netOf } from "./business/testkit.ts";
import type { Customer } from "./business/types.ts";
import { decodeState } from "./codec.ts";
import type { GameEngine } from "./engine.ts";
import { apply, cable, core, m2Done, panel, port, r2Bird, subjects } from "./playkit.ts";
import { registryAct } from "./registry/index.ts";
import { birdA } from "./testing.ts";

const STOCK = [
  { item: { kind: "optic" as const, optic: "SFP+-10G-LR" as const }, qty: 4 },
  { item: { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 }, qty: 4 },
];
/** r1 ports free for customers. */
const IFACES = ["eth4", "eth5", "eth6", "eth7", "eth8"];
/** Panel p1 ports for customer cross-connects, spaced so a one-port-over mistake never lands on a used port. */
const XC_PORTS = [5, 7, 9, 15, 17];

const n = (c: Customer) => Number(c.id.slice(1));

/**
 * A competent scripted player: quotes at market price, accepts counter-offers, sends LOAs, orders cross-connects,
 * cables them wherever they really landed, configures filtered sessions, keeps the as-set and upstream
 * announcements up to date, works fault tickets and renews contracts. Throws on anything unexpected.
 */
class Player {
  readonly ifaces = new Map<string, string>();
  readonly xcPorts = new Map<string, number>();
  private configured = "";
  private cables = 0;
  private renewed = new Set<string>();

  constructor(readonly g: GameEngine) {}

  private stock(): void {
    const v = this.g.dcView();
    const qty = (kind: "optic" | "cable") => v.dc.inventory.filter((l) => l.item.kind === kind).reduce((t, l) => t + l.qty, 0);
    if ((qty("optic") < 2 || qty("cable") < 2) && v.orders.every((o) => o.delivered)) this.g.order("city1", STOCK);
  }

  /** Customers that will need an r1 port and do not have one yet, counting open quotes. */
  private freePorts(): number {
    const b = this.g.businessView();
    const waiting = b.customers.filter((c) => c.state !== "churned" && c.contract !== null && !this.ifaces.has(c.id)).length;
    const quoted = b.enquiries.filter((e) => e.state === "quoted" || e.state === "countered").length;
    return IFACES.length - this.ifaces.size - waiting - quoted;
  }

  private sales(): void {
    for (const e of this.g.businessView().enquiries) {
      if (e.state === "countered") this.g.acceptCounter(e.id);
      else if (e.state === "open" && this.freePorts() > 0) {
        const rate = marketRate(e.demandMbps);
        this.g.quote(e.id, { portMbps: 1000, commitMbps: e.demandMbps, commitRate: rate, burstRate: Math.round(rate * 130) / 100, termMonths: e.requestedTermMonths, deliveryDays: e.requestedDays });
      }
    }
  }

  provisioning(): void {
    for (const c of this.g.businessView().customers) {
      if (c.state === "churned") continue;
      if (c.stage === "signed") this.g.sendLoa(c.contract!);
      else if (c.stage === "loaSent") {
        const used = new Set(this.xcPorts.values());
        const p = XC_PORTS.find((x) => !used.has(x))!;
        this.xcPorts.set(c.id, p);
        this.g.dcAct({ kind: "crossConnect", xc: `xc-cust-${c.id}`, panelPort: { panel: "p1", port: p } });
      } else if (c.stage === "xcOrdered" && !this.ifaces.has(c.id)) {
        const v = this.g.dcView();
        const landed = v.dc.crossConnects.find((x) => x.id === `xc-cust-${c.id}`)?.panelPort;
        const pending = v.tickets.some((t) => !t.done && t.action.kind === "crossConnect" && t.action.xc === `xc-cust-${c.id}`);
        const optics = v.dc.inventory.some((l) => l.item.kind === "optic" && l.qty > 0) && v.dc.inventory.some((l) => l.item.kind === "cable" && l.qty > 0);
        if (!landed || pending || !optics) continue;
        const iface = IFACES.find((i) => ![...this.ifaces.values()].includes(i))!;
        this.ifaces.set(c.id, iface);
        this.g.dcAct({ kind: "insertOptic", dev: "r1", port: iface, optic: "SFP+-10G-LR" });
        this.g.dcAct(cable(`cust${++this.cables}`, port("r1", iface), panel(landed.panel, landed.port)));
      }
    }
  }

  /** r1 sessions and filters for every cabled customer, the as-set and the upstream announcements of both routers. */
  configure(): void {
    const cs = this.g.businessView().customers.filter((c) => c.state !== "churned" && ["cabled", "configured", "live"].includes(c.stage ?? "") && this.ifaces.has(c.id));
    const ns = cs.map(n);
    const key = ns.join(",");
    if (key === this.configured) return;
    this.configured = key;
    edit(this.g, (s) => registryAct(s, { kind: "setAsSet", members: cs.map((c) => c.asn) }));
    const files: Record<string, string> = { "/etc/bird/bird.conf": birdA().replace(/filter announce \{[^\n]*\}/, announceWith(ns)) + core(1) + ns.map((x) => customerBird(x)).join("") };
    for (const c of cs) files[`/etc/systemd/network/40-${this.ifaces.get(c.id)}.network`] = customerNetwork(n(c), this.ifaces.get(c.id)!);
    apply(this.g, "r1", files);
    apply(this.g, "r2", { "/etc/bird/bird.conf": r2Bird().replace(/filter announce \{[^\n]*\}/, announceWith(ns)) });
  }

  private tickets(): void {
    for (const t of this.g.ticketsView()) {
      if (t.type !== "fault" || t.state !== "open") continue;
      this.g.ticketAction(t.id, t.options.find((o) => !o.tried)!.id);
    }
  }

  private renewals(): void {
    for (const m of this.g.view().mail) {
      if (m.action?.kind !== "renew" || this.renewed.has(m.id)) continue;
      this.renewed.add(m.id);
      this.g.renew(m.action.contract);
    }
  }

  /** Everything a player does in one working day, then End day. */
  day(): void {
    this.stock();
    this.renewals();
    this.sales();
    this.provisioning();
    this.configure();
    this.tickets();
    this.g.endDay();
  }
}

const story = (g: GameEngine) => g.businessView().story;
/** The upstream device has `prefix` from the player's AS. */
const fromUs = (net: NetState, dev: string, prefix: string) => (net.rib.get(dev) ?? []).some((r) => r.bgp?.peerAs === 64512 && formatPrefix(r.prefix) === prefix);

describe("M3 story", () => {
  test("hosting enquiry → signed → LOA, cross-connect, cabling → IRR, session and filter → live, visible, invoiced", () => {
    const g = m2Done(11);
    expect(story(g)).toBe(0);
    g.endDay();
    expect(subjects(g).slice(-2)).toEqual(["Time to sell: our first customer", "Enquiry: 200 Mbps IP transit with BGP"]);
    expect(story(g)).toBe(1);
    const enquiry = g.businessView().enquiries[0]!;
    expect(g.view().mail.at(-1)!.action).toEqual({ kind: "quote", enquiry: enquiry.id });
    expect(g.businessView().customers[0]).toMatchObject({ name: "Brightlane Hosting", kind: "hosting", demandMbps: 200 });

    // 1. Quote at the market price.
    g.order("city1", STOCK);
    g.quote(enquiry.id, { portMbps: 1000, commitMbps: 200, commitRate: 6, burstRate: 7.8, termMonths: 12, deliveryDays: 15 });
    g.endDay();
    if (g.businessView().enquiries[0]!.state === "countered") g.acceptCounter(enquiry.id);
    expect(story(g)).toBe(2);
    expect(subjects(g)).toContain("Re: Time to sell — Brightlane Hosting signed");

    // 2. LOA, cross-connect, cabling.
    const player = new Player(g);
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
    expect(reg.roas.filter((r) => r.asn === c.asn).map((r) => r.prefix)).toEqual([c.prefix4, c.prefix6]);
    player.configure();
    expect(g.businessView().customers[0]).toMatchObject({ state: "live", stage: "configured", filtered: true });
    // 4. Billing has started; their prefixes are visible through upstream A (and B via r2, IPv4).
    expect(story(g)).toBe(4);
    expect(subjects(g).slice(-2)).toEqual(["Re: Time to sell — Brightlane Hosting is live", "We are visible worldwide"]);
    const net = netOf(g);
    expect(fromUs(net, "upa", c.prefix4)).toBe(true);
    expect(fromUs(net, "upb", c.prefix4)).toBe(true);
    const k = g.financeView().contracts.find((x) => x.id === c.contract)!;
    expect(k.live).toBe(g.view().day);
    g.endDay();
    expect(subjects(g)).toContain(`We are live (${k.id})`);

    // 5. The first invoice a month later.
    for (let i = 0; i < 30 && story(g) < 5; i++) player.day();
    expect(story(g)).toBe(5);
    const bill = g.financeView().bills.find((b) => b.contract === k.id)!;
    expect(bill.total).toBeGreaterThan(0);
    expect(bill.lines[0]!.label).toStartWith(`Commit 200 Mbps × $`);
    expect(subjects(g)).toContain(`Our first invoice: ${bill.id}`);
    // The CTO writes on the day the invoice is issued, not the day after.
    expect(g.view().mail.find((m) => m.subject === `Our first invoice: ${bill.id}`)!.day).toBe(bill.day);
  });

  test("a lost story enquiry brings another hosting company the next morning", () => {
    const g = m2Done(11);
    g.endDay();
    const first = g.businessView().enquiries[0]!;
    g.quote(first.id, { portMbps: 1000, commitMbps: 200, commitRate: 12, burstRate: 15, termMonths: 24, deliveryDays: 40 });
    g.endDay();
    expect(g.businessView().enquiries[0]!.state).toBe("declined");
    g.endDay();
    expect(story(g)).toBe(1);
    expect(subjects(g).slice(-2)).toEqual(["Re: Time to sell: Brightlane Hosting went elsewhere", "Enquiry: 200 Mbps IP transit with BGP"]);
    expect(g.businessView().customers[1]).toMatchObject({ kind: "hosting", state: "prospect" });
    expect(decodeState(g.save()).business.storyCustomer).toBe("c2");
  });

  test("a story customer that cancels a late delivery brings another hosting company", () => {
    const g = m2Done(11);
    g.endDay();
    g.quote(g.businessView().enquiries[0]!.id, { portMbps: 1000, commitMbps: 200, commitRate: 6, burstRate: 7.8, termMonths: 12, deliveryDays: 15 });
    g.endDay();
    expect(story(g)).toBe(2);
    for (let i = 0; i < 60 && !subjects(g).includes("Re: Time to sell: Brightlane Hosting went elsewhere"); i++) g.endDay();
    expect(subjects(g)).toContain("Cancelled: C-3");
    expect(story(g)).toBe(1);
    expect(decodeState(g.save()).business.storyCustomer).toBe("c2");
  });

  test("60 days of open play with a competent player: no errors, customers live and billed, the network holds", () => {
    const g = m2Done(11);
    const player = new Player(g);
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
    // Every live customer's sessions are up and its prefixes reach upstream A.
    const net = netOf(g);
    for (const c of live) {
      expect(net.sessions.filter((x) => x.dev === "r1" && x.peerDev === c.device).map((x) => x.state)).toEqual(["Established", "Established"]);
      expect(fromUs(net, "upa", c.prefix4) && fromUs(net, "upa", c.prefix6)).toBe(true);
    }
    // Customers are invoiced; open play brought more than enquiries.
    const f = g.financeView();
    expect(f.bills.filter((x) => x.party === "customer").length).toBeGreaterThanOrEqual(2);
    expect(f.pnl.at(-2)!.revenue).toBeGreaterThan(0);
    // With customers at market prices the month after open play starts makes money.
    expect(f.pnl.at(-2)!.net).toBeGreaterThan(0);
    const tickets = g.ticketsView();
    expect(tickets.filter((t) => t.type === "provisioning").every((t) => t.state === "resolved" || t.dueDay >= g.view().day - 1)).toBe(true);
    expect(tickets.filter((t) => t.type === "fault" && t.opened < g.view().day - 10).every((t) => t.state === "resolved")).toBe(true);
    expect(tickets.some((t) => t.type === "fault")).toBe(true);
    expect(b.reputation).toBeGreaterThanOrEqual(0.5);
    // Saves still load.
    expect(() => decodeState(g.save())).not.toThrow();
  });
});
