/**
 * vendor-x compiler: a configuration tree → the unified running config, or Junos-style commit check errors
 * (`[edit protocols bgp group X] 'peer-as' is required`).
 */
import {
  afOf,
  comparePrefix,
  parseCidr,
  parseIp,
  parsePrefix,
  prefixKey,
  prefixOf,
  type Action,
  type AsPathPattern,
  type BgpSession,
  type RouteLimit,
  type RouteLimits,
  type Interface,
  type IpAddr,
  type LargeCommunity,
  type LargeCommunityPattern,
  type Match,
  type OspfInstance,
  type Policy,
  type Prefix,
  type PrefixRange,
  type RoaState,
  type RoaTable,
  type RpkiCache,
  type Rule,
  type RunningConfig,
  type StaticRoute,
} from "@bgp-tycoon/net";
import { formatCliError, parseConfig, serialize, setPath, tokenize, walk, emptyTree, type TNode } from "./tree.ts";

export interface VxContext {
  /** Used when `system host-name` is not set. */
  hostname: string;
}

export interface CommitError {
  /** Statement texts from the top, e.g. `["protocols", "bgp", "group upstream-a"]`. */
  path: string[];
  message: string;
}

export type VxResult = { ok: true; config: RunningConfig } | { ok: false; errors: CommitError[] };

export const formatCommitError = (e: CommitError): string => `[edit${e.path.length ? ` ${e.path.join(" ")}` : ""}] ${e.message}`;

/** Media MTU includes the 14-byte Ethernet header; the network core uses the IP MTU. */
export const ETHERNET_HEADER = 14;
/** Loopback name in vendor-x and in the running config. */
export const LOOPBACK = "lo0";

const kid = (n: TNode | undefined, key: string): TNode | undefined => n?.kids.find((k) => k.key === key);
const namedKids = (n: TNode | undefined, kw: string): TNode[] => n?.kids.filter((k) => k.kw === kw && k.kind === "named") ?? [];
const leafOf = (n: TNode | undefined, kw: string): string | null => n?.kids.find((k) => k.key === kw && k.kind === "leaf")?.value ?? null;
const listOf = (n: TNode | undefined, kw: string): string[] => n?.kids.find((k) => k.key === kw && k.kind === "list")?.values ?? [];
const flagOf = (n: TNode | undefined, kw: string): boolean => n?.kids.some((k) => k.key === kw && k.kind === "flag") ?? false;
const unquote = (s: string): string => s.replace(/^"|"$/g, "");

/** Running-config interface name of a vendor-x interface (`lo0` → `lo`, units dropped). */
export const coreIface = (name: string): string => {
  const phys = name.replace(/\.0$/, "");
  return phys === LOOPBACK ? "lo" : phys;
};
/** vendor-x logical interface name of a running-config interface (`lo` → `lo0.0`, `xe-0/0/0` → `xe-0/0/0.0`). */
export const vxUnit = (name: string): string => `${name === "lo" ? LOOPBACK : name}.0`;

/** ROA tables behind `routing-options validation`: every session fills both. */
export const VX_ROA_TABLES = { 4: "rv.inet.0", 6: "rv.inet6.0" } as const;
/** Default TCP port of an RPKI cache session. */
export const VX_RPKI_PORT = 2222;

const areaNum = (dotted: string): number => dotted.split(".").reduce((acc, x) => acc * 256 + Number(x), 0);

/** AS path regular expression → pattern: numbers, `.` any one AS, `.*` any run. */
function asPattern(re: string): AsPathPattern {
  return unquote(re)
    .split(/\s+/)
    .map((t) => (t === ".*" ? { kind: "any" as const } : t === "." ? { kind: "one" as const } : { kind: "asn" as const, asn: Number(t) }));
}

