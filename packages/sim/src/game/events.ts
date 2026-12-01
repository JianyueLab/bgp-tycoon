import { EVENT_CHANCE, EVENT_DURATION, PRICE_WAR_FACTOR } from "../balance.ts";
import { idiv } from "../fixed.ts";
import { describeLink } from "../format.ts";
import { chance, pick, randRange } from "../rng.ts";
import type { Engine } from "./engine.ts";
import { addLog, type ActiveEvent, type EventKind, type GameState } from "./state.ts";

/** Fixed draw order. */
export const EVENT_ORDER: readonly EventKind[] = ["fiberCut", "ixOutage", "routeLeak", "hijack", "ddos", "depeer", "priceWar"];

function kindOf(s: GameState, asn: number): string {
  return s.world.ases.find((a) => a.asn === asn)?.kind ?? "";
}

function nameOf(s: GameState, asn: number): string {
  const a = s.world.ases.find((x) => x.asn === asn);
  return a ? `${a.name} (AS${asn})` : `AS${asn}`;
}

function leakCandidates(s: GameState): number[] {
  const out: number[] = [];
  for (const a of s.world.ases) {
    if (a.kind !== "tier2" && a.kind !== "eyeball" && a.kind !== "content") continue;
    if (s.policies.ases[a.asn]?.leaks === true) continue;
    let providers = 0;
    for (const l of s.world.links) {
      if (l.rel === "p2c" && l.b === a.asn && s.links[l.id]?.status !== "removed") providers++;
    }
    if (providers >= 2) out.push(a.asn);
  }
  return out;
}

/** Pick targets for an event kind from rng.events; null when there is no valid target. */
function planEvent(s: GameState, kind: EventKind): Omit<ActiveEvent, "id"> | null {
  const r = s.rng.events;
  const start = s.tick;
  const base = { kind, start, end: start + 1, links: [] as number[], asn: -1, prefix: -1, ix: -1 };
  const dur = (k: Exclude<EventKind, "priceWar">) => randRange(r, EVENT_DURATION[k].min, EVENT_DURATION[k].max);
  switch (kind) {
    case "fiberCut": {
      const ups = s.links.filter((l) => l.status === "up").map((l) => l.id);
      if (ups.length === 0) return null;
      const link = pick(r, ups);
      return { ...base, links: [link], end: start + dur(kind) };
    }
    case "ixOutage": {
      const ixes = s.world.ixes.filter((x) => s.world.links.some((l) => l.ix === x.id && s.links[l.id]?.status === "up"));
      if (ixes.length === 0) return null;
      const ix = pick(r, ixes).id;
      const links = s.world.links.filter((l) => l.ix === ix && s.links[l.id]?.status === "up").map((l) => l.id);
      return { ...base, ix, links, end: start + dur(kind) };
    }
    case "routeLeak": {
      const cands = leakCandidates(s);
      if (cands.length === 0) return null;
      return { ...base, asn: pick(r, cands), end: start + dur(kind) };
    }
    case "hijack": {
      const bad = s.world.ases.filter((a) => a.kind === "bad").map((a) => a.asn);
      if (bad.length === 0) return null;
      const asn = pick(r, bad);
      const prefixes = s.world.prefixes
        .filter((p) => p.owner !== asn && !s.extraOrigins.some((o) => o.prefix === p.id && o.asn === asn))
        .map((p) => p.id);
      if (prefixes.length === 0) return null;
      return { ...base, asn, prefix: pick(r, prefixes), end: start + dur(kind) };
    }
    case "ddos": {
      if (s.customers.length === 0) return null;
      return { ...base, asn: pick(r, s.customers).asn, end: start + dur(kind) };
    }
    case "depeer": {
      const links = s.world.links
        .filter((l) => s.links[l.id]?.status === "up" && kindOf(s, l.a) === "tier1" && kindOf(s, l.b) === "tier1")
        .map((l) => l.id);
      if (links.length === 0) return null;
      return { ...base, links: [pick(r, links)], end: start + dur(kind) };
    }
    case "priceWar":
      return base;
  }
}

/** Monthly draw: one chance roll per kind in fixed order; on a hit, pick targets and start it. */
export function drawMonthlyEvents(e: Engine): void {
  const s = e.state;
  for (const kind of EVENT_ORDER) {
    if (kind === "ddos" && s.customers.length === 0) continue;
    if (!chance(s.rng.events, EVENT_CHANCE[kind])) continue;
    const ev = planEvent(s, kind);
    if (ev !== null) startEvent(e, ev);
  }
}

function insertOrigin(s: GameState, o: { prefix: number; asn: number }): void {
  let i = 0;
  while (i < s.extraOrigins.length) {
    const x = s.extraOrigins[i] as { prefix: number; asn: number };
    if (x.prefix > o.prefix || (x.prefix === o.prefix && x.asn > o.asn)) break;
    i++;
  }
  s.extraOrigins.splice(i, 0, o);
}

