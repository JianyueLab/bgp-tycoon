/** Guided-mode hints for chapter 7: the approach, manual links and a reference in this world's names. */
import { tx } from "@bgp-tycoon/i18n";
import { ACQ_USER, dataRoomSite } from "../acq/index.ts";
import { capexLimit } from "../board/index.ts";
import { ebgpSessions } from "../ch5/checks.ts";
import { quotesOf } from "../city/carrier.ts";
import { allUpstreams } from "../city/index.ts";
import { LOAN_SHARE } from "../deal/index.ts";
import type { StoryHint } from "../hints.ts";
import { noFreePortHint } from "../ix/story.ts";
import type { GameState } from "../state.ts";
import { loopback } from "../world.ts";
import { ACQ_LH_PORT, acqOf, announceWithAcq, homeEnd, homeNetwork, homeOspf, ibgpTo, linkProto, linkSessions, ownLoopback, vxBackbone, vxBlock, vxInterconnect, vxLocalAs, withRrClients, type AcqLike } from "./conf.ts";

/** The acquired routers' ids, first and second. */
const routers = (a: AcqLike): [string, string] => [a.routers[0]!.id, a.routers[1]!.id];

/** Panel ports of the first circuit to the acquired site, at our end and theirs, once ordered. */
function circuitPanels(s: GameState): { a: string; b: string } {
  const c = s.city2?.circuits.find((x) => x.route !== "city");
  const at = (id: string | undefined) => {
    const p = s.dc.crossConnects.find((x) => x.id === id)?.panelPort;
    return p ? `${p.panel} port ${p.port}` : "?";
  };
  return { a: at(c?.xcA), b: at(c?.xcB) };
}

/** Our BIRD routers with a session to an upstream (the second city's too). */
function upstreamRouters(s: GameState): string[] {
  const ups = new Set(allUpstreams(s).map((u) => u.asn));
  return s.world.devices.filter((d) => d.persona === "linux-bird" && ebgpSessions(s, d.id).some((x) => ups.has(x.peerAs))).map((d) => d.id);
}

/** The quickest carrier to the acquired site from home, by lead time (the same carriers sell every route). */
function quickest(s: GameState): { site: string; name: string; days: number } | null {
  const city = s.city2;
  if (!city) return null;
  const k = [...city.carriers].sort((x, y) => x.leadDays - y.leadDays)[0]!;
  return { site: `portal.${k.domain}`, name: k.name, days: quotesOf(city, k)[0]!.leadDays };
}

