/** Guided-mode hints for chapter 5: the approach, manual links and a reference with this world's names and configs. */
import { tx } from "@bgp-tycoon/i18n";
import { afOf, formatIp, type NetState } from "@bgp-tycoon/net";
import { firstHost } from "../business/customers.ts";
import { cabledUpstreams, liveCustomers } from "../faults/kinds.ts";
import { halvesText, worldNet } from "../faults/overlay.ts";
import type { StoryHint } from "../hints.ts";
import { rtrAddress, RTR_PORT } from "../rpki/index.ts";
import type { GameState } from "../state.ts";
import { ownLoopback } from "../ch7/conf.ts";
import type { UpstreamSpec } from "../world/names.ts";
import { customerOrPeer, ebgpSessions, fullTable, roasMissing } from "./checks.ts";
import { rovLine, withLimits, withRov } from "./conf.ts";
import { cast5 } from "./story.ts";

/** The incident's parties, or this world's first upstream and customer before it starts (the hint test reads them early). */
function parties(s: GameState) {
  const p = cast5(s);
  if (p) return p;
  const [u, v] = s.names.upstreams as [UpstreamSpec, UpstreamSpec];
  const c = liveCustomers(s)[0] ?? { name: tx("hint.theCustomer"), prefix4: s.names.customers[0]!.prefix4, asn: s.names.customers[0]!.asn };
  return { u, v, c, hijacker: { name: "Greyreef Hosting", asn: 141_000 }, leaker: { name: "Corvid Freight", asn: 142_000 } };
}

/** A player router with a session to AS `asn`, and that session's name (`proto` when there is none yet). */
function routerTo(s: GameState, asn: number, proto: string): { dev: string; proto: string } {
  for (const d of s.world.devices) {
    const x = ebgpSessions(s, d.id).find((k) => k.peerAs === asn);
    if (x) return { dev: d.id, proto: x.name };
  }
  return { dev: s.names.routers[0]!, proto };
}

const cacheOf = (u: UpstreamSpec) => ({ name: `rpki_${u.id}`, addr: rtrAddress(u).v4, port: RTR_PORT });
/** Every cabled upstream's cache. */
const caches = (s: GameState) => (cabledUpstreams(s).length > 0 ? cabledUpstreams(s) : s.names.upstreams).map(cacheOf);
/**
 * The caches a router uses: those of the upstreams it has a session with. Another router's upstream would see our
 * internal link address as the source and could not answer, so a router without an upstream uses them all from its
 * loopback, which is inside our announced block.
 */
function cachesOf(s: GameState, dev: string) {
  const mine = s.names.upstreams.filter((u) => ebgpSessions(s, dev).some((x) => x.peerAs === u.asn));
  if (mine.length > 0) return mine.map(cacheOf);
  const local = ownLoopback(s, dev).v4;
  return caches(s).map((c) => ({ ...c, local }));
}

/** Player routers running BIRD with eBGP sessions. */
const birdRouters = (s: GameState) => s.world.devices.filter((d) => d.persona === "linux-bird" && ebgpSessions(s, d.id).length > 0);
const vxRouters = (s: GameState) => s.world.devices.filter((d) => d.persona === "vendor-x" && ebgpSessions(s, d.id).length > 0);

/** Each BIRD router's bird.conf rewritten by `f`, as whole files; routers the rewrite does not understand are listed by name. */
function rewritten(s: GameState, f: (conf: string, dev: string) => string | null): { files: string; manual: string[] } {
  const files: string[] = [];
  const manual: string[] = [];
  for (const d of birdRouters(s)) {
    const out = f(d.fs["/etc/bird/bird.conf"] ?? "", d.id);
    if (out === null) manual.push(d.id);
    else files.push(`# ${d.id}: /etc/bird/bird.conf\n${out.trimEnd()}`);
  }
  return { files: files.join("\n\n"), manual };
}

/** The limit a session gets: room for twice the routes it sends now (at least 10), below a full table. */
function limitFor(s: GameState, net: NetState, dev: string, session: string, af: 4 | 6): number {
  const sent = [...(net.rib.get(dev) ?? []), ...(net.filtered.get(dev) ?? [])].filter((r) => r.proto === session && afOf(r.prefix.addr) === af).length;
  return Math.min(fullTable(s, af) - 1, Math.max(10, sent * 2));
}

