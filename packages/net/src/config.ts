import type { FilterProgram } from "./filter.ts";
import type { IpAddr, Prefix, PrefixRange } from "./ip.ts";

/**
 * Unified running config: what a personality compiles its configuration files to.
 * The network core knows nothing about the syntax that produced it.
 */
export interface RunningConfig {
  hostname: string;
  /** u32 */
  routerId: number;
  /** Interfaces named in the topology, plus `lo` (always a loopback). Others are ignored. */
  interfaces: Interface[];
  statics: StaticRoute[];
  ospf: OspfInstance[];
  /** `confederation`: the confederation AS when `localAs` is a member AS of a BGP confederation (RFC 5065). */
  bgp: { localAs: number; sessions: BgpSession[]; confederation?: number } | null;
  /**
   * Prefixes offered to BGP from non-BGP routes (static/direct/OSPF), resolved by the personality.
   * An entry is advertised only while the device has a non-BGP route for exactly that prefix;
   * each session's export policy still applies.
   */
  originate: Prefix[];
  /**
   * Offer every best OSPF route to BGP as well (as in BIRD, where OSPF routes sit in the table BGP exports from);
   * each session's export policy still applies, and a prefix with a better static or direct route is not offered.
   */
  originateOspf: boolean;
  /**
   * BIRD only: its kernel protocols per family. Only BIRD's best routes their export filter accepts enter the FIB;
   * `null`: no kernel protocol for that family. Absent (vendor-x, AI routers): every best route enters.
   */
  kernel?: KernelChannels;
  /** BIRD only: `false` when no `protocol device` runs, so BIRD knows no interfaces. Absent: true. */
  device?: boolean;
  /** Routes the kernel holds outside BIRD (`proto static`); BIRD does not see them. */
  kernelRoutes?: KernelStatic[];
  /** M6: ROA tables (BIRD `roa4 table r4;`); RPKI caches fill them and `roa` matches read them. */
  roaTables?: RoaTable[];
  /** M6: RPKI-to-router sessions (RFC 8210) to validator caches, each filling ROA tables of this device. */
  rpki?: RpkiCache[];
  /** M6: this device is an RPKI validator: it serves `roas` over RPKI-to-router on `port` at each of its addresses. */
  rtrServer?: RtrServer;
}

export interface KernelChannel {
  export: Policy;
  /** BIRD `merge paths yes limit N`: a BGP best route reaches the kernel with the next hops of the equal BGP routes. */
  mergePaths?: number;
}

export interface KernelChannels {
  4: KernelChannel | null;
  6: KernelChannel | null;
}

/** A route the kernel holds outside BIRD: from systemd-networkd, or added at runtime with `ip route`. */
export interface KernelStatic {
  net: Prefix;
  via: IpAddr | null;
  /** The interface; null: the one whose network holds `via`. */
  dev: string | null;
  metric: number;
  /** Added with `ip route`: a networkd reload drops it. */
  runtime?: true;
  /** `ip route add … nexthop via A [dev X] [weight N] …`: every next hop (`via`/`dev` are the first one's). */
  nexthops?: { via: IpAddr; dev: string | null; weight: number }[];
}

/** Route origin authorisation as a validator hands it to routers: `prefix` up to `maxLen` may be originated by `asn`. */
export interface Roa {
  prefix: Prefix;
  maxLen: number;
  asn: number;
}

/** RFC 6811 origin validation state. */
export type RoaState = "valid" | "invalid" | "unknown";

export interface RoaTable {
  name: string;
  af: 4 | 6;
}

export interface RpkiCache {
  /** Unique per device (the BIRD protocol name, the vendor-x session address). */
  name: string;
  remote: IpAddr;
  port: number;
  /** Source address of the connection (BIRD `local address`); absent: the egress interface's. */
  local?: IpAddr;
  /** ROA tables this cache fills, at most one per family. */
  tables: { af: 4 | 6; table: string }[];
  /** Seconds the ROAs of a lost cache stay in the tables after its last update (BIRD `expire`; default 7200). */
  expire?: number;
}

export interface RtrServer {
  port: number;
  /** RTR session id and serial number (RFC 8210): the serial goes up with each published change. */
  sessionId: number;
  serial: number;
  roas: Roa[];
}

export interface Interface {
  name: string;
  up: boolean;
  mtu: number;
  /** Address with its prefix length; host bits set. */
  addrs: { addr: IpAddr; len: number }[];
  /** A VLAN interface (`.netdev` `Kind=vlan`): frames tagged `id` on interface `parent`. */
  vlan?: { parent: string; id: number };
  /** A bond interface (`.netdev` `Kind=bond`); its members name it in `master`. */
  bond?: { mode: string };
  /** A bond member: the bond it belongs to. It carries no addresses of its own. */
  master?: string;
}

