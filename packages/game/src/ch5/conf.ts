/**
 * Chapter 5 reference configurations: a router's own bird.conf rewritten with RPKI validation on every eBGP import,
 * or with import limits on its customer and peer channels. Guided mode shows the result as the level-3 hint, so
 * it must compile; the rewrite works on the shapes the earlier hints and players write and gives up (null) when
 * it meets something it does not understand.
 */

interface Edit {
  at: number;
  del: number;
  ins: string;
}

/** Index of the brace closing the one at `open`, or -1. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/** A BGP protocol block with its AS numbers and channels (absolute offsets). */
interface Channel {
  af: 4 | 6;
  /** Offsets just inside the braces. */
  start: number;
  end: number;
}
interface BgpBlock {
  name: string;
  localAs: number;
  peerAs: number;
  channels: Channel[];
}

function bgpBlocks(conf: string): BgpBlock[] | null {
  const out: BgpBlock[] = [];
  for (const m of conf.matchAll(/\bprotocol\s+bgp\s+(\w+)\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    const close = closing(conf, open);
    if (close < 0) return null;
    const body = conf.slice(open, close);
    const local = /\blocal\s+as\s+(\d+)/.exec(body);
    const peer = /\bneighbor\s+\S+\s+as\s+(\d+)/.exec(body);
    if (!local || !peer) return null;
    const channels: Channel[] = [];
    for (const c of body.matchAll(/\bipv([46])\s*\{/g)) {
      const cOpen = open + c.index + c[0].length - 1;
      const cClose = closing(conf, cOpen);
      if (cClose < 0) return null;
      channels.push({ af: c[1] === "4" ? 4 : 6, start: cOpen + 1, end: cClose });
    }
    out.push({ name: m[1]!, localAs: Number(local[1]), peerAs: Number(peer[1]), channels });
  }
  return out;
}

function applyEdits(text: string, edits: Edit[]): string {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.at - a.at)) out = out.slice(0, e.at) + e.ins + out.slice(e.at + e.del);
  return out;
}

/** The validation line of a family: the first statement of an import filter. */
export const rovLine = (af: 4 | 6): string => `if roa_check(r${af}, net, bgp_path.last) = ROA_INVALID then reject;`;

/** A cache as the references configure it; `local`: the source address (a router without its own upstream). */
export interface CacheRef {
  name: string;
  addr: string;
  port: number;
  local?: string;
}

/** ROA tables and one `protocol rpki` per cache. */
export function rpkiHeader(caches: CacheRef[]): string {
  const protos = caches.map(
    (c) => `protocol rpki ${c.name} {
  roa4 { table r4; };
  roa6 { table r6; };
  remote ${c.addr} port ${c.port};${c.local ? `\n  local address ${c.local};` : ""}
  retry keep 90;
  refresh keep 900;
  expire keep 7200;
}`,
  );
  return ["roa4 table r4;\nroa6 table r6;", ...protos].join("\n\n");
}

/** Comment lines out, so a hint's `# dev: path` headers stay unambiguous. */
const uncommented = (conf: string): string =>
  conf
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("#"))
    .join("\n")
    .replace(/^\n+/, "");

/**
 * `conf` with the RPKI header in front (unless it has ROA tables already) and `roa_check` first in the import of
 * every eBGP channel: `import all` and `import where` become a validating `where`, inline and named import
 * filters get the validation line first. Null when a channel's import has a shape this does not handle.
 */
export function withRov(conf: string, caches: CacheRef[]): string | null {
  const blocks = bgpBlocks(conf);
  if (!blocks) return null;
  const edits: Edit[] = [];
  const named = new Map<string, 4 | 6>();
  for (const b of blocks.filter((x) => x.localAs !== x.peerAs)) {
    for (const c of b.channels) {
      const body = conf.slice(c.start, c.end);
      if (body.includes("roa_check")) continue;
      const imp = /\bimport\s+(all\s*;|none\s*;|where\s+([^;]+);|filter\s+(\w+)\s*;|filter\s*\{)/.exec(body);
      if (!imp) return null;
      const at = c.start + imp.index;
      const check = `roa_check(r${c.af}, net, bgp_path.last) != ROA_INVALID`;
      if (imp[1]!.startsWith("all")) edits.push({ at, del: imp[0].length, ins: `import where ${check};` });
      else if (imp[1]!.startsWith("where")) edits.push({ at, del: imp[0].length, ins: `import where ${check} && (${imp[2]!.trim()});` });
      else if (imp[3]) {
        if (named.has(imp[3]) && named.get(imp[3]) !== c.af) return null;
        named.set(imp[3], c.af);
      } else if (imp[1]!.startsWith("filter")) edits.push({ at: at + imp[0].length, del: 0, ins: ` ${rovLine(c.af)}` });
    }
  }
  for (const [name, af] of named) {
    const m = new RegExp(`\\bfilter\\s+${name}\\s*\\{`).exec(conf);
    if (!m) return null;
    if (!conf.slice(m.index, closing(conf, m.index + m[0].length - 1)).includes("roa_check")) edits.push({ at: m.index + m[0].length, del: 0, ins: `\n  ${rovLine(af)}` });
  }
  const body = uncommented(applyEdits(conf, edits));
  return /\broa4\s+table\b/.test(body) ? body : `${rpkiHeader(caches)}\n\n${body}`;
}

/**
 * `conf` with `import limit N action block;` in every channel of the eBGP sessions `limitFor` gives a limit for
 * (by peer AS and family); channels with a limit already are left alone.
 */
export function withLimits(conf: string, limitFor: (peerAs: number, af: 4 | 6, session: string) => number | null): string | null {
  const blocks = bgpBlocks(conf);
  if (!blocks) return null;
  const edits: Edit[] = [];
  for (const b of blocks.filter((x) => x.localAs !== x.peerAs)) {
    for (const c of b.channels) {
      const max = limitFor(b.peerAs, c.af, b.name);
      const body = conf.slice(c.start, c.end);
      if (max === null || /\b(import|receive)\s+limit\b/.test(body)) continue;
      edits.push({ at: c.start + body.trimEnd().length, del: 0, ins: ` import limit ${max} action block;` });
    }
  }
  return uncommented(applyEdits(conf, edits));
}