export const CH5_HINTS: Record<string, (s: GameState) => StoryHint> = {
  "ch5-confirm": (s) => {
    const p = parties(s);
    const r = routerTo(s, p.u.asn, p.u.id);
    const addr = formatIp(firstHost(p.c.prefix4));
    return {
      approach: tx("hint.ch5-confirm", { dev: r.dev, addr, prefix: p.c.prefix4, proto: r.proto, upstream: p.u.short }),
      manual: ["incident-response.md#1-confirm-the-hijack", "cmd-traceroute.md", "cmd-birdc.md", "leaks.md"],
      snippet: tx("hint.snippet.ch5-confirm", { dev: r.dev, addr, proto: r.proto }),
    };
  },
  "ch5-roa": (s) => {
    const p = parties(s);
    const missing = roasMissing(s);
    return {
      approach: tx("hint.ch5-roa", { name: p.c.name }),
      manual: ["incident-response.md#2-roas-for-every-prefix", "rpki.md", "registry.md", "app-browser.md"],
      snippet: tx("hint.snippet.ch5-roa", { rows: missing.map((m) => tx("hint.ch5-roa.row", { prefix: m.prefix, len: m.prefix.slice(m.prefix.indexOf("/") + 1), asn: m.asn })), n: missing.length }),
    };
  },
  "ch5-rov": (s) => {
    const list = caches(s);
    const out = rewritten(s, (conf, dev) => withRov(conf, cachesOf(s, dev)));
    const vx = vxRouters(s).map((d) => tx("hint.ch5-rov.vx", { dev: d.id, groups: ebgpSessions(s, d.id).map((x) => x.name), cache: list[0]?.addr ?? "", port: RTR_PORT }));
    return {
      approach: tx("hint.ch5-rov", { caches: list.map((c) => tx("hint.ch5-rov.cache", { addr: c.addr, port: c.port })), line4: rovLine(4), line6: rovLine(6) }),
      manual: ["incident-response.md#3-rpki-and-rov", "bird-rpki.md#protocol-rpki", "bird-rpki.md#seeing-invalid-routes", "vx-rpki.md#configuration"],
      snippet: tx("hint.snippet.ch5-rov", { files: out.files, manual: out.manual, nManual: out.manual.length, line4: rovLine(4), line6: rovLine(6), vx }),
    };
  },
  "ch5-ticket": (s) => {
    const p = parties(s);
    return {
      approach: tx("hint.ch5-ticket", { upstream: p.u.name }),
      manual: ["incident-response.md#4-tickets-with-the-upstream", "app-tickets.md", "troubleshooting.md"],
      snippet: tx("hint.snippet.ch5-ticket", { upstream: p.u.name, hijacker: p.hijacker.name, hijackerAsn: p.hijacker.asn, halves: halvesText(p.c.prefix4), prefix: p.c.prefix4, leaker: p.leaker.name, leakerAsn: p.leaker.asn, other: p.v.short }),
    };
  },
  "ch5-limits": (s) => {
    const net = worldNet(s);
    const out = rewritten(s, (conf, dev) => withLimits(conf, (peerAs, af, session) => (customerOrPeer(s, peerAs) ? limitFor(s, net, dev, session, af) : null)));
    return {
      approach: tx("hint.ch5-limits", { full4: fullTable(s, 4), full6: fullTable(s, 6) }),
      manual: ["incident-response.md#5-import-limits", "bird-bgp.md", "leaks.md#preventing-it"],
      snippet: tx("hint.snippet.ch5-limits", { files: out.files, manual: out.manual, nManual: out.manual.length }),
    };
  },
  "ch5-compete": (s) => {
    const p = parties(s);
    const halves = halvesText(p.c.prefix4);
    const peer = "peer4" in p.c && p.c.peer4 ? p.c.peer4 : formatIp(firstHost(p.c.prefix4));
    const r = routerTo(s, p.c.asn, "");
    return {
      approach: tx("hint.ch5-compete", { halves, name: p.c.name }),
      manual: ["incident-response.md#optional-compete-with-the-more-specifics", "rpki.md", "bird-protocols.md"],
      snippet: tx("hint.snippet.ch5-compete", { dev: r.dev, bird: `protocol static compete4 {\n  ipv4;\n${halves.map((h) => `  route ${h} via ${peer};`).join("\n")}\n}` }),
    };
  },
  "ch5-review": (s) => {
    const p = parties(s);
    return {
      approach: tx("hint.ch5-review", { upstream: p.u.short }),
      manual: ["incident-response.md#6-the-post-incident-review", "app-mail.md"],
      snippet: tx("hint.snippet.ch5-review", { upstream: p.u.short, hijacker: p.hijacker.name, leaker: p.leaker.name }),
    };
  },
};