export interface StaticRoute {
  net: Prefix;
  /** Gateway; must lie in a connected prefix for the route to be installed. */
  via: IpAddr | null;
  /** Discard silently. A route with neither `via` nor `blackhole` is an unreachable route. */
  blackhole: boolean;
  /** BIRD `via A via B …`: every gateway with its weight (`via` is the first); unresolved ones are skipped. */
  multipath?: { via: IpAddr; weight: number }[];
}

export interface OspfInstance {
  /** 2 carries IPv4, 3 carries IPv6. */
  version: 2 | 3;
  areas: OspfArea[];
  /** BIRD `ecmp yes limit N`: next hops per route at most (absent or 1: a single path). */
  ecmp?: number;
  /** The BIRD protocol name, for log lines. */
  name?: string;
  /**
   * Redistribution (BIRD's OSPF channel `export`): the device's static routes and the connected prefixes it
   * originates that this policy accepts become external routes (type 2, metric 10000). Absent: none.
   */
  export?: Policy;
}

export interface OspfArea {
  id: number;
  ifaces: OspfIface[];
  /** Absent: a normal area. Stub areas carry no externals; NSSAs carry their own as type 7. */
  type?: "stub" | "nssa";
  /** BIRD `summary yes`: inter-area summaries go into the stub area or NSSA too (default: only a default route). */
  summary?: true;
  /** BIRD `default cost`: cost of the default route an ABR injects into the stub area or NSSA (default 1000). */
  defaultCost?: number;
  /** BIRD `translator yes`: this ABR translates the NSSA's type-7 routes (default: elected, highest router id). */
  translator?: true;
  /** BIRD `virtual link RID`: virtual links through this (transit) area to the routers with these ids. */
  vlinks?: number[];
}

/** OSPF packet authentication of an interface (absent: none). */
export interface OspfAuth {
  type: "simple" | "cryptographic";
  /** The first configured password, and its id. */
  password: string;
  id: number;
}

export interface OspfIface {
  name: string;
  cost: number;
  passive: boolean;
  /** BIRD `priority`: DR election on a broadcast segment (default 1; 0 never DR). */
  priority?: number;
  /** BIRD `ecmp weight`: this interface's next hops weigh N (default 1). */
  weight?: number;
  auth?: OspfAuth;
}

export interface BgpSession {
  /** Unique per device. */
  name: string;
  peer: IpAddr;
  peerAs: number;
  /** Local address; `null` picks the egress interface address. */
  source: IpAddr | null;
  multihop: boolean;
  /** The peer is our route-reflector client. */
  rrClient: boolean;
  /** The peer is our route-server client (eBGP): routes go out without our AS prepended and with the next hop unchanged. */
  rsClient?: true;
  /** The protocol is disabled (BIRD `birdc disable`, `disable after error`): it neither connects nor accepts. */
  disabled?: true;
  /** BIRD `passive`: never initiates; the session comes up only when the neighbour connects. */
  passive?: true;
  /** BIRD `allow local as [n]`: accept paths holding the local AS up to `n` times; `"all"`: no loop check. */
  allowLocalAs?: number | "all";
  /** BIRD `disable after error`: a session error disables the protocol (the personality applies it). */
  disableAfterError?: true;
  /** BIRD `confederation member`: the neighbour is in another member AS of our confederation. */
  confedMember?: true;
  /** A link-local neighbour (BIRD `neighbor fe80::1%eth1`): the interface it is reached on; the session is single-hop. */
  iface?: string;
  /**
   * BIRD `neighbor range PREFIX as N`: a listener that never connects; each remote session from an address in the
   * range with AS `peerAs` spawns a passive session `<dynamicName><N>` (default `dynbgp`). `peer` is the range's address.
   */
  range?: Prefix;
  dynamicName?: string;
  /** A spawned dynamic session: the listener's name. */
  dynamic?: string;
  /** BIRD `default bgp_local_pref N`: eBGP-received routes start with this local-pref instead of 100. */
  defaultLocalPref?: number;
  /** Per family; `nextHopSelf` rewrites the next hop of every route exported over iBGP, reflected ones included. */
  /** `addPaths`: BIRD `add paths rx|tx|on` (RFC 7911): received with `rx`, sent with `tx`, `both` for on. */
  families: { af: 4 | 6; import: Policy; export: Policy; nextHopSelf: boolean; limits?: RouteLimits; keepFiltered?: true; addPaths?: "rx" | "tx" | "both" }[];
  /**
   * M7: the AS this session runs as when it is not the router's own (`bgp.localAs`).
   *
   * vendor-x `local-as` (Junos semantics): the router sends `asn` in its OPEN; with `alias` it falls back to its own AS
   * when the neighbour expects that one. Updates sent to the neighbour get `asn`, then the router's AS (only `asn` for
   * routes the router originates, or with `noPrependGlobal`; with `alias`, only the AS the session came up with).
   * Routes received get `asn` prepended unless `private` or `alias`. Loops are detected on the router's AS and on
   * every local AS configured on the device.
   *
   * BIRD `local as` per protocol (`separate`): the protocol is a BGP speaker of `asn` alone: only `asn` is prepended
   * on export, nothing on import, and loops are detected on `asn` only.
   */
  localAs?: { asn: number; private: boolean; alias: boolean; noPrependGlobal: boolean; separate?: true };
}

