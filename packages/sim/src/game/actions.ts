import { IX_PORT_MAX_MBPS, POP_CAPEX, TRANSIT_PRICE } from "../balance.ts";
import { sessionKey, type SessionPolicy } from "../bgp/policy.ts";
import { idiv } from "../fixed.ts";
import { describeLink } from "../format.ts";
import { chance } from "../rng.ts";
import type { As, Link } from "../types.ts";
import { finalBill } from "./economy.ts";
import type { Engine } from "./engine.ts";
import { addLog, type GameState } from "./state.ts";

export type Action =
  | { type: "buildPop"; city: number }
  | { type: "closePop"; city: number }
  | { type: "buyTransit"; provider: number; city: number; mbps: number }
  | { type: "joinIx"; ix: number }
  | { type: "leaveIx"; ix: number }
  | { type: "requestPeering"; asn: number; ix: number }
  | { type: "upgradeLink"; link: number; mbps: number }
  | { type: "cancelLink"; link: number }
  | { type: "setPrice"; pricePerMbps: number }
  | { type: "setSessionPolicy"; link: number; localPref?: number; prepend?: number; med?: number }
  | { type: "setCustomerFilter"; link: number; enabled: boolean }
  | { type: "setRov"; enabled: boolean }
  | { type: "createRoa" }
  | { type: "setBlackhole"; customer: number; enabled: boolean };

/** A rejected player action. Thrown before any state change. */
export class ActionError extends Error {
  override name = "ActionError";
}

const PEER_CAPACITY = 10_000;

function fail(msg: string): never {
  throw new ActionError(msg);
}

function asOf(state: GameState, asn: number): As | undefined {
  return state.world.ases.find((a) => a.asn === asn);
}

function playerAs(state: GameState): As {
  return asOf(state, state.world.playerAsn) ?? fail("No player AS");
}

function checkMbps(mbps: number): void {
  if (!Number.isSafeInteger(mbps) || mbps < 100 || mbps > 100_000 || mbps % 100 !== 0)
    fail(`Capacity must be 100..100000 Mbps in steps of 100, got ${mbps}`);
}

function inRange(v: number | undefined, lo: number, hi: number, what: string): void {
  if (v === undefined) return;
  if (!Number.isSafeInteger(v) || v < lo || v > hi) fail(`${what} must be an integer ${lo}..${hi}, got ${v}`);
}

function insertSorted(list: number[], v: number): void {
  const i = list.findIndex((x) => x > v);
  if (i < 0) list.push(v);
  else list.splice(i, 0, v);
}

/** A live (not removed) link with the player on one end. */
function livePlayerLink(state: GameState, id: number): Link {
  const p = state.world.playerAsn;
  const link = Number.isSafeInteger(id) ? state.world.links[id] : undefined;
  if (!link || (link.a !== p && link.b !== p)) fail(`Link ${id} is not one of your links`);
  if (state.links[id]?.status === "removed") fail(`Link ${id} has been removed`);
  return link;
}

function isCustomerLink(state: GameState, id: number): boolean {
  return state.customers.some((c) => c.link === id);
}

function liveLinkBetween(state: GameState, x: number, y: number): boolean {
  return state.world.links.some(
    (l) => ((l.a === x && l.b === y) || (l.a === y && l.b === x)) && state.links[l.id]?.status !== "removed",
  );
}

/** Append a world link and its aligned LinkState. Returns the id. */
function appendLink(state: GameState, link: Omit<Link, "id">, pricePerMbps: number, commitMbps: number): number {
  const id = state.world.links.length;
  state.world.links.push({ id, ...link });
  state.links.push({ id, status: "up", downUntil: -1, pricePerMbps, commitMbps, loadSum: 0, downDays: 0 });
  return id;
}

function cityName(state: GameState, id: number): string {
  return state.world.cities[id]?.name ?? `city ${id}`;
}

