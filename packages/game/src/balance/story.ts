/**
 * Chapters 4 to 7 played by a balance player (M7 Task 5): each morning the next step of the running chapter, done the
 * way guided mode's level-3 references say, as the chapter tests play them. Judgement calls (the due-diligence
 * findings, the offer, the incident review, hot or cold potato) follow the archetype. Not used by the game.
 */
import { english } from "@bgp-tycoon/i18n";
import { marketRate } from "../business/sales.ts";
import { cast5 } from "../ch5/story.ts";
import { TIMELINE_ROWS } from "../ch5/review.ts";
import { decodeState } from "../codec.ts";
import type { DcAction } from "../dc/index.ts";
import type { GameEngine } from "../engine.ts";
import { halvesText } from "../faults/overlay.ts";
import { storyHint } from "../hints.ts";
import { ixFilters, ixSessions } from "../ix/hints.ts";
import { lanHost } from "../ix/index.ts";
import { freePanelPort, selectiveMember, suggestedPeers } from "../ix/story.ts";
import { apply, cable, panel, port, remoteHands, snippetFiles } from "../playkit.ts";
import type { GameState, OrderLine } from "../state.ts";
import type { Archetype, Player } from "./player.ts";

const BIRD = "/etc/bird/bird.conf";
const LR = { kind: "optic", optic: "SFP+-10G-LR" } as const;
const SMF = { kind: "cable", fibre: "SMF", lengthM: 3 } as const;
/** Cash a careful player keeps after paying its share of the acquisition. */
export const DEAL_RESERVE = 40_000;

