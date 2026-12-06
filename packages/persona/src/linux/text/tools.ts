import { isDir, readText, resolvePath, writeProblem, writeText } from "../fs.ts";
import { fail, ok, splitOptions, usage, type Command, type CommandOut } from "../host.ts";
import { inputOf, inputText, linesText, terminalInput, textOut } from "./input.ts";

/** wc, sort, uniq, tee, cut, tr — GNU coreutils 9.1 behaviour and messages. */

const encoder = new TextEncoder();

/** A short-option cluster of `letters`, else the usage error to return. */
function flagsOf(cmd: string, a: string, letters: string, code = 1): Set<string> | CommandOut {
  if (a.startsWith("--")) return usage(cmd, `unrecognized option '${a}'`, code);
  const bad = [...a.slice(1)].find((c) => !letters.includes(c));
  return bad === undefined ? new Set(a.slice(1)) : usage(cmd, `invalid option -- '${bad}'`, code);
}

interface Options {
  /** Options in command-line order; `value` is "" for a letter of `flags`. */
  opts: { name: string; value: string }[];
  operands: string[];
  /** The getopt error that stopped parsing; the caller handles `opts` first, as GNU acts on options as it reads them. */
  error: CommandOut | null;
}

/** getopt short options: clusters of `flags`; a letter of `valued` takes the rest of its cluster, else the next argument; `--` ends them. */
function optionsOf(cmd: string, args: readonly string[], flags: string, valued: string, code = 1): Options {
  const res: Options = { opts: [], operands: [], error: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--") {
      res.operands.push(...args.slice(i + 1));
      return res;
    }
    if (!a.startsWith("-") || a === "-") {
      res.operands.push(a);
      continue;
    }
    if (a.startsWith("--")) {
      res.error = usage(cmd, `unrecognized option '${a}'`, code);
      return res;
    }
    for (let k = 1; k < a.length; k++) {
      const c = a[k]!;
      if (valued.includes(c)) {
        const value = k + 1 < a.length ? a.slice(k + 1) : args[++i];
        if (value === undefined) res.error = usage(cmd, `option requires an argument -- '${c}'`, code);
        else res.opts.push({ name: c, value });
        if (res.error) return res;
        break;
      }
      if (!flags.includes(c)) {
        res.error = usage(cmd, `invalid option -- '${c}'`, code);
        return res;
      }
      res.opts.push({ name: c, value: "" });
    }
  }
  return res;
}

// --- wc ---

export const wc: Command = (args, ctx, input) => {
  const flags = new Set<string>();
  const [opts, operands] = splitOptions(args);
  const files: string[] = [];
  for (const a of opts) {
    if (a.startsWith("-") && a !== "-") {
      const f = flagsOf("wc", a, "lwcm");
      if (!(f instanceof Set)) return f;
      for (const x of f) flags.add(x);
    } else files.push(a);
  }
  files.push(...operands);
  const show = flags.size === 0 ? ["l", "w", "c"] : ["l", "w", "m", "c"].filter((f) => flags.has(f));
  const rows: { name: string; text: string; regular: boolean }[] = [];
  const err: string[] = [];
  if (files.length === 0) {
    if (input === null) return fail([terminalInput("wc")]);
    rows.push({ name: "", text: inputText(input), regular: false });
  }
  for (const f of files) {
    if (f === "-") {
      if (input === null) err.push(terminalInput("wc"));
      else rows.push({ name: f, text: inputText(input), regular: false });
      continue;
    }
    const path = resolvePath(ctx.session.cwd, f);
    const text = readText(ctx.host.fs, path);
    if (text !== undefined) rows.push({ name: f, text, regular: true });
    else if (isDir(ctx.host.fs, path)) {
      err.push(`wc: ${f}: Is a directory`);
      rows.push({ name: f, text: "", regular: false });
    } else err.push(`wc: ${f}: No such file or directory`);
  }
  const counts = (t: string): Record<string, number> => ({
    l: (t.match(/\n/g) ?? []).length,
    w: t.split(/\s+/).filter(Boolean).length,
    c: encoder.encode(t).length,
    m: [...t].length,
  });
  const all = rows.map((r) => ({ name: r.name, c: counts(r.text) }));
  if (rows.length > 1) {
    const total: Record<string, number> = { l: 0, w: 0, c: 0, m: 0 };
    for (const r of all) for (const k of Object.keys(total)) total[k]! += r.c[k]!;
    all.push({ name: "total", c: total });
  }
  // GNU: digits of the regular files' total size, at least 7 when reading a pipe; 1 for one count of one input.
  let width = 1;
  if (!(show.length === 1 && rows.length === 1)) {
    const size = rows.filter((r) => r.regular).reduce((n, r) => n + encoder.encode(r.text).length, 0);
    width = Math.max(String(size).length, rows.some((r) => !r.regular) ? 7 : 1);
  }
  const out = all.map((r) => `${show.map((k) => String(r.c[k]).padStart(width)).join(" ")}${r.name ? ` ${r.name}` : ""}`);
  return { out, err, code: err.length > 0 ? 1 : 0 };
};

