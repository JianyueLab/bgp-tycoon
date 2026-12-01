import { formatPrefix, type Prefix } from "@bgp-tycoon/core";
import { nextU32, pick, randRange } from "../rng.ts";
import type { DayPhase } from "./day.ts";
import type { Engine } from "./engine.ts";
import { addLog, gameRng, nextId, type Difficulty, type EventKind, type GameEvent, type GameState } from "./state.ts";

/**
 * Events (plan 5 decision 11). Each kind is rolled every day with its monthly chance spread over 30 days, times the
 * difficulty factor. An event acts on one link (fibre cut), one IX (outage), AI config text (route leak, hijack) or
 * one player customer (DDoS, read by traffic through `ddosFlows`). It lasts `[start, end)`; on day `end` it is undone
 * exactly: link up, IX removed from `ixDown`, each edited config set back to its saved original.
 *
 * A router or target already touched by an active event is never picked again, so undoing one event never undoes
 * another. When a structural action regenerates an edited router, `refreshAiConfigs` keeps the edit and stores the new
 * text as the original; the edit itself is not re-derived (it acts on the old text until it expires).
 */

/** Monthly chance (0–1) and duration range in days. */
export const EVENT_TABLE: Record<EventKind, { chance: number; minDays: number; maxDays: number }> = {
  fibreCut: { chance: 0.35, minDays: 2, maxDays: 7 },
  ixOutage: { chance: 0.06, minDays: 1, maxDays: 2 },
  routeLeak: { chance: 0.12, minDays: 2, maxDays: 5 },
  hijack: { chance: 0.1, minDays: 2, maxDays: 5 },
  ddos: { chance: 0.1, minDays: 1, maxDays: 3 },
};
export const EVENT_KINDS = Object.keys(EVENT_TABLE) as EventKind[];
export const DIFFICULTY_FACTOR: Record<Difficulty, number> = { easy: 1, normal: 1, hard: 1.5 };
/** A DDoS sends this many times the customer's contracted traffic toward it. */
export const DDOS_FACTOR = 5;

/** Chance that an event of `kind` starts on a given day. */
export function dailyChance(kind: EventKind, difficulty: Difficulty): number {
  return (EVENT_TABLE[kind].chance * DIFFICULTY_FACTOR[difficulty]) / 30;
}

const conf = (s: GameState, id: number) => s.world.routers[id]!.configs["bird.conf"] ?? "";
const LEAK_EXPORT = /export filter export_to_peer_([46]);/g;

function push(s: GameState, kind: EventKind, fields: Partial<GameEvent>, days?: number): GameEvent {
  const t = EVENT_TABLE[kind];
  const len = days ?? randRange(gameRng(s, "events"), t.minDays, t.maxDays);
  const ev: GameEvent = { id: nextId(s), kind, start: s.day, end: s.day + len, link: null, ix: null, customer: null, edits: [], ddosMbps: 0, ...fields };
  s.events.push(ev);
  return ev;
}

function edit(s: GameState, router: number, edited: string): GameEvent["edits"][number] {
  const r = s.world.routers[router]!;
  const original = conf(s, router);
  r.configs = { ...r.configs, "bird.conf": edited };
  return { router, original, edited };
}

export function startFibreCut(s: GameState, link: number, days?: number): GameEvent {
  const l = s.world.links[link]!;
  l.up = false;
  s.netVersion++;
  const [a, b] = [s.world.routers[l.a.router]!, s.world.routers[l.b.router]!];
  addLog(s, {
    kind: "alert",
    text: `Fibre cut: the ${l.kind} link ${a.hostname} ${l.a.iface} – ${b.hostname} ${l.b.iface} is down.`,
    explain: "Every BGP session and OSPF adjacency over this link drops until it is repaired. Traffic survives only where another path exists: a second circuit, a second transit provider or a peering, and iBGP between your routers over loopbacks so routes stay reachable through OSPF.",
  });
  return push(s, "fibreCut", { link }, days);
}