/** Required integer, optional integer and required boolean fields per action type. */
const SHAPES: { [K in Action["type"]]: { ints: string[]; optInts?: string[]; bools?: string[] } } = {
  buildPop: { ints: ["city"] },
  closePop: { ints: ["city"] },
  buyTransit: { ints: ["provider", "city", "mbps"] },
  joinIx: { ints: ["ix"] },
  leaveIx: { ints: ["ix"] },
  requestPeering: { ints: ["asn", "ix"] },
  upgradeLink: { ints: ["link", "mbps"] },
  cancelLink: { ints: ["link"] },
  setPrice: { ints: ["pricePerMbps"] },
  setSessionPolicy: { ints: ["link"], optInts: ["localPref", "prepend", "med"] },
  setCustomerFilter: { ints: ["link"], bools: ["enabled"] },
  setRov: { ints: [], bools: ["enabled"] },
  createRoa: { ints: [] },
  setBlackhole: { ints: ["customer"], bools: ["enabled"] },
};

function isActionType(t: string): t is Action["type"] {
  return Object.hasOwn(SHAPES, t);
}

/** Replayed logs are untrusted: reject anything that is not a well-formed Action. */
function checkShape(a: unknown): asserts a is Action {
  if (typeof a !== "object" || a === null || Array.isArray(a)) fail("Action must be an object");
  const fields: Record<string, unknown> = { ...a };
  const type = fields.type;
  if (typeof type !== "string" || !isActionType(type)) fail(`Unknown action type ${String(type)}`);
  const shape = SHAPES[type];
  for (const k of shape.ints) if (!Number.isSafeInteger(fields[k])) fail(`Field ${k} of ${type} must be an integer`);
  for (const k of shape.optInts ?? [])
    if (fields[k] !== undefined && !Number.isSafeInteger(fields[k])) fail(`Field ${k} of ${type} must be an integer`);
  for (const k of shape.bools ?? []) if (typeof fields[k] !== "boolean") fail(`Field ${k} of ${type} must be a boolean`);
}