/** Prefix range of a route filter or prefix-list-filter match type. */
function range(p: Prefix, mod: string): PrefixRange {
  const max = afOf(p.addr) === 4 ? 32 : 128;
  if (mod === "exact") return { prefix: p, ge: p.len, le: p.len };
  if (mod === "orlonger") return { prefix: p, ge: p.len, le: max };
  if (mod === "longer") return { prefix: p, ge: p.len + 1, le: max };
  const upto = /^upto \/(\d+)$/.exec(mod);
  if (upto) return { prefix: p, ge: p.len, le: Number(upto[1]) };
  const plr = /^prefix-length-range \/(\d+)-\/(\d+)$/.exec(mod)!;
  return { prefix: p, ge: Number(plr[1]), le: Number(plr[2]) };
}

/** A community member: `a:b`, or `large:a:b:c` (RFC 8092) where `null` is a `*` wildcard. */
type Member = { large: false; value: [number, number] } | { large: true; value: LargeCommunityPattern };

function member(text: string): Member {
  if (!text.startsWith("large:")) return { large: false, value: text.split(":").map(Number) as [number, number] };
  return { large: true, value: text.slice(6).split(":").map((p) => (p === "*" ? null : Number(p))) as LargeCommunityPattern };
}

/** Every member must be present: one match per member. */
const memberMatch = (m: Member): Match => (m.large ? { kind: "largeCommunity", values: [m.value], negate: false } : { kind: "community", values: [m.value], negate: false });

interface Defs {
  prefixLists: Map<string, Prefix[]>;
  communities: Map<string, Member[]>;
  asPaths: Map<string, AsPathPattern>;
  policies: Map<string, TNode>;
  /** `routing-options validation` is configured. */
  validation: boolean;
  /** `routing-options autonomous-system`: the origin of routes with an empty AS path (RFC 6811). */
  localAs: number | null;
}

const SOURCES: Record<string, Match & { kind: "source" }> = {
  bgp: { kind: "source", source: "bgp" },
  static: { kind: "source", source: "static" },
  direct: { kind: "source", source: "direct" },
  ospf: { kind: "source", source: "ospf" },
  ospf3: { kind: "source", source: "ospf" },
};

/** Cartesian product: one entry per way of picking one option from each list. */
function product<T>(lists: T[][]): T[][] {
  return lists.reduce<T[][]>((acc, opts) => acc.flatMap((a) => opts.map((o) => [...a, o])), [[]]);
}

/**
 * One term → rules. Conditions of different kinds must all hold; several protocols, communities or AS paths are
 * alternatives, so the term becomes one rule per combination. Prefix lists and route filters form one prefix set.
 */