/** Start and end (exclusive) of the block that starts at `head` in `conf`, braces balanced. */
function blockAt(conf: string, head: string): [number, number] {
  const i = conf.indexOf(head);
  if (i < 0) throw new Error(`no block ${head}`);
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

/** The chapter steps, one number per chapter (3 to 7): a change means a step was done. */
const progress = (s: GameState) => `${s.business.story}.${s.ix.story}.${s.ch5.step}.${s.ch6.step}.${s.ch7.step}`;

export class Story {
  /** Errors the references ran into (a config refused, an action not allowed), one per morning at most. */
  readonly errors: string[] = [];
  /** One-off actions done, by key. */
  private readonly did = new Set<string>();
  /** Chapter 6's dual-homed reference as it read when its home port was taken. */
  private dualRef: string | null = null;

  constructor(
    private readonly g: GameEngine,
    private readonly p: Player,
    private readonly a: Archetype,
    /** One working day of the player, End day included: what waiting inside a step costs. */
    private readonly day: () => void,
  ) {}

  /** This morning's chapter work: steps are done until one has to wait. */
  act(): void {
    let s = this.p.today();
    for (let i = 0; i < 6; i++) {
      const before = progress(s);
      try {
        this.step(s);
      } catch (e) {
        const msg = `day ${s.day} ${before}: ${(e as Error).message}`;
        if (this.errors.at(-1)?.replace(/^day \d+ /, "") !== msg.replace(/^day \d+ /, "")) this.errors.push(msg);
        return;
      }
      // The step numbers are plain JSON numbers: a bare parse tells whether to go on, which most mornings it does not.
      if (progress(JSON.parse(this.g.save()) as GameState) === before) return;
      s = decodeState(this.g.save());
    }
  }

  private once(key: string, f: () => void): void {
    if (this.did.has(key)) return;
    f();
    this.did.add(key);
  }

  private snippet(s: GameState, id: string): string {
    return english(storyHint(s, id).snippet);
  }

  private bird(dev: string): string {
    return this.g.readFile(dev, BIRD) ?? "";
  }

  /**
   * Puts an optic into a home router port at once, so nobody else takes the port. False while it cannot: no optic in
   * stock, or the port is cabled already.
   */
  private claim(dev: string, iface: string): boolean {
    const dc = decodeState(this.g.save()).dc;
    if (dc.cables.some((c) => [c.a, c.b].some((e) => e.kind === "port" && e.dev === dev && e.port === iface))) return false;
    if (dc.devices.find((d) => d.id === dev)?.ports.find((p) => p.name === iface)?.optic) return true;
    if (!dc.inventory.some((l) => l.item.kind === "optic" && l.item.optic === "SFP+-10G-LR" && l.qty > 0)) return false;
    this.g.dcAct({ kind: "insertOptic", dev, port: iface, optic: "SFP+-10G-LR" });
    return true;
  }

  private step(s: GameState): void {
    if (s.business.story < 5) return;
    if (s.ix.story > 0 && s.ix.story < 7) this.ch4(s);
    else if (s.ch5.step > 0 && s.ch5.step < 8) this.ch5(s);
    else if (s.ch6.step > 0 && s.ch6.step < 8) this.ch6(s);
    else if (s.ch7.step > 0 && s.ch7.step < 8) this.ch7(s);
  }

  // ---------------------------------------------------------------- chapter 4: join the IX

  private ch4(s: GameState): void {
    const n = s.names;
    const port0 = s.ix.port;
    switch (s.ix.story) {
      case 1: {
        const m = /Router\s+(\S+)\n\s+Port\s+(\S+)\n\s+Speed\s+(\S+)/.exec(this.snippet(s, "ix-apply"));
        if (!m) return this.p.rackForPort(`A third router: no free port for ${n.ix.short}`);
        this.g.ixApplyPort(m[1]!, m[2]!, m[3] as "10G");
        this.claim(m[1]!, m[2]!);
        return;
      }
      case 2: {
        const ixp = port0!;
        this.once("ix-xc", () => {
          const m = /(\S+) port (\d+): deliver (\S+) here/.exec(this.snippet(s, "ix-patch"))!;
          this.g.dcAct({ kind: "crossConnect", xc: ixp.xc, panelPort: { panel: m[1]!, port: Number(m[2]) } });
        });
        const landed = s.dc.crossConnects.find((x) => x.id === ixp.xc)?.panelPort;
        const pending = s.tickets.some((t) => !t.done && t.action.kind === "crossConnect" && t.action.xc === ixp.xc);
        if (!landed || pending || s.dc.cables.some((c) => c.id === "c-ix")) return;
        if (!s.dc.inventory.some((l) => l.item.kind === "cable" && l.qty > 0) || !this.claim(ixp.dev, ixp.iface)) return;
        this.g.dcAct({ kind: "cable", id: "c-ix", a: { kind: "port", dev: ixp.dev, port: ixp.iface }, b: { kind: "panel", ...landed }, fibre: "SMF", lengthM: 3 });
        return;
      }
      case 3:
        for (const [dev, f] of Object.entries(snippetFiles(this.g, this.snippet(s, "ix-rs")))) apply(this.g, dev, f);
        return;
      case 4: {
        this.once("ix-ask", () => {
          for (const m of [...suggestedPeers(s), selectiveMember(s)!]) this.g.ixRequestPeering(m.asn);
        });
        if (this.g.ixView().requests.some((r) => r.status === "pending")) return;
        for (const [dev, f] of Object.entries(snippetFiles(this.g, this.snippet(s, "ix-bilateral")))) apply(this.g, dev, f);
        return;
      }
      case 5: {
        const dev = port0!.dev;
        apply(this.g, dev, { [BIRD]: this.bird(dev).replace(ixFilters(n), ixFilters(n, 300)) });
        return;
      }
      default: {
        // 6: the share has to hold for a few days. Members still over transit, as the share reference lists them,
        // are asked to peer; those that accept get sessions like the bilateral reference's.
        for (const m of this.snippet(s, "ix-share").matchAll(/\(AS(\d+)\): over transit: request peering$/gm)) {
          this.once(`ix-ask:${m[1]}`, () => this.g.ixRequestPeering(Number(m[1])));
        }
        const dev = port0!.dev;
        const old = this.bird(dev);
        let conf = old;
        for (const r of this.g.ixView().requests.filter((x) => x.direction === "out" && x.status === "accepted")) {
          const m = n.ix.members.find((x) => x.asn === r.asn);
          const name = `${n.ix.short.toLowerCase()}_as${r.asn}`;
          if (m && !m.routeServer && !conf.includes(`protocol bgp ${name} {`)) conf += `\n${ixSessions(n, name, lanHost(n, m.host), m.asn)}\n`;
        }
        if (conf !== old) apply(this.g, dev, { [BIRD]: conf });
        return;
      }
    }
  }

  // ---------------------------------------------------------------- chapter 5: the big incident

  private ch5(s: GameState): void {
    const p = cast5(s)!;
    switch (s.ch5.step) {
      case 1: {
        const ref = this.snippet(s, "ch5-confirm");
        this.g.shell(/ssh (\S+)/.exec(ref)![1]!, "t", `traceroute ${/traceroute (\S+)/.exec(ref)![1]!}`);
        return;
      }
      case 2:
        for (const r of this.snippet(s, "ch5-roa").matchAll(/^\s+(\S+)\s+max length (\d+)\s+AS(\d+)$/gm)) this.g.roaAdd(r[1]!, Number(r[2]), Number(r[3]));
        return;
      case 3:
        for (const [dev, f] of Object.entries(snippetFiles(this.g, this.snippet(s, "ch5-rov")))) apply(this.g, dev, f);
        return;
      case 4: {
        // One ticket per problem; the upstream takes one open ticket at a time.
        const open = this.g.supplierTickets().some((t) => t.party === p.u.id && t.state === "open");
        if (!this.did.has("ch5-hijack")) {
          if (open) return;
          this.g.raiseSupplierTicket(p.u.id, null, `AS${p.hijacker.asn} announces ${halvesText(p.c.prefix4).join(", ")}`);
          this.did.add("ch5-hijack");
          return;
        }
        if (open || s.faults.faults.find((f) => f.id === s.ch5.hijack)?.state === "active") return;
        this.g.raiseSupplierTicket(p.u.id, null, `AS${p.leaker.asn} leaks more-specifics`);
        return;
      }
      case 5:
        for (const [dev, f] of Object.entries(snippetFiles(this.g, this.snippet(s, "ch5-limits")))) apply(this.g, dev, f);
        return;
      case 6:
        // The RFO arrives the working day after the last fix.
        return;
      default: {
        const t = s.ch5.times!;
        const at = { day: s.day, minute: 0 };
        this.g.submitReview(
          this.a.careful
            ? {
                causes: ["hijack", "leak"],
                timeline: Object.fromEntries(TIMELINE_ROWS.map((row) => [row, t[row] ?? at])),
                actions: ["roa", "rov", "ticket", "limits"],
                improvements: ["keepRov", "roaOnProvision", "limitsEverywhere", "alerting", "upstreamFilters"],
                summary: "A hijack and a leak through the same upstream.",
              }
            : { causes: ["hijack"], timeline: { hijackStart: t.hijackStart, leakStart: t.hijackStart, hijackEnd: at, leakEnd: at }, actions: ["ticket", "compete"], improvements: ["keepRov"], summary: "" },
        );
      }
    }
  }

  // ---------------------------------------------------------------- chapter 6: second city

  /** Orders `lines` once (through the board when it is above the capex limit); true once ordered. */
  private ordered(key: string, dc: string, lines: OrderLine[], reason: string): boolean {
    if (this.did.has(key)) return true;
    if (!this.p.order(dc, lines, reason)) return false;
    this.did.add(key);
    return true;
  }

  private ch6(s: GameState): void {
    const n = s.names;
    const city = s.city2!;
    const cn = city.names;
    const dual = s.business.customers.find((c) => c.id === s.ch6.customer)!;
    const enquiry = s.business.enquiries.find((e) => e.customer === dual.id);
    if (enquiry?.state === "open" && !this.did.has("ch6-quote")) {
      const rate = Math.round(marketRate(enquiry.demandMbps) * 85) / 100;
      this.g.quote(enquiry.id, { portMbps: 1000, commitMbps: enquiry.demandMbps, commitRate: rate, burstRate: Math.round(rate * 130) / 100, termMonths: enquiry.requestedTermMonths, deliveryDays: enquiry.requestedDays });
      this.did.add("ch6-quote");
    }
    if (enquiry?.state === "countered") this.g.acceptCounter(enquiry.id);
    if (dual.contract && dual.stage === "signed" && s.ch6.step >= 2) this.g.sendLoa(dual.contract);
    const r2 = /install (\S+) in (\S+), U20/.exec(this.snippet(s, "city-gear"))!;
    const router = r2[1]!;
    const carrier = [...city.carriers].sort((a, b) => a.leadDays - b.leadDays)[0]!;
    switch (s.ch6.step) {
      case 1: {
        const gear = this.ordered("ch6-gear", cn.site, [{ item: { kind: "device", model: "r-small" }, qty: 1 }, { item: LR, qty: 4 }, { item: SMF, qty: 4 }], `A router for ${cn.city}`);
        const home = this.ordered("ch6-home", n.site, [{ item: LR, qty: 4 }, { item: SMF, qty: 4 }], `Optics for the ${cn.city} circuit`);
        if (!gear || !home || !s.orders.every((o) => o.delivered)) return;
        const dev = s.dc.devices.find((d) => d.id === router);
        if (!dev?.rack) {
          if (!s.tickets.some((t) => !t.done && t.action.kind === "install")) this.g.dcAct({ kind: "install", dev: router, model: "r-small", rack: r2[2]!, u: 20 });
          return;
        }
        this.once("ch6-power", () =>
          remoteHands(
            this.g,
            router,
            [
              { kind: "power", dev: router, psu: 0, feed: "A" },
              { kind: "power", dev: router, psu: 1, feed: "B" },
            ],
            this.day,
          ),
        );
        return;
      }
      case 2:
        this.g.carrierOrder(carrier.short, "10G");
        return;
      case 3: {
        const circuit = city.circuits[0]!;
        const pa = s.dc.crossConnects.find((x) => x.id === circuit.xcA)?.panelPort;
        const pb = s.dc.crossConnects.find((x) => x.id === circuit.xcB)?.panelPort;
        if (!pa || !pb) return;
        this.once("ch6-core", () => {
          const core = this.snippet(s, "city-core");
          const [home, homePort] = /optic SFP\+-10G-LR in (\S+) (\S+), cable/.exec(core)!.slice(1) as [string, string];
          const cityPort = new RegExp(`optic SFP\\+-10G-LR in ${router.replaceAll(".", "\\.")} (\\S+), cable`).exec(core)![1]!;
          const files = snippetFiles(this.g, core);
          const ospfLine = /inside area 0 of protocol ospf\n(.*)\n/.exec(core)![1]!;
          if (!this.claim(home, homePort)) throw new Error(`no optic for ${home} ${homePort}`);
          this.g.dcAct(cable("lh1a", port(home, homePort), panel(pa.panel, pa.port)));
          remoteHands(
            this.g,
            router,
            [
              { kind: "insertOptic", dev: router, port: cityPort, optic: "SFP+-10G-LR" },
              cable("lh1b", port(router, cityPort), panel(pb.panel, pb.port)),
              { kind: "insertOptic", dev: router, port: city.upstream.playerIface, optic: "SFP+-10G-LR" },
              cable("upC", port(router, city.upstream.playerIface), panel(cn.panels[0]!, 1)),
            ],
            this.day,
          );
          files[home]![BIRD] = (files[home]![BIRD] ?? this.bird(home)).replace("area 0 {", `area 0 { ${ospfLine}`);
          for (const [dev, f] of Object.entries(files)) apply(this.g, dev, f);
        });
        return;
      }
      case 4:
        for (const [dev, f] of Object.entries(snippetFiles(this.g, this.snippet(s, "city-upstream")))) apply(this.g, dev, f);
        return;
      case 5:
        this.dual(s, router);
        return;
      case 6:
        if (this.a.careful) this.coldPotato(s, router);
        else {
          const u = city.upstream;
          const hot = /replace the \S+ sessions\n([\s\S]*?)\n\nCold potato/.exec(this.snippet(s, "city-potato"))![1]!;
          const withoutV6 = replaceBlock(this.bird(router), `protocol bgp ${u.id}6 {`, "");
          apply(this.g, router, { [BIRD]: replaceBlock(withoutV6, `protocol bgp ${u.id} {`, hot) });
        }
        return;
      default: {
        // 7: the cut. Tell the carrier once the circuit is down.
        const c = city.circuits.find((x) => x.id === s.ch6.drill?.circuit);
        if (!c || this.did.has("ch6-ticket")) return;
        if (this.g.supplierTickets().some((t) => t.party === c.carrier && t.state === "open")) return;
        this.g.raiseSupplierTicket(c.carrier, null, `Circuit ${c.id} down, loss of light at both ends`);
        this.did.add("ch6-ticket");
      }
    }
  }

  /** Step 5: the dual-homed customer's two circuits, sessions on both legs, its prefixes announced everywhere. */
  private dual(s: GameState, router: string): void {
    const n = s.names;
    const cn = s.city2!.names;
    const dual = s.business.customers.find((c) => c.id === s.ch6.customer)!;
    const xcs = s.dc.crossConnects.filter((x) => x.to === `customer:${dual.id}` || x.to === `customer:${dual.id}:b`);
    const xcA = xcs.find((x) => x.dc === n.site);
    const xcB = xcs.find((x) => x.dc === cn.site);
    if (!xcA || !xcB) return;
    // The reference names the first free home port; once the optic is in, it would name the next one. Keep it.
    if (this.dualRef === null) {
      const ref = this.snippet(s, "city-dual");
      const [dev, iface] = /optic SFP\+-10G-LR in (\S+) (\S+) and in/.exec(ref)!.slice(1) as [string, string];
      if (!this.claim(dev, iface)) return;
      this.dualRef = ref;
    }
    const dualRef = this.dualRef;
    const [legHome, legPort] = /optic SFP\+-10G-LR in (\S+) (\S+) and in/.exec(dualRef)!.slice(1) as [string, string];
    const pending = (id: string) => s.tickets.some((t) => !t.done && t.action.kind === "crossConnect" && t.action.xc === id);
    if (!xcA.panelPort && !pending(xcA.id)) this.g.dcAct({ kind: "crossConnect", xc: xcA.id, panelPort: freePanelPort(s, legHome) });
    if (!xcB.panelPort && !pending(xcB.id)) this.g.dcAct({ kind: "crossConnect", xc: xcB.id, panelPort: { panel: cn.panels[1]!, port: 12 } });
    if (!xcA.panelPort || !xcB.panelPort || pending(xcA.id) || pending(xcB.id)) return;
    this.once("ch6-dual", () => {
      this.g.dcAct(cable("dualA", port(legHome, legPort), panel(xcA.panelPort!.panel, xcA.panelPort!.port)));
      remoteHands(this.g, router, [{ kind: "insertOptic", dev: router, port: "eth2", optic: "SFP+-10G-LR" }, cable("dualB", port(router, "eth2"), panel(xcB.panelPort!.panel, xcB.panelPort!.port))], this.day);
      const now = decodeState(this.g.save());
      this.g.asSetSet([...now.registry.asSet.members, dual.asn]);
      const announce = /filter announce \{[\s\S]*?\n\}/.exec(this.snippet(now, "city-dual"))![0];
      const files = snippetFiles(this.g, dualRef);
      for (const dev of [...new Set([...n.routers.filter((r) => now.world.devices.some((d) => d.id === r)), router])]) {
        const f = files[dev] ?? {};
        apply(this.g, dev, { ...f, [BIRD]: replaceBlock(f[BIRD] ?? this.bird(dev), "filter announce {", announce) });
      }
    });
  }

  /** Step 6, careful: cold potato by MED towards the dual-homed customer, lower on the home leg. */
  private coldPotato(s: GameState, router: string): void {
    const text = this.snippet(s, "city-potato");
    const near = /filter med_near \{[^\n]*\}/.exec(text)![0];
    const far = /filter med_far \{[^\n]*\}/.exec(text)![0];
    const homeSession = /above protocol bgp (cust_c\d+)$/m.exec(text)![1]!;
    const citySession = /above protocol bgp (cust_c\d+_b)$/m.exec(text)![1]!;
    const home = s.world.devices.find((d) => this.bird(d.id).includes(`protocol bgp ${homeSession} {`))!.id;
    for (const [dev, session, filter, name] of [[home, homeSession, near, "med_near"], [router, citySession, far, "med_far"]] as const) {
      const conf = this.bird(dev);
      const head = `protocol bgp ${session} {`;
      const block = conf.slice(...blockAt(conf, head));
      apply(this.g, dev, { [BIRD]: replaceBlock(conf, head, `${filter}\n${block.replace(/ipv4 \{(.*?)export all;/, `ipv4 {$1export filter ${name};`)}`) });
    }
  }

  // ---------------------------------------------------------------- chapter 7: the acquisition

  /** What the player types on a vendor-x router: one line at a time, failing on any error. */
  private cli(dev: string, lines: string[]): void {
    for (const l of lines) {
      const out = this.g.shell(dev, "t", l).output;
      if (/error|syntax|not supported|unknown command|missing/i.test(out)) throw new Error(`${dev} ${l}: ${out}`);
    }
  }

  /** The vendor-x blocks of a snippet (`# <dev>: configure` up to a blank line), typed in configuration mode. */
  private typeVx(text: string): void {
    for (const block of text.split("\n\n")) {
      const m = /^# (\S+): configure\n([\s\S]*)$/.exec(block.trim());
      if (m) this.cli(m[1]!, ["configure", ...m[2]!.split("\n"), "exit"]);
    }
  }

  private ch7(s: GameState): void {
    const a = s.acq!;
    const T = a.names.asn;
    const P = s.registry.asn;
    switch (s.ch7.step) {
      case 1:
        this.g.submitReport({ findings: this.a.careful ? [...new Set(a.flaws.map((f) => f.kind))] : [], notes: {} });
        return;
      case 2:
        this.offer();
        return;
      case 3:
        this.interconnect(s);
        return;
      case 4: {
        const ref = this.snippet(s, "ch7-local-as");
        this.typeVx(ref);
        const home = /^# (\S+): in \/etc\/bird\/bird\.conf, replace protocol bgp/m.exec(ref)![1]!;
        const [v4, v6] = /replace protocol bgp \S+ and \S+\n([\s\S]*)$/.exec(ref)![1]!.split("\n\n") as [string, string];
        let conf = replaceBlock(this.bird(home), `protocol bgp acq_${a.names.site} {`, v4);
        conf = replaceBlock(conf, `protocol bgp acq_${a.names.site}_6 {`, v6);
        apply(this.g, home, { [BIRD]: conf });
        return;
      }
      case 5: {
        const ref = this.snippet(s, "ch7-backbone");
        const ospfLine = /inside area 0 of protocol ospf\n(.*)\n/.exec(ref)![1]!;
        const files = snippetFiles(this.g, ref);
        const home = this.homeOf(s);
        files[home]![BIRD] = (files[home]![BIRD] ?? this.bird(home)).replace("area 0 {", `area 0 { ${ospfLine}`);
        for (const [dev, f] of Object.entries(files)) apply(this.g, dev, f);
        this.typeVx(ref);
        return;
      }
      case 6: {
        const ref = this.snippet(s, "ch7-prefixes");
        this.once("ch7-prefixes", () => {
          for (const [prefix, len] of [[a.names.prefix4, 22], [a.names.prefix6, 32]] as const) {
            if (!s.registry.roas.some((r) => r.prefix === prefix && r.asn === P)) this.g.roaAdd(prefix, len, P);
            if (!s.registry.routes.some((r) => r.prefix === prefix && r.origin === P)) this.g.routeAdd(prefix, P);
          }
          this.g.asSetSet([...new Set([...s.registry.asSet.members, ...a.customers.map((c) => c.asn)])]);
          const [, devs, announce] = /^# (.+): in \/etc\/bird\/bird\.conf, replace filter announce\n(filter announce \{[\s\S]*?\n\})/m.exec(ref)!;
          for (const dev of devs!.split(", ")) apply(this.g, dev, { [BIRD]: replaceBlock(this.bird(dev), "filter announce {", announce!) });
          this.did.add(`ch7-day:${s.day}`);
        });
        // The next morning the old AS's objects and the old transit go.
        if (this.did.has(`ch7-day:${s.day}`)) return;
        for (const r of s.registry.roas.filter((x) => x.asn === T)) this.g.roaRemove(r.prefix, r.maxLen, r.asn);
        for (const r of s.registry.routes.filter((x) => x.origin === T)) this.g.routeRemove(r.prefix, r.origin);
        this.once("ch7-transit", () => this.typeVx(/The next morning:\n([\s\S]*)$/.exec(ref)![1]!));
        return;
      }
      default: {
        // 7: the old AS back to the registry, notice on their upstream contract.
        if (this.g.rirAsns().some((x) => x.asn === T)) this.g.asnReturn(T);
        for (const id of this.g.financeView().noticeable) this.g.giveNotice(id);
      }
    }
  }

  /** Our router on the interconnect, from the references. */
  private homeOf(s: GameState): string {
    return /optic SFP\+-10G-LR in (\S+) (\S+), cable/.exec(this.snippet(s, "ch7-interconnect"))![1]!;
  }

  /**
   * Step 2: the offer. Careful players pay what the report justifies (the cautious) or open below it (the aggressive);
   * the careless pay the asking price. A counter is accepted; after a walk-away the asking price is paid. The cash
   * share keeps a reserve (careful players) and the rest is borrowed; above the capex limit the board is asked first.
   */
  private offer(): void {
    const d = this.g.dealView()!;
    if (d.phase !== "negotiating") return;
    const last = d.rounds.at(-1);
    const opening = this.a.offer === "ask" || last?.answer === "counter" || d.walks > 0 ? d.ask : Math.round((d.fair! * this.a.offer) / 1000) * 1000;
    const price = Math.min(d.ask, opening);
    const maxLoan = Math.floor(price * d.loan.share);
    const reserve = this.a.careful ? DEAL_RESERVE : 0;
    // The careless and the aggressive borrow all the bank lends; the cautious only what the reserve needs.
    const loan = this.a.offer === 1 ? Math.min(maxLoan, Math.max(0, price - (d.cash - reserve))) : maxLoan;
    if (price - loan > d.cash - (this.a.offer === 1 ? reserve : 0)) return;
    if (d.capexLimit !== null && price > d.capexLimit && (d.approved ?? 0) < price) {
      if (!this.g.boardView().requests.some((r) => r.state === "pending")) {
        this.g.requestCapex(price, `The acquisition of ${d.name}`, "deal");
        this.p.capexRequests++;
      }
      return;
    }
    this.g.makeOffer(price, { cash: price - loan, loan });
  }

  /** Step 3: optics at both ends, the quickest carrier's circuit, both ends patched, addresses and eBGP. */
  private interconnect(s: GameState): void {
    const a = s.acq!;
    const n = a.names;
    const city = s.city2!;
    const carrier = [...city.carriers].sort((x, y) => x.leadDays - y.leadDays)[0]!;
    if (!/optic SFP\+-10G-LR in (\S+) (\S+), cable/.test(this.snippet(s, "ch7-interconnect"))) return this.p.rackForPort(`A third router: no free port for the ${n.name} interconnect`);
    const theirs = this.ordered("ch7-acq", n.site, [{ item: LR, qty: 2 }, { item: SMF, qty: 2 }], `Optics at ${n.name}`);
    const ours = this.ordered("ch7-home", s.names.site, [{ item: LR, qty: 2 }, { item: SMF, qty: 2 }], `Optics for the ${n.name} interconnect`);
    if (!theirs || !ours) return;
    this.once("ch7-circuit", () => this.g.carrierOrder(carrier.short, "10G", "home-acq"));
    const circuit = decodeState(this.g.save()).city2!.circuits.find((c) => c.route === "home-acq");
    const pa = circuit && s.dc.crossConnects.find((x) => x.id === circuit.xcA)?.panelPort;
    const pb = circuit && s.dc.crossConnects.find((x) => x.id === circuit.xcB)?.panelPort;
    if (!pa || !pb || !s.orders.every((o) => o.delivered)) return;
    this.once("ch7-patch", () => {
      const e1 = a.routers[0]!.id;
      const ref = this.snippet(s, "ch7-interconnect");
      const [home, homePort] = /optic SFP\+-10G-LR in (\S+) (\S+), cable/.exec(ref)!.slice(1) as [string, string];
      if (!this.claim(home, homePort)) throw new Error(`no optic for ${home} ${homePort}`);
      this.g.dcAct(cable("acq1a", port(home, homePort), panel(pa.panel, pa.port)));
      const acts: DcAction[] = [{ kind: "insertOptic", dev: e1, port: "xe-0/0/45", optic: "SFP+-10G-LR" }, cable("acq1b", port(e1, "xe-0/0/45"), panel(pb.panel, pb.port))];
      remoteHands(this.g, e1, acts, this.day);
      const now = decodeState(this.g.save());
      for (const [dev, f] of Object.entries(snippetFiles(this.g, this.snippet(now, "ch7-interconnect")))) apply(this.g, dev, f);
      this.typeVx(this.snippet(now, "ch7-interconnect"));
    });
  }
}
