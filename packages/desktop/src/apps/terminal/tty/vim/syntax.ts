import type { Syntax } from "../types.ts";

/** Vim's standard highlight groups that syntax items link to. */
export type Group = "Comment" | "Constant" | "Special" | "Identifier" | "Statement" | "PreProc" | "Type" | "Todo";

export interface Span {
  from: number;
  to: number;
  group: Group;
}

/** State carried from one line to the next: inside a `/* *\/` comment, or inside a quoted string (sh). */
interface State {
  comment: boolean;
}

type Highlighter = (line: string, state: State) => Span[];

const words = (s: string): Set<string> => new Set(s.split(/\s+/).filter(Boolean));

const TODO = /\b(?:TODO|FIXME|XXX)\b/g;

/** A comment span from `from` to `to`, with TODO/FIXME/XXX inside as Todo. */
function comment(line: string, from: number, to: number, spans: Span[]): void {
  let at = from;
  TODO.lastIndex = from;
  for (let m = TODO.exec(line); m && m.index < to; m = TODO.exec(line)) {
    if (m.index > at) spans.push({ from: at, to: m.index, group: "Comment" });
    spans.push({ from: m.index, to: m.index + m[0].length, group: "Todo" });
    at = m.index + m[0].length;
  }
  if (to > at) spans.push({ from: at, to, group: "Comment" });
}

const IPV6 = /^(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?:\/\d+)?/i;
const IPV4 = /^\d+\.\d+\.\d+\.\d+(?:\/\d+)?/;

const BIRD_STATEMENTS = words(`protocol template filter function if then else accept reject return import export where
  case print printn and or not all none from to via`);
const BIRD_TYPES = words(`bgp ospf kernel device direct static pipe rip babel bfd rpki radv l3vpn aggregator mrt perf
  ipv4 ipv6 vpn4 vpn6 roa4 roa6 flow4 flow6 int bool ip prefix rd pair quad ec lc string bgpmask bgppath clist eclist
  lclist enum`);
const BIRD_PREPROC = words("include define");
const BIRD_CONSTANTS = words("true false on off yes no");
const BIRD_IDENT = /^(?:bgp_[a-z_]+|net|dest|source|gw|proto|scope|ifname|ifindex|preference|defined|unset|roa_check|ospf_[a-z_]+|krt_[a-z_]+)$/;
const BIRD_OPTIONS = words(`router id neighbor as local next hop self interface area channel table blackhole unreachable
  prohibit route multihop password hold time keepalive graceful restart passive limit action receive debug description
  disabled cost type stub hello dead retransmit wait priority authentication check link learn persist scan merge paths
  igp metric add rs client default ecmp vrf port address`);

/** BIRD 2 configuration. */
const bird: Highlighter = (line, state) => {
  const spans: Span[] = [];
  let i = 0;
  while (i < line.length) {
    if (state.comment) {
      const end = line.indexOf("*/", i);
      const to = end < 0 ? line.length : end + 2;
      comment(line, i, to, spans);
      if (end >= 0) state.comment = false;
      i = to;
      continue;
    }
    const rest = line.slice(i);
    if (rest.startsWith("/*")) {
      comment(line, i, i + 2, spans);
      state.comment = true;
      i += 2;
      continue;
    }
    if (rest.startsWith("#")) {
      comment(line, i, line.length, spans);
      break;
    }
    const str = /^"(?:[^"\\]|\\.)*"?/.exec(rest);
    if (str) {
      spans.push({ from: i, to: i + str[0].length, group: "Constant" });
      i += str[0].length;
      continue;
    }
    const num = IPV6.exec(rest) ?? IPV4.exec(rest) ?? /^\d+/.exec(rest);
    if (num && (i === 0 || !/\w/.test(line[i - 1]!))) {
      spans.push({ from: i, to: i + num[0].length, group: "Constant" });
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (word) {
      const w = word[0];
      const group: Group | null = BIRD_STATEMENTS.has(w)
        ? "Statement"
        : BIRD_TYPES.has(w)
          ? "Type"
          : BIRD_PREPROC.has(w)
            ? "PreProc"
            : BIRD_CONSTANTS.has(w)
              ? "Constant"
              : BIRD_IDENT.test(w) || BIRD_OPTIONS.has(w)
                ? "Identifier"
                : null;
      if (group) spans.push({ from: i, to: i + w.length, group });
      i += w.length;
      continue;
    }
    i++;
  }
  return spans;
};

