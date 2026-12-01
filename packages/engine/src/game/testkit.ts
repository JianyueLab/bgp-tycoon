import { containsPrefix, type AsKind, type Router, type World } from "@bgp-tycoon/core";
import { expect } from "bun:test";
import type { NetState } from "../net/types.ts";
import { applyAction } from "./actions.ts";
import type { Engine } from "./engine.ts";
import { serialize } from "./serialize.ts";
import { nextId, type Offer, type SessionType } from "./state.ts";

/** Test helpers for game scenarios on generated worlds. Used only by tests. */

export const cityOf = (w: World, r: Router) => w.datacenters[r.datacenter]!.city;
export const playerRouters = (w: World) => w.routers.filter((r) => r.asn === w.playerAsn);
export const home = (e: Engine) => playerRouters(e.state.world)[0]!;
export const kindOf = (w: World, asn: number): AsKind => w.ases.find((a) => a.asn === asn)!.kind;

/** A player router in `datacenter`, renting a rack and buying a `model` router there when there is none. */
export function routerIn(e: Engine, datacenter: number, model: Router["model"] = "medium"): Router {
  const w = () => e.state.world;
  const have = playerRouters(w()).find((r) => r.datacenter === datacenter);
  if (have) return have;
  if (!e.state.racks.some((r) => r.datacenter === datacenter)) applyAction(e, { type: "rentRack", datacenter });
  applyAction(e, { type: "buyRouter", datacenter, model });
  return playerRouters(w()).at(-1)!;
}

/** `routerIn`, plus a 10G circuit to the home router when the router is new, so iBGP can come up. */
export function connectedRouterIn(e: Engine, datacenter: number): Router {
  const before = playerRouters(e.state.world).length;
  const r = routerIn(e, datacenter);
  if (playerRouters(e.state.world).length > before) applyAction(e, { type: "orderCircuit", a: home(e).id, b: r.id, mbps: 10_000 });
  return e.state.world.routers.find((x) => x.hostname === r.hostname)!;
}

/** An offer from `asn` in `city`, as Task 7's offer generation would create it. */
export function addOffer(e: Engine, asn: number, city: number, mbps = 1000, sessionType: SessionType = "full"): Offer {
  const s = e.state;
  const o: Offer = { id: nextId(s), asn, city, mbps, sessionType, centsPerMbps: 200, created: s.day, expires: s.day + 30 };
  s.offers.push(o);
  return o;
}

/** Expects `fn` to throw an `ActionError` and to leave the state byte-identical. */
export function expectRejected(e: Engine, fn: () => void, message?: RegExp): void {
  const before = serialize(e.state);
  let error: unknown = null;
  try {
    fn();
  } catch (err) {
    error = err;
  }
  expect((error as Error | null)?.name).toBe("ActionError");
  if (message) expect((error as Error).message).toMatch(message);
  expect(serialize(e.state)).toBe(before);
}

/** Dense ids and consistent references between links, IX members and interfaces. */
export function expectConsistentWorld(w: World): void {
  w.routers.forEach((r, i) => expect(r.id).toBe(i));
  w.links.forEach((l, i) => {
    expect(l.id).toBe(i);
    for (const end of [l.a, l.b]) expect(w.routers[end.router]!.interfaces.find((x) => x.name === end.iface)?.link).toBe(i);
  });
  for (const m of w.ixMembers) expect(w.routers[m.router]!.interfaces.find((x) => x.name === m.iface)?.ix).toBe(m.ix);
  for (const r of w.routers) {
    const names = r.interfaces.map((i) => i.name);
    expect(new Set(names).size).toBe(names.length);
    for (const i of r.interfaces) {
      if (i.link !== null) expect([w.links[i.link]!.a, w.links[i.link]!.b].some((end) => end.router === r.id && end.iface === i.name)).toBe(true);
      if (i.ix !== null) expect(w.ixMembers.some((m) => m.router === r.id && m.iface === i.name)).toBe(true);
    }
  }
}

/** "<hostname> <proto>: <state> <info>" for every session of the player's routers and their counterparts that is not Established. */
export function downPlayerSessions(e: Engine, net: NetState): string[] {
  const w = e.state.world;
  const mine = new Set(playerRouters(w).map((r) => r.id));
  return net.sessions
    .filter((x) => (mine.has(x.router) || (x.peerRouter !== null && mine.has(x.peerRouter))) && x.state !== "Established")
    .map((x) => `${w.routers[x.router]!.hostname} ${x.proto}: ${x.state} ${x.info}`);
}

/**
 * Valley-free check from the neighbours' side: every route an AI router (other than a player customer) holds with
 * AS path starting at the player must be a prefix of the player's cone (its blocks and its customers' blocks).
 */
export function valleyFreeViolations(e: Engine, net: NetState): string[] {
  const w = e.state.world;
  const P = w.playerAsn;
  const customers = new Set(w.relations.filter((r) => r.rel === "p2c" && r.a === P).map((r) => r.b));
  const cone = w.ases.filter((a) => a.asn === P || customers.has(a.asn)).flatMap((a) => [...a.blocks4, ...a.blocks6]);
  const out: string[] = [];
  for (const r of w.routers) {
    if (r.asn === P || customers.has(r.asn)) continue;
    for (const af of [4, 6] as const) {
      for (const [net4, entries] of net.routers[r.id]!.tables[af]) {
        for (const x of entries) {
          if (x.route.bgp?.path[0] === P && !cone.some((c) => containsPrefix(c, x.route.net))) out.push(`${r.hostname} ${net4} via ${x.from}`);
        }
      }
    }
  }
  return out;
}
