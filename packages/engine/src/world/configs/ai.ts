import { formatIp, formatPrefix, type Af, type As, type IpAddr, type Prefix, type Router, type World } from "@bgp-tycoon/core";

export const BOGONS4 = ["0.0.0.0/8+", "127.0.0.0/8+", "169.254.0.0/16+", "224.0.0.0/3+"];
export const BOGONS6 = ["::/8+", "fe80::/10+", "ff00::/8+"];
/** More specific than the longest prefix accepted from peers and providers. */
export const TOO_LONG4 = "0.0.0.0/0{25,32}";
export const TOO_LONG6 = "::/0{49,128}";
/** Longest prefix a customer may announce out of its cone. */
const CUSTOMER_MAX_LEN: Record<Af, number> = { 4: 24, 6: 48 };
const LOCAL_PREF = { customer: 200, peer: 100, provider: 50 } as const;
const COMMUNITY = { customer: 1, peer: 2, provider: 3 } as const;
/** Above this many routers an AS uses two route reflectors instead of a full mesh. */
export const FULL_MESH_MAX = 4;

export type Role = "customer" | "peer" | "provider";
/** One eBGP neighbour on one interface; it becomes one session per address family. */
export interface EbgpNeighbor { name: string; role: Role; asn: number; iface: string; addr4: IpAddr; addr6: IpAddr }
export interface IbgpNeighbor { router: Router; rrClient: boolean }

/** Per-world lookups shared by every router's config. */
export class ConfigContext {
  readonly #w: World;
  readonly #as = new Map<number, As>();
  readonly #cones = new Map<number, As[]>();
  readonly #ibgp = new Map<number, IbgpNeighbor[]>();

  constructor(w: World) {
    this.#w = w;
    for (const a of w.ases) this.#as.set(a.asn, a);
    for (const a of w.ases) this.#planIbgp(a.asn);
  }

  as(asn: number): As {
    return this.#as.get(asn) ?? fail(`no AS${asn}`);
  }

  /** The AS and, recursively, its customers. Sorted by ASN. */
  cone(asn: number): As[] {
    const hit = this.#cones.get(asn);
    if (hit) return hit;
    const out = new Map<number, As>([[asn, this.as(asn)]]);
    for (const r of this.#w.relations) if (r.rel === "p2c" && r.a === asn) for (const c of this.cone(r.b)) out.set(c.asn, c);
    const cone = [...out.values()].sort((a, b) => a.asn - b.asn);
    this.#cones.set(asn, cone);
    return cone;
  }

  /** Internal interfaces (ends of links whose other end is in the same AS) in interface order, with link latency. */
  internalLinks(r: Router): { iface: string; latencyUs: number }[] {
    const out: { iface: string; latencyUs: number }[] = [];
    for (const l of this.#w.links) {
      const [mine, other] = l.a.router === r.id ? [l.a, l.b] : l.b.router === r.id ? [l.b, l.a] : [null, null];
      if (mine && this.#router(other.router).asn === r.asn) out.push({ iface: mine.iface, latencyUs: l.latencyUs });
    }
    return out.sort((a, b) => Number(a.iface.slice(3)) - Number(b.iface.slice(3)));
  }

  ibgp(r: Router): IbgpNeighbor[] {
    return this.#ibgp.get(r.id) ?? [];
  }

  /** eBGP neighbours in interface order: link peers, then the IX route server, then bilateral IX peers. */
  ebgp(r: Router): EbgpNeighbor[] {
    const out: EbgpNeighbor[] = [];
    const add = (role: Role, asn: number, iface: string, addr4: IpAddr | undefined, addr6: IpAddr | undefined, prefix: string) =>
      out.push({ name: `${prefix}_${asn}_${iface}`, role, asn, iface, addr4: addr4 ?? fail(`no v4 for AS${asn}`), addr6: addr6 ?? fail(`no v6 for AS${asn}`) });
    for (const l of this.#w.links) {
      const [mine, other] = l.a.router === r.id ? [l.a, l.b] : l.b.router === r.id ? [l.b, l.a] : [null, null];
      if (!mine) continue;
      const peer = this.#router(other.router);
      if (peer.asn === r.asn) continue;
      const role = this.#role(r.asn, peer.asn);
      const ifc = this.#iface(peer, other.iface);
      add(role, peer.asn, mine.iface, ifc.v4?.addr, ifc.v6?.addr, role === "customer" ? "cust" : role === "provider" ? "up" : "peer");
    }
    for (const m of this.#w.ixMembers) {
      if (m.router !== r.id) continue;
      const ix = this.#w.ixes[m.ix] ?? fail(`no IX ${m.ix}`);
      if (ix.routeServer) add("peer", ix.routeServer.asn, m.iface, ix.routeServer.addr4, ix.routeServer.addr6, "rs");
      for (const o of this.#w.ixMembers) {
        if (o.ix !== m.ix || o.router === r.id) continue;
        const peer = this.#router(o.router);
        if (!this.#w.relations.some((x) => x.rel === "p2p" && ((x.a === r.asn && x.b === peer.asn) || (x.a === peer.asn && x.b === r.asn)))) continue;
        const ifc = this.#iface(peer, o.iface);
        add("peer", peer.asn, m.iface, ifc.v4?.addr, ifc.v6?.addr, "peer");
      }
    }
    return out;
  }

  #role(me: number, other: number): Role {
    const rel = this.#w.relations.find((x) => (x.a === me && x.b === other) || (x.a === other && x.b === me)) ?? fail(`AS${me} and AS${other} are not related`);
    if (rel.rel === "p2p") return "peer";
    return rel.a === me ? "customer" : "provider";
  }

  #router(id: number): Router {
    return this.#w.routers[id] ?? fail(`no router ${id}`);
  }

  #iface(r: Router, name: string) {
    return r.interfaces.find((i) => i.name === name) ?? fail(`no ${name} on ${r.hostname}`);
  }

