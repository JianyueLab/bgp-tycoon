import { ipEquals, type Interface, type IpAddr, type World } from "@bgp-tycoon/core";

/** A router port reached over layer 2: through `link`, or the LAN of `ix`. */
export interface L2Neighbor { router: number; iface: string; link: number | null; ix: number | null }
export interface Port { router: number; iface: string }

/** Map key for an address. */
export function addrKey(a: IpAddr): string {
  return a.af === 4 ? `4:${a.v}` : `6:${a.v.toString(16)}`;
}

/**
 * Layer-2 view of a world: interface state, neighbours per interface, address owners.
 * An interface is up when it is `lo`, its link is up, or it is a port of an IX that is not down (decision 2).
 */
export class Topology {
  readonly world: World;
  readonly ixDown: ReadonlySet<number>;
  /** `router` → interface name → state. */
  readonly #ifaces: Map<string, { iface: Interface; up: boolean; neighbors: L2Neighbor[] }>[];
  /** Global (non-link-local) interface addresses, every interface whatever its state. */
  readonly #owners = new Map<string, Port>();

  constructor(world: World, ixDown: readonly number[] = []) {
    this.world = world;
    this.ixDown = new Set(ixDown);
    this.#ifaces = world.routers.map((r) => {
      const m = new Map<string, { iface: Interface; up: boolean; neighbors: L2Neighbor[] }>();
      for (const i of r.interfaces) {
        const up = i.name === "lo" || (i.link !== null && (world.links[i.link]?.up ?? false)) || (i.ix !== null && !this.ixDown.has(i.ix));
        m.set(i.name, { iface: i, up, neighbors: [] });
        for (const a of [i.v4, i.v6]) {
          const k = a && addrKey(a.addr);
          if (k && !this.#owners.has(k)) this.#owners.set(k, { router: r.id, iface: i.name });
        }
      }
      return m;
    });
    const at = (p: Port) => this.#ifaces[p.router]?.get(p.iface);
    for (const l of world.links) {
      const a = at(l.a);
      const b = at(l.b);
      if (!l.up || !a?.up || !b?.up) continue;
      a.neighbors.push({ router: l.b.router, iface: l.b.iface, link: l.id, ix: null });
      b.neighbors.push({ router: l.a.router, iface: l.a.iface, link: l.id, ix: null });
    }
    for (const m of world.ixMembers) {
      const mine = at(m);
      if (!mine?.up) continue;
      for (const o of world.ixMembers) {
        if (o.ix !== m.ix || (o.router === m.router && o.iface === m.iface) || !at(o)?.up) continue;
        mine.neighbors.push({ router: o.router, iface: o.iface, link: null, ix: m.ix });
      }
    }
  }

  iface(router: number, name: string): Interface | undefined {
    return this.#ifaces[router]?.get(name)?.iface;
  }

  up(router: number, name: string): boolean {
    return this.#ifaces[router]?.get(name)?.up ?? false;
  }

  /** Interfaces of a router that are up, in interface order. */
  upIfaces(router: number): Interface[] {
    return [...(this.#ifaces[router]?.values() ?? [])].filter((x) => x.up).map((x) => x.iface);
  }

  /** Layer-2 neighbours on an interface; empty when it is down. */
  neighbors(router: number, iface: string): readonly L2Neighbor[] {
    return this.#ifaces[router]?.get(iface)?.neighbors ?? [];
  }

  /** The port holding a global address, whatever its state. */
  owner(a: IpAddr): Port | null {
    return this.#owners.get(addrKey(a)) ?? null;
  }

  /** The neighbour on `iface` holding `a` as its interface address or link-local. */
  neighborOwning(router: number, iface: string, a: IpAddr): L2Neighbor | null {
    for (const n of this.neighbors(router, iface)) {
      const i = this.iface(n.router, n.iface);
      if (!i) continue;
      if ((i.v4 && ipEquals(i.v4.addr, a)) || (i.v6 && ipEquals(i.v6.addr, a)) || (i.ll6 && ipEquals(i.ll6, a))) return n;
    }
    return null;
  }

  /** Does `router` hold `a` on any interface? */
  owns(router: number, a: IpAddr): boolean {
    return this.owner(a)?.router === router;
  }
}