// --- sort ---

interface SortKey {
  start: number;
  end: number | null;
  numeric: boolean;
  human: boolean;
  fold: boolean;
  reverse: boolean;
}

function parseKey(v: string, global: Omit<SortKey, "start" | "end">): SortKey | null {
  const m = /^(\d+)(?:\.\d+)?([nrfh]*)(?:,(\d+)(?:\.\d+)?([nrfh]*))?$/.exec(v);
  if (!m || Number(m[1]) === 0) return null;
  const mods = `${m[2]}${m[4] ?? ""}`;
  const own = mods === "" ? global : { numeric: mods.includes("n"), human: mods.includes("h"), fold: mods.includes("f"), reverse: mods.includes("r") };
  return { start: Number(m[1]), end: m[3] === undefined ? null : Number(m[3]), ...own };
}

/** Fields of a line: split at `sep`, or at blanks with each field keeping its leading blanks (GNU). */
const fieldsOf = (line: string, sep: string | null): string[] => (sep !== null ? line.split(sep) : (line.match(/[ \t]*[^ \t]+|[ \t]+$/g) ?? [""]));
const keyText = (line: string, k: SortKey, sep: string | null): string => fieldsOf(line, sep).slice(k.start - 1, k.end ?? undefined).join(sep ?? "");
const numOf = (s: string): number => Number(/^\s*(-?\d*\.?\d+)/.exec(s)?.[1] ?? 0);
const humanOf = (s: string): number => {
  const m = /^\s*(-?\d*\.?\d+)([KMGTPE]?)/i.exec(s);
  return m ? Number(m[1]) * 1024 ** (m[2] === "" ? 0 : "KMGTPE".indexOf(m[2]!.toUpperCase()) + 1) : 0;
};
const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function compareKey(a: string, b: string, k: SortKey): number {
  const r = k.human ? Math.sign(humanOf(a) - humanOf(b)) : k.numeric ? Math.sign(numOf(a) - numOf(b)) : k.fold ? cmpStr(a.toUpperCase(), b.toUpperCase()) : cmpStr(a, b);
  return k.reverse ? -r : r;
}

export const sort: Command = (args, ctx, input) => {
  const global = { numeric: false, human: false, fold: false, reverse: false };
  let unique = false;
  let sep: string | null = null;
  const keySpecs: string[] = [];
  const parsed = optionsOf("sort", args, "rnufh", "kt", 2);
  for (const { name, value } of parsed.opts) {
    if (name === "k") keySpecs.push(value);
    else if (name === "t") {
      if ([...value].length !== 1) return { out: [], err: [`sort: multi-character tab '${value}'`], code: 2 };
      sep = value;
    } else if (name === "r") global.reverse = true;
    else if (name === "n") global.numeric = true;
    else if (name === "h") global.human = true;
    else if (name === "f") global.fold = true;
    else unique = true;
  }
  if (parsed.error) return parsed.error;
  const files = parsed.operands;
  const keys: SortKey[] = [];
  for (const v of keySpecs) {
    const k = parseKey(v, global);
    if (!k) return { out: [], err: [`sort: invalid number at field start: invalid count at start of '${v}'`], code: 2 };
    keys.push(k);
  }
  if (keys.length === 0) keys.push({ start: 1, end: null, ...global });
  const src = inputOf("sort", files, ctx, input, (name, why) => `sort: cannot read: ${name}: ${why}`);
  if (typeof src === "string") return { out: [], err: [src], code: 2 };
  if (src.errors.length > 0) return { out: [], err: src.errors, code: 2 };
  const cmp = (a: string, b: string): number => {
    for (const k of keys) {
      const r = compareKey(keyText(a, k, sep), keyText(b, k, sep), k);
      if (r !== 0) return r;
    }
    // Last resort: the whole lines in byte order (not with -u, which compares keys only).
    return unique ? 0 : global.reverse ? -cmpStr(a, b) : cmpStr(a, b);
  };
  const sorted = src.sources.flatMap((s) => s.lines).sort(cmp);
  return ok(unique ? sorted.filter((l, i) => i === 0 || cmp(sorted[i - 1]!, l) !== 0) : sorted);
};

