/**
 * Scripted players for the balance tests (M4 plan decision 9): what a cautious, an aggressive and an idle player do
 * each working day, through the same engine calls as the desktop. Not used by the game.
 */
import { marketRate } from "../business/sales.ts";
import { announceWith, customerBird, customerNetwork } from "../business/testkit.ts";
import type { Customer, Enquiry } from "../business/types.ts";
import type { GameEngine } from "../engine.ts";
import { apply, cable, m2Done, panel, port } from "../playkit.ts";
import { playerAddrs, UPSTREAMS } from "../world.ts";

export type ArchetypeName = "cautious" | "aggressive" | "idle";

export interface Archetype {
  /** Answers enquiries after the story's first customer is live (every archetype quotes the story's enquiry). */
  sells: boolean;
  /** Quoted commit rate as a share of the market rate. */
  price: number;
  /** Quotes only what fits the free ports and the upstream commits; otherwise every enquiry. */
  fitOnly: boolean;
  /** Buys an r-medium (r3) when the ports run out. */
  expands: boolean;
  /** Works fault tickets and renewals once the story is done. */
  operates: boolean;
}

export const ARCHETYPES: Readonly<Record<ArchetypeName, Archetype>> = {
  cautious: { sells: true, price: 1, fitOnly: true, expands: false, operates: true },
  aggressive: { sells: true, price: 0.9, fitOnly: false, expands: true, operates: true },
  idle: { sells: false, price: 1, fitOnly: true, expands: false, operates: false },
};

interface Router {
  id: "r1" | "r2" | "r3";
  me: 1 | 2 | 3;
  panel: "p1" | "p2";
  /** Ports for customers. r2's eth1 is kept for r3. */
  ifaces: readonly string[];
}

const eths = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `eth${from + i}`);
const R1: Router = { id: "r1", me: 1, panel: "p1", ifaces: eths(4, 8) };
const R2: Router = { id: "r2", me: 2, panel: "p2", ifaces: eths(4, 8) };
const R3: Router = { id: "r3", me: 3, panel: "p2", ifaces: eths(2, 24) };
const PANEL_PORTS = 24;

/** Both upstreams' monthly commits: what a cautious player sells without paying burst. */
export const TRANSIT_COMMIT_MBPS = 1200;

const STOCK = [
  { item: { kind: "optic" as const, optic: "SFP+-10G-LR" as const }, qty: 4 },
  { item: { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 }, qty: 4 },
];
const R3_ORDER = [
  { item: { kind: "device" as const, model: "r-medium" as const }, qty: 1 },
  { item: { kind: "optic" as const, optic: "SFP+-10G-LR" as const }, qty: 2 },
  { item: { kind: "cable" as const, fibre: "SMF" as const, lengthM: 3 }, qty: 1 },
];

const n = (c: Pick<Customer, "id">) => Number(c.id.slice(1));
const net = (iface: string, v4: string, v6: string) => `[Match]\nName=${iface}\n\n[Network]\nAddress=${v4}\nAddress=${v6}\n`;

/**
 * A router's bird.conf: statics and the announce filter, its upstream, OSPF and iBGP with the others, its customers.
 * iBGP runs between the IPv4 loopbacks and carries both families; IPv6 next hops are the link addresses, which OSPFv3
 * makes reachable.
 */
