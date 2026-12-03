/**
 * Scripted players for the balance tests (M4 plan decision 9): what a cautious, an aggressive and an idle player do
 * each working day, through the same engine calls as the desktop. Not used by the game.
 */
import { xcIdOf } from "../business/customers.ts";
import { decodeState } from "../codec.ts";
import type { Feed } from "../dc/index.ts";
import { KINDS, type Fault } from "../faults/index.ts";
import type { GameState } from "../state.ts";
import { marketRate } from "../business/sales.ts";
import { announceWith, customerBird, customerNetwork } from "../business/testkit.ts";
import type { Customer, Enquiry } from "../business/types.ts";
import type { GameEngine } from "../engine.ts";
import { apply, cable, m2Done, namesOf, panel, port } from "../playkit.ts";
import { loopback, playerAddrs } from "../world.ts";
import type { WorldNames } from "../world/names.ts";

export type ArchetypeName = "cautious" | "aggressive" | "idle";

export interface Archetype {
  /** Answers enquiries after the story's first customer is live (every archetype quotes the story's enquiry). */
  sells: boolean;
  /** Quoted commit rate as a share of the market rate. */
  price: number;
  /** Quotes only what fits the free ports and the upstream commits; otherwise every enquiry. */
  fitOnly: boolean;
  /** Buys an r-medium (the third router) when the ports run out. */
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
  id: string;
  me: 1 | 2 | 3;
  panel: string;
  /** Ports for customers. The second router's eth1 is kept for the third. */
  ifaces: readonly string[];
}

const eths = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `eth${from + i}`);
/** The story's routers in world `n`: the first two, and the third an expanding player racks. */
const storyRouters = (n: WorldNames): [Router, Router, Router] => [
  { id: n.routers[0]!, me: 1, panel: n.panels[0]!, ifaces: eths(4, 8) },
  { id: n.routers[1]!, me: 2, panel: n.panels[1]!, ifaces: eths(4, 8) },
  { id: n.routers[2]!, me: 3, panel: n.panels[1]!, ifaces: eths(2, 24) },
];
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
function birdConf(names: WorldNames, r: Router, routers: readonly Router[], announce: number[], mine: number[]): string {
  const ospf = [...(r.me === 3 ? [] : ['interface "eth3";']), ...(r.me === 3 || (r.me === 2 && routers.some((o) => o.me === 3)) ? ['interface "eth1";'] : [])];
  const up = r.me === 1 ? names.upstreams[0] : r.me === 2 ? names.upstreams[1] : null;
  const imp = r.me === 2 ? "import filter { bgp_local_pref = 200; accept; }" : "import all";
  const addrs = up && playerAddrs(up);
  const session = (name: string, peer: string, af: 4 | 6) => `protocol bgp ${name} { local as ${names.asn}; neighbor ${peer} as ${up!.asn}; ipv${af} { ${imp}; export filter announce; }; }`;
  const upstream = up && addrs ? `${session(up.id, addrs.peer4, 4)}\n${session(`${up.id}6`, addrs.peer6, 6)}` : "";
  const ibgp = routers
    .filter((o) => o !== r)
    .map((o) => `protocol bgp ibgp${o.me} { local as ${names.asn}; neighbor ${loopback(names, o.me).v4} as ${names.asn}; source address ${loopback(names, r.me).v4}; ipv4 { import all; export all; next hop self; }; ipv6 { import all; export all; next hop self; }; }`)
    .join("\n");
  return `router id ${loopback(names, r.me).v4};
protocol device {}
protocol direct { ipv4; ipv6; interface "lo"; }
protocol static { ipv4; route ${names.prefix4} blackhole; }
protocol static static6 { ipv6; route ${names.prefix6} blackhole; }
${announceWith(names, announce)}
${upstream}
protocol ospf v2 core { area 0 { ${ospf.join(" ")} interface "lo" { stub; }; }; }
protocol ospf v3 core6 { ipv6; area 0 { ${ospf.join(" ")} interface "lo" { stub; }; }; }
${ibgp}
${mine.map((x) => customerBird(names, x)).join("")}`;
}

/**
 * The IX part of a router's bird.conf: the `ix_in4`/`ix_in6` filters and the sessions named after the exchange
 * (`amix_rs1`, `amix_as47050`), as the chapter 4 references write them. Kept when the player rewrites the rest.
 */
