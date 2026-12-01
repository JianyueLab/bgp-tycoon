import type { Af, Channel, CompiledConfig, Filter, FilterRef, IpAddr, OspfIface, Protocol } from "@bgp-tycoon/core";
import type { FilterSpec, ProtoOpt, Stmt } from "./ast.ts";
import type { ResolvedProtocol, Symbols } from "./check.ts";
import { evalFilter } from "./interp.ts";

/** Name BIRD shows for anonymous filters (`filter { ... }`, `where ...`). */
const UNNAMED = "(unnamed)";
/** TTL BIRD uses for `multihop` without a number. */
const MULTIHOP_TTL = 64;

/** Builds the protocols of a checked config; call only when `check` reported no errors. */
export function compile(symbols: Symbols): CompiledConfig {
  const named = new Map<string, Filter>();
  const filter = (name: string, body: readonly Stmt[]): Filter => ({
    name,
    run: (route, ctx) => evalFilter(name, body, route, ctx, symbols),
  });
  const ref = (spec: FilterSpec): FilterRef => {
    switch (spec.k) {
      case "all":
      case "none":
        return { kind: spec.k };
      case "named": {
        let f = named.get(spec.name);
        if (f === undefined) {
          f = filter(spec.name, symbols.filters.get(spec.name)!.body);
          named.set(spec.name, f);
        }
        return { kind: "filter", filter: f };
      }
      case "inline":
        return { kind: "filter", filter: filter(UNNAMED, spec.body) };
      case "where": {
        const pos = spec.pos;
        const body: Stmt[] = [{ k: "if", pos, cond: spec.e, then: { k: "accept", pos, msg: null }, else: { k: "reject", pos, msg: null } }];
        return { kind: "filter", filter: filter(UNNAMED, body) };
      }
    }
  };
  return {
    routerId: symbols.routerId,
    protocols: symbols.protocols.map((p) => protocol(p, ref)),
    roaTables: symbols.roaTables.map((t) => ({ name: t.name, af: t.af })),
  };
}

/**
 * Channel defaults: import all / export none (BIRD 2 user guide §3.5: import "Default: all (except for
 * EBGP)", export "Default: none (except for EBGP and L3VPN)"). eBGP defaults to none both ways (RFC 8212),
 * so iBGP gets the general import all / export none.
 */
function channel(c: Extract<ProtoOpt, { k: "channel" }>, def: { import: FilterRef; export: FilterRef }, ref: (s: FilterSpec) => FilterRef): Channel {
  const out: Channel = { af: c.af, table: null, import: def.import, export: def.export, nextHopSelf: false, importLimit: null };
  for (const o of c.opts) {
    switch (o.k) {
      case "table": out.table = o.name; break;
      case "import": out.import = ref(o.spec); break;
      case "export": out.export = ref(o.spec); break;
      case "importLimit": out.importLimit = o.limit; break;
      case "nextHopSelf": out.nextHopSelf = o.on; break;
    }
  }
  return out;
}

const ALL: FilterRef = { kind: "all" };
const NONE: FilterRef = { kind: "none" };

function protocol(p: ResolvedProtocol, ref: (s: FilterSpec) => FilterRef): Protocol {
  const { name, opts } = p;
  const channelOpts = opts.filter((o) => o.k === "channel");
  const plain = (def = { import: ALL, export: NONE }) => channelOpts.map((c) => channel(c, def, ref));
  switch (p.decl.kind) {
    case "device":
      return { kind: "device", name };
    case "direct": {
      const interfaces = opts.flatMap((o) => (o.k === "interface" ? o.patterns : []));
      // Without `interface`, BIRD's direct protocol covers every interface (BIRD 2 user guide §6.7).
      return { kind: "direct", name, channels: plain(), interfaces: interfaces.length > 0 ? interfaces : ["*"] };
    }
    case "static":
      return {
        kind: "static", name, channel: plain()[0]!,
        routes: opts.flatMap((o) => (o.k === "route" ? [{ net: o.net, via: o.via, blackhole: o.via === null }] : [])),
      };
    case "ospf": {
      const version = p.decl.version;
      const af: Af = version === 2 ? 4 : 6;
      const ch = plain()[0] ?? { af, table: null, import: ALL, export: NONE, nextHopSelf: false, importLimit: null };
      const areas = opts.flatMap((o) => (o.k === "area" ? [{ id: o.id, interfaces: o.ifaces.map(ospfIface) }] : []));
      return { kind: "ospf", name, version, channel: ch, areas };
    }
    case "bgp":
      return bgp(p, ref);
    case "rpki":
      return { kind: "rpki", name, roaTables: opts.flatMap((o) => (o.k === "roaChannel" && o.table !== null ? [o.table] : [])) };
  }
}

/** Interface defaults: cost 10, broadcast, hello 10, dead = 4 × hello (BIRD 2 user guide §6.11 "cost", "hello", "dead count"). */
function ospfIface(d: Extract<ProtoOpt, { k: "area" }>["ifaces"][number]): OspfIface {
  const out: OspfIface = { patterns: d.patterns, cost: 10, type: "broadcast", stub: false, hello: 10, dead: 0 };
  let dead: number | null = null;
  for (const o of d.opts) {
    switch (o.k) {
      case "cost": out.cost = o.v; break;
      case "hello": out.hello = o.v; break;
      case "dead": dead = o.v; break;
      case "type": out.type = o.v; break;
      case "stub": out.stub = o.v; break;
    }
  }
  out.dead = dead ?? out.hello * 4;
  return out;
}

function bgp(p: ResolvedProtocol, ref: (s: FilterSpec) => FilterRef): Protocol {
  let localAs = 0;
  let neighborAddr: IpAddr | null = null;
  let neighborAs = 0;
  let sourceAddress: IpAddr | null = null;
  // Multihop is the default for iBGP, direct for eBGP (BIRD 2 user guide §6.4 "direct", "multihop").
  let multihop: number | null = p.ibgp ? MULTIHOP_TTL : null;
  let rrClient = false;
  let rrClusterId: number | null = null;
  let defaultLocalPref = 100;
  let password: string | null = null;
  for (const o of p.opts) {
    switch (o.k) {
      case "local":
        if (o.asn !== null) localAs = o.asn;
        if (o.ip !== null) sourceAddress = o.ip;
        break;
      case "neighbor":
        if (o.ip !== null) neighborAddr = o.ip;
        if (o.asn !== null) neighborAs = o.asn;
        break;
      case "sourceAddress": sourceAddress = o.ip; break;
      case "multihop": multihop = o.n; break;
      case "rrClient": rrClient = o.on; break;
      case "rrClusterId": rrClusterId = o.v; break;
      case "defaultLocalPref": defaultLocalPref = o.v; break;
      case "password": password = o.v; break;
      default: break;
    }
  }
  const def = p.ibgp ? { import: ALL, export: NONE } : { import: NONE, export: NONE };
  const channels = p.opts.filter((o) => o.k === "channel").map((c) => channel(c, def, ref));
  return {
    kind: "bgp", name: p.name, localAs, neighbor: { addr: neighborAddr!, asn: neighborAs }, sourceAddress, multihop, rrClient, rrClusterId,
    defaultLocalPref, password, channels,
  };
}
