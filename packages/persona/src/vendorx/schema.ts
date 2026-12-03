/**
 * The vendor-x configuration hierarchy (Junos style, M4 plan decision 3): which statements exist, what values
 * they take and how they print. `tree.ts` walks set commands through it; `compile.ts` reads the resulting tree.
 */
import { parseCidr, parseIp, parsePrefix, afOf } from "@bgp-tycoon/net";

/** Reads a value starting at `words[i]`: its printed text and how many words it used, or null when malformed. */
export interface Val {
  /** Shown in errors and help, e.g. `<ipv4-address>`. */
  label: string;
  take(words: readonly string[], i: number): { text: string; n: number } | null;
  /** Values the game knows but does not model (e.g. `family mpls`). */
  unsupported?: (word: string) => boolean;
  /** Completions offered for this value, when it is one of a few words. */
  options?: readonly string[];
}

export type SNode =
  /**
   * A keyword container; `any` takes a bare value as a child (interface names, prefix-list entries). `pos`: a
   * leaf written without its keyword (`teardown 80`); `flat`: printed on one line with its leaves (`teardown 80 idle-timeout 5;`).
   */
  | { k: "box"; kids: readonly Kid[]; any?: { v: Val; body: SNode; help: string }; pos?: { key: string; v: Val; help: string }; flat?: boolean }
  /** `keyword value { … }`; the body may depend on the value (`family inet` vs `family inet6`). */
  | { k: "named"; v: Val; body: SNode | ((value: string) => SNode); inline?: boolean }
  /** `keyword value;` with one value; setting it again replaces it. */
  | { k: "leaf"; v: Val }
  /** `keyword name value;`, keyed by keyword and name (`route-filter 10.0.0.0/8 orlonger`). */
  | { k: "namedLeaf"; v: Val; val: Val }
  /** `keyword value;` or `keyword [ v1 v2 ];`; setting adds values. */
  | { k: "list"; v: Val }
  | { k: "flag" }
  /** A real statement the game does not model. */
  | { k: "unsupported" };

export interface Kid {
  name: string;
  node: SNode;
  help: string;
  /** Statements of one choice group replace each other (`then accept` / `then reject`). */
  choice?: string;
}

const kid = (name: string, node: SNode, help: string, choice?: string): Kid => (choice === undefined ? { name, node, help } : { name, node, help, choice });
const box = (kids: readonly Kid[], any?: { v: Val; body: SNode; help: string }): SNode => (any ? { k: "box", kids, any } : { k: "box", kids });
const named = (v: Val, body: SNode | ((value: string) => SNode), inline?: boolean): SNode => (inline ? { k: "named", v, body, inline } : { k: "named", v, body });
const leaf = (v: Val): SNode => ({ k: "leaf", v });
const list = (v: Val): SNode => ({ k: "list", v });
const FLAG: SNode = { k: "flag" };
const EMPTY: SNode = { k: "box", kids: [] };
/** Real statements the game leaves out at one level. */
const unsupported = (names: string): Kid[] => names.split(" ").map((n) => kid(n, { k: "unsupported" }, "(not supported by the game)"));

const one = (label: string, parse: (w: string) => string | null, extra: Partial<Pick<Val, "unsupported" | "options">> = {}): Val => ({
  label,
  take: (words, i) => {
    const w = words[i];
    if (w === undefined) return null;
    const text = parse(w);
    return text === null ? null : { text, n: 1 };
  },
  ...extra,
});

const enumOf = (label: string, options: readonly string[], unsupportedValues: readonly string[] = []): Val =>
  one(label, (w) => (options.includes(w) ? w : null), { options, unsupported: (w) => unsupportedValues.includes(w) });

const uint = (label: string, min: number, max: number): Val =>
  one(label, (w) => (/^\d+$/.test(w) && Number(w) >= min && Number(w) <= max ? String(Number(w)) : null));

const NAME = (label: string): Val => one(label, (w) => (/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(w) ? w : null));
const TEXT: Val = one("<description>", (w) => (w.length > 0 ? (/\s/.test(w) ? `"${w}"` : w) : null));

