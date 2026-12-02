import {
  Allocator, containsIp, linkLocal, linkPair, maxLen, type As, type Interface, type IpAddr, type IxMember, type Link, type LinkKind, type Prefix,
  type Router, type RouterModelId, type World,
} from "@bgp-tycoon/core";
import { hashString } from "../rng.ts";
import { infra4, infra6 } from "../world/ases.ts";
import { cityDistanceKm } from "../world/geo.ts";
import { LONGHAUL_US_PER_KM, METRO_LATENCY_US, XCONNECT_LATENCY_US } from "../world/links.ts";
import { ROUTER_MODELS } from "../world/models.ts";
import { asSlug, city3, PLAYER_NAME } from "../world/names.ts";
import { PORT_10G_MBPS } from "./balance.ts";
import { reject } from "./errors.ts";
import type { GameState } from "./state.ts";

/**
 * World edits behind the game's actions. Ids stay dense (`routers[i].id === i`, `links[i].id === i`): removing a
 * router or link renumbers the ones after it and `remapIds` rewrites every id the game state holds.
 */

export function routerOf(w: World, id: number): Router {
  return w.routers[id] ?? reject(`No router ${id}`);
}

export function asOf(w: World, asn: number): As {
  return w.ases.find((a) => a.asn === asn) ?? reject(`No AS${asn}`);
}

export function cityOfRouter(w: World, r: Router): number {
  return (w.datacenters[r.datacenter] ?? reject(`No datacenter ${r.datacenter}`)).city;
}

/** A router owned by the player. */
export function playerRouter(w: World, id: number): Router {
  const r = Number.isSafeInteger(id) ? w.routers[id] : undefined;
  if (!r || r.asn !== w.playerAsn) reject(`Router ${id} is not one of your routers`);
  return r;
}

/** Link kind, latency and map distance between two routers' locations (as the world generator). */
export function placement(w: World, a: Router, b: Router): { kind: LinkKind; latencyUs: number; km: number } {
  if (a.datacenter === b.datacenter) return { kind: "xconnect", latencyUs: XCONNECT_LATENCY_US, km: 0 };
  const ca = cityOfRouter(w, a);
  const cb = cityOfRouter(w, b);
  if (ca === cb) return { kind: "metro", latencyUs: METRO_LATENCY_US, km: 0 };
  const km = cityDistanceKm(w.cities[ca]!, w.cities[cb]!);
  return { kind: "longhaul", latencyUs: Math.round(km * LONGHAUL_US_PER_KM), km };
}

/**
 * Why `r` has no free port for one more service of `speedMbps`, or null when it has one. A port runs any speed up to
 * its maximum: services up to 10G take a 10G port, or a fast port when the 10G ones are used up; faster services take
 * a fast port (up to the model's `fastPortMbps`). AI routers are not limited. `except`: an interface whose port is
 * being re-sized, counted as free. The UI offers only speeds without a problem.
 */
export function portProblem(w: World, r: Router, speedMbps: number, except: string | null = null): string | null {
  if (r.asn !== w.playerAsn) return null;
  const model = ROUTER_MODELS[r.model];
  const fastName = `${model.fastPortMbps / 1000}G`;
  const ports = `${model.id}: ${model.ports10g} × 10G, ${model.ports100g} × ${fastName}`;
  if (speedMbps > model.fastPortMbps) return `${r.hostname} has no port for ${speedMbps / 1000}G (${ports})`;
  const used = r.interfaces.filter((i) => i.name !== "lo" && i.name !== except);
  const slow = used.filter((i) => i.speedMbps <= PORT_10G_MBPS).length + (speedMbps <= PORT_10G_MBPS ? 1 : 0);
  const fast = used.filter((i) => i.speedMbps > PORT_10G_MBPS).length + (speedMbps > PORT_10G_MBPS ? 1 : 0);
  if (fast > model.ports100g || slow > model.ports10g + model.ports100g - fast) {
    return `${r.hostname} has no free ${speedMbps > PORT_10G_MBPS ? fastName : "10G"} port (${ports})`;
  }
  return null;
}

/** Throws the `portProblem`, if any. */
export function checkPort(w: World, r: Router, speedMbps: number, except: string | null = null): void {
  const problem = portProblem(w, r, speedMbps, except);
  if (problem !== null) reject(problem);
}

/** Lowest unused `ethN` name. */
export function nextIfaceName(r: Router): string {
  for (let n = 0; ; n++) if (!r.interfaces.some((i) => i.name === `eth${n}`)) return `eth${n}`;
}

function ifaceNumber(name: string): number {
  return name === "lo" ? -1 : Number(name.slice(3));
}

