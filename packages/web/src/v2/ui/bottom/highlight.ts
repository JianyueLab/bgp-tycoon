/** Syntax classes the editor colours. `plain` is everything else. */
export type TokenKind = "keyword" | "string" | "number" | "comment" | "plain";
export interface Token { kind: TokenKind; text: string }

/** BIRD 2 words worth colouring: statements, protocol and channel options, filter language. */
export const KEYWORDS = new Set([
  "router", "id", "protocol", "template", "from", "filter", "function", "define", "table", "ipv4", "ipv6", "import",
  "export", "all", "none", "where", "if", "then", "else", "accept", "reject", "return", "case", "for", "do", "print",
  "bgp", "ospf", "static", "device", "direct", "kernel", "rpki", "roa", "roa4", "roa6", "local", "neighbor", "as",
  "area", "interface", "stub", "type", "cost", "hello", "dead", "next", "hop", "self", "limit", "action", "route",
  "via", "blackhole", "unreachable", "prohibit", "int", "bool", "ip", "prefix", "pair", "quad", "string", "bgppath",
  "clist", "eclist", "lclist", "set", "true", "false", "net", "bgp_path", "bgp_community", "bgp_large_community",
  "bgp_local_pref", "bgp_med", "bgp_next_hop", "bgp_origin", "source", "dest", "preference", "roa_check", "add",
  "delete", "filter", "contains", "len", "first", "last", "unknown", "valid", "invalid", "passive", "multihop",
  "password", "graceful", "restart", "keep", "learn", "scan", "time", "persist", "include", "log", "debug", "ptp",
  "broadcast", "nonbroadcast", "pointopoint", "bfd", "check", "link", "gateway", "recursive", "igp", "ecmp", "merge",
  "paths", "on", "off", "yes", "no", "enabled", "disabled", "description", "vrf", "channel", "receive", "announce",
  "extended", "communities", "large", "community",
]);

// Order matters: comments and strings first, then addresses (with optional /len, ranges like {24,32} stay plain),
// then numbers, then words.
const TOKEN = /(#.*$|\/\*.*?(?:\*\/|$))|("(?:[^"\\]|\\.)*"?)|((?<![\w:.])(?:(?:[0-9a-fA-F]{0,4}:){2,}[0-9a-fA-F.:]*|\d+(?:\.\d+){3}|\d+)(?:\/\d+)?(?![\w:]))|([A-Za-z_][\w]*)/g;

/**
 * Splits `text` into lines of tokens. `/* … *\/` comments may span lines; everything else is per line.
 * Joining every token text of a line gives the line back.
 */
export function highlight(text: string): Token[][] {
  const out: Token[][] = [];
  let inComment = false;
  for (const line of text.split("\n")) {
    const tokens: Token[] = [];
    let rest = 0;
    if (inComment) {
      const end = line.indexOf("*/");
      rest = end < 0 ? line.length : end + 2;
      tokens.push({ kind: "comment", text: line.slice(0, rest) });
      inComment = end < 0;
    }
    if (!inComment) {
      const re = new RegExp(TOKEN.source, "g");
      re.lastIndex = rest;
      let at = rest;
      for (let m = re.exec(line); m !== null; m = re.exec(line)) {
        if (m[0] === "") {
          re.lastIndex++;
          continue;
        }
        if (m.index > at) tokens.push({ kind: "plain", text: line.slice(at, m.index) });
        const kind: TokenKind = m[1] ? "comment" : m[2] ? "string" : m[3] ? "number" : KEYWORDS.has(m[4]!) ? "keyword" : "plain";
        tokens.push({ kind, text: m[0] });
        at = m.index + m[0].length;
        if (m[1]?.startsWith("/*") && (m[1].length < 4 || !m[1].endsWith("*/"))) inComment = true;
      }
      if (at < line.length) tokens.push({ kind: "plain", text: line.slice(at) });
    }
    out.push(tokens);
  }
  return out;
}