// --- uniq ---

export const uniq: Command = (args, ctx, input) => {
  const flags = new Set<string>();
  const [opts, rest] = splitOptions(args);
  const operands: string[] = [];
  for (const a of opts) {
    if (a.startsWith("-") && a !== "-") {
      const f = flagsOf("uniq", a, "cdui");
      if (!(f instanceof Set)) return f;
      for (const x of f) flags.add(x);
    } else operands.push(a);
  }
  operands.push(...rest);
  if (operands.length > 2) return usage("uniq", `extra operand '${operands[2]}'`);
  const src = inputOf("uniq", operands.slice(0, 1), ctx, input);
  if (typeof src === "string") return fail([src]);
  if (src.errors.length > 0) return fail(src.errors);
  const lines = src.sources.flatMap((s) => s.lines);
  const same = (a: string, b: string): boolean => (flags.has("i") ? a.toLowerCase() === b.toLowerCase() : a === b);
  const out: string[] = [];
  for (let i = 0; i < lines.length; ) {
    let j = i + 1;
    while (j < lines.length && same(lines[i]!, lines[j]!)) j++;
    const n = j - i;
    if (!(flags.has("d") && n < 2) && !(flags.has("u") && n > 1)) out.push(flags.has("c") ? `${String(n).padStart(7)} ${lines[i]}` : lines[i]!);
    i = j;
  }
  const target = operands[1];
  if (target === undefined) return ok(out);
  const path = resolvePath(ctx.session.cwd, target);
  const problem = writeProblem(ctx.host.fs, path);
  if (problem) return fail([`uniq: ${target}: ${problem}`]);
  writeText(ctx.host.fs, path, linesText(out), false);
  return ok();
};

// --- tee ---

export const tee: Command = (args, ctx, input) => {
  let append = false;
  const [opts, operands] = splitOptions(args);
  const files: string[] = [];
  for (const a of opts) {
    if (a === "-a" || a === "--append") append = true;
    else if (a.startsWith("-") && a !== "-") {
      const f = flagsOf("tee", a, "a");
      if (!(f instanceof Set)) return f;
      append = true;
    } else files.push(a);
  }
  files.push(...operands);
  if (input === null) return fail([terminalInput("tee")]);
  const text = inputText(input);
  const err: string[] = [];
  for (const f of files) {
    const path = resolvePath(ctx.session.cwd, f);
    const problem = writeProblem(ctx.host.fs, path);
    if (problem) err.push(`tee: ${f}: ${problem}`);
    else writeText(ctx.host.fs, path, text, append);
  }
  return { out: input.lines, err, code: err.length > 0 ? 1 : 0, ...(input.noNewline ? { noNewline: true } : {}) };
};

// --- cut ---

type Range = [number, number];

function parseList(v: string, fields: boolean): Range[] | string {
  const out: Range[] = [];
  for (const part of v.split(",")) {
    const m = /^(\d*)(-?)(\d*)$/.exec(part);
    if (!m || part === "") return fields ? `invalid field value '${part}'` : `invalid byte/character position '${part}'`;
    if (part === "-") return "invalid range with no endpoint: -";
    const a = m[1] ? Number(m[1]) : 1;
    const b = m[2] ? (m[3] ? Number(m[3]) : Number.POSITIVE_INFINITY) : a;
    if ((m[1] && a === 0) || (m[3] && Number(m[3]) === 0)) return fields ? "fields are numbered from 1" : "byte/character positions are numbered from 1";
    if (b < a) return "invalid decreasing range";
    out.push([a, b]);
  }
  return out;
}
const inList = (n: number, rs: readonly Range[]): boolean => rs.some(([a, b]) => n >= a && n <= b);

export const cut: Command = (args, ctx, input) => {
  let delim = "\t";
  let delimGiven = false;
  let onlyDelimited = false;
  let fields: Range[] | null = null;
  let chars: Range[] | null = null;
  const parsed = optionsOf("cut", args, "s", "dfcb");
  for (const { name, value } of parsed.opts) {
    if (name === "s") onlyDelimited = true;
    else if (name === "d") {
      if ([...value].length !== 1) return usage("cut", "the delimiter must be a single character");
      delim = value;
      delimGiven = true;
    } else {
      if (fields || chars) return usage("cut", "only one list may be specified");
      const r = parseList(value, name === "f");
      if (typeof r === "string") return usage("cut", r);
      if (name === "f") fields = r;
      else chars = r;
    }
  }
  if (parsed.error) return parsed.error;
  const files = parsed.operands;
  if (!fields && !chars) return usage("cut", "you must specify a list of bytes, characters, or fields");
  if (chars && delimGiven) return usage("cut", "an input delimiter may be specified only when operating on fields");
  const src = inputOf("cut", files, ctx, input);
  if (typeof src === "string") return fail([src]);
  const out = src.sources
    .flatMap((s) => s.lines)
    .flatMap((l) => {
      if (chars) return [[...l].filter((_, k) => inList(k + 1, chars!)).join("")];
      if (!l.includes(delim)) return onlyDelimited ? [] : [l];
      return [l.split(delim).filter((_, k) => inList(k + 1, fields!)).join(delim)];
    });
  return { out, err: src.errors, code: src.errors.length > 0 ? 1 : 0 };
};

