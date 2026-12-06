import { isDir, readText, resolvePath, walkFiles } from "../fs.ts";
import type { Command, CommandOut } from "../host.ts";
import { escapeRegExp, RegexError, translate } from "../regex.ts";
import { STDIN, terminalInput, textInput, type Source } from "./input.ts";

/** GNU grep 3.8. Exit status 0: a line selected, 1: none, 2: trouble (unless -q found a line). */

const grepUsage = (first: string[]): CommandOut => ({ out: [], err: [...first, "Usage: grep [OPTION]... PATTERNS [FILE]...", "Try 'grep --help' for more information."], code: 2 });

interface GrepOpts {
  patterns: string[];
  syntax: "G" | "E" | "F";
  icase: boolean;
  invert: boolean;
  count: boolean;
  numbers: boolean;
  recursive: boolean;
  word: boolean;
  line: boolean;
  list: "" | "l" | "L";
  only: boolean;
  quiet: boolean;
  silent: boolean;
  /** -H / -h; null: names when several files are searched. */
  names: boolean | null;
  after: number;
  before: number;
}

const FLAGS = "ivcnrRwxlLoqshHEFG";
const WITH_ARG = "eABC";

/** GNU getopt: options may follow the pattern and the files; `--` ends them. */
function parseArgs(args: string[]): { o: GrepOpts; files: string[] } | CommandOut {
  const o: GrepOpts = { patterns: [], syntax: "G", icase: false, invert: false, count: false, numbers: false, recursive: false, word: false, line: false, list: "", only: false, quiet: false, silent: false, names: null, after: 0, before: 0 };
  const files: string[] = [];
  let explicit = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--") {
      files.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      if (/^--colou?r(?:=(?:always|never|auto))?$/.test(a)) continue;
      return grepUsage([`grep: unrecognized option '${a}'`]);
    }
    if (!a.startsWith("-") || a === "-") {
      files.push(a);
      continue;
    }
    for (let k = 1; k < a.length; k++) {
      const f = a[k]!;
      if (WITH_ARG.includes(f)) {
        const v = k + 1 < a.length ? a.slice(k + 1) : args[++i];
        if (v === undefined) return grepUsage([`grep: option requires an argument -- '${f}'`]);
        if (f === "e") {
          o.patterns.push(v);
          explicit = true;
        } else {
          if (!/^\d+$/.test(v)) return { out: [], err: [`grep: ${v}: invalid context length argument`], code: 2 };
          if (f !== "B") o.after = Number(v);
          if (f !== "A") o.before = Number(v);
        }
        break;
      }
      if (!FLAGS.includes(f)) return grepUsage([`grep: invalid option -- '${f}'`]);
      if (f === "i") o.icase = true;
      else if (f === "v") o.invert = true;
      else if (f === "c") o.count = true;
      else if (f === "n") o.numbers = true;
      else if (f === "r" || f === "R") o.recursive = true;
      else if (f === "w") o.word = true;
      else if (f === "x") o.line = true;
      else if (f === "l" || f === "L") o.list = f;
      else if (f === "o") o.only = true;
      else if (f === "q") o.quiet = true;
      else if (f === "s") o.silent = true;
      else if (f === "h" || f === "H") o.names = f === "H";
      else o.syntax = f as "E" | "F" | "G";
    }
  }
  if (!explicit) {
    const p = files.shift();
    if (p === undefined) return grepUsage([]);
    o.patterns.push(p);
  }
  return { o, files };
}

/** One global RegExp for every pattern (a pattern with newlines is several), or GNU's error message. */
function matcher(o: GrepOpts): RegExp | string {
  try {
    const parts = o.patterns.flatMap((p) => p.split("\n")).map((p) => (o.syntax === "F" ? escapeRegExp(p) : translate(p, o.syntax === "E")));
    let body = parts.map((p) => `(?:${p})`).join("|");
    if (o.line) body = `^(?:${body})$`;
    else if (o.word) body = `(?<!\\w)(?:${body})(?!\\w)`;
    return new RegExp(body, `g${o.icase ? "i" : ""}`);
  } catch (e) {
    return e instanceof RegexError ? e.message : "Invalid regular expression";
  }
}