function birdConf(r: Router, routers: readonly Router[], announce: number[], mine: number[]): string {
  const ospf = [...(r.me === 3 ? [] : ['interface "eth3";']), ...(r.me === 3 || (r.me === 2 && routers.includes(R3)) ? ['interface "eth1";'] : [])];
  const up = r.me === 1 ? UPSTREAMS[0] : r.me === 2 ? UPSTREAMS[1] : null;
  const imp = r.me === 2 ? "import filter { bgp_local_pref = 200; accept; }" : "import all";
  const addrs = up && playerAddrs(up);
  const session = (name: string, peer: string, af: 4 | 6) => `protocol bgp ${name} { local as 64512; neighbor ${peer} as ${up!.asn}; ipv${af} { ${imp}; export filter announce; }; }`;
  const upstream = up && addrs ? `${session(`upstream_${up.label.toLowerCase()}`, addrs.peer4, 4)}\n${session(`upstream_${up.label.toLowerCase()}6`, addrs.peer6, 6)}` : "";
  const ibgp = routers
    .filter((o) => o !== r)
    .map((o) => `protocol bgp ibgp${o.me} { local as 64512; neighbor 203.0.113.${o.me} as 64512; source address 203.0.113.${r.me}; ipv4 { import all; export all; next hop self; }; ipv6 { import all; export all; next hop self; }; }`)
    .join("\n");
  return `router id 203.0.113.${r.me};
protocol device {}
protocol direct { ipv4; ipv6; interface "lo"; }
protocol static { ipv4; route 203.0.113.0/24 blackhole; }
protocol static static6 { ipv6; route 2001:db8:100::/48 blackhole; }
${announceWith(announce)}
${upstream}
protocol ospf v2 core { area 0 { ${ospf.join(" ")} interface "lo" { stub; }; }; }
protocol ospf v3 core6 { ipv6; area 0 { ${ospf.join(" ")} interface "lo" { stub; }; }; }
${ibgp}
${mine.map((x) => customerBird(x)).join("")}`;
}

/** A scripted player of one archetype; `day()` is one working day of it, ending with End day. */
export class Player {
  /** Customer id → the router port it was given when its cross-connect was ordered. */
  readonly at = new Map<string, { router: Router; iface: string }>();
  readonly cabled = new Set<string>();
  r3: "none" | "ordered" | "racked" = "none";
  private configured = "";
  private cables = 0;
  private renewed = new Set<string>();

  constructor(
    readonly g: GameEngine,
    readonly a: Archetype,
  ) {}

  private routers(): Router[] {
    return this.r3 === "racked" ? [R1, R2, R3] : [R1, R2];
  }

  /** Panel ports in use: cross-connects, cables and open cross-connect jobs. */
  private panelUse(): Map<string, Set<number>> {
    const v = this.g.dcView();
    const used = new Map<string, Set<number>>([
      ["p1", new Set()],
      ["p2", new Set()],
    ]);
    const mark = (p: { panel: string; port: number } | null) => p && used.get(p.panel)?.add(p.port);
    for (const x of v.dc.crossConnects) mark(x.panelPort);
    for (const c of v.dc.cables) for (const e of [c.a, c.b]) if (e.kind === "panel") mark(e);
    for (const t of v.tickets) if (!t.done && t.action.kind === "crossConnect") mark(t.action.panelPort);
    return used;
  }

  /** A free panel port whose neighbours are free too, so a one-port-over mistake never lands on a used port. */
  private static pick(used: Set<number>): number | null {
    for (let p = 3; p < PANEL_PORTS; p++) if (![p - 1, p, p + 1].some((q) => used.has(q))) return p;
    return null;
  }

  /** Free (router port, panel port) pairs, taken greedily. */
  private slots(): { router: Router; iface: string; panelPort: number }[] {
    const used = this.panelUse();
    const taken = new Set([...this.at.values()].map((x) => `${x.router.id}:${x.iface}`));
    const out: { router: Router; iface: string; panelPort: number }[] = [];
    for (const r of this.routers()) {
      for (const iface of r.ifaces) {
        if (taken.has(`${r.id}:${iface}`)) continue;
        const p = Player.pick(used.get(r.panel)!);
        if (p === null) break;
        used.get(r.panel)!.add(p);
        out.push({ router: r, iface, panelPort: p });
      }
    }
    return out;
  }

  private stock(): void {
    const v = this.g.dcView();
    const qty = (kind: "optic" | "cable") => v.dc.inventory.filter((l) => l.item.kind === kind).reduce((t, l) => t + l.qty, 0);
    if ((qty("optic") < 2 || qty("cable") < 2) && v.orders.every((o) => o.delivered)) this.g.order("city1", STOCK);
  }

  /** Customers that will need a port and have none yet, counting open quotes. */
  private waiting(): number {
    const b = this.g.businessView();
    const signed = b.customers.filter((c) => c.state !== "churned" && c.contract !== null && !this.at.has(c.id)).length;
    return signed + b.enquiries.filter((e) => e.state === "quoted" || e.state === "countered").length;
  }