/** Adds an interface in name order (`lo`, `eth0`, `eth1`, …) with its link-local address. */
function addIface(w: World, r: Router, iface: Omit<Interface, "name" | "ll6">): string {
  const name = nextIfaceName(r);
  const at = r.interfaces.findIndex((i) => ifaceNumber(i.name) > ifaceNumber(name));
  const full: Interface = { name, ...iface, ll6: linkLocal(hashString(`${w.seed}/${r.hostname}/${name}`)) };
  r.interfaces.splice(at < 0 ? r.interfaces.length : at, 0, full);
  return name;
}

/** Lowest free prefix of length `len` in `block`, skipping its network address, every interface address and `extra`. */
export function freePrefix(w: World, block: Prefix, len: number, extra: readonly IpAddr[] = []): Prefix {
  const alloc = new Allocator(block);
  const seen = new Set<string>();
  const take = (a: IpAddr) => {
    const key = `${a.af}:${a.v}`;
    if (a.af !== block.af || !containsIp(block, a) || seen.has(key)) return;
    seen.add(key);
    alloc.reserve({ ...a, len: maxLen(a.af) } as Prefix);
  };
  take(block.af === 4 ? { af: 4, v: block.v } : { af: 6, v: block.v });
  for (const a of extra) take(a);
  for (const r of w.routers) for (const i of r.interfaces) for (const x of [i.v4, i.v6]) if (x) take(x.addr);
  try {
    return alloc.next(len);
  } catch {
    reject(`No free /${len} left in the address range`);
  }
}

function hostOf(p: Prefix): IpAddr {
  return p.af === 4 ? { af: 4, v: p.v } : { af: 6, v: p.v };
}

/** A new player router in `datacenter`: hostname `br<n>.<city3>.yournetwork`, loopbacks from the player's infrastructure range. */
export function addRouter(s: GameState, datacenter: number, model: RouterModelId): Router {
  const w = s.world;
  const dc = w.datacenters[datacenter] ?? reject(`No datacenter ${datacenter}`);
  const player = asOf(w, w.playerAsn);
  const tag = `${city3(w.cities[dc.city]!.name)}.${asSlug(PLAYER_NAME)}`;
  let n = 1;
  while (w.routers.some((r) => r.hostname === `br${n}.${tag}`)) n++;
  const loopback4 = hostOf(freePrefix(w, infra4(player), 32));
  const loopback6 = hostOf(freePrefix(w, infra6(player), 128));
  const r: Router = {
    id: w.routers.length,
    hostname: `br${n}.${tag}`,
    asn: w.playerAsn,
    datacenter,
    model,
    loopback4,
    loopback6,
    interfaces: [{ name: "lo", speedMbps: 0, link: null, ix: null, v4: { addr: loopback4, len: 32 }, v6: { addr: loopback6, len: 128 }, ll6: null }],
    configs: { "bird.conf": "" },
  };
  w.routers.push(r);
  return r;
}

/**
 * A new link between routers `a` and `b` (kind and latency from their locations). Addresses: a `/31` and `/127` from
 * the infrastructure range of `a`'s AS; `a` takes the lower address (as the world generator). Ports are checked on
 * player routers.
 */
export function addLink(s: GameState, aId: number, bId: number, capacityMbps: number): Link {
  const w = s.world;
  const a = routerOf(w, aId);
  const b = routerOf(w, bId);
  checkPort(w, a, capacityMbps);
  checkPort(w, b, capacityMbps);
  const owner = asOf(w, a.asn);
  const [a4, b4] = linkPair(freePrefix(w, infra4(owner), 31));
  const [a6, b6] = linkPair(freePrefix(w, infra6(owner), 127));
  const id = w.links.length;
  const { kind, latencyUs } = placement(w, a, b);
  const ia = addIface(w, a, { speedMbps: capacityMbps, link: id, ix: null, v4: { addr: a4, len: 31 }, v6: { addr: a6, len: 127 } });
  const ib = addIface(w, b, { speedMbps: capacityMbps, link: id, ix: null, v4: { addr: b4, len: 31 }, v6: { addr: b6, len: 127 } });
  const link: Link = { id, kind, a: { router: a.id, iface: ia }, b: { router: b.id, iface: ib }, capacityMbps, latencyUs, up: true };
  w.links.push(link);
  return link;
}

/**
 * Changes a link's capacity and the speed of both its interfaces. Each player end must have a port for the new speed
 * once its current one is freed (`checkPort`); a router's ports are counted by speed, not named, so an interface
 * moving from a 10G to a 100G port keeps its name and addresses and no config needs to change.
 */