export function startIxOutage(s: GameState, ix: number, days?: number): GameEvent {
  s.ixDown = [...s.ixDown, ix].sort((x, y) => x - y);
  s.netVersion++;
  addLog(s, {
    kind: "alert",
    text: `IX outage: the peering LAN of ${s.world.ixes[ix]!.name} is down.`,
    explain: "All sessions over the IX LAN, bilateral and to the route server, drop. Routes learned there are withdrawn; with transit or a private interconnect as backup, traffic falls back to them (lower local preference) and returns when the LAN is back.",
  });
  return push(s, "ixOutage", { ix }, days);
}

/** The AI router replaces the export filters of its provider and peer sessions with `export all;`. */
export function startRouteLeak(s: GameState, router: number, days?: number): GameEvent {
  const r = s.world.routers[router]!;
  const d = edit(s, router, conf(s, router).replace(LEAK_EXPORT, "export all;"));
  s.netVersion++;
  addLog(s, {
    kind: "alert",
    text: `Route leak: AS${r.asn} (${r.hostname}) is exporting every route to its providers and peers.`,
    explain: "A misconfigured export filter (`export all;` instead of `export filter export_to_peer_4;`) re-announces routes learned from one provider or peer to the others, and traffic can take a long detour through the leaker. Protect yourself with prefix filters on customer sessions (`if net !~ CUSTOMER_… then reject;`), a cap on what you import, and never `export all` on a provider or peer session yourself.",
  });
  return push(s, "routeLeak", { edits: [d] }, days);
}

/** The /24 (or the whole block when longer) at the start of an AS's first IPv4 block. */
export function hijackPrefix(s: GameState, victim: number): Prefix {
  const block = s.world.ases.find((a) => a.asn === victim)!.blocks4[0]!;
  return { ...block, len: Math.max(block.len, 24) };
}

/** The bad AS router originates a more specific of `victim`'s block as a blackhole and exports it to its peers and providers. */
export function startHijack(s: GameState, router: number, victim: number, days?: number): GameEvent {
  const r = s.world.routers[router]!;
  const net = formatPrefix(hijackPrefix(s, victim));
  const id = s.nextId;
  const text = conf(s, router).replace("filter export_to_peer_4 {\n", `filter export_to_peer_4 {\n  if net ~ [ ${net} ] then accept;\n`);
  const d = edit(s, router, `${text}\nprotocol static hijack_${id}_4 {\n  ipv4;\n  route ${net} blackhole;\n}\n`);
  s.netVersion++;
  const target = victim === s.world.playerAsn ? "your address space" : `your customer AS${victim}`;
  addLog(s, {
    kind: "alert",
    text: `Hijack: AS${r.asn} (${r.hostname}) announces ${net}, which belongs to ${target}.`,
    explain: `A more specific route wins longest-prefix match, so traffic for ${net} goes to the hijacker wherever the announcement is accepted. Filter it out: reject routes with \`roa_check(r4, net, bgp_path.last) = ROA_INVALID\` in your provider and peer import filters (route origin validation), keep prefix filters on customer sessions, and reject your own and your customers' space when it arrives from providers or peers.`,
  });
  if (!s.unlocked.rpki) {
    s.unlocked.rpki = true;
    addLog(s, {
      kind: "info",
      text: "RPKI unlocked early by the hijack: roa_check is now available in your configs.",
      explain: "Declare `roa4 table r4;` and reject `roa_check(r4, net, bgp_path.last) = ROA_INVALID` in your import filters to drop hijacked routes.",
    });
  }
  return push(s, "hijack", { edits: [d] }, days);
}