  /** Full mesh up to FULL_MESH_MAX routers; beyond that the two routers with most internal links reflect. */
  #planIbgp(asn: number): void {
    const own = this.#w.routers.filter((r) => r.asn === asn);
    if (own.length <= FULL_MESH_MAX) {
      for (const r of own) this.#ibgp.set(r.id, own.filter((o) => o !== r).map((o) => ({ router: o, rrClient: false })));
      return;
    }
    const degree = new Map(own.map((r) => [r.id, this.internalLinks(r).length] as const));
    const rrs = own.slice().sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || a.id - b.id).slice(0, 2);
    for (const r of own) {
      const isRr = rrs.includes(r);
      this.#ibgp.set(r.id, isRr ? own.filter((o) => o !== r).map((o) => ({ router: o, rrClient: !rrs.includes(o) })) : rrs.map((o) => ({ router: o, rrClient: false })));
    }
  }
}

/** Configs for every router: generated BIRD 2 text for AI routers, empty for the player. */
export function withConfigs(w: World): Router[] {
  const ctx = new ConfigContext(w);
  return w.routers.map((r) => ({ ...r, configs: { "bird.conf": r.asn === w.playerAsn ? "" : aiConfig(ctx, r) } }));
}

/** One router's config as `withConfigs` would generate it for `w` (empty for a player router). */
export function regenerateRouterConfig(w: World, routerId: number): string {
  const r = w.routers[routerId] ?? fail(`no router ${routerId}`);
  return r.asn === w.playerAsn ? "" : aiConfig(new ConfigContext(w), r);
}

/** Player mode of the generator: the player's customers (ASNs) that receive only a default route. */
export interface PlayerMode { defaultOnly: ReadonlySet<number> }

/** The AI generator run for the player's routers (Easy difficulty), keyed by router id. */
export function generatePlayerConfigs(w: World, mode: PlayerMode): Map<number, string> {
  const ctx = new ConfigContext(w);
  return new Map(w.routers.filter((r) => r.asn === w.playerAsn).map((r) => [r.id, aiConfig(ctx, r, mode)]));
}

