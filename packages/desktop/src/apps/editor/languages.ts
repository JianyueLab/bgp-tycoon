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

export const bird = StreamLanguage.define(birdParser);
export const networkd = StreamLanguage.define(networkdParser);

/** Language for a device file by path, or `null` for plain text. */
export function languageFor(path: string): { name: string; language: StreamLanguage<unknown> } | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (/\.(?:network|netdev|link)$/.test(name)) return { name: "networkd", language: networkd as StreamLanguage<unknown> };
  if (path.startsWith("/etc/bird/") || /^bird6?\.conf$/.test(name)) return { name: "BIRD", language: bird as StreamLanguage<unknown> };
  return null;
}