/** BIRD channel route limit actions. */
export type LimitAction = "warn" | "block" | "restart" | "disable";
export type LimitDir = "receive" | "import" | "export";
export interface RouteLimit {
  max: number;
  action: LimitAction;
  /** `restart`: seconds the session stays down before it reconnects (vendor-x `teardown idle-timeout`); none: BIRD's error wait, or vendor-x's short retry after a bare `teardown`. */
  idle?: number;
}
/**
 * Per-family route limits, as in BIRD: `receive` counts the routes received and kept (with `keepFiltered`, the
 * rejected ones too), `import` the routes the import policy accepted, `export` the routes sent. Going over `max`:
 * `warn` changes nothing, `block` drops the excess routes (import: as if rejected), `restart` takes the session down
 * until it reconnects, `disable` until the protocol is enabled again (see `BgpLimitMemory`). A vendor-x `teardown` is
 * `restart` (with `idle-timeout N`, `idle`), or `disable` with `idle-timeout forever`.
 */
export interface RouteLimits {
  receive?: RouteLimit;
  import?: RouteLimit;
  export?: RouteLimit;
}

export type Policy = { kind: "all" } | { kind: "none" } | { kind: "rules"; rules: Rule[]; default: "accept" | "reject" } | { kind: "program"; program: FilterProgram };

/** All matches must hold; then actions apply and `terminal` decides (null: continue with the next rule). */
export interface Rule {
  match: Match[];
  actions: Action[];
  terminal: "accept" | "reject" | null;
}

export type Match =
  | { kind: "prefix"; set: PrefixRange[]; negate: boolean }
  | { kind: "asPath"; pattern: AsPathPattern; negate: boolean }
  /** True when the route carries any of `values`. */
  | { kind: "community"; values: [number, number][]; negate: boolean }
  /** True when the route carries a large community (RFC 8092) matching any of `values`; `null` matches any number. */
  | { kind: "largeCommunity"; values: LargeCommunityPattern[]; negate: boolean }
  | { kind: "source"; source: "bgp" | "static" | "direct" | "ospf" }
  /**
   * M6: the route's RFC 6811 state is one of `states`, checked against the device's ROA tables in `tables` of the
   * route's family (none of that family: unknown). `origin` is the origin AS, `null` for the last AS of the path; an
   * empty path (the router's own routes) has `emptyOrigin`: the router's own AS as RFC 6811 says (vendor-x), or 0 when
   * absent (BIRD's `bgp_path.last`). `needsPath`: as BIRD's `roa_check(table)`, a route without an AS path (not from
   * BGP) is a filter error and the policy rejects it. `badTable`: the table is not a ROA table (BIRD
   * `roa_check(master4)`), so every check is a filter runtime error and the policy rejects every route that reaches
   * it. `line`: where the check is written, for the personality's runtime error messages.
   */
  | { kind: "roa"; tables: string[]; origin: number | null; emptyOrigin?: number; states: RoaState[]; negate: boolean; needsPath?: true; badTable?: true; line?: number };

export type Action =
  | { kind: "localPref"; value: number }
  | { kind: "med"; value: number }
  | { kind: "prepend"; asn: number; count: number }
  | { kind: "communityAdd"; value: [number, number] }
  | { kind: "communityDelete"; value: [number, number] }
  | { kind: "largeCommunityAdd"; value: LargeCommunity }
  | { kind: "largeCommunityDelete"; value: LargeCommunity };

/** RFC 8092 large community: global administrator (an AS number), local data 1, local data 2. */
export type LargeCommunity = [number, number, number];
export type LargeCommunityPattern = [number | null, number | null, number | null];

/**
 * Whole-path pattern, BIRD `[= … =]`: `asn` matches that AS, `one` (`?`) any single AS,
 * `any` (`*`) any sequence including none. The leftmost element is the neighbour AS.
 */
export type AsPathPattern = AsPathToken[];
export type AsPathToken = { kind: "asn"; asn: number } | { kind: "one" } | { kind: "any" };