/** `player` switches to player mode: a different header and default-only customers. */
export function aiConfig(ctx: ConfigContext, r: Router, player: PlayerMode | null = null): string {
  const as = ctx.as(r.asn);
  const ebgp = ctx.ebgp(r);
  const ibgp = ctx.ibgp(r);
  const internal = ctx.internalLinks(r);
  const out: string[] = [];
  const emit = (...lines: string[]) => out.push(...lines);

  const origin = player ? "generated for you by bgp-tycoon (Easy); structural changes regenerate it" : "generated by bgp-tycoon";
  emit(`# ${r.hostname} (AS${as.asn} ${as.name}), ${origin}`, "", `router id ${formatIp(r.loopback4)};`, "");
  emit(`define OWN4 = [ ${as.blocks4.map(formatPrefix).join(", ")} ];`);
  emit(`define OWN6 = [ ${as.blocks6.map(formatPrefix).join(", ")} ];`);
  emit(`define OWN_SPACE4 = [ ${as.blocks4.map((p) => `${formatPrefix(p)}+`).join(", ")} ];`);
  emit(`define OWN_SPACE6 = [ ${as.blocks6.map((p) => `${formatPrefix(p)}+`).join(", ")} ];`);
  if (ebgp.length > 0) {
    emit(`define BOGONS4 = [ ${BOGONS4.join(", ")} ];`, `define BOGONS6 = [ ${BOGONS6.join(", ")} ];`);
    emit(`define TOO_LONG4 = [ ${TOO_LONG4} ];`, `define TOO_LONG6 = [ ${TOO_LONG6} ];`);
  }
  const customers = [...new Set(ebgp.filter((n) => n.role === "customer").map((n) => n.asn))].sort((a, b) => a - b);
  // Player mode: default-only customers get a blackhole default route, which goes nowhere else.
  const defaults = customers.filter((c) => player?.defaultOnly.has(c) ?? false);
  if (defaults.length > 0) emit(`define DEFAULT4 = [ 0.0.0.0/0 ];`, `define DEFAULT6 = [ ::/0 ];`);
  const noDefault = (af: 4 | 6) => (defaults.length > 0 ? [`if net ~ DEFAULT${af} then reject;`] : []);
  for (const c of customers) {
    const cone = ctx.cone(c);
    for (const af of [4, 6] as const) {
      const blocks = cone.flatMap((a) => (af === 4 ? a.blocks4 : a.blocks6));
      emit(`define CUSTOMER_${c}_${af} = [ ${blocks.map((p) => customerEntry(p)).join(", ")} ];`);
    }
  }
  emit("");

  const strip = `bgp_community.delete([(${as.asn}, *)]);`;
  const filter = (name: string, body: string[]) => emit(`filter ${name} {`, ...body.map((l) => `  ${l}`), "}", "");
  // A route reflector must not rewrite the next hop of reflected routes (`next hop self` would make clients
  // forward through it and loop); it sets itself only on routes it learned outside iBGP, like BIRD's
  // `next hop self ebgp`. Other routers never reflect and use plain `next hop self`.
  const reflector = ibgp.some((n) => n.rrClient);
  for (const af of [4, 6] as const) {
    const self = formatIp(af === 4 ? r.loopback4 : r.loopback6);
    const nhs = reflector ? [`if proto !~ "ibgp_*" then bgp_next_hop = ${self};`] : [];
    if (ibgp.length > 0) filter(`ibgp_out_${af}`, [...noDefault(af), `if net ~ OWN${af} then accept;`, `if net ~ OWN_SPACE${af} then reject;`, ...nhs, "accept;"]);
    if (ebgp.length === 0) continue;
    const imports = (role: Role, extra: string[]) => [
      `if net ~ OWN_SPACE${af} then reject;`,
      `if net ~ BOGONS${af} then reject;`,
      ...extra,
      strip,
      `bgp_community.add((${as.asn}, ${COMMUNITY[role]}));`,
      `bgp_local_pref = ${LOCAL_PREF[role]};`,
      "accept;",
    ];
    for (const c of customers) filter(`import_from_customer_${c}_${af}`, imports("customer", [`if net !~ CUSTOMER_${c}_${af} then reject;`]));
    if (ebgp.some((n) => n.role === "peer")) filter(`import_from_peer_${af}`, imports("peer", [`if net ~ TOO_LONG${af} then reject;`]));
    if (ebgp.some((n) => n.role === "provider")) filter(`import_from_provider_${af}`, imports("provider", [`if net ~ TOO_LONG${af} then reject;`]));
    if (customers.some((c) => !defaults.includes(c))) filter(`export_to_customer_${af}`, [...noDefault(af), `if net ~ OWN${af} then accept;`, `if net ~ OWN_SPACE${af} then reject;`, strip, "accept;"]);
    if (defaults.length > 0) filter(`export_default_to_customer_${af}`, [`if net ~ DEFAULT${af} then accept;`, "reject;"]);
    if (ebgp.some((n) => n.role !== "customer")) {
      filter(`export_to_peer_${af}`, [`if net ~ OWN${af} then accept;`, `if net ~ OWN_SPACE${af} then reject;`, `if (${as.asn}, ${COMMUNITY.customer}) ~ bgp_community then {`, `  ${strip}`, "  accept;", "}", "reject;"]);
    }
  }

  emit("protocol device {", "}", "");
  emit("protocol direct {", "  ipv4;", "  ipv6;", `  interface ${["lo", ...internal.map((l) => l.iface)].map((i) => `"${i}"`).join(", ")};`, "}", "");
  if (ebgp.length > 0) {
    emit("protocol static originate4 {", "  ipv4;", ...as.blocks4.map((p) => `  route ${formatPrefix(p)} blackhole;`), "}", "");
    emit("protocol static originate6 {", "  ipv6;", ...as.blocks6.map((p) => `  route ${formatPrefix(p)} blackhole;`), "}", "");
  }
  if (defaults.length > 0) {
    emit("protocol static default4 {", "  ipv4;", "  route 0.0.0.0/0 blackhole;", "}", "");
    emit("protocol static default6 {", "  ipv6;", "  route ::/0 blackhole;", "}", "");
  }
  for (const [v, af] of [[2, 4], [3, 6]] as const) {
    emit(`protocol ospf v${v} ospf${af} {`, `  ipv${af} { import all; export none; };`, "  area 0 {", `    interface "lo" { stub yes; };`);
    for (const l of internal) emit(`    interface "${l.iface}" { type ptp; cost ${ospfCost(l.latencyUs)}; };`);
    emit("  };", "}", "");
  }

  if (ibgp.length > 0) {
    for (const af of [4, 6] as const) {
      emit(`template bgp ibgp${af} {`, `  local as ${as.asn};`, `  source address ${formatIp(af === 4 ? r.loopback4 : r.loopback6)};`, "  multihop;");
      emit(`  ipv${af} { import all; export filter ibgp_out_${af};${reflector ? "" : " next hop self;"} };`, "}", "");
    }
    for (const n of ibgp) {
      const tag = n.router.hostname.split(".").slice(0, 2).join("_");
      for (const af of [4, 6] as const) {
        emit(`protocol bgp ibgp_${tag}_${af} from ibgp${af} {`, `  neighbor ${formatIp(af === 4 ? n.router.loopback4 : n.router.loopback6)} as ${as.asn};`);
        if (n.rrClient) emit("  rr client;", `  rr cluster id ${formatIp(r.loopback4)};`);
        emit("}", "");
      }
    }
  }

  for (const n of ebgp) {
    for (const af of [4, 6] as const) {
      const imp = n.role === "customer" ? `import_from_customer_${n.asn}_${af}` : `import_from_${n.role}_${af}`;
      const exp = n.role !== "customer" ? `export_to_peer_${af}` : defaults.includes(n.asn) ? `export_default_to_customer_${af}` : `export_to_customer_${af}`;
      emit(`protocol bgp ${n.name}_${af} {`, `  local as ${as.asn};`, `  neighbor ${formatIp(af === 4 ? n.addr4 : n.addr6)} as ${n.asn};`);
      emit(`  ipv${af} { import filter ${imp}; export filter ${exp}; };`, "}", "");
    }
  }
  return `${out.join("\n").trimEnd()}\n`;
}

/** OSPF cost: one per 100 µs of latency, at least 1. */
export function ospfCost(latencyUs: number): number {
  return Math.max(1, Math.round(latencyUs / 100));
}

function customerEntry(p: Prefix): string {
  return `${formatPrefix(p)}{${p.len},${Math.max(p.len, CUSTOMER_MAX_LEN[p.af])}}`;
}

function fail(message: string): never {
  throw new Error(message);
}
