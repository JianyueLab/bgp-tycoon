/**
 * Scripted players for the balance tests (M4 plan decision 9, M7 Task 5): what a cautious, an aggressive and a
 * careless player do each working day in open play, through the same engine calls as the desktop. The chapters
 * themselves are played by `story.ts`. Not used by the game.
 */
import { xcIdOf } from "../business/customers.ts";
import { decodeState } from "../codec.ts";
import type { Feed } from "../dc/index.ts";
import { KINDS, type Fault } from "../faults/index.ts";
import type { GameState, OrderLine } from "../state.ts";
import { marketRate } from "../business/sales.ts";
import { announceWith, customerBird, customerNetwork } from "../business/testkit.ts";
import type { Customer, Enquiry } from "../business/types.ts";
import { withLimits, withRov } from "../ch5/conf.ts";
import { SHARE_TARGET } from "../ix/story.ts";
import type { GameEngine } from "../engine.ts";
import { apply, cable, namesOf, panel, port } from "../playkit.ts";
import { loopback, playerAddrs } from "../world.ts";
import type { WorldNames } from "../world/names.ts";

export type ArchetypeName = "cautious" | "aggressive" | "careless";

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
  /** Plays chapters 4 to 7 from the guided-mode references (`story.ts`); otherwise stops after the M3 story. */
  story: boolean;
  /**
   * Does the chapters' judgement work well: every due-diligence finding, a correct incident review, cold potato,
   * and ROV and import limits on every customer signed after chapter 5.
   */
  careful: boolean;
  /** The acquisition offer as a share of the price the due-diligence report justifies; `ask`: the seller's price. */
  offer: number | "ask";
}

export const ARCHETYPES: Readonly<Record<ArchetypeName, Archetype>> = {
  cautious: { sells: true, price: 1, fitOnly: true, expands: true, operates: true, story: true, careful: true, offer: 1 },
  aggressive: { sells: true, price: 0.9, fitOnly: false, expands: true, operates: true, story: true, careful: true, offer: 0.85 },
  careless: { sells: true, price: 0.85, fitOnly: false, expands: false, operates: false, story: true, careful: false, offer: "ask" },
};