const ipOf = (af: 4 | 6 | null) => (w: string): string | null => {
  const a = parseIp(w);
  return a !== null && (af === null || afOf(a) === af) ? w.toLowerCase() : null;
};
const cidrOf = (af: 4 | 6) => (w: string): string | null => {
  const c = parseCidr(w);
  return c && afOf(c.addr) === af ? w.toLowerCase() : null;
};
const prefixOf = (af: 4 | 6 | null) => (w: string): string | null => {
  const p = parsePrefix(w);
  return p && (af === null || afOf(p.addr) === af) ? w.toLowerCase() : null;
};

export const IPV4: Val = one("<ipv4-address>", ipOf(4));
const IP: Val = one("<ip-address>", ipOf(null));
const IPV6: Val = one("<ipv6-address>", ipOf(6));
const ASN: Val = uint("<as-number>", 1, 4294967295);

/** Physical interface names (`xe-0/0/0`, `et-0/0/48`, `ge-0/0/0`) and the loopback `lo0`. */
export const IFNAME_RE = /^(?:(?:xe|et|ge)-\d+\/\d+\/\d+|lo0)$/;
const IFNAME: Val = one("<interface-name>", (w) => (IFNAME_RE.test(w) ? w : null));
/** Only unit 0 is modelled. */
const UNIT: Val = {
  label: "<unit-number>",
  take: (words, i) => (words[i] === "0" ? { text: "0", n: 1 } : null),
  unsupported: (w) => /^\d+$/.test(w) && w !== "0",
};
/** `xe-0/0/0.0` or `xe-0/0/0` (unit 0 implied), printed with the unit. */
const OSPF_IFACE: Val = one("<interface-name>", (w) => {
  const m = /^(.+?)(?:\.(\d+))?$/.exec(w);
  if (!m || !IFNAME_RE.test(m[1]!) || (m[2] !== undefined && m[2] !== "0")) return null;
  return `${m[1]}.0`;
});
/** Area id: dotted quad or a number, printed dotted. */
const AREA: Val = one("<area-id>", (w) => {
  if (/^\d+$/.test(w) && Number(w) <= 0xffffffff) {
    const n = Number(w);
    return [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");
  }
  return ipOf(4)(w);
});
const COMMUNITY: Val = one("<community>", (w) => {
  const m = /^(\d+):(\d+)$/.exec(w);
  if (m) return Number(m[1]) <= 65535 && Number(m[2]) <= 65535 ? `${Number(m[1])}:${Number(m[2])}` : null;
  // RFC 8092 large community, `large:ASN:data1:data2`; `*` matches any number.
  const l = /^large:(\d+|\*):(\d+|\*):(\d+|\*)$/.exec(w);
  if (!l) return null;
  const parts = l.slice(1).map((p) => (p === "*" ? p : Number(p)));
  return parts.every((p) => p === "*" || p <= 0xffffffff) ? `large:${parts.join(":")}` : null;
});
/** AS path regular expression: AS numbers, `.` (any one AS) and `.*` (any run), quoted when it has spaces. */
const AS_REGEX: Val = one("<regular-expression>", (w) => {
  const toks = w.trim().split(/\s+/);
  if (toks.length === 0 || !toks.every((t) => /^\d+$/.test(t) || t === "." || t === ".*")) return null;
  const text = toks.join(" ");
  return toks.length > 1 ? `"${text}"` : text;
});
/** `as-path-prepend "64512 64512"`: AS numbers. */
const PREPEND: Val = one("<as-path>", (w) => {
  const toks = w.trim().split(/\s+/);
  if (!toks.every((t) => /^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= 4294967295)) return null;
  return toks.length > 1 ? `"${toks.join(" ")}"` : toks[0]!;
});
/** Route filter match type: `exact`, `orlonger`, `longer`, `upto /N`, `prefix-length-range /A-/B`. */
const RF_MOD: Val = {
  label: "<match-type>",
  options: ["exact", "longer", "orlonger", "upto", "prefix-length-range"],
  take: (words, i) => {
    const w = words[i];
    if (w === "exact" || w === "orlonger" || w === "longer") return { text: w, n: 1 };
    const arg = words[i + 1];
    if (w === "upto" && arg !== undefined && /^\/\d{1,3}$/.test(arg)) return { text: `upto ${arg}`, n: 2 };
    if (w === "prefix-length-range" && arg !== undefined && /^\/\d{1,3}-\/\d{1,3}$/.test(arg)) return { text: `prefix-length-range ${arg}`, n: 2 };
    return null;
  },
};
const PLF_MOD: Val = enumOf("<match-type>", ["exact", "longer", "orlonger"]);
/** `community add NAME` / `community delete NAME`. */
const COMMUNITY_OP: Val = {
  label: "<add | delete>",
  options: ["add", "delete"],
  unsupported: (w) => w === "set",
  take: (words, i) => {
    const op = words[i];
    const name = words[i + 1];
    if ((op !== "add" && op !== "delete") || name === undefined || NAME("").take([name], 0) === null) return null;
    return { text: `${op} ${name}`, n: 2 };
  },
};

const IFACE_UNSUPPORTED = unsupported("vlan-tagging flexible-vlan-tagging encapsulation gigether-options ether-options speed aggregated-ether-options native-vlan-id");

const familyBody = (af: 4 | 6): SNode =>
  box([
    kid("address", named(one(af === 4 ? "<ipv4-prefix>" : "<ipv6-prefix>", cidrOf(af)), box(unsupported("primary preferred vrrp-group"))), "Interface address"),
    ...unsupported("mtu filter sampling"),
  ]);

const INTERFACE = box([
  kid("description", leaf(TEXT), "Text description"),
  kid("disable", FLAG, "Disable the interface"),
  kid("mtu", leaf(uint("<mtu>", 256, 9216)), "Media MTU, Ethernet header included"),
  kid(
    "unit",
    named(
      UNIT,
      box([
        kid("description", leaf(TEXT), "Text description"),
        kid("disable", FLAG, "Disable the logical interface"),
        kid("family", named(enumOf("<family>", ["inet", "inet6"], ["mpls", "iso", "ethernet-switching", "bridge"]), (v) => familyBody(v === "inet" ? 4 : 6)), "Protocol family"),
        ...unsupported("vlan-id encapsulation"),
      ]),
    ),
    "Logical interface",
  ),
  ...IFACE_UNSUPPORTED,
]);

const staticBody = (af: 4 | 6): SNode =>
  box([
    kid("route", named(one(af === 4 ? "<ipv4-prefix>" : "<ipv6-prefix>", prefixOf(af)), box([
      kid("next-hop", list(af === 4 ? IPV4 : IPV6), "Next-hop address", "nh"),
      kid("discard", FLAG, "Drop packets silently", "nh"),
      kid("reject", FLAG, "Drop packets with ICMP unreachable", "nh"),
      ...unsupported("preference metric qualified-next-hop no-readvertise"),
    ]), true), "Static route"),
    ...unsupported("defaults"),
  ]);

/** `routing-options validation`: RPKI cache sessions; their records validate every BGP route on import. */
const VALIDATION = box([
  kid(
    "group",
    named(
      NAME("<group-name>"),
      box([
        kid(
          "session",
          named(
            IP,
            box([
              kid("port", leaf(uint("<port-number>", 1, 65535)), "TCP port of the cache server (default 2222)"),
              kid("refresh-time", leaf(uint("<seconds>", 1, 1800)), "Interval between serial queries (default 300)"),
              kid("hold-time", leaf(uint("<seconds>", 10, 3600)), "Time the session stays up without data (default 600)"),
              kid("record-lifetime", leaf(uint("<seconds>", 60, 604800)), "Time records stay valid after the session goes down (default 3600)"),
              ...unsupported("local-address preference database authentication-key-chain"),
            ]),
          ),
          "RPKI cache server",
        ),
        ...unsupported("max-sessions"),
      ]),
    ),
    "Group of RPKI cache servers",
  ),
  ...unsupported("static notification-rib traceoptions database"),
]);

const ROUTING_OPTIONS = box([
  kid("router-id", leaf(IPV4), "Router identifier"),
  kid("autonomous-system", leaf(ASN), "Autonomous system number"),
  kid("static", staticBody(4), "Static IPv4 routes"),
  kid("rib", named(enumOf("<rib-name>", ["inet6.0"]), box([kid("static", staticBody(6), "Static IPv6 routes")])), "Routing table options"),
  kid("validation", VALIDATION, "Route origin validation (RPKI)"),
  ...unsupported("aggregate generate forwarding-table graceful-restart multipath interface-routes martians"),
]);

const ospf = (): SNode =>
  box([
    kid(
      "area",
      named(
        AREA,
        box([
          kid(
            "interface",
            named(
              OSPF_IFACE,
              box([
                kid("metric", leaf(uint("<metric>", 1, 65535)), "Interface metric"),
                kid("passive", FLAG, "Advertise the interface without forming adjacencies"),
                ...unsupported("interface-type hello-interval dead-interval priority authentication bfd-liveness-detection ldp-synchronization"),
              ]),
            ),
            "Include an interface in this area",
          ),
          ...unsupported("stub nssa area-range"),
        ]),
      ),
      "Configure an OSPF area",
    ),
    ...unsupported("export import reference-bandwidth traceoptions overload"),
  ]);

/**
 * `local-as <autonomous-system> [private | alias] [no-prepend-global-as]`, one line as Junos prints it: the AS the
 * session runs as instead of `routing-options autonomous-system` (AS migrations; semantics in the network core).
 */
const LOCAL_AS: SNode = {
  k: "box",
  kids: [
    kid("private", FLAG, "Hide this local AS in paths learned from this peering", "local-as-mode"),
    kid("alias", FLAG, "Treat this AS as an alias to the system AS", "local-as-mode"),
    kid("no-prepend-global-as", FLAG, "Do not prepend global autonomous-system number in advertised paths"),
    ...unsupported("loops"),
  ],
  pos: { key: "autonomous-system", v: ASN, help: "Autonomous system number" },
  flat: true,
};

const BGP_COMMON: Kid[] = [
  kid("description", leaf(TEXT), "Text description"),
  kid("peer-as", leaf(ASN), "Autonomous system number of the peer"),
  kid("local-address", leaf(IP), "Address of the local end of the session"),
  kid("local-as", LOCAL_AS, "Local autonomous system number"),
  kid("import", list(NAME("<policy-name>")), "Import policy chain"),
  kid("export", list(NAME("<policy-name>")), "Export policy chain"),
  ...unsupported("authentication-key bfd-liveness-detection hold-time remove-private as-override multipath damping advertise-inactive passive allow local-preference metric-out out-delay keep log-updown"),
];

/** `teardown idle-timeout`: minutes the session stays down, or `forever`. */
const IDLE_TIMEOUT: Val = one("<idle-timeout>", (w) => (w === "forever" ? w : /^\d+$/.test(w) && Number(w) >= 1 && Number(w) <= 2400 ? String(Number(w)) : null));

/** `teardown [<limit-threshold>] [idle-timeout M]`, one line as Junos prints it. */
const TEARDOWN: SNode = {
  k: "box",
  kids: [kid("idle-timeout", leaf(IDLE_TIMEOUT), "Timeout before attempting to restart peer (minutes, or forever)")],
  pos: { key: "limit-threshold", v: uint("<limit-threshold>", 1, 100), help: "Percentage of prefix-limit to start warnings" },
  flat: true,
};

/** `family inet unicast prefix-limit { maximum N; teardown [P] [idle-timeout M]; }`: count the prefixes each neighbor sends. */
const UNICAST = box([
  kid(
    "prefix-limit",
    box([
      kid("maximum", leaf(uint("<maximum>", 1, 4294967295)), "Maximum number of prefixes accepted from a peer"),
      kid("teardown", TEARDOWN, "Clear peer connection on reaching limit"),
      ...unsupported("drop-excess hide-excess"),
    ]),
    "Limit maximum number of prefixes from a peer",
  ),
  ...unsupported("accepted-prefix-limit add-path rib-group"),
]);

const BGP = box([
  kid(
    "group",
    named(
      NAME("<group-name>"),
      box([
        kid("type", leaf(enumOf("<type>", ["internal", "external"])), "Type of peer group"),
        ...BGP_COMMON,
        kid("multihop", FLAG, "eBGP peer is not directly connected"),
        kid("cluster", leaf(IPV4), "Act as a route reflector for this group (cluster id)"),
        kid("family", named(enumOf("<family>", ["inet", "inet6"], ["inet-vpn", "inet6-vpn", "evpn", "l2vpn", "flow"]), box([kid("unicast", UNICAST, "Unicast routes")])), "Protocol family"),
        kid("neighbor", named(IP, box(BGP_COMMON)), "Configure a neighbor"),
      ]),
    ),
    "Define a peer group",
  ),
  ...unsupported("traceoptions log-updown graceful-restart path-selection"),
]);

const PROTOCOLS = box([
  kid("ospf", ospf(), "OSPF (IPv4)"),
  kid("ospf3", ospf(), "OSPFv3 (IPv6)"),
  kid("bgp", BGP, "BGP"),
  ...unsupported("isis ldp mpls rsvp lldp bfd pim igmp rip ripng router-advertisement vrrp l2circuit evpn rstp mstp sflow"),
]);

const FROM = box([
  kid("protocol", list(enumOf("<protocol>", ["bgp", "direct", "ospf", "ospf3", "static"], ["aggregate", "local", "isis", "access-internal", "rip", "ldp"])), "Protocol the route came from"),
  kid("prefix-list", list(NAME("<prefix-list-name>")), "Prefixes in a prefix list, exactly"),
  { name: "prefix-list-filter", node: { k: "namedLeaf", v: NAME("<prefix-list-name>"), val: PLF_MOD }, help: "Prefixes in a prefix list, with a match type" },
  { name: "route-filter", node: { k: "namedLeaf", v: one("<prefix>", prefixOf(null)), val: RF_MOD }, help: "Prefix with a match type" },
  kid("community", list(NAME("<community-name>")), "BGP community"),
  kid("as-path", list(NAME("<as-path-name>")), "AS path regular expression"),
  kid("validation-state", leaf(enumOf("<state>", ["valid", "invalid", "unknown"])), "Route origin validation state (BGP routes)"),
  ...unsupported("neighbor family interface next-hop area tag color rib instance policy route-type local-preference metric route-filter-list as-path-group validation-database"),
]);

const THEN = box([
  kid("accept", FLAG, "Accept the route", "action"),
  kid("reject", FLAG, "Reject the route", "action"),
  kid("next", leaf(enumOf("<term | policy>", ["term"], ["policy"])), "Continue with the next term", "action"),
  kid("local-preference", leaf(uint("<local-preference>", 0, 4294967295)), "Set BGP local preference"),
  kid("metric", leaf(uint("<metric>", 0, 4294967295)), "Set the MED"),
  kid("community", named(COMMUNITY_OP, EMPTY), "Add or delete communities"),
  kid("as-path-prepend", leaf(PREPEND), "Prepend AS numbers to the AS path"),
  kid("next-hop", leaf(enumOf("<self>", ["self"], ["discard", "reject", "peer-address"])), "Set the next hop"),
  ...unsupported("origin tag color preference load-balance external install-nexthop forwarding-class trace default-action validation-state"),
]);

const POLICY = box([kid("term", named(NAME("<term-name>"), box([kid("from", FROM, "Conditions"), kid("then", THEN, "Actions")])), "Policy term"), kid("from", FROM, "Conditions"), kid("then", THEN, "Actions")]);

const POLICY_OPTIONS = box([
  kid("prefix-list", named(NAME("<prefix-list-name>"), box([], { v: one("<prefix>", prefixOf(null)), body: EMPTY, help: "Prefix in the list" })), "Define a prefix list"),
  kid("community", named(NAME("<community-name>"), box([kid("members", list(COMMUNITY), "Community members (all must be present)")])), "Define a community"),
  { name: "as-path", node: { k: "namedLeaf", v: NAME("<as-path-name>"), val: AS_REGEX }, help: "Define an AS path regular expression" },
  kid("policy-statement", named(NAME("<policy-name>"), POLICY), "Define a routing policy"),
  ...unsupported("route-filter-list as-path-group condition damping"),
]);

const SYSTEM = box([kid("host-name", leaf(NAME("<host-name>")), "Host name"), ...unsupported("login services syslog ntp root-authentication name-server time-zone")]);

export const ROOT: SNode = box([
  kid("system", SYSTEM, "System parameters"),
  kid("interfaces", box([], { v: IFNAME, body: INTERFACE, help: "Interface name" }), "Interface configuration"),
  kid("routing-options", ROUTING_OPTIONS, "Protocol-independent routing options"),
  kid("protocols", PROTOCOLS, "Routing protocols"),
  kid("policy-options", POLICY_OPTIONS, "Routing policy options"),
  ...unsupported("chassis firewall snmp class-of-service security services vlans routing-instances forwarding-options applications groups apply-groups event-options poe access bridge-domains switch-options"),
]);