/** Apply an event's effect, record it and log it with an explanation. */
export function startEvent(e: Engine, ev: Omit<ActiveEvent, "id">): void {
  const s = e.state;
  const event: ActiveEvent = { id: s.nextEventId++, ...ev, links: ev.links.slice() };
  let text = "";
  let explain = "";
  switch (event.kind) {
    case "fiberCut":
    case "ixOutage":
    case "depeer": {
      for (const id of event.links) {
        const l = s.links[id];
        if (l && l.status === "up") {
          l.status = "down";
          l.downUntil = event.end;
        }
      }
      s.routingVersion++;
      const days = event.end - event.start;
      if (event.kind === "fiberCut") {
        text = `Fiber cut: ${describeLink(s, event.links[0] ?? -1)} is down for ${days} days.`;
        explain = "A backhoe cut a fiber and the link is down until repairs finish. Traffic shifts to other paths if any exist. Keep a second upstream or peer in another city so one cut never isolates you.";
      } else if (event.kind === "ixOutage") {
        const ixName = s.world.ixes.find((x) => x.id === event.ix)?.name ?? `IX ${event.ix}`;
        text = `${ixName} outage: ${event.links.length} sessions down for ${days} days.`;
        explain = "The exchange's switching fabric failed and every session across it dropped. Peers there are unreachable directly until it recovers. Transit or private links outside the IX keep you online.";
      } else {
        const l = s.world.links[event.links[0] ?? -1];
        text = `Depeering: ${l ? nameOf(s, l.a) : "?"} and ${l ? nameOf(s, l.b) : "?"} stopped peering for ${days} days.`;
        explain = "Two tier 1 networks fell out over money and disconnected their peering. Some destinations may become unreachable through a single tier 1. Buying transit from two different tier 1s protects you.";
      }
      break;
    }
    case "routeLeak": {
      const pol = s.policies.ases[event.asn] ?? {};
      pol.leaks = true;
      s.policies.ases[event.asn] = pol;
      s.routingVersion++;
      text = `Route leak: ${nameOf(s, event.asn)} is re-announcing routes it learned from its providers.`;
      explain = "A misconfigured network is leaking routes to everyone, pulling traffic through a path that cannot carry it. Enable prefix filters on customer sessions to stop leaks. The leak ends when its operator fixes the config.";
      break;
    }
    case "hijack": {
      insertOrigin(s, { prefix: event.prefix, asn: event.asn });
      s.routingVersion++;
      const label = s.world.prefixes[event.prefix]?.label ?? `prefix ${event.prefix}`;
      text = `Hijack: ${nameOf(s, event.asn)} is announcing ${label}.`;
      explain = "A rogue network is announcing address space it does not own, attracting traffic meant for the real owner. Turn on route origin validation (ROV) to drop invalid routes, and publish ROAs for your own prefixes.";
      if (!s.unlocked.rov || !s.unlocked.roa) {
        s.unlocked.rov = true;
        s.unlocked.roa = true;
        explain += " ROV and ROAs are now unlocked.";
      }
      break;
    }
    case "ddos": {
      s.demandVersion++;
      text = `DDoS: your customer ${nameOf(s, event.asn)} is under attack.`;
      explain = "A flood of attack traffic is heading for one of your customers and can congest your links. Blackhole the customer's prefixes with a community to drop the flood upstream. The attack stops on its own after a few days.";
      if (!s.unlocked.blackhole) {
        s.unlocked.blackhole = true;
        explain += " Blackhole communities are now unlocked.";
      }
      break;
    }
    case "priceWar": {
      s.marketPrice = idiv(s.marketPrice * PRICE_WAR_FACTOR, 1000);
      s.transitPriceFactor = idiv(s.transitPriceFactor * PRICE_WAR_FACTOR, 1000);
      text = "Price war: market and transit prices fell.";
      explain = "A competitor slashed prices and the whole market followed. Customers now expect less per Mbps, but transit is cheaper too. Review your price so you keep signing customers without losing margin.";
      break;
    }
  }
  s.events.push(event);
  addLog(s, { tick: s.tick, kind: "event", text, explain });
}

function undoEvent(s: GameState, ev: ActiveEvent): void {
  switch (ev.kind) {
    case "fiberCut":
    case "ixOutage":
    case "depeer": {
      let changed = false;
      for (const id of ev.links) {
        const l = s.links[id];
        if (!l || l.status !== "down") continue;
        if (s.events.some((o) => o.id !== ev.id && o.links.includes(id))) continue;
        l.status = "up";
        l.downUntil = -1;
        changed = true;
      }
      if (changed) s.routingVersion++;
      const text =
        ev.kind === "depeer"
          ? "Depeering ended; the networks peer again."
          : ev.kind === "ixOutage"
            ? `${s.world.ixes[ev.ix]?.name ?? "IX"} outage resolved.`
            : `Fiber repaired: ${describeLink(s, ev.links[0] ?? -1)} is back.`;
      addLog(s, { tick: s.tick, kind: "info", text });
      break;
    }
    case "routeLeak": {
      const pol = s.policies.ases[ev.asn];
      if (pol) {
        delete pol.leaks;
        if (Object.keys(pol).length === 0) delete s.policies.ases[ev.asn];
      }
      s.routingVersion++;
      addLog(s, { tick: s.tick, kind: "info", text: `Route leak from ${nameOf(s, ev.asn)} fixed.` });
      break;
    }
    case "hijack": {
      const i = s.extraOrigins.findIndex((o) => o.prefix === ev.prefix && o.asn === ev.asn);
      if (i >= 0) s.extraOrigins.splice(i, 1);
      s.routingVersion++;
      addLog(s, { tick: s.tick, kind: "info", text: `Hijack by ${nameOf(s, ev.asn)} ended.` });
      break;
    }
    case "ddos":
      s.demandVersion++;
      addLog(s, { tick: s.tick, kind: "info", text: `DDoS on ${nameOf(s, ev.asn)} stopped.` });
      break;
    case "priceWar":
      break;
  }
}

/** Undo and drop every event whose end has been reached. */
export function expireEvents(e: Engine): void {
  const s = e.state;
  for (;;) {
    const ev = s.events.find((x) => s.tick >= x.end);
    if (ev === undefined) return;
    s.events.splice(s.events.indexOf(ev), 1);
    undoEvent(s, ev);
  }
}
