/**
 * Vim search patterns (`/`, `?`, `:s`) as JavaScript regular expressions, matched one buffer line at a time.
 * Covers 'magic' (the default), `\v` very magic, `\M` nomagic and `\V` very nomagic, `\c`/`\C`, groups, branches,
 * multis (`*`, `\+`, `\=`, `\?`, `\{n,m}`, `\{-}`), word boundaries `\<` `\>`, `\zs` `\ze`, and the character classes.
 */

type Magic = "v" | "m" | "M" | "V";

/** Characters that are special without a backslash, by magic level; the others are special after one. */
const SPECIAL: Record<Magic, string> = {
  v: "()|+?={@.*[~^$<>%&",
  m: ".*[~^$",
  M: "^$",
  V: "",
};

const CLASSES: Record<string, string> = {
  s: "[ \\t]",
  S: "[^ \\t]",
  d: "\\d",
  D: "\\D",
  w: "[0-9A-Za-z_]",
  W: "[^0-9A-Za-z_]",
  a: "[A-Za-z]",
  A: "[^A-Za-z]",
  l: "[a-z]",
  L: "[^a-z]",
  u: "[A-Z]",
  U: "[^A-Z]",
  x: "[0-9A-Fa-f]",
  X: "[^0-9A-Fa-f]",
  o: "[0-7]",
  O: "[^0-7]",
  h: "[A-Za-z_]",
  H: "[^A-Za-z_]",
  k: "[^\\s\\d]",
  i: "[^\\s]",
  f: "[^\\s]",
  p: "[ -~]",
  t: "\\t",
  e: "\\x1b",
  r: "\\r",
  n: "$",
};

const POSIX: Record<string, string> = {
  alpha: "A-Za-z",
  digit: "0-9",
  alnum: "0-9A-Za-z",
  lower: "a-z",
  upper: "A-Z",
  space: " \\t\\r\\n\\f\\v",
  blank: " \\t",
  punct: "!-\\/:-@\\[-`{-~",
  xdigit: "0-9A-Fa-f",
  cntrl: "\\x00-\\x1f\\x7f",
  print: " -~",
  graph: "!-~",
};

const escapeJs = (c: string): string => (/[\\^$.*+?()[\]{}|/-]/.test(c) ? `\\${c}` : c);

export class PatternError extends Error {}

/**
 * Compiles a vim pattern. `ignoreCase` is the 'ignorecase' option; `\c` and `\C` in the pattern override it.
 * Throws PatternError for patterns vim rejects (unmatched `\(`, a multi after nothing).
 */
export function compilePattern(pattern: string, ignoreCase = false): RegExp {
  let magic: Magic = "m";
  let icase = ignoreCase;
  let out = "";
  /** Output index where `\zs` was seen, and where `\ze` was seen. */
  let zs = -1;
  let ze = -1;
  let depth = 0;
  /** Whether the last output item can take a multi (a group close, an atom). */
  let atom = false;
  /** At the start of a branch, where `^` is an anchor. */
  let branchStart: boolean = true;
  let i = 0;
  const atEnd = (j: number): boolean => {
    // `$` is an anchor at the end of the pattern or before `\|`, `\)` (or `|`, `)` when very magic).
    const rest = pattern.slice(j);
    if (rest === "") return true;
    if (magic === "v") return rest.startsWith("|") || rest.startsWith(")");
    return rest.startsWith("\\|") || rest.startsWith("\\)");
  };
  const multi = (js: string): void => {
    if (!atom) throw new PatternError(`E64: ${js} follows nothing`);
    out += js;
    atom = false;
  };
  while (i < pattern.length) {
    let c = pattern[i]!;
    let escaped = false;
    if (c === "\\" && i + 1 < pattern.length) {
      escaped = true;
      c = pattern[i + 1]!;
      i += 2;
    } else i++;
    // Special when it is in SPECIAL and unescaped, or not in SPECIAL and escaped.
    const special = SPECIAL[magic].includes(c) !== escaped;
    const startBranch: boolean = branchStart;
    branchStart = false;
    if (escaped) {
      if (c === "v" || c === "m" || c === "M" || c === "V") {
        magic = c;
        branchStart = startBranch;
        continue;
      }
      if (c === "c") {
        icase = true;
        branchStart = startBranch;
        continue;
      }
      if (c === "C") {
        icase = false;
        branchStart = startBranch;
        continue;
      }
      if (c === "z" && (pattern[i] === "s" || pattern[i] === "e")) {
        if (pattern[i] === "s") zs = out.length;
        else ze = out.length;
        i++;
        branchStart = startBranch;
        continue;
      }
      const cls = CLASSES[c];
      if (cls !== undefined && !SPECIAL[magic].includes(c)) {
        out += cls;
        atom = c !== "n";
        continue;
      }
      if (/[1-9]/.test(c)) {
        out += `\\${c}`;
        atom = true;
        continue;
      }
    }
    if (!special) {
      out += escapeJs(c);
      atom = true;
      continue;
    }
    switch (c) {
      case "(":
        out += "(";
        depth++;
        atom = false;
        branchStart = true;
        break;
      case "%":
        if (pattern[i] === "(") {
          out += "(?:";
          depth++;
          i++;
          atom = false;
          branchStart = true;
        } else {
          out += "%";
          atom = true;
        }
        break;
      case ")":
        if (depth === 0) throw new PatternError("E54: Unmatched \\)");
        out += ")";
        depth--;
        atom = true;
        break;
      case "|":
        out += "|";
        atom = false;
        branchStart = true;
        break;
      case "*":
        if (startBranch) {
          out += "\\*";
          atom = true;
        } else multi("*");
        break;
      case "+":
        multi("+");
        break;
      case "=":
      case "?":
        multi("?");
        break;
      case "{": {
        const end = pattern.indexOf("}", i);
        if (end < 0) throw new PatternError("E554: Syntax error in \\{...}");
        let body = pattern.slice(i, end);
        if (body.endsWith("\\")) body = body.slice(0, -1);
        i = end + 1;
        const lazy = body.startsWith("-");
        if (lazy) body = body.slice(1);
        if (!/^\d*(?:,\d*)?$/.test(body)) throw new PatternError("E554: Syntax error in \\{...}");
        const range = body === "" ? "*" : body.includes(",") ? (body.startsWith(",") ? `{0${body}}` : `{${body}}`) : `{${body}}`;
        multi(range === "{,}" ? "*" : range + (lazy ? "?" : ""));
        break;
      }
      case "<":
        out += "\\b(?=\\w)";
        break;
      case ">":
        out += "\\b(?<=\\w)";
        break;
      case ".":
        out += ".";
        atom = true;
        break;
      case "~":
        atom = true;
        break;
      case "^":
        if (startBranch) out += "^";
        else {
          out += "\\^";
          atom = true;
        }
        break;
      case "$":
        if (atEnd(i)) out += "$";
        else {
          out += "\\$";
          atom = true;
        }
        break;
      case "[": {
        const parsed = charClass(pattern, i);
        if (!parsed) {
          out += "\\[";
          atom = true;
          break;
        }
        out += parsed.js;
        i = parsed.next;
        atom = true;
        break;
      }
      case "@":
      case "&":
        out += escapeJs(c);
        atom = true;
        break;
      default:
        out += escapeJs(c);
        atom = true;
    }
  }
  if (depth > 0) throw new PatternError("E54: Unmatched \\(");
  if (zs >= 0 || ze >= 0) {
    const s = zs >= 0 ? zs : 0;
    const e = ze >= 0 ? ze : out.length;
    out = `${s > 0 ? `(?<=${out.slice(0, s)})` : ""}${out.slice(s, e)}${e < out.length ? `(?=${out.slice(e)})` : ""}`;
  }
  try {
    return new RegExp(out, icase ? "gi" : "g");
  } catch {
    throw new PatternError(`E486: Pattern not found: ${pattern}`);
  }
}