/** Validate and apply one player action. Throws ActionError with the state untouched on rejection. */
export function applyAction(e: Engine, a: Action): void {
  checkShape(a);
  const s = e.state;
  const P = s.world.playerAsn;
  const me = playerAs(s);
  const log = (text: string) => addLog(s, { tick: s.tick, kind: "info", text });

  switch (a.type) {
    case "buildPop": {
      if (!s.world.cities.some((c) => c.id === a.city)) fail(`Unknown city ${a.city}`);
      if (me.cities.includes(a.city)) fail(`You already have a PoP in ${cityName(s, a.city)}`);
      if (s.cash < POP_CAPEX) fail("Not enough cash to build a PoP");
      insertSorted(me.cities, a.city);
      s.cash -= POP_CAPEX;
      addLog(s, { tick: s.tick, kind: "money", text: `Built a PoP in ${cityName(s, a.city)}.` });
      return;
    }
    case "closePop": {
      if (!me.cities.includes(a.city)) fail(`You have no PoP in ${cityName(s, a.city)}`);
      if (a.city === me.home) fail("You cannot close your home PoP");
      if (s.world.links.some((l) => l.city === a.city && (l.a === P || l.b === P) && s.links[l.id]?.status !== "removed"))
        fail(`Cancel your links in ${cityName(s, a.city)} first`);
      if (s.ixMemberships.some((ix) => s.world.ixes[ix]?.city === a.city))
        fail(`Leave the IX in ${cityName(s, a.city)} first`);
      me.cities.splice(me.cities.indexOf(a.city), 1);
      log(`Closed the PoP in ${cityName(s, a.city)}.`);
      return;
    }
    case "buyTransit": {
      const prov = asOf(s, a.provider);
      if (!prov || (prov.kind !== "tier1" && prov.kind !== "tier2")) fail(`AS${a.provider} does not sell transit`);
      if (!prov.cities.includes(a.city)) fail(`${prov.name} is not present in ${cityName(s, a.city)}`);
      if (!me.cities.includes(a.city)) fail(`You have no PoP in ${cityName(s, a.city)}`);
      checkMbps(a.mbps);
      if (liveLinkBetween(s, P, prov.asn)) fail(`You already have a link with ${prov.name}`);
      const price = idiv(TRANSIT_PRICE[prov.kind] * s.transitPriceFactor, 1000);
      appendLink(s, { a: prov.asn, b: P, rel: "p2c", city: a.city, ix: null, capacityMbps: a.mbps }, price, a.mbps);
      s.routingVersion++;
      log(`Bought ${a.mbps} Mbps transit from ${prov.name} in ${cityName(s, a.city)}.`);
      return;
    }
    case "joinIx": {
      const ix = s.world.ixes[a.ix];
      if (!ix || !Number.isSafeInteger(a.ix)) fail(`Unknown IX ${a.ix}`);
      if (!me.cities.includes(ix.city)) fail(`You need a PoP in ${cityName(s, ix.city)} to join ${ix.name}`);
      if (s.ixMemberships.includes(a.ix)) fail(`You are already a member of ${ix.name}`);
      insertSorted(s.ixMemberships, a.ix);
      log(`Joined ${ix.name}.`);
      return;
    }
    case "leaveIx": {
      if (!s.ixMemberships.includes(a.ix)) fail(`You are not a member of IX ${a.ix}`);
      s.ixMemberships.splice(s.ixMemberships.indexOf(a.ix), 1);
      for (const l of s.world.links) {
        const st = s.links[l.id];
        if (st && l.rel === "p2p" && l.ix === a.ix && (l.a === P || l.b === P)) st.status = "removed";
      }
      s.routingVersion++;
      log(`Left ${s.world.ixes[a.ix]?.name ?? `IX ${a.ix}`}.`);
      return;
    }
    case "requestPeering": {
      if (!s.ixMemberships.includes(a.ix)) fail(`You are not a member of IX ${a.ix}`);
      const ix = s.world.ixes[a.ix] ?? fail(`Unknown IX ${a.ix}`);
      if (a.asn === P) fail("You cannot peer with yourself");
      const t = asOf(s, a.asn);
      if (!t || !t.cities.includes(ix.city)) fail(`AS${a.asn} is not present at ${ix.name}`);
      if (liveLinkBetween(s, P, t.asn)) fail(`You already have a link with ${t.name}`);
      const n = s.customers.length;
      let permille = 0;
      if (t.kind !== "tier1") {
        if (t.policy === "open") permille = 900;
        else if (t.policy === "selective") permille = n >= 3 ? 900 : 200;
        else permille = n >= 15 ? 900 : 0;
      }
      if (chance(s.rng.ai, permille)) {
        appendLink(s, { a: P, b: t.asn, rel: "p2p", city: ix.city, ix: a.ix, capacityMbps: PEER_CAPACITY }, 0, 0);
        s.routingVersion++;
        log(`${t.name} accepted peering at ${ix.name}.`);
      } else {
        log(`${t.name} declined peering at ${ix.name}.`);
      }
      return;
    }
    case "upgradeLink": {
      const link = livePlayerLink(s, a.link);
      if (isCustomerLink(s, a.link)) fail("Customer links are sized by the customer");
      checkMbps(a.mbps);
      if (a.mbps <= link.capacityMbps) fail(`New capacity must exceed ${link.capacityMbps} Mbps`);
      if (link.ix !== null && a.mbps > IX_PORT_MAX_MBPS) fail(`IX ports are limited to ${IX_PORT_MAX_MBPS} Mbps`);
      link.capacityMbps = a.mbps;
      const st = s.links[a.link];
      if (st && link.rel === "p2c") st.commitMbps = a.mbps;
      s.demandVersion++;
      log(`Upgraded ${describeLink(s, a.link)} to ${a.mbps} Mbps.`);
      return;
    }
    case "cancelLink": {
      livePlayerLink(s, a.link);
      if (isCustomerLink(s, a.link)) fail("You cannot cancel a customer link: customers leave on their own");
      finalBill(s, a.link);
      const st = s.links[a.link];
      if (st) st.status = "removed";
      s.routingVersion++;
      log(`Cancelled ${describeLink(s, a.link)}.`);
      return;
    }
    case "setPrice": {
      inRange(a.pricePerMbps, 50, 5000, "Price per Mbps");
      s.playerPrice = a.pricePerMbps;
      log(`Set your price to ${a.pricePerMbps} cents per Mbps.`);
      return;
    }
    case "setSessionPolicy": {
      livePlayerLink(s, a.link);
      inRange(a.localPref, 0, 1000, "Local preference");
      inRange(a.prepend, 0, 5, "Prepend");
      inRange(a.med, 0, 1000, "MED");
      const key = sessionKey(P, a.link);
      const next: SessionPolicy = { ...s.policies.sessions[key] };
      if (a.localPref !== undefined) next.localPref = a.localPref;
      if (a.prepend !== undefined) next.prepend = a.prepend;
      if (a.med !== undefined) next.med = a.med;
      s.policies.sessions[key] = next;
      s.routingVersion++;
      log(`Updated the session policy on ${describeLink(s, a.link)}.`);
      return;
    }
    case "setCustomerFilter": {
      const cust = s.customers.find((c) => c.link === a.link) ?? fail(`Link ${a.link} is not a customer link`);
      const key = sessionKey(P, a.link);
      const next: SessionPolicy = { ...s.policies.sessions[key] };
      if (a.enabled) {
        const pfx = s.world.prefixes.find((p) => p.owner === cust.asn) ?? fail(`AS${cust.asn} has no prefix`);
        next.allowPrefixes = [pfx.id];
      } else {
        delete next.allowPrefixes;
      }
      s.policies.sessions[key] = next;
      s.routingVersion++;
      log(`${a.enabled ? "Enabled" : "Disabled"} the prefix filter on ${describeLink(s, a.link)}.`);
      return;
    }
    case "setRov": {
      if (!s.unlocked.rov) fail("Route origin validation is locked");
      s.policies.ases[P] = { ...s.policies.ases[P], rov: a.enabled };
      s.routingVersion++;
      log(`${a.enabled ? "Enabled" : "Disabled"} route origin validation.`);
      return;
    }
    case "createRoa": {
      if (!s.unlocked.roa) fail("ROAs are locked");
      const pfx = s.world.prefixes.find((p) => p.owner === P) ?? fail("You have no prefix");
      if (s.world.roas.some((r) => r.prefix === pfx.id && r.asn === P)) fail("You already have a ROA");
      const i = s.world.roas.findIndex((r) => r.prefix > pfx.id);
      const roa = { prefix: pfx.id, asn: P };
      if (i < 0) s.world.roas.push(roa);
      else s.world.roas.splice(i, 0, roa);
      s.routingVersion++;
      log(`Created a ROA for ${pfx.label}.`);
      return;
    }
    case "setBlackhole": {
      if (!s.unlocked.blackhole) fail("Blackhole communities are locked");
      const cust = s.customers.find((c) => c.asn === a.customer) ?? fail(`AS${a.customer} is not your customer`);
      const on = s.blackholed.includes(a.customer);
      if (a.enabled && !on) insertSorted(s.blackholed, a.customer);
      else if (!a.enabled && on) s.blackholed.splice(s.blackholed.indexOf(a.customer), 1);
      s.demandVersion++;
      log(`${a.enabled ? "Enabled" : "Disabled"} blackholing for ${describeLink(s, cust.link)}.`);
      return;
    }
    default:
      fail("Unknown action type");
  }
}