export function resizeLink(s: GameState, id: number, capacityMbps: number): void {
  const w = s.world;
  const link = w.links[id] ?? reject(`No link ${id}`);
  for (const end of [link.a, link.b]) checkPort(w, routerOf(w, end.router), capacityMbps, end.iface);
  link.capacityMbps = capacityMbps;
  for (const end of [link.a, link.b]) routerOf(w, end.router).interfaces.find((i) => i.name === end.iface)!.speedMbps = capacityMbps;
}

/** Joins `router` to IX `ix` with a port of `speedMbps` and the next free LAN addresses. */
export function addIxMember(s: GameState, ixId: number, routerId: number, speedMbps: number): IxMember {
  const w = s.world;
  const ix = w.ixes[ixId] ?? reject(`No IX ${ixId}`);
  const r = routerOf(w, routerId);
  checkPort(w, r, speedMbps);
  const rs = ix.routeServer;
  const v4 = hostOf(freePrefix(w, ix.lan4, 32, rs ? [rs.addr4] : []));
  const v6 = hostOf(freePrefix(w, ix.lan6, 128, rs ? [rs.addr6] : []));
  const iface = addIface(w, r, { speedMbps, link: null, ix: ix.id, v4: { addr: v4, len: ix.lan4.len }, v6: { addr: v6, len: ix.lan6.len } });
  const m: IxMember = { ix: ix.id, router: r.id, iface };
  w.ixMembers.push(m);
  return m;
}

export function removeIxMember(s: GameState, ixId: number, routerId: number): void {
  const w = s.world;
  const k = w.ixMembers.findIndex((m) => m.ix === ixId && m.router === routerId);
  if (k < 0) reject(`Router ${routerId} is not on IX ${ixId}`);
  const m = w.ixMembers[k]!;
  w.ixMembers.splice(k, 1);
  const r = routerOf(w, routerId);
  r.interfaces = r.interfaces.filter((i) => i.name !== m.iface);
}

/**
 * Removes a link and its two interfaces; later links are renumbered. The caller drops every record of the link first;
 * an event acting on it (a fibre cut) is detached (`link: null`), so its expiry has nothing to restore.
 */
export function removeLink(s: GameState, id: number): void {
  const w = s.world;
  const link = w.links[id] ?? reject(`No link ${id}`);
  for (const e of s.events) if (e.link === id) e.link = null;
  for (const end of [link.a, link.b]) {
    const r = routerOf(w, end.router);
    r.interfaces = r.interfaces.filter((i) => i.name !== end.iface);
  }
  w.links.splice(id, 1);
  const map = (l: number) => (l > id ? l - 1 : l === id ? dangling(`link ${id}`) : l);
  w.links.forEach((l, k) => (l.id = k));
  for (const r of w.routers) for (const i of r.interfaces) if (i.link !== null) i.link = map(i.link);
  remapIds(s, (r) => r, map);
}

/** Removes a router without links or IX ports; later routers are renumbered. The caller drops every record of it first. */
export function removeRouter(s: GameState, id: number): void {
  const w = s.world;
  const r = routerOf(w, id);
  if (r.interfaces.some((i) => i.name !== "lo")) throw new Error(`${r.hostname} still has interfaces`);
  w.routers.splice(id, 1);
  const map = (x: number) => (x > id ? x - 1 : x === id ? dangling(`router ${id}`) : x);
  w.routers.forEach((x, k) => (x.id = k));
  for (const l of w.links) {
    l.a.router = map(l.a.router);
    l.b.router = map(l.b.router);
  }
  for (const m of w.ixMembers) m.router = map(m.router);
  remapIds(s, map, (l) => l);
}

/** Rewrites every router and link id held by the game state (not the world itself). */
export function remapIds(s: GameState, router: (id: number) => number, link: (id: number) => number): void {
  for (const o of s.routers) o.router = router(o.router);
  for (const c of s.circuits) c.link = link(c.link);
  for (const t of s.contracts) {
    t.router = router(t.router);
    t.link = link(t.link);
  }
  for (const p of s.ixPorts) p.router = router(p.router);
  for (const p of s.peerings) if (p.link !== null) p.link = link(p.link);
  for (const c of s.customers) {
    c.router = router(c.router);
    c.link = link(c.link);
  }
  for (const e of s.events) {
    if (e.link !== null) e.link = link(e.link);
    for (const x of e.edits) x.router = router(x.router);
  }
  const rekey = <T>(rec: Record<number, T>): Record<number, T> => {
    const out: Record<number, T> = {};
    for (const [k, v] of Object.entries(rec)) out[router(Number(k))] = v;
    return out;
  };
  s.drafts = rekey(s.drafts);
  s.history = rekey(s.history);
}

/** A removed router or link still referenced by the state: a bug in the action, not a player error. */
function dangling(what: string): never {
  throw new Error(`${what} was removed but is still referenced`);
}