export const grep: Command = (args, ctx, input) => {
  const p = parseArgs(args);
  if ("code" in p) return p;
  const { o, files } = p;
  const re = matcher(o);
  if (typeof re === "string") return { out: [], err: [`grep: ${re}`], code: 2 };
  const fs = ctx.host.fs;
  const sources: Source[] = [];
  const errors: string[] = [];
  const implicitDot = files.length === 0 && o.recursive;
  const named = implicitDot ? ["."] : files;
  let sawDir = false;
  if (named.length === 0) {
    if (input === null) return { out: [], err: [terminalInput("grep")], code: 2 };
    sources.push({ name: STDIN, ...input });
  }
  for (const a of named) {
    if (a === "-") {
      if (input === null) errors.push(terminalInput("grep"));
      else sources.push({ name: STDIN, ...input });
      continue;
    }
    const path = resolvePath(ctx.session.cwd, a);
    if (isDir(fs, path)) {
      if (!o.recursive) {
        errors.push(`grep: ${a}: Is a directory`);
        continue;
      }
      sawDir = true;
      for (const f of walkFiles(fs, path)) {
        const rel = f.slice(path === "/" ? 1 : path.length + 1);
        sources.push({ name: implicitDot ? rel : `${a.replace(/\/+$/, "")}/${rel}`, ...textInput(fs[f]!) });
      }
      continue;
    }
    const text = readText(fs, path);
    if (text === undefined) errors.push(`grep: ${a}: No such file or directory`);
    else sources.push({ name: a, ...textInput(text) });
  }
  const showNames = o.names ?? (named.length > 1 || sawDir);
  const context = o.after > 0 || o.before > 0;
  const out: string[] = [];
  let total = 0;
  let printedGroup = false;
  for (const s of sources) {
    // `search` leaves the global regex's lastIndex at 0, so `-o`'s `matchAll` below starts each line at its start.
    const hits = s.lines.map((l) => (l.search(re) !== -1) !== o.invert);
    const n = hits.filter(Boolean).length;
    total += n;
    if (o.quiet) {
      if (total > 0) break;
      continue;
    }
    if (o.list === "l") {
      if (n > 0) out.push(s.name);
      continue;
    }
    if (o.list === "L") {
      if (n === 0) out.push(s.name);
      continue;
    }
    if (o.count) {
      out.push(`${showNames ? `${s.name}:` : ""}${n}`);
      continue;
    }
    const prefix = (k: number, sep: ":" | "-"): string => `${showNames ? `${s.name}${sep}` : ""}${o.numbers ? `${k + 1}${sep}` : ""}`;
    let last = -1;
    let after = 0;
    for (let k = 0; k < s.lines.length; k++) {
      const line = s.lines[k]!;
      if (hits[k]) {
        const from = Math.max(k - o.before, last + 1);
        if (context && printedGroup && (last < 0 || from > last + 1)) out.push("--");
        for (let b = from; b < k; b++) out.push(prefix(b, "-") + s.lines[b]!);
        if (!o.only) out.push(prefix(k, ":") + line);
        else if (!o.invert) for (const m of line.matchAll(re)) if (m[0] !== "") out.push(prefix(k, ":") + m[0]);
        last = k;
        after = o.after;
        printedGroup = true;
      } else if (after > 0) {
        out.push(prefix(k, "-") + line);
        last = k;
        after--;
      }
    }
  }
  const selected = o.list === "L" ? out.length > 0 : total > 0;
  const code = o.quiet && total > 0 ? 0 : errors.length > 0 ? 2 : selected ? 0 : 1;
  return { out: o.quiet ? [] : out, err: o.silent ? [] : errors, code };
};