function termRules(term: TNode, path: string[], defs: Defs, errors: CommitError[]): { rules: Rule[]; nextHopSelf: boolean } {
  const from = kid(term, "from");
  const then = kid(term, "then");
  const fromPath = [...path, "from"];
  const set: PrefixRange[] = [];
  for (const name of listOf(from, "prefix-list")) {
    const list = defs.prefixLists.get(name);
    if (!list) errors.push({ path: fromPath, message: `Policy error: prefix-list ${name} referenced but not defined` });
    else set.push(...list.map((p) => range(p, "exact")));
  }
  for (const k of from?.kids ?? []) {
    if (k.kw === "prefix-list-filter") {
      const list = defs.prefixLists.get(k.value);
      if (!list) errors.push({ path: fromPath, message: `Policy error: prefix-list ${k.value} referenced but not defined` });
      else set.push(...list.map((p) => range(p, k.values[0]!)));
    } else if (k.kw === "route-filter") set.push(range(parsePrefix(k.value)!, k.values[0]!));
  }
  // Each alternative is a group of matches that must all hold.
  const alternatives: Match[][][] = [];
  const protocols = listOf(from, "protocol");
  if (protocols.length) alternatives.push(protocols.map((p) => [SOURCES[p]!]));
  const communities = listOf(from, "community");
  if (communities.length) {
    // A community with several members matches only when the route carries all of them.
    alternatives.push(
      communities.map((name) => {
        const members = defs.communities.get(name);
        if (!members) errors.push({ path: fromPath, message: `Policy error: community ${name} referenced but not defined` });
        return members ? members.map(memberMatch) : [{ kind: "community", values: [], negate: false } as Match];
      }),
    );
  }
  const asPaths = listOf(from, "as-path");
  if (asPaths.length) {
    alternatives.push(
      asPaths.map((name) => {
        const pattern = defs.asPaths.get(name);
        if (!pattern) errors.push({ path: fromPath, message: `Policy error: as-path ${name} referenced but not defined` });
        return [{ kind: "asPath", pattern: pattern ?? [], negate: false } as Match];
      }),
    );
  }
  const prefixMatch: Match[] = set.length || listOf(from, "prefix-list").length || (from?.kids ?? []).some((k) => k.kw === "prefix-list-filter") ? [{ kind: "prefix", set, negate: false }] : [];
  // Only BGP routes are validated; without `routing-options validation` they are all unverified and match no state.
  const state = leafOf(from, "validation-state") as RoaState | null;
  const validationMatch: Match[] =
    state === null
      ? []
      : defs.validation
        ? [{ kind: "source", source: "bgp" }, { kind: "roa", tables: [VX_ROA_TABLES[4], VX_ROA_TABLES[6]], origin: null, ...(defs.localAs !== null && { emptyOrigin: defs.localAs }), states: [state], negate: false }]
        : [{ kind: "roa", tables: [], origin: null, states: [], negate: false }];

  const actions: Action[] = [];
  const lp = leafOf(then, "local-preference");
  if (lp !== null) actions.push({ kind: "localPref", value: Number(lp) });
  const med = leafOf(then, "metric");
  if (med !== null) actions.push({ kind: "med", value: Number(med) });
  for (const c of namedKids(then, "community")) {
    const [op, name] = c.value.split(" ") as ["add" | "delete", string];
    const members = defs.communities.get(name);
    if (!members) errors.push({ path: [...path, "then"], message: `Policy error: community ${name} referenced but not defined` });
    for (const m of members ?? []) {
      if (!m.large) actions.push({ kind: op === "add" ? "communityAdd" : "communityDelete", value: m.value });
      else if (m.value.includes(null)) errors.push({ path: [...path, "then"], message: `Policy error: community ${name} has a wildcard; it can only be matched in from` });
      else actions.push({ kind: op === "add" ? "largeCommunityAdd" : "largeCommunityDelete", value: m.value as LargeCommunity });
    }
  }
  const prepend = leafOf(then, "as-path-prepend");
  if (prepend !== null) {
    // The first AS listed ends up leftmost: prepend from the right.
    for (const asn of unquote(prepend).split(/\s+/).reverse()) actions.push({ kind: "prepend", asn: Number(asn), count: 1 });
  }
  const terminal = flagOf(then, "accept") ? "accept" : flagOf(then, "reject") ? "reject" : null;
  const rules = product(alternatives).map((alt): Rule => {
    const match = [...prefixMatch, ...validationMatch, ...alt.flat()];
    return { match, actions, terminal };
  });
  return { rules, nextHopSelf: leafOf(then, "next-hop") === "self" };
}

/** A policy chain as one rule list; `nextHopSelf` when any term sets `next-hop self`. */
function chain(names: string[], where: string[], defs: Defs, errors: CommitError[]): { rules: Rule[]; nextHopSelf: boolean } {
  const rules: Rule[] = [];
  let nextHopSelf = false;
  for (const name of names) {
    const p = defs.policies.get(name);
    if (!p) {
      errors.push({ path: where, message: `Policy error: Policy ${name} referenced but not defined` });
      continue;
    }
    const base = ["policy-options", `policy-statement ${name}`];
    const terms = namedKids(p, "term").map((t) => ({ node: t, path: [...base, `term ${t.value}`] }));
    // `from`/`then` directly under the policy form a final unnamed term.
    if (kid(p, "from") || kid(p, "then")) terms.push({ node: p, path: base });
    for (const t of terms) {
      const r = termRules(t.node, t.path, defs, errors);
      rules.push(...r.rules);
      nextHopSelf ||= r.nextHopSelf;
    }
  }
  return { rules, nextHopSelf };
}

/** BGP's default export: active BGP routes only. */
const DEFAULT_EXPORT: Rule = { match: [{ kind: "source", source: "bgp" }], actions: [], terminal: "accept" };