export function startDdos(s: GameState, customer: number, days?: number): GameEvent {
  const c = s.customers.find((x) => x.id === customer)!;
  addLog(s, {
    kind: "alert",
    text: `DDoS: AS${c.asn} is receiving ${DDOS_FACTOR}× its normal traffic.`,
    explain: "The attack fills the links toward the customer and drops legitimate traffic with it. Ask the upstream to drop it at their edge with a blackhole community (RFC 7999 `BLACKHOLE`, (65535, 666)) on a /32 of the target, add capacity toward the customer, or spread the load over more upstreams.",
  });
  return push(s, "ddos", { customer, ddosMbps: c.mbps * DDOS_FACTOR }, days);
}

/** Undoes an event and removes it from the state. */
export function endEvent(s: GameState, ev: GameEvent): void {
  if (ev.link !== null && s.world.links[ev.link]) s.world.links[ev.link]!.up = true;
  if (ev.ix !== null) s.ixDown = s.ixDown.filter((x) => x !== ev.ix);
  for (const d of ev.edits) {
    const r = s.world.routers[d.router]!;
    r.configs = { ...r.configs, "bird.conf": d.original };
  }
  if (ev.kind !== "ddos") s.netVersion++;
  s.events = s.events.filter((x) => x !== ev);
  const what: Record<EventKind, string> = { fibreCut: "Fibre repaired", ixOutage: "IX LAN restored", routeLeak: "Route leak fixed", hijack: "Hijack withdrawn", ddos: "DDoS ended" };
  addLog(s, { kind: "info", text: `${what[ev.kind]}.` });
}

/** Starts an event of `kind` on a random eligible target; null when there is none. */
export function startRandomEvent(s: GameState, kind: EventKind): GameEvent | null {
  const r = gameRng(s, "events");
  const w = s.world;
  const edited = new Set(s.events.flatMap((x) => x.edits.map((d) => d.router)));
  const ai = w.routers.filter((x) => x.asn !== w.playerAsn && !edited.has(x.id));
  const kindOf = new Map(w.ases.map((a) => [a.asn, a.kind]));
  switch (kind) {
    case "fibreCut": {
      const up = w.links.filter((l) => l.up);
      return up.length ? startFibreCut(s, pick(r, up).id) : null;
    }
    case "ixOutage": {
      const ixes = w.ixes.filter((x) => !s.ixDown.includes(x.id));
      return ixes.length ? startIxOutage(s, pick(r, ixes).id) : null;
    }
    case "routeLeak": {
      const multi = ai.filter((x) => kindOf.get(x.asn) !== "bad" && (conf(s, x.id).match(/export filter export_to_peer_4;/g)?.length ?? 0) >= 2);
      return multi.length ? startRouteLeak(s, pick(r, multi).id) : null;
    }
    case "hijack": {
      const bad = ai.filter((x) => kindOf.get(x.asn) === "bad" && conf(s, x.id).includes("filter export_to_peer_4 {\n"));
      if (!bad.length) return null;
      const router = pick(r, bad).id;
      return startHijack(s, router, pick(r, [w.playerAsn, ...s.customers.map((c) => c.asn)]));
    }
    case "ddos": {
      const hit = new Set(s.events.map((x) => x.customer));
      const targets = s.customers.filter((c) => !hit.has(c.id));
      return targets.length ? startDdos(s, pick(r, targets).id) : null;
    }
  }
}

/** Extra flows of active DDoS events toward player customers (consumed by traffic, Task 5). */
export function ddosFlows(s: GameState): { customer: number; mbps: number }[] {
  return s.events.filter((x) => x.kind === "ddos" && x.customer !== null && s.customers.some((c) => c.id === x.customer)).map((x) => ({ customer: x.customer!, mbps: x.ddosMbps }));
}

/** Day phase: expire events ending today, then roll each kind. */
export const eventsPhase: DayPhase = {
  name: "events",
  run(e: Engine) {
    const s = e.state;
    for (const ev of s.events.filter((x) => x.end <= s.day)) endEvent(s, ev);
    for (const kind of EVENT_KINDS) {
      if (nextU32(gameRng(s, "events")) / 0x1_0000_0000 < dailyChance(kind, s.difficulty)) startRandomEvent(s, kind);
    }
  },
};