function ixPart(names: WorldNames, conf: string | null): string {
  if (!conf) return "";
  const blocks: string[] = [];
  for (const m of conf.matchAll(new RegExp(`^(?:filter ix_in[46]|protocol bgp ${names.ix.short.toLowerCase()}_\\w+)\\b`, "gm"))) {
    let depth = 0;
    let i = conf.indexOf("{", m.index);
    for (; i < conf.length; i++) {
      if (conf[i] === "{") depth++;
      else if (conf[i] === "}" && --depth === 0) break;
    }
    blocks.push(conf.slice(m.index, i + 1));
  }
  return blocks.length > 0 ? `\n${blocks.join("\n\n")}\n` : "";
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

  private readonly names: WorldNames;
  private readonly story: [Router, Router, Router];

  constructor(
    readonly g: GameEngine,
    readonly a: Archetype,
  ) {
    this.names = namesOf(g);
    this.story = storyRouters(this.names);
  }

  private routers(): Router[] {
    const [r1, r2, r3] = this.story;
    return this.r3 === "racked" ? [r1, r2, r3] : [r1, r2];
  }

  /** Panel ports in use: cross-connects, cables and open cross-connect jobs. */
  private panelUse(): Map<string, Set<number>> {
    const v = this.g.dcView();
    const used = new Map<string, Set<number>>(this.names.panels.map((p) => [p, new Set<number>()]));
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
    if ((qty("optic") < 2 || qty("cable") < 2) && v.orders.every((o) => o.delivered)) this.g.order(this.names.site, STOCK);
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

  /** Orders the third router when the ports run out; racks and links it to the second once delivered. */
  private expand(): void {
    if (this.r3 === "none") {
      this.g.order(this.names.site, R3_ORDER);
      this.r3 = "ordered";
      return;
    }
    if (this.r3 !== "ordered" || !this.g.dcView().dc.inventory.some((l) => l.item.kind === "device" && l.item.model === "r-medium" && l.qty > 0)) return;
    const [, r2, r3] = this.story;
    const lo = loopback(this.names, 3);
    for (const a of [
      { kind: "install" as const, dev: r3.id, model: "r-medium" as const, rack: this.names.racks[1]!, u: 30 },
      { kind: "power" as const, dev: r3.id, psu: 0, feed: "A" as const },
      { kind: "power" as const, dev: r3.id, psu: 1, feed: "B" as const },
      { kind: "insertOptic" as const, dev: r2.id, port: "eth1", optic: "SFP+-10G-LR" as const },
      { kind: "insertOptic" as const, dev: r3.id, port: "eth1", optic: "SFP+-10G-LR" as const },
      cable("r2r3", port(r2.id, "eth1"), port(r3.id, "eth1")),
    ])
      this.g.dcAct(a);
    this.g.writeFile(r3.id, "/etc/systemd/network/05-lo.network", net("lo", `${lo.v4}/32`, `${lo.v6}/128`));
    this.g.writeFile(r3.id, "/etc/systemd/network/10-eth1.network", net("eth1", "10.0.23.1/31", "fd00:23::1/127"));
    this.g.writeFile(r2.id, "/etc/systemd/network/10-eth1.network", net("eth1", "10.0.23.0/31", "fd00:23::0/127"));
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
        this.g.dcAct({ kind: "crossConnect", xc: xcIdOf(this.names, c), panelPort: { panel: slot.router.panel, port: slot.panelPort } });
      } else if (c.stage === "xcOrdered" && this.at.has(c.id) && !this.cabled.has(c.id)) {
        const v = this.g.dcView();
        const landed = v.dc.crossConnects.find((x) => x.id === xcIdOf(this.names, c))?.panelPort;
        const pending = v.tickets.some((t) => !t.done && t.action.kind === "crossConnect" && t.action.xc === xcIdOf(this.names, c));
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
      const conf = birdConf(this.names, r, routers, all, mine.map(n)) + ixPart(this.names, this.g.readFile(r.id, "/etc/bird/bird.conf"));
      const files: Record<string, string> = { "/etc/bird/bird.conf": conf };
      for (const c of mine) files[`/etc/systemd/network/40-${this.at.get(c.id)!.iface}.network`] = customerNetwork(n(c), this.at.get(c.id)!.iface);
      apply(this.g, r.id, files);
    }
  }

  /**
   * Fault tickets, as a player who diagnoses them correctly would act: repairs its own DC faults, and raises a
   * ticket with the party responsible for anything else. The diagnosis itself is read from the state.
   */
  private faults(): void {
    if (!this.g.ticketsView().some((t) => t.type === "fault" && t.state !== "resolved")) return;
    const s = decodeState(this.g.save());
    for (const f of s.faults.faults) {
      const t = f.ticket ? s.business.tickets.find((x) => x.id === f.ticket) : undefined;
      if (f.state !== "active" || !t || t.state === "resolved") continue;
      try {
        this.fix(s, f, t.id);
      } catch {
        // Missing stock or a refused action: try again tomorrow.
      }
    }
  }

  private fix(s: GameState, f: Fault, ticket: string): void {
    const [dev, p] = f.port ? (f.port.split(":") as [string, string]) : ["", ""];
    switch (f.kind) {
      case "patch-unplugged":
        this.g.dcAct(cable(f.patch!.id, port(dev, p), f.patch!.far));
        return;
      case "optic-failed": {
        const optic = s.dc.devices.find((d) => d.id === dev)!.ports.find((x) => x.name === p)!.optic!;
        this.g.dcAct({ kind: "removeOptic", dev, port: p });
        this.g.dcAct({ kind: "insertOptic", dev, port: p, optic });
        return;
      }
      case "optic-degrade": {
        const old = s.dc.cables.find((c) => c.id === f.cable)!;
        this.g.dcAct({ kind: "uncable", cable: old.id });
        this.g.dcAct(cable(`${old.id}-new`, old.a, old.b));
        return;
      }
      case "pdu-trip": {
        const [rack, feed] = f.feed!.split(":") as [string, Feed];
        this.g.dcAct({ kind: "resetFeed", rack, feed });
        return;
      }
      default: {
        const party = KINDS[f.kind].owner === "customer" ? f.customer! : f.upstream!;
        if (this.g.supplierTickets().some((x) => x.party === party && x.state === "open")) return;
        this.g.raiseSupplierTicket(party, ticket, `Please check your side: ${ticket}`);
      }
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
      if (this.a.operates) this.faults();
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