interface Router {
  id: string;
  me: 1 | 2 | 3;
  panel: string;
  /** Ports for customers. The second router's eth1 is meant for the third. */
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
const BIRD = "/etc/bird/bird.conf";
/** The import limit a careful player gives a customer signed after chapter 5: room for a few prefixes per family. */
export const CUSTOMER_LIMIT = 10;

/** Cash a careful player keeps when it buys the third router. */
export const EXPAND_RESERVE = 40_000;

const STOCK: OrderLine[] = [
  { item: { kind: "optic", optic: "SFP+-10G-LR" }, qty: 4 },
  { item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 4 },
];
const R3_ORDER: OrderLine[] = [
  { item: { kind: "device", model: "r-medium" }, qty: 1 },
  { item: { kind: "optic", optic: "SFP+-10G-LR" }, qty: 2 },
  { item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 1 },
];

const n = (c: Pick<Customer, "id">) => Number(c.id.slice(1));
const net = (iface: string, v4: string, v6: string) => `[Match]\nName=${iface}\n\n[Network]\nAddress=${v4}\nAddress=${v6}\n`;

/**
 * A router's bird.conf: statics and the announce filter, its upstream, OSPF and iBGP with the others, its customers.
 * iBGP runs between the IPv4 loopbacks and carries both families; IPv6 next hops are the link addresses, which OSPFv3
 * makes reachable.
 */
function birdConf(names: WorldNames, r: Router, routers: readonly Router[], announce: number[], mine: number[], link: string): string {
  const ospf = [...(r.me === 3 ? ['interface "eth1";'] : ['interface "eth3";']), ...(r.me === 2 && routers.some((o) => o.me === 3) ? [`interface "${link}";`] : [])];
  const up = r.me === 1 ? names.upstreams[0] : r.me === 2 ? names.upstreams[1] : null;
  const imp = r.me === 2 ? "import filter { bgp_local_pref = 200; accept; }" : "import all";
  const addrs = up && playerAddrs(up);
  const session = (name: string, peer: string, af: 4 | 6) => `protocol bgp ${name} { local as ${names.asn}; neighbor ${peer} as ${up!.asn}; ipv${af} { ${imp}; export filter announce; }; }`;
  const upstream = up && addrs ? `${session(up.id, addrs.peer4, 4)}\n${session(`${up.id}6`, addrs.peer6, 6)}` : "";
  const ibgp = routers
    .filter((o) => o !== r)
    .map((o) => ibgpBlock(names, r.me, o.me))
    .join("\n");
  return `router id ${loopback(names, r.me).v4};
protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol kernel { ipv6 { export all; }; }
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

/** iBGP from story router `me` to story router `peer` (or the second city's router, loopback 4), both families. */
const ibgpBlock = (names: WorldNames, me: number, peer: number) =>
  `protocol bgp ibgp${peer} { local as ${names.asn}; neighbor ${loopback(names, peer).v4} as ${names.asn}; source address ${loopback(names, me).v4}; ipv4 { import all; export all; next hop self; }; ipv6 { import all; export all; next hop self; }; }`;

/**
 * The IX part of a router's bird.conf: the `ix_in4`/`ix_in6` filters and the sessions named after the exchange
 * (`amix_rs1`, `amix_as47050`), as the chapter 4 references write them. Kept when the player rewrites the rest.
 */
function ixPart(names: WorldNames, conf: string | null): string {
  if (!conf) return "";
  const blocks: string[] = [];
  for (const m of conf.matchAll(new RegExp(`^(?:filter ix_in[46]|protocol bgp ${names.ix.short.toLowerCase()}_\\w+)\\b`, "gm"))) {
    const end = closing(conf, conf.indexOf("{", m.index));
    blocks.push(conf.slice(m.index, end + 1));
  }
  return blocks.length > 0 ? `\n${blocks.join("\n\n")}\n` : "";
}

/** Index of the brace closing the one at `open`. */
function closing(conf: string, open: number): number {
  let depth = 0;
  for (let i = open; i < conf.length; i++) {
    if (conf[i] === "{") depth++;
    else if (conf[i] === "}" && --depth === 0) return i;
  }
  return conf.length - 1;
}

/** `conf` without the block that starts at `head` (and the line break after it); unchanged without one. */
function withoutBlock(conf: string, head: string): string {
  const i = conf.indexOf(head);
  if (i < 0) return conf;
  const j = closing(conf, conf.indexOf("{", i)) + 1;
  return conf.slice(0, i) + conf.slice(conf[j] === "\n" ? j + 1 : j);
}

/** `conf` whose `filter announce` also accepts `nets`: a line for each one missing, before its final `reject;`. */
function withAnnounced(conf: string, nets: readonly string[]): string {
  const i = conf.indexOf("filter announce {");
  if (i < 0) return conf;
  const j = closing(conf, conf.indexOf("{", i));
  const block = conf.slice(i, j + 1);
  const missing = nets.filter((p) => !block.includes(`[ ${p} ]`));
  if (missing.length === 0) return conf;
  const at = i + block.lastIndexOf("reject;");
  return conf.slice(0, at) + missing.map((p) => `if net ~ [ ${p} ] then accept; `).join("") + conf.slice(at);
}

/** A scripted player of one archetype; `day()` is one working day of it, ending with End day. */
export class Player {
  /** Customer id → the router port it was given when its cross-connect was ordered. */
  readonly at = new Map<string, { router: Router; iface: string }>();
  readonly cabled = new Set<string>();
  r3: "none" | "ordered" | "racked" = "none";
  /** Capex requests the player sent the board. */
  capexRequests = 0;
  private configured = "";
  private cables = 0;
  private renewed = new Set<string>();
  /**
   * Once chapter 4 begins the chapters edit the routers' configs too, so the player stops rewriting whole files and
   * edits its own parts in place: customer sessions, the announce filter, the third router's iBGP and OSPF.
   */
  private inPlace = false;
  private snapshot: GameState | null = null;
  private r3Joined = false;
  /** The second router's port to the third. */
  private link = "eth1";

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

  /** Customers this player provisions: those of the home datacenter; the chapters look after the dual-homed one. */
  private static mine(c: Customer): boolean {
    return c.site === undefined && c.dual === undefined;
  }

  /** What `lines` cost in the catalogue. */
  private priceOf(lines: OrderLine[]): number {
    const catalogue = this.g.catalogue();
    return lines.reduce((t, l) => t + catalogue.find((e) => JSON.stringify(e.item) === JSON.stringify(l.item))!.priceUsd * l.qty, 0);
  }

  /**
   * Orders `lines` for `dc`. Above the board's capex limit it asks the board for the amount (once, while no request
   * is pending) and orders once approved; returns whether the order went in.
   */
  order(dc: string, lines: OrderLine[], reason: string): boolean {
    const b = this.g.boardView();
    const total = this.priceOf(lines);
    const approved = b.requests.some((r) => r.purpose === "order" && r.state === "approved" && r.used === null && r.expires !== null && r.expires >= this.g.view().day && r.amount >= total);
    if (b.capexLimit !== null && total > b.capexLimit && !approved) {
      if (!b.requests.some((r) => r.state === "pending") && this.g.view().cash >= total) {
        this.g.requestCapex(Math.ceil(total), reason);
        this.capexRequests++;
      }
      return false;
    }
    this.g.order(dc, lines);
    return true;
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

  /** Router ports someone else uses: an optic or a cable the player did not put there for a customer (IX, circuits). */
  private busyPorts(): Set<string> {
    const dc = this.g.dcView().dc;
    const busy = new Set<string>();
    for (const d of dc.devices) for (const p of d.ports) if (p.optic) busy.add(`${d.id}:${p.name}`);
    for (const c of dc.cables) for (const e of [c.a, c.b]) if (e.kind === "port") busy.add(`${e.dev}:${e.port}`);
    return busy;
  }

  /** Free (router port, panel port) pairs, taken greedily. */
  private slots(): { router: Router; iface: string; panelPort: number }[] {
    const used = this.panelUse();
    const taken = new Set([...this.at.values()].map((x) => `${x.router.id}:${x.iface}`));
    const busy = this.busyPorts();
    const out: { router: Router; iface: string; panelPort: number }[] = [];
    for (const r of this.routers()) {
      for (const iface of r.ifaces) {
        if (taken.has(`${r.id}:${iface}`) || busy.has(`${r.id}:${iface}`)) continue;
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
    if ((qty("optic") < 2 || qty("cable") < 2) && v.orders.every((o) => o.delivered)) this.order(this.names.site, STOCK, "Optics and patch cables for customer circuits");
  }

  /** Customers that will need a port and have none yet, counting open quotes. */
  private waiting(): number {
    const b = this.g.businessView();
    const signed = b.customers.filter((c) => Player.mine(c) && c.state !== "churned" && c.contract !== null && !this.at.has(c.id)).length;
    return signed + b.enquiries.filter((e) => e.state === "quoted" || e.state === "countered").length;
  }

  /** Demand already sold or quoted, in Mbps. */
  private sold(): number {
    const b = this.g.businessView();
    const quoted = b.enquiries.filter((e) => e.state === "quoted" || e.state === "countered").reduce((t, e) => t + e.demandMbps, 0);
    return quoted + b.customers.filter((c) => c.state !== "churned" && c.contract !== null).reduce((t, c) => t + c.demandMbps, 0);
  }

  /** Transit the player can sell without paying burst: its upstreams' commits, more once the IX carries its share. */
  private transitMbps(): number {
    const s = this.today();
    const ups = new Set([...s.names.upstreams.map((u) => u.id), ...(s.city2 ? [s.city2.upstream.id] : [])]);
    const commits = s.finance.contracts.filter((k) => k.party === "supplier" && k.device !== null && ups.has(k.device) && k.end >= s.day).reduce((t, k) => t + k.commitMbps, 0);
    return Math.round(commits / (s.ix.story >= 7 ? 1 - SHARE_TARGET : 1));
  }

  /** The third router can be bought: an expanding player without one, and a careful one only with cash to spare. */
  private canExpand(): boolean {
    return this.a.expands && this.r3 === "none" && (!this.a.fitOnly || this.g.view().cash >= this.priceOf(R3_ORDER) + EXPAND_RESERVE);
  }

  private fits(e: Enquiry): boolean {
    const room = this.slots().length + (this.canExpand() ? this.story[2].ifaces.length : 0) - this.waiting();
    return room > 0 && this.sold() + e.demandMbps <= this.transitMbps();
  }

  private sales(): void {
    const b = this.g.businessView();
    const allowed = this.a.sells || b.story < 3;
    for (const e of b.enquiries) {
      if (!allowed) break;
      const c = b.customers.find((x) => x.id === e.customer);
      if (c && !Player.mine(c)) continue;
      if (e.state === "countered") this.g.acceptCounter(e.id);
      else if (e.state === "open" && (!this.a.fitOnly || this.fits(e))) {
        const rate = Math.round(marketRate(e.demandMbps) * this.a.price * 100) / 100;
        this.g.quote(e.id, { portMbps: 1000, commitMbps: e.demandMbps, commitRate: rate, burstRate: Math.round(rate * 130) / 100, termMonths: e.requestedTermMonths, deliveryDays: e.requestedDays });
      }
    }
  }

  /** A chapter needs a port and every router port is taken: buy, rack and link the third router whatever the archetype. */
  rackForPort(reason: string): void {
    if (this.r3 !== "none") return this.expand();
    if (this.order(this.names.site, R3_ORDER, reason)) this.r3 = "ordered";
  }

  /** Orders the third router when the ports run out; racks and links it to the second once delivered. */
  private expand(): void {
    if (this.r3 === "none") {
      if (!this.canExpand()) return;
      if (this.order(this.names.site, R3_ORDER, "A third router: the customer ports are full")) this.r3 = "ordered";
      return;
    }
    if (this.r3 !== "ordered" || !this.g.dcView().dc.inventory.some((l) => l.item.kind === "device" && l.item.model === "r-medium" && l.qty > 0)) return;
    const [, r2, r3] = this.story;
    // The second router's eth1 unless a chapter took it: then another free port of it.
    const busy = this.busyPorts();
    const taken = new Set([...this.at.values()].map((x) => `${x.router.id}:${x.iface}`));
    const link = ["eth1", ...r2.ifaces].find((i) => !busy.has(`${r2.id}:${i}`) && !taken.has(`${r2.id}:${i}`));
    if (!link) return;
    this.link = link;
    const lo = loopback(this.names, 3);
    for (const a of [
      { kind: "install" as const, dev: r3.id, model: "r-medium" as const, rack: this.names.racks[1]!, u: 30 },
      { kind: "power" as const, dev: r3.id, psu: 0, feed: "A" as const },
      { kind: "power" as const, dev: r3.id, psu: 1, feed: "B" as const },
      { kind: "insertOptic" as const, dev: r2.id, port: link, optic: "SFP+-10G-LR" as const },
      { kind: "insertOptic" as const, dev: r3.id, port: "eth1", optic: "SFP+-10G-LR" as const },
      cable("r2r3", port(r2.id, link), port(r3.id, "eth1")),
    ])
      this.g.dcAct(a);
    this.g.writeFile(r3.id, "/etc/systemd/network/05-lo.network", net("lo", `${lo.v4}/32`, `${lo.v6}/128`));
    this.g.writeFile(r3.id, "/etc/systemd/network/10-eth1.network", net("eth1", "10.0.23.1/31", "fd00:23::1/127"));
    this.g.writeFile(r2.id, `/etc/systemd/network/10-${link}.network`, net(link, "10.0.23.0/31", "fd00:23::0/127"));
    this.r3 = "racked";
  }

  /**
   * LOAs, cross-connects onto free panel ports, and cabling wherever they really landed. The optic goes into the
   * router port with the cross-connect order, so the port is visibly taken (the chapters' references pick free
   * ports) before the cable arrives; without an optic in stock the port waits.
   */
  provisioning(): void {
    const opticInStock = () => this.g.dcView().dc.inventory.some((l) => l.item.kind === "optic" && l.item.optic === "SFP+-10G-LR" && l.qty > 0);
    for (const c of this.g.businessView().customers) {
      if (c.state === "churned" || !Player.mine(c)) continue;
      if (c.stage === "signed") this.g.sendLoa(c.contract!);
      else if (c.stage === "loaSent" && !this.at.has(c.id)) {
        const slot = this.slots()[0];
        if (!slot) {
          if (this.a.expands) this.expand();
          continue;
        }
        if (!opticInStock()) continue;
        this.g.dcAct({ kind: "insertOptic", dev: slot.router.id, port: slot.iface, optic: "SFP+-10G-LR" });
        this.at.set(c.id, { router: slot.router, iface: slot.iface });
        this.g.dcAct({ kind: "crossConnect", xc: xcIdOf(this.names, c), panelPort: { panel: slot.router.panel, port: slot.panelPort } });
      } else if (c.stage === "xcOrdered" && this.at.has(c.id) && !this.cabled.has(c.id)) {
        const v = this.g.dcView();
        const landed = v.dc.crossConnects.find((x) => x.id === xcIdOf(this.names, c))?.panelPort;
        const pending = v.tickets.some((t) => !t.done && t.action.kind === "crossConnect" && t.action.xc === xcIdOf(this.names, c));
        const { router, iface } = this.at.get(c.id)!;
        const optic = v.dc.devices.some((d) => d.id === router.id && d.ports.some((p) => p.name === iface && p.optic !== null));
        const parts = (optic || opticInStock()) && v.dc.inventory.some((l) => l.item.kind === "cable" && l.qty > 0);
        if (!landed || pending || !parts) continue;
        if (!optic) this.g.dcAct({ kind: "insertOptic", dev: router.id, port: iface, optic: "SFP+-10G-LR" });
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
    const s = decodeState(this.g.save());
    if (s.ix.story > 0) this.inPlace = true;
    // The chapters add members of their own (the dual-homed customer, the acquired customers): those stay.
    const managed = new Set(s.business.customers.filter((c) => this.at.has(c.id)).map((c) => c.asn));
    const kept = this.inPlace ? s.registry.asSet.members.filter((asn) => !managed.has(asn)) : [];
    this.g.asSetSet([...new Set([...kept, ...cs.map((c) => c.asn)])]);
    if (this.inPlace) {
      this.edit(s, cs);
      return;
    }
    const all = cs.map(n);
    const routers = this.routers();
    for (const r of routers) {
      const mine = cs.filter((c) => this.at.get(c.id)!.router === r);
      const conf = birdConf(this.names, r, routers, all, mine.map(n), this.link) + ixPart(this.names, this.g.readFile(r.id, BIRD));
      const files: Record<string, string> = { [BIRD]: conf };
      for (const c of mine) files[`/etc/systemd/network/40-${this.at.get(c.id)!.iface}.network`] = customerNetwork(n(c), this.at.get(c.id)!.iface);
      apply(this.g, r.id, files);
    }
  }

  /**
   * The in-place edit: sessions of customers gone are removed and new ones added on their router, every router's
   * announce filter gets the customers' prefixes; a careful player validates and limits the new sessions once the
   * chapter 5 work is on the router.
   */
  private edit(s: GameState, cs: Customer[]): void {
    if (this.r3 === "racked" && !this.r3Joined) this.joinR3(s);
    const nets = cs.flatMap((c) => [c.prefix4, c.prefix6]);
    const asns = new Set(cs.map((c) => c.asn));
    for (const r of this.routers()) {
      const old = this.g.readFile(r.id, BIRD) ?? "";
      let conf = old;
      for (const [id, at] of this.at) {
        if (at.router !== r || cs.some((c) => c.id === id)) continue;
        conf = withoutBlock(withoutBlock(conf, `protocol bgp cust_c${n({ id })}_6 {`), `protocol bgp cust_c${n({ id })} {`);
      }
      const files: Record<string, string> = {};
      for (const c of cs) {
        const at = this.at.get(c.id)!;
        if (at.router !== r || conf.includes(`protocol bgp cust_c${n(c)} {`)) continue;
        conf += customerBird(this.names, n(c));
        files[`/etc/systemd/network/40-${at.iface}.network`] = customerNetwork(n(c), at.iface);
      }
      conf = withAnnounced(conf, nets);
      if (this.a.careful && /\broa4\s+table\b/.test(conf)) conf = withRov(conf, []) ?? conf;
      if (this.a.careful && s.ch5.done.limits !== undefined) conf = withLimits(conf, (peerAs) => (asns.has(peerAs) ? CUSTOMER_LIMIT : null)) ?? conf;
      if (conf !== old) files[BIRD] = conf;
      if (Object.keys(files).length > 0) apply(this.g, r.id, files);
    }
  }

  /** The third router joins a network the chapters have edited: its own config, OSPF on r2's link, iBGP from every BIRD router. */
  private joinR3(s: GameState): void {
    this.r3Joined = true;
    const [r1, r2, r3] = this.story;
    const city = s.world.devices.find((d) => d.persona === "linux-bird" && s.city2 && d.id.endsWith(`.${s.city2.names.site}`));
    const ownIbgp = birdConf(this.names, r3, [r1, r2, r3], [], [], this.link) + (city ? `\n${ibgpBlock(this.names, 3, 4)}\n` : "");
    const roa = /\broa4\s+table\b/.test(this.g.readFile(r1.id, BIRD) ?? "");
    apply(this.g, r3.id, { [BIRD]: roa && this.a.careful ? (withRov(ownIbgp, []) ?? ownIbgp) : ownIbgp });
    for (const [dev, me] of [[r1.id, 1], [r2.id, 2], ...(city ? [[city.id, 4] as const] : [])] as const) {
      let conf = this.g.readFile(dev, BIRD) ?? "";
      if (!conf.includes("protocol bgp ibgp3 {")) conf += `\n${ibgpBlock(this.names, me, 3)}\n`;
      if (dev === r2.id && !conf.includes(`interface "${this.link}"`)) conf = conf.replaceAll("area 0 {", `area 0 { interface "${this.link}";`);
      apply(this.g, dev, { [BIRD]: conf });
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
        // At a remote site the removal and the insertion are separate remote hands jobs: once the failed one is out,
        // only the new one goes in.
        const slot = s.dc.devices.find((d) => d.id === dev)?.ports.find((x) => x.name === p);
        if (!slot) return;
        if (slot.optic) this.g.dcAct({ kind: "removeOptic", dev, port: p });
        this.g.dcAct({ kind: "insertOptic", dev, port: p, optic: slot.optic ?? "SFP+-10G-LR" });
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

  /** A working day's work without End day. A player outside the story and its operations stops once the story's customer is live. */
  work(): void {
    const working = this.a.operates || this.a.story || this.g.businessView().story < 3;
    if (!working) return;
    this.stock();
    if (this.a.operates) this.renewals();
    this.sales();
    this.provisioning();
    this.configure();
    if (this.a.operates) this.faults();
  }

  /** One working day, then End day. */
  day(): void {
    this.work();
    this.g.endDay();
    this.snapshot = null;
  }

  /** The game state this morning, decoded once a day (it does not see what the player did since). */
  today(): GameState {
    this.snapshot ??= decodeState(this.g.save());
    return this.snapshot;
  }
}