/** A `[...]` collection starting after `[` at `start`; null when there is no closing `]` (then `[` is literal). */
function charClass(pattern: string, start: number): { js: string; next: number } | null {
  let i = start;
  let js = "[";
  if (pattern[i] === "^") {
    js += "^";
    i++;
  }
  if (pattern[i] === "]") {
    js += "\\]";
    i++;
  }
  while (i < pattern.length && pattern[i] !== "]") {
    const c = pattern[i]!;
    if (c === "[" && pattern[i + 1] === ":") {
      const end = pattern.indexOf(":]", i + 2);
      const name = end > 0 ? pattern.slice(i + 2, end) : "";
      const set = POSIX[name];
      if (set) {
        js += set;
        i = end + 2;
        continue;
      }
    }
    if (c === "\\" && i + 1 < pattern.length) {
      const e = pattern[i + 1]!;
      const map: Record<string, string> = { e: "\\x1b", t: "\\t", r: "\\r", n: "\\n", "\\": "\\\\", "]": "\\]", "^": "\\^", "-": "\\-", d: "\\d", s: " \\t" };
      js += map[e] ?? escapeClass(e);
      i += 2;
      continue;
    }
    js += c === "-" ? "-" : escapeClass(c);
    i++;
  }
  if (i >= pattern.length) return null;
  return { js: `${js}]`, next: i + 1 };
}

const escapeClass = (c: string): string => (/[\\\]^[]/.test(c) ? `\\${c}` : c);

export interface Match {
  line: number;
  col: number;
  /** Length of the match in UTF-16 code units; 0 for an empty match. */
  len: number;
}

/** Every match of `re` in `text`, left to right, empty matches included once per position. */
export function matchesIn(re: RegExp, text: string): { col: number; len: number; m: RegExpExecArray }[] {
  const found: { col: number; len: number; m: RegExpExecArray }[] = [];
  re.lastIndex = 0;
  for (;;) {
    const m = re.exec(text);
    if (!m) break;
    found.push({ col: m.index, len: m[0].length, m });
    if (m[0].length === 0) {
      if (re.lastIndex >= text.length) break;
      re.lastIndex++;
    }
  }
  return found;
}

/**
 * The next match from (line, col) in `dir` (1 forward, -1 backward), wrapping around the buffer.
 * `wrapped` is true when the search went past the end (or start).
 */
export function searchLines(lines: readonly string[], re: RegExp, line: number, col: number, dir: 1 | -1): { match: Match; wrapped: boolean } | null {
  const n = lines.length;
  for (let step = 0; step <= n; step++) {
    const l = (((line + dir * step) % n) + n) % n;
    const wrapped = dir === 1 ? line + step >= n : line - step < 0;
    const all = matchesIn(re, lines[l]!);
    let pick: { col: number; len: number } | undefined;
    if (dir === 1) pick = step === 0 ? all.find((m) => m.col > col) : step === n ? all.find((m) => m.col <= col) : all[0];
    else pick = step === 0 ? all.findLast((m) => m.col < col) : step === n ? all.findLast((m) => m.col >= col) : all.at(-1);
    if (pick) return { match: { line: l, col: pick.col, len: pick.len }, wrapped };
  }
  return null;
}