/** systemd unit files (`.network`, `.netdev`, `.link`): vim's `systemd` syntax, which builds on `dosini`. */
const networkd: Highlighter = (line) => {
  const spans: Span[] = [];
  if (/^\s*[#;]/.test(line)) {
    comment(line, line.search(/[#;]/), line.length, spans);
    return spans;
  }
  const header = /^\s*\[[^\]]*\]/.exec(line);
  if (header) {
    spans.push({ from: line.indexOf("["), to: header[0].length, group: "Special" });
    return spans;
  }
  const kv = /^(\s*)([^=\s][^=]*?)(\s*=)/.exec(line);
  if (kv) {
    const from = kv[1]!.length;
    spans.push({ from, to: from + kv[2]!.length, group: "Type" });
    const v = kv[0].length;
    if (v < line.length) spans.push({ from: v, to: line.length, group: "Constant" });
  }
  return spans;
};

const VX_COMMANDS = words("set delete edit top up show commit rollback load save run exit configure deactivate activate");
const VX_STATEMENTS = words(`interfaces unit family inet inet6 address mtu description disable protocols bgp group type
  internal external peer-as neighbor local-address import export multihop cluster ospf ospf3 area interface passive
  metric policy-options prefix-list prefix-list-filter policy-statement term from then route-filter community members
  as-path protocol next-hop local-preference as-path-prepend routing-options router-id autonomous-system static route
  discard rib system host-name aggregate exact orlonger longer upto prefix-length-range self next policy`);

/** vendor-x configuration, set format or brace format. */
const vx: Highlighter = (line, state) => {
  const spans: Span[] = [];
  let i = 0;
  let first = true;
  while (i < line.length) {
    if (state.comment) {
      const end = line.indexOf("*/", i);
      const to = end < 0 ? line.length : end + 2;
      comment(line, i, to, spans);
      if (end >= 0) state.comment = false;
      i = to;
      continue;
    }
    const rest = line.slice(i);
    if (/^\s/.test(rest)) {
      i++;
      continue;
    }
    if (rest.startsWith("/*")) {
      comment(line, i, i + 2, spans);
      state.comment = true;
      i += 2;
      continue;
    }
    if (rest.startsWith("#")) {
      comment(line, i, line.length, spans);
      break;
    }
    const str = /^"(?:[^"\\]|\\.)*"?/.exec(rest);
    if (str) {
      spans.push({ from: i, to: i + str[0].length, group: "Constant" });
      i += str[0].length;
      first = false;
      continue;
    }
    const ifname = /^(?:(?:xe|et|ge)-\d+\/\d+\/\d+|lo0)(?:\.\d+)?(?![\w/])/.exec(rest);
    if (ifname) {
      spans.push({ from: i, to: i + ifname[0].length, group: "Identifier" });
      i += ifname[0].length;
      first = false;
      continue;
    }
    const num = IPV6.exec(rest) ?? IPV4.exec(rest) ?? /^\d+(?![\w-])/.exec(rest);
    if (num) {
      spans.push({ from: i, to: i + num[0].length, group: "Constant" });
      i += num[0].length;
      first = false;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_.-]*/.exec(rest);
    if (word) {
      const w = word[0];
      const group: Group | null = first && VX_COMMANDS.has(w) ? "Statement" : w === "accept" || w === "reject" ? "Statement" : VX_STATEMENTS.has(w) ? "Type" : null;
      if (group) spans.push({ from: i, to: i + w.length, group });
      i += w.length;
      first = false;
      continue;
    }
    i++;
    first = false;
  }
  return spans;
};

const SH_STATEMENTS = words(`if then else elif fi for while until do done case esac in function return exit break
  continue local export readonly unset shift set echo printf read cd test eval exec source trap wait`);

/** POSIX shell scripts. */
const sh: Highlighter = (line) => {
  const spans: Span[] = [];
  let i = 0;
  while (i < line.length) {
    const rest = line.slice(i);
    if (rest.startsWith("#") && (i === 0 || /\s/.test(line[i - 1]!))) {
      comment(line, i, line.length, spans);
      break;
    }
    const str = /^"(?:[^"\\]|\\.)*"?|^'[^']*'?/.exec(rest);
    if (str) {
      spans.push({ from: i, to: i + str[0].length, group: "Constant" });
      i += str[0].length;
      continue;
    }
    const v = /^\$(?:\{[^}]*\}?|[A-Za-z_][A-Za-z0-9_]*|[0-9#?@*$!-])/.exec(rest);
    if (v) {
      spans.push({ from: i, to: i + v[0].length, group: "PreProc" });
      i += v[0].length;
      continue;
    }
    const num = /^\d+(?![\w.])/.exec(rest);
    if (num && (i === 0 || !/\w/.test(line[i - 1]!))) {
      spans.push({ from: i, to: i + num[0].length, group: "Constant" });
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(rest);
    if (word) {
      if (SH_STATEMENTS.has(word[0]) && (i === 0 || !/[\w.\/-]/.test(line[i - 1]!))) spans.push({ from: i, to: i + word[0].length, group: "Statement" });
      i += word[0].length;
      continue;
    }
    i++;
  }
  return spans;
};

const HIGHLIGHTERS: Record<Syntax, Highlighter | null> = { bird, networkd, vx, sh, text: null };

/** Highlight spans of every line, for `syntax`; plain text gets none. */
export function highlight(lines: readonly string[], syntax: Syntax): Span[][] {
  const h = HIGHLIGHTERS[syntax];
  if (!h) return lines.map(() => []);
  const state: State = { comment: false };
  return lines.map((l) => h(l, state));
}

/** The highlighting vim gives a device file, by path; vendor-x files live in `/var/tmp/` (`file edit`). */
export function syntaxFor(path: string): Syntax {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (/\.(?:network|netdev|link)$/.test(name)) return "networkd";
  if (path.startsWith("/etc/bird/") || /^bird6?\.conf$/.test(name)) return "bird";
  if (path.startsWith("/var/tmp/") || name.endsWith(".set")) return "vx";
  if (name.endsWith(".sh")) return "sh";
  return "text";
}