  /** Demand already sold or quoted, in Mbps. */
  private sold(): number {
    const b = this.g.businessView();
    const quoted = b.enquiries.filter((e) => e.state === "quoted" || e.state === "countered").reduce((t, e) => t + e.demandMbps, 0);
    return quoted + b.customers.filter((c) => c.state !== "churned" && c.contract !== null).reduce((t, c) => t + c.demandMbps, 0);
  }

  private fits(e: Enquiry): boolean {
    return this.slots().length - this.waiting() > 0 && this.sold() + e.demandMbps <= TRANSIT_COMMIT_MBPS;
  }

  private sales(): void {
    const b = this.g.businessView();
    const allowed = this.a.sells || b.story < 3;
    for (const e of b.enquiries) {
      if (!allowed) break;
      if (e.state === "countered") this.g.acceptCounter(e.id);
      else if (e.state === "open" && (!this.a.fitOnly || this.fits(e))) {
        const rate = Math.round(marketRate(e.demandMbps) * this.a.price * 100) / 100;
        this.g.quote(e.id, { portMbps: 1000, commitMbps: e.demandMbps, commitRate: rate, burstRate: Math.round(rate * 130) / 100, termMonths: e.requestedTermMonths, deliveryDays: e.requestedDays });
      }
    }
  }

  /** Orders r3 when the ports run out; racks and links it to r2 once delivered. */
  private expand(): void {
    if (this.r3 === "none") {
      this.g.order("city1", R3_ORDER);
      this.r3 = "ordered";
      return;
    }
    if (this.r3 !== "ordered" || !this.g.dcView().dc.inventory.some((l) => l.item.kind === "device" && l.item.model === "r-medium" && l.qty > 0)) return;
    for (const a of [
      { kind: "install" as const, dev: "r3", model: "r-medium" as const, rack: "rack2", u: 30 },
      { kind: "power" as const, dev: "r3", psu: 0, feed: "A" as const },
      { kind: "power" as const, dev: "r3", psu: 1, feed: "B" as const },
      { kind: "insertOptic" as const, dev: "r2", port: "eth1", optic: "SFP+-10G-LR" as const },
      { kind: "insertOptic" as const, dev: "r3", port: "eth1", optic: "SFP+-10G-LR" as const },
      cable("r2r3", port("r2", "eth1"), port("r3", "eth1")),
    ])
      this.g.dcAct(a);
    this.g.writeFile("r3", "/etc/systemd/network/05-lo.network", net("lo", "203.0.113.3/32", "2001:db8:100::3/128"));
    this.g.writeFile("r3", "/etc/systemd/network/10-eth1.network", net("eth1", "10.0.23.1/31", "fd00:23::1/127"));
    this.g.writeFile("r2", "/etc/systemd/network/10-eth1.network", net("eth1", "10.0.23.0/31", "fd00:23::0/127"));
    this.r3 = "racked";
  }

  /** LOAs, cross-connects onto free panel ports, and cabling wherever they really landed. */
  provisioning(): void {
    for (const c of this.g.businessView().customers) {
      if (c.state === "churned") continue;
      if (c.stage === "signed") this.g.sendLoa(c.contract!);
      else if (c.stage === "loaSent" && !this.at.has(c.id)) {
        const slot = this.slots()[0];
        if (!slot) {
          if (this.a.expands) this.expand();
          continue;
        }
        this.at.set(c.id, { router: slot.router, iface: slot.iface });
        this.g.dcAct({ kind: "crossConnect", xc: `xc-cust-${c.id}`, panelPort: { panel: slot.router.panel, port: slot.panelPort } });
      } else if (c.stage === "xcOrdered" && this.at.has(c.id) && !this.cabled.has(c.id)) {
        const v = this.g.dcView();
        const landed = v.dc.crossConnects.find((x) => x.id === `xc-cust-${c.id}`)?.panelPort;
        const pending = v.tickets.some((t) => !t.done && t.action.kind === "crossConnect" && t.action.xc === `xc-cust-${c.id}`);
        const parts = v.dc.inventory.some((l) => l.item.kind === "optic" && l.qty > 0) && v.dc.inventory.some((l) => l.item.kind === "cable" && l.qty > 0);
        if (!landed || pending || !parts) continue;
        const { router, iface } = this.at.get(c.id)!;
        this.g.dcAct({ kind: "insertOptic", dev: router.id, port: iface, optic: "SFP+-10G-LR" });
        this.g.dcAct(cable(`cust${++this.cables}`, port(router.id, iface), panel(landed.panel, landed.port)));
        this.cabled.add(c.id);
      }
    }
    if (this.r3 === "ordered") this.expand();
  }

