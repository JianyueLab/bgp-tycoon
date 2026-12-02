import { StreamLanguage, type StreamParser } from "@codemirror/language";

const BIRD_KEYWORDS = new Set(
  `router id define protocol template from filter function if then else accept reject return import export all none where
   neighbor as local ipv4 ipv6 next hop self interface area channel table via blackhole unreachable prohibit route
   include print case true false on off yes no multihop password hold time keepalive graceful restart passive direct
   prefix set int bool ip pair quad lc bgppath clist eclist and or not limit action receive debug description disabled
   cost type stub hello dead retransmit wait priority authentication check link learn persist scan merge paths
   igp metric preference source address port add rs client bfd default ecmp vrf kernel device static ospf bgp v2 v3`
    .split(/\s+/)
    .filter(Boolean),
);

/** Route attributes and filter built-ins. */
const BIRD_ATTRS = /^(?:bgp_[a-z_]+|net|dest|source|gw|from|proto|scope|ifname|ifindex|preference|defined|unset|roa_check|ospf_[a-z_]+|krt_[a-z_]+)$/;

interface BirdState {
  comment: boolean;
}

/** BIRD 2 configuration: keywords, attributes, comments, strings, addresses and prefixes, numbers. */
export const birdParser: StreamParser<BirdState> = {
  name: "bird",
  startState: () => ({ comment: false }),
  token(stream, state) {
    if (state.comment) {
      if (stream.skipTo("*/")) {
        stream.match("*/");
        state.comment = false;
      } else stream.skipToEnd();
      return "comment";
    }
    if (stream.eatSpace()) return null;
    if (stream.match("/*")) {
      state.comment = true;
      return "comment";
    }
    if (stream.match("#")) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return "string";
    // IPv6 before IPv4 and numbers: 2001:db8::/48, ::/0, 198.51.100.0/31, prefix length ranges {24,32} / + / -.
    if (stream.match(/^(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?:\/\d+)?[+-]?/i)) return "atom";
    if (stream.match(/^\d+\.\d+\.\d+\.\d+(?:\/\d+)?[+-]?/)) return "atom";
    if (stream.match(/^\d+/)) return "number";
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)) {
      const word = stream.current();
      if (BIRD_KEYWORDS.has(word)) return "keyword";
      if (BIRD_ATTRS.test(word)) return "propertyName";
      return "variableName";
    }
    if (stream.match(/^(?:~|!~|==|!=|<=|>=|&&|\|\||[=<>!+\-*/])/)) return "operator";
    if (stream.match(/^[{}()[\]]/)) return "bracket";
    stream.next();
    return "punctuation";
  },
  languageData: { commentTokens: { line: "#", block: { open: "/*", close: "*/" } } },
};

/** systemd INI files (`.network`, `.netdev`, `.link`): sections, keys, values, comments. */
export const networkdParser: StreamParser<{ value: boolean }> = {
  name: "networkd",
  startState: () => ({ value: false }),
  token(stream, state) {
    if (stream.sol()) state.value = false;
    if (stream.sol() && stream.match(/^\s*[#;]/)) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.eatSpace()) return null;
    if (state.value) {
      if (stream.match(/^(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?:\/\d+)?/i) || stream.match(/^\d+\.\d+\.\d+\.\d+(?:\/\d+)?/)) return "atom";
      if (stream.match(/^\d+\b/)) return "number";
      if (stream.match(/^(?:yes|no|true|false|on|off|up|down|always-up|always-down|manual|ipv4|ipv6)\b/)) return "keyword";
      stream.next();
      return "string";
    }
    if (stream.match(/^\[[^\]]*\]?/)) return "heading";
    if (stream.match(/^[A-Za-z][A-Za-z0-9]*/)) return "propertyName";
    if (stream.eat("=")) {
      state.value = true;
      return "operator";
    }
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: "#" } },
};

/** CLI commands that start a vendor-x set-format line. */
const VX_COMMANDS = new Set(["set", "delete", "edit", "top", "up", "show", "commit", "rollback", "load", "save", "run", "exit", "configure"]);

/** Statements of the vendor-x hierarchy (Junos style). */
const VX_STATEMENTS = new Set(
  `interfaces unit family inet inet6 address mtu description disable protocols bgp group type internal external peer-as
   neighbor local-address import export multihop cluster ospf ospf3 area interface passive metric policy-options
   prefix-list prefix-list-filter policy-statement term from then route-filter community members as-path protocol
   next-hop local-preference as-path-prepend routing-options router-id autonomous-system static route discard rib
   system host-name aggregate exact orlonger longer upto prefix-length-range self next policy`
    .split(/\s+/)
    .filter(Boolean),
);

/** vendor-x configuration, set format (`set protocols bgp …`) or brace format: commands, statements, interface names, addresses. */
export const vendorxParser: StreamParser<{ comment: boolean }> = {
  name: "vendorx",
  startState: () => ({ comment: false }),
  token(stream, state) {
    if (state.comment) {
      if (stream.skipTo("*/")) {
        stream.match("*/");
        state.comment = false;
      } else stream.skipToEnd();
      return "comment";
    }
    const first = stream.sol() || /^\s*$/.test(stream.string.slice(0, stream.pos));
    if (stream.eatSpace()) return null;
    if (stream.match("/*")) {
      state.comment = true;
      return "comment";
    }
    if (stream.match("#")) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return "string";
    // Interface names before addresses: xe-0/0/0, et-0/0/48, lo0 (with an optional .unit).
    if (stream.match(/^(?:xe|et|ge)-\d+\/\d+\/\d+(?:\.\d+)?(?![\w/])/) || stream.match(/^lo0(?:\.\d+)?(?![\w])/)) return "typeName";
    if (stream.match(/^(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?:\/\d+)?/i)) return "atom";
    if (stream.match(/^\d+\.\d+\.\d+\.\d+(?:\/\d+)?/)) return "atom";
    if (stream.match(/^\d+(?![\w-])/)) return "number";
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_.-]*/)) {
      const word = stream.current();
      if (first && VX_COMMANDS.has(word)) return "keyword";
      if (word === "accept" || word === "reject") return "keyword";
      // `definition` modifier: the default highlight style colours it (plain propertyName stays black).
      if (VX_STATEMENTS.has(word)) return "propertyName.definition";
      return "variableName";
    }
    if (stream.match(/^[{}[\]]/)) return "bracket";
    stream.next();
    return "punctuation";
  },
  languageData: { commentTokens: { line: "#", block: { open: "/*", close: "*/" } } },
};

export const bird = StreamLanguage.define(birdParser);
export const networkd = StreamLanguage.define(networkdParser);
export const vendorx = StreamLanguage.define(vendorxParser);

/** Language for a device file by path, or `null` for plain text. vendor-x files live in `/var/tmp/` (`file edit`). */
export function languageFor(path: string): { name: string; language: StreamLanguage<unknown> } | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (/\.(?:network|netdev|link)$/.test(name)) return { name: "networkd", language: networkd as StreamLanguage<unknown> };
  if (path.startsWith("/etc/bird/") || /^bird6?\.conf$/.test(name)) return { name: "BIRD", language: bird as StreamLanguage<unknown> };
  if (path.startsWith("/var/tmp/") || name.endsWith(".set")) return { name: "vendor-x", language: vendorx as StreamLanguage<unknown> };
  return null;
}