export const CH7_HINTS: Record<string, (s: GameState) => StoryHint> = {
  "ch7-diligence": (s) => {
    const a = acqOf(s);
    const [e1, e2] = routers(a);
    return {
      approach: tx("hint.ch7-diligence", { target: a.names.name, site: dataRoomSite(a), user: ACQ_USER, edge1: e1, edge2: e2 }),
      manual: ["due-diligence.md#the-data-room", "due-diligence.md#logging-into-their-routers", "due-diligence.md#what-to-look-for", "acquisitions.md#the-report"],
      snippet: tx("hint.snippet.ch7-diligence", { site: dataRoomSite(a), user: ACQ_USER, edge1: e1, edge2: e2, prefix4: a.names.prefix4, prefix6: a.names.prefix6 }),
    };
  },
  "ch7-offer": (s) => {
    const a = acqOf(s);
    const limit = capexLimit(s);
    return {
      approach: tx("hint.ch7-offer", { target: a.names.name, share: Math.round(LOAN_SHARE * 100) }),
      manual: ["acquisitions.md#offers", "acquisitions.md#financing", "board.md", "app-finance.md"],
      snippet: tx("hint.snippet.ch7-offer", { target: a.names.name, limit: limit === null ? "none" : "some", amount: limit ?? 0, share: Math.round(LOAN_SHARE * 100), cash: s.cash }),
    };
  },
  "ch7-interconnect": (s) => {
    const a = acqOf(s);
    const [e1] = routers(a);
    const home = homeEnd(s);
    if (!home) return noFreePortHint(s);
    const panels = circuitPanels(s);
    const k = quickest(s);
    return {
      approach: tx("hint.ch7-interconnect", { home: s.names.dc.name, dc: a.names.dc.name, router: home.dev, edge1: e1, port: ACQ_LH_PORT, old: a.names.asn, asn: s.registry.asn }),
      manual: ["acquisition-migration.md#1-interconnect-the-networks", "carrier-portal.md#ordering", "remote-hands.md", "bird-bgp.md", "vx-hierarchy.md#bgp"],
      snippet: tx("hint.snippet.ch7-interconnect", {
        portal: k?.site ?? "", carrier: k?.name ?? "", days: k?.days ?? 0,
        home: home.dev, homePort: home.port, dc: a.names.dc.name, edge1: e1, port: ACQ_LH_PORT, panelA: panels.a, panelB: panels.b,
        homeNet: `# ${home.dev}: /etc/systemd/network/70-${home.port}.network\n${homeNetwork(home.port)}`,
        homeBgp: `# ${home.dev}: add to /etc/bird/bird.conf\n${linkSessions(s, a, a.names.asn)}`,
        vx: vxBlock(e1, vxInterconnect(s, a)),
      }),
    };
  },
  "ch7-local-as": (s) => {
    const a = acqOf(s);
    const [e1, e2] = routers(a);
    const home = homeEnd(s);
    if (!home) return noFreePortHint(s);
    return {
      approach: tx("hint.ch7-local-as", { old: a.names.asn, asn: s.registry.asn, edge1: e1, edge2: e2, router: home.dev }),
      manual: ["acquisition-migration.md#2-local-as-for-the-customers", "vx-local-as.md", "bird-bgp.md", "ibgp.md"],
      snippet: tx("hint.snippet.ch7-local-as", {
        vx1: vxBlock(e1, vxLocalAs(s, a, 0)),
        vx2: vxBlock(e2, vxLocalAs(s, a, 1)),
        home: home.dev,
        proto: linkProto(a),
        homeBgp: linkSessions(s, a, s.registry.asn),
      }),
    };
  },
  "ch7-backbone": (s) => {
    const a = acqOf(s);
    const [e1, e2] = routers(a);
    const home = homeEnd(s);
    if (!home) return noFreePortHint(s);
    const ibgp = `${ibgpTo(s, a, home.dev, 0)}\n\n${ibgpTo(s, a, home.dev, 1)}`;
    // Without an upstream of its own, the router on the interconnect reflects the acquired routes to our other routers.
    const own = s.world.devices.find((d) => d.id === home.dev)?.fs["/etc/bird/bird.conf"];
    const peers = [1, 2, 3, 4].map((k) => loopback(s.names, k).v4).filter((x) => x !== ownLoopback(s, home.dev).v4);
    const homeIbgp =
      own !== undefined && !upstreamRouters(s).includes(home.dev)
        ? `# ${home.dev}: /etc/bird/bird.conf\n${withRrClients(own, s.registry.asn, peers).trimEnd()}\n\n${ibgp}`
        : `# ${home.dev}: add to /etc/bird/bird.conf\n${ibgp}`;
    return {
      approach: tx("hint.ch7-backbone", { edge1: e1, edge2: e2, router: home.dev, port: home.port }),
      manual: ["acquisition-migration.md#3-the-backbone", "ospf.md#costs", "ibgp.md#route-reflectors", "vx-hierarchy.md#ospf"],
      snippet: tx("hint.snippet.ch7-backbone", {
        home: home.dev,
        homeOspf: homeOspf(home.port),
        homeIbgp,
        vx1: vxBlock(e1, vxBackbone(s, a, 0, home.dev)),
        vx2: vxBlock(e2, vxBackbone(s, a, 1, home.dev)),
      }),
    };
  },
  "ch7-prefixes": (s) => {
    const a = acqOf(s);
    const [e1] = routers(a);
    // Every router with an upstream announces; the one on the interconnect may have none (a third router).
    const announcers = upstreamRouters(s);
    const home = { dev: announcers.length > 0 ? announcers.join(", ") : homeEnd(s)?.dev };
    if (!home.dev) return noFreePortHint(s);
    const me = s.registry.asn;
    const old = a.names.asn;
    const oldRoas = (s.acq ? s.registry.roas.filter((r) => r.asn === old) : a.registry.roas).map((r) => tx("hint.ch7-prefixes.roa", { prefix: r.prefix, len: r.maxLen, asn: r.asn }));
    const oldRoutes = (s.acq ? s.registry.routes.filter((r) => r.origin === old) : a.registry.routes).map((r) => tx("hint.ch7-prefixes.route", { prefix: r.prefix, asn: r.origin }));
    return {
      approach: tx("hint.ch7-prefixes", { old, asn: me, router: home.dev, edge1: e1, asSet: s.registry.asSet.name }),
      manual: ["acquisition-migration.md#4-prefixes-from-our-as", "rpki.md", "registry.md#irr-objects", "bird-filters.md"],
      snippet: tx("hint.snippet.ch7-prefixes", {
        prefix4: a.names.prefix4,
        prefix6: a.names.prefix6,
        asn: me,
        old,
        oldRoas,
        oldRoutes,
        asSet: s.registry.asSet.name,
        asns: a.customers.map((c) => c.asn).join(" "),
        home: home.dev,
        announce: announceWithAcq(s, a),
        vx: vxBlock(e1, ["delete protocols bgp group transit"]),
      }),
    };
  },
  "ch7-retire": (s) => {
    const a = acqOf(s);
    const transit = s.finance.contracts.find((k) => s.deal?.contracts.includes(k.id) && k.device === a.upstream.spec.id);
    return {
      approach: tx("hint.ch7-retire", { old: a.names.asn, upstream: a.upstream.spec.name }),
      manual: ["acquisition-migration.md#5-retire-the-old-as", "due-diligence.md#returning-the-old-as", "app-finance.md"],
      snippet: tx("hint.snippet.ch7-retire", { old: a.names.asn, upstream: a.upstream.spec.name, contract: transit?.id ?? "?" }),
    };
  },
};