/** Compiles a stored configuration (set lines). */
export const compileVx = (text: string, ctx: VxContext): VxResult => compileTree(parseConfig(text), ctx);

/**
 * Compiles set commands as a person types them (manual examples, a customer's snippet): blank lines and `#`
 * comments are skipped. Errors are the CLI's syntax error for the first bad line, or the commit check errors.
 */
export function compileSet(text: string, ctx: VxContext): { ok: true; config: RunningConfig; stored: string } | { ok: false; errors: string[] } {
  const tree = emptyTree();
  for (const [n, line] of text.split("\n").entries()) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const t = tokenize(trimmed);
    if (typeof t === "string" || t.words[0] !== "set" || t.pipes.length) return { ok: false, errors: [`line ${n + 1}: expected a set command`] };
    const w = walk(t.words.slice(1), "set");
    if ("message" in w) return { ok: false, errors: [`line ${n + 1}:`, ...formatCliError(w)] };
    setPath(tree, w.steps);
  }
  const res = compileTree(tree, ctx);
  return res.ok ? { ok: true, config: res.config, stored: serialize(tree) } : { ok: false, errors: res.errors.map(formatCommitError) };
}

export function compileTree(root: TNode, ctx: VxContext): VxResult {
  const errors: CommitError[] = [];
  const interfaces: Interface[] = [];
  for (const ifn of root.kids.find((k) => k.key === "interfaces")?.kids ?? []) {
    const name = coreIface(ifn.value);
    const unit = kid(ifn, "unit 0");
    const addrs: { addr: IpAddr; len: number }[] = [];
    for (const fam of ["family inet", "family inet6"]) for (const a of namedKids(kid(unit, fam), "address")) addrs.push(parseCidr(a.value)!);
    const mtu = leafOf(ifn, "mtu");
    interfaces.push({
      name,
      up: !flagOf(ifn, "disable") && !flagOf(unit, "disable"),
      mtu: name === "lo" ? 65536 : mtu === null ? 1500 : Number(mtu) - ETHERNET_HEADER,
      addrs,
    });
  }
  const ro = kid(root, "routing-options");
  const v4 = (list: { addr: IpAddr }[]) => list.map((a) => a.addr).filter((a): a is number => typeof a === "number");
  const rid = leafOf(ro, "router-id");
  const loV4 = v4(interfaces.find((i) => i.name === "lo")?.addrs ?? []);
  const allV4 = v4(interfaces.flatMap((i) => i.addrs));
  const routerId = rid !== null ? (parseIp(rid) as number) : (loV4[0] ?? (allV4.length ? Math.min(...allV4) : 0));

  const statics: StaticRoute[] = [];
  const routes = [
    ...namedKids(kid(ro, "static"), "route").map((r) => ({ r, path: ["routing-options", "static", `route ${r.value}`] })),
    ...namedKids(kid(kid(ro, "rib inet6.0"), "static"), "route").map((r) => ({ r, path: ["routing-options", "rib inet6.0", "static", `route ${r.value}`] })),
  ];
  for (const { r, path } of routes) {
    const nh = listOf(r, "next-hop");
    const discard = flagOf(r, "discard");
    if (!nh.length && !discard && !flagOf(r, "reject")) {
      errors.push({ path, message: "'next-hop', 'discard' or 'reject' is required" });
      continue;
    }
    statics.push({ net: parsePrefix(r.value)!, via: nh.length ? parseIp(nh[0]!) : null, blackhole: discard });
  }

  const protocols = kid(root, "protocols");
  const ospf: OspfInstance[] = [];
  for (const [kw, version] of [["ospf", 2], ["ospf3", 3]] as const) {
    const o = kid(protocols, kw);
    if (!o) continue;
    ospf.push({
      version,
      areas: namedKids(o, "area").map((a) => ({
        id: areaNum(a.value),
        ifaces: namedKids(a, "interface").map((i) => {
          const name = coreIface(i.value);
          const metric = leafOf(i, "metric");
          return { name, cost: metric !== null ? Number(metric) : name === "lo" ? 0 : 1, passive: flagOf(i, "passive") };
        }),
      })),
    });
  }

  // RPKI cache sessions, each filling both validation tables; a session listed in two groups counts once.
  const validation = kid(ro, "validation");
  const rpki: RpkiCache[] = [];
  for (const g of namedKids(validation, "group")) {
    for (const s of namedKids(g, "session")) {
      if (rpki.some((c) => c.name === s.value)) continue;
      const port = leafOf(s, "port");
      // Junos keeps a lost session's records for record-lifetime seconds (default 3600).
      const lifetime = leafOf(s, "record-lifetime");
      rpki.push({ name: s.value, remote: parseIp(s.value)!, port: port === null ? VX_RPKI_PORT : Number(port), tables: [{ af: 4, table: VX_ROA_TABLES[4] }, { af: 6, table: VX_ROA_TABLES[6] }], expire: lifetime === null ? 3600 : Number(lifetime) });
    }
  }
  const roaTables: RoaTable[] = validation ? [{ name: VX_ROA_TABLES[4], af: 4 }, { name: VX_ROA_TABLES[6], af: 6 }] : [];

  const asText = leafOf(ro, "autonomous-system");
  const localAs = asText === null ? null : Number(asText);
  const po = kid(root, "policy-options");
  const defs: Defs = {
    prefixLists: new Map(namedKids(po, "prefix-list").map((l) => [l.value, l.kids.map((e) => parsePrefix(e.value)!)])),
    communities: new Map(namedKids(po, "community").map((c) => [c.value, listOf(c, "members").map(member)])),
    asPaths: new Map((po?.kids ?? []).filter((k) => k.kw === "as-path").map((a) => [a.value, asPattern(a.values[0]!)])),
    policies: new Map(namedKids(po, "policy-statement").map((p) => [p.value, p])),
    validation: validation !== undefined,
    localAs,
  };

  const bgpNode = kid(protocols, "bgp");
  const sessions: BgpSession[] = [];
  const seen = new Map<string, string>();
  const groups = namedKids(bgpNode, "group");
  if (groups.some((g) => namedKids(g, "neighbor").length > 0) && localAs === null) errors.push({ path: ["routing-options"], message: "'autonomous-system' is required for BGP" });
  for (const g of groups) {
    const gpath = ["protocols", "bgp", `group ${g.value}`];
    const type = leafOf(g, "type");
    const neighbors = namedKids(g, "neighbor");
    if (type === null) {
      if (neighbors.length) errors.push({ path: gpath, message: "'type' is required" });
      continue;
    }
    const internal = type === "internal";
    if (!internal && kid(g, "cluster")) errors.push({ path: gpath, message: "'cluster' is only valid in an internal group" });
    const families = namedKids(g, "family").map((f) => (f.value === "inet" ? 4 : 6));
    // Junos prefix-limit counts every prefix received, hidden ones included. teardown closes the session: without
    // idle-timeout it is re-established a short time later, with idle-timeout N after N minutes, with `forever` only
    // after `clear bgp neighbor`. The limit-threshold percentage only starts warnings in the log.
    const limits = new Map<4 | 6, RouteLimits>();
    for (const f of namedKids(g, "family")) {
      const pl = kid(kid(f, "unicast"), "prefix-limit");
      if (!pl) continue;
      const max = leafOf(pl, "maximum");
      if (max === null) {
        errors.push({ path: [...gpath, `family ${f.value}`, "unicast", "prefix-limit"], message: "'maximum' is required" });
        continue;
      }
      const teardown = kid(pl, "teardown");
      const idle = leafOf(teardown, "idle-timeout");
      const limit: RouteLimit = !teardown ? { max: Number(max), action: "warn" } : idle === "forever" ? { max: Number(max), action: "disable" } : idle === null ? { max: Number(max), action: "restart" } : { max: Number(max), action: "restart", idle: Number(idle) * 60 };
      limits.set(f.value === "inet" ? 4 : 6, { receive: limit });
    }
    neighbors.forEach((n, i) => {
      const peer = parseIp(n.value)!;
      const npath = [...gpath, `neighbor ${n.value}`];
      const dup = seen.get(n.value);
      if (dup !== undefined) errors.push({ path: gpath, message: `neighbor ${n.value} is already configured in group ${dup}` });
      seen.set(n.value, g.value);
      const peerAsText = leafOf(n, "peer-as") ?? leafOf(g, "peer-as");
      let peerAs = peerAsText === null ? null : Number(peerAsText);
      if (internal) {
        if (peerAs !== null && localAs !== null && peerAs !== localAs) errors.push({ path: gpath, message: `'peer-as ${peerAs}' must be the local AS ${localAs} in an internal group` });
        peerAs = localAs;
      } else if (peerAs === null) {
        errors.push({ path: gpath, message: "'peer-as' is required" });
        return;
      }
      const local = leafOf(n, "local-address") ?? leafOf(g, "local-address");
      const source = local === null ? null : parseIp(local)!;
      if (source !== null && afOf(source) !== afOf(peer)) errors.push({ path: npath, message: `'local-address ${local}' is not in the address family of the neighbor` });
      // `local-as` at the neighbor replaces the group's.
      const laNode = kid(n, "local-as") ?? kid(g, "local-as");
      const laAs = leafOf(laNode, "autonomous-system");
      if (laNode && laAs === null) errors.push({ path: [...(kid(n, "local-as") ? npath : gpath), "local-as"], message: "'autonomous-system' is required" });
      // Neighbor-level policies replace the group's.
      const imp = listOf(n, "import").length ? listOf(n, "import") : listOf(g, "import");
      const exp = listOf(n, "export").length ? listOf(n, "export") : listOf(g, "export");
      const where = listOf(n, "import").length || listOf(n, "export").length ? npath : gpath;
      const ic = chain(imp, where, defs, errors);
      const ec = chain(exp, where, defs, errors);
      // eBGP without a policy accepts and advertises nothing; iBGP defaults to accepting all and advertising BGP routes.
      const importPolicy: Policy = imp.length ? { kind: "rules", rules: ic.rules, default: "accept" } : internal ? { kind: "all" } : { kind: "none" };
      const exportPolicy: Policy = exp.length ? { kind: "rules", rules: [...ec.rules, DEFAULT_EXPORT], default: "reject" } : internal ? { kind: "rules", rules: [DEFAULT_EXPORT], default: "reject" } : { kind: "none" };
      const af = afOf(peer);
      sessions.push({
        name: `${g.value}-${i + 1}`,
        peer,
        peerAs: peerAs ?? 0,
        source,
        multihop: flagOf(g, "multihop"),
        rrClient: internal && kid(g, "cluster") !== undefined,
        // Junos keeps rejected routes as hidden ones; they count towards the prefix limit.
        families: families.length && !families.includes(af) ? [] : [{ af, import: importPolicy, export: exportPolicy, nextHopSelf: internal && ec.nextHopSelf, ...(limits.has(af) && { limits: limits.get(af)!, keepFiltered: true as const }) }],
        ...(laAs !== null && { localAs: { asn: Number(laAs), private: flagOf(laNode, "private"), alias: flagOf(laNode, "alias"), noPrependGlobal: flagOf(laNode, "no-prepend-global-as") } }),
      });
    });
  }
  if (errors.length) return { ok: false, errors };

  // Every static and connected prefix is offered to BGP; export policies decide what leaves.
  const originate = new Map<string, Prefix>();
  for (const p of [...statics.map((s) => s.net), ...interfaces.flatMap((i) => i.addrs.map((a) => prefixOf(a.addr, a.len)))]) originate.set(prefixKey(p), p);
  return {
    ok: true,
    config: {
      hostname: leafOf(kid(root, "system"), "host-name") ?? ctx.hostname,
      routerId,
      interfaces,
      statics,
      ospf,
      bgp: localAs === null && sessions.length === 0 ? null : { localAs: localAs ?? 0, sessions },
      originate: [...originate.values()].sort(comparePrefix),
      originateOspf: ospf.length > 0,
      ...(roaTables.length > 0 ? { roaTables } : {}),
      ...(rpki.length > 0 ? { rpki } : {}),
    },
  };
}