// --- tr ---

const TR_CLASSES: Record<string, string> = {
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lower: "abcdefghijklmnopqrstuvwxyz",
  digit: "0123456789",
  space: " \t\n\r\f\v",
  blank: " \t",
  alpha: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
  alnum: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
};
const TR_ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\" };

/** A tr SET as characters: `\n \t \\` escapes, `a-z` ranges, `[:class:]`. A string is the error. */
function expandSet(s: string): string[] | string {
  const out: string[] = [];
  const at = (i: number): { c: string; len: number } => {
    if (s[i] === "\\" && i + 1 < s.length) return { c: TR_ESCAPES[s[i + 1]!] ?? s[i + 1]!, len: 2 };
    return { c: s[i]!, len: 1 };
  };
  for (let i = 0; i < s.length; ) {
    const cls = /^\[:(\w+):\]/.exec(s.slice(i));
    if (cls) {
      if (!Object.hasOwn(TR_CLASSES, cls[1]!)) return `invalid character class '${cls[1]}'`;
      out.push(...TR_CLASSES[cls[1]!]!);
      i += cls[0].length;
      continue;
    }
    const first = at(i);
    if (s[i + first.len] === "-" && i + first.len + 1 < s.length) {
      const last = at(i + first.len + 1);
      if (last.c < first.c) return `range-endpoints of '${s.slice(i, i + first.len + 1 + last.len)}' are in reverse collating sequence order`;
      for (let k = first.c.codePointAt(0)!; k <= last.c.codePointAt(0)!; k++) out.push(String.fromCodePoint(k));
      i += first.len + 1 + last.len;
      continue;
    }
    out.push(first.c);
    i += first.len;
  }
  return out;
}

const squeeze = (t: string, set: ReadonlySet<string>): string => [...t].filter((c, k, a) => !(k > 0 && c === a[k - 1] && set.has(c))).join("");

export const tr: Command = (args, _ctx, input) => {
  let del = false;
  let sq = false;
  const [opts, operands] = splitOptions(args);
  const sets: string[] = [];
  for (const a of opts) {
    if (sets.length === 0 && a.startsWith("-") && a.length > 1) {
      const f = flagsOf("tr", a, "ds");
      if (!(f instanceof Set)) return f;
      del ||= f.has("d");
      sq ||= f.has("s");
    } else sets.push(a);
  }
  sets.push(...operands);
  const hint = "Try 'tr --help' for more information.";
  if (sets.length === 0) return usage("tr");
  if (!del && !sq && sets.length === 1) return { out: [], err: [`tr: missing operand after '${sets[0]}'`, "Two strings must be given when translating.", hint], code: 1 };
  if (del && !sq && sets.length > 1) return { out: [], err: [`tr: extra operand '${sets[1]}'`, "Only one string may be given when deleting without squeezing repeats.", hint], code: 1 };
  if (sets.length > 2) return usage("tr", `extra operand '${sets[2]}'`);
  const s1 = expandSet(sets[0]!);
  if (typeof s1 === "string") return fail([`tr: ${s1}`]);
  const s2 = sets[1] === undefined ? [] : expandSet(sets[1]);
  if (typeof s2 === "string") return fail([`tr: ${s2}`]);
  if (input === null) return fail([terminalInput("tr")]);
  let text = inputText(input);
  if (del) {
    const d = new Set(s1);
    text = [...text].filter((c) => !d.has(c)).join("");
    if (sq) text = squeeze(text, new Set(s2));
  } else if (sets.length === 2) {
    if (s2.length === 0) return fail(["tr: when not truncating set1, string2 must be non-empty"]);
    const map = new Map<string, string>();
    s1.forEach((c, k) => map.set(c, s2[Math.min(k, s2.length - 1)]!));
    text = [...text].map((c) => map.get(c) ?? c).join("");
    if (sq) text = squeeze(text, new Set(s2));
  } else text = squeeze(text, new Set(s1));
  return { ...textOut(text), err: [], code: 0 };
};