  /** Sessions and filters on every router, the as-set and the announcements, rewritten when the customer set changes. */
  configure(): void {
    const cs = this.g.businessView().customers.filter((c) => c.state !== "churned" && this.cabled.has(c.id) && ["cabled", "configured", "live"].includes(c.stage ?? ""));
    const key = `${this.r3}|${cs.map(n).join(",")}`;
    if (key === this.configured) return;
    this.configured = key;
    this.g.asSetSet(cs.map((c) => c.asn));
    const all = cs.map(n);
    const routers = this.routers();
    for (const r of routers) {
      const mine = cs.filter((c) => this.at.get(c.id)!.router === r);
      const files: Record<string, string> = { "/etc/bird/bird.conf": birdConf(r, routers, all, mine.map(n)) };
      for (const c of mine) files[`/etc/systemd/network/40-${this.at.get(c.id)!.iface}.network`] = customerNetwork(n(c), this.at.get(c.id)!.iface);
      apply(this.g, r.id, files);
    }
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

  /** One working day, then End day. The idle player stops working once the story's customer is live. */
  day(): void {
    const working = this.a.operates || this.g.businessView().story < 3;
    if (working) {
      this.stock();
      if (this.a.operates) this.renewals();
      this.sales();
      this.provisioning();
      this.configure();
      if (this.a.operates) this.tickets();
    }
    this.g.endDay();
  }
}

/** What a balance run measured. Dollars are rounded. */
export interface BalanceRun {
  archetype: ArchetypeName;
  seed: number;
  /** Cash at the end of each billing month (days 28, 56, …). */
  monthly: number[];
  cash: number;
  minCash: number;
  gameOver: boolean;
  /** Customer contracts signed, and customers live at the end. */
  signed: number;
  live: number;
  /** Customer invoices, and burst charges paid to the upstreams. */
  revenue: number;
  burst: number;
  /** Days with a link utilisation alert firing. */
  hotDays: number;
  grades: string[];
  reputation: number;
}

const MONTH = 28;

/** Plays `days` days from a new game: M1 and M2 by script, then the archetype's working days. */
export function play(archetype: ArchetypeName, seed: number, days = 336): BalanceRun {
  const g = m2Done(seed);
  const p = new Player(g, ARCHETYPES[archetype]);
  let hotDays = 0;
  while (g.view().day <= days && !g.view().gameOver) {
    p.day();
    if (g.monitorView().alerts.some((a) => a.rule === "link-utilisation" && a.state !== "resolved")) hotDays++;
  }
  const f = g.financeView();
  const balance = (day: number) => f.ledger.filter((e) => e.day <= day).reduce((t, e) => t + e.amount, 0);
  const monthly = Array.from({ length: Math.floor(days / MONTH) }, (_, i) => Math.round(balance((i + 1) * MONTH)));
  let running = 0;
  let minCash = Infinity;
  for (const e of f.ledger) {
    running += e.amount;
    minCash = Math.min(minCash, running);
  }
  const b = g.businessView();
  const customerBills = f.bills.filter((x) => x.party === "customer");
  return {
    archetype,
    seed,
    monthly,
    cash: Math.round(g.view().cash),
    minCash: Math.round(minCash),
    gameOver: g.view().gameOver,
    signed: f.contracts.filter((k) => k.party === "customer").length,
    live: b.customers.filter((c) => c.state === "live").length,
    revenue: Math.round(customerBills.reduce((t, x) => t + x.total, 0)),
    burst: Math.round(f.bills.filter((x) => x.party === "supplier").reduce((t, x) => t + x.lines.filter((l) => l.label.key === "bill.line.burst").reduce((u, l) => u + l.amount, 0), 0)),
    hotDays,
    grades: g.okrView().history.map((q) => q.grade),
    reputation: Math.round(b.reputation * 100) / 100,
  };
}

