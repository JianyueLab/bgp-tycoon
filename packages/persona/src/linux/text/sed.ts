import { isDir, readText, resolvePath, writeProblem, writeText } from "../fs.ts";
import { fail, type Command, type CommandOut } from "../host.ts";
import { compileRegex, RegexError } from "../regex.ts";
import { fileLines, inputOf, linesText } from "./input.ts";

/** A subset of GNU sed 4.9: s, p, d, q with line, `$` and regex addresses, ranges and `!`. */

class SedError extends Error {}

type Addr = { k: "line"; n: number } | { k: "last" } | { k: "re"; re: RegExp };
interface Subst {
  re: RegExp;
  rep: string;
  global: boolean;
  nth: number;
  print: boolean;
}
interface Cmd {
  a1: Addr | null;
  a2: Addr | null;
  neg: boolean;
  op: "s" | "p" | "d" | "q";
  s: Subst | null;
  /** Inside an `a1,a2` range. */
  active: boolean;
}

const UNSUPPORTED = "aicyl=nNDPhHgGxbtTrRwWzeFvQ:{}";

function parseScript(src: string, expr: number, extended: boolean): Cmd[] {
  const cmds: Cmd[] = [];
  let i = 0;
  const err = (msg: string, at = i): SedError => new SedError(`sed: -e expression #${expr}, char ${at}: ${msg}`);
  const skipWs = (): void => {
    while (i < src.length && (src[i] === " " || src[i] === "\t")) i++;
  };
  /** In sed `.` also matches a newline in the pattern space. */
  const compile = (body: string, icase: boolean, global: boolean): RegExp => {
    try {
      const re = compileRegex(body, { extended, icase, global });
      return new RegExp(re.source, `${re.flags}s`);
    } catch (e) {
      if (e instanceof RegexError) throw err(e.message);
      throw e;
    }
  };
  /** Text up to an unescaped `delim`; `\delim` becomes `delim`, other escapes are kept. Null when unterminated. */
  const until = (delim: string): string | null => {
    let out = "";
    for (; i < src.length; i++) {
      const ch = src[i]!;
      if (ch === "\\" && i + 1 < src.length) {
        const n = src[++i]!;
        out += n === delim ? n : `\\${n}`;
      } else if (ch === delim) {
        i++;
        return out;
      } else out += ch;
    }
    return null;
  };
  const addr = (): Addr | null => {
    const num = /^\d+/.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      if (Number(num[0]) === 0) throw err("invalid usage of line address 0");
      return { k: "line", n: Number(num[0]) };
    }
    if (src[i] === "$") {
      i++;
      return { k: "last" };
    }
    if (src[i] === "/" || src[i] === "\\") {
      if (src[i] === "\\") i++;
      const delim = src[i++];
      if (delim === undefined) throw err("unterminated address regex");
      const body = until(delim);
      if (body === null) throw err("unterminated address regex", src.length);
      const icase = src[i] === "I";
      if (icase) i++;
      return { k: "re", re: compile(body, icase, false) };
    }
    return null;
  };
  const subst = (): Subst => {
    const delim = src[i];
    if (delim === undefined || delim === "\n" || delim === "\\") throw err("unterminated `s' command");
    i++;
    const pat = until(delim);
    if (pat === null) throw err("unterminated `s' command", src.length);
    const rep = until(delim);
    if (rep === null) throw err("unterminated `s' command", src.length);
    let global = false;
    let print = false;
    let icase = false;
    let nth = 1;
    for (; i < src.length && !";\n} \t".includes(src[i]!); i++) {
      const f = src[i]!;
      if (f === "g") global = true;
      else if (f === "p") print = true;
      else if (f === "i" || f === "I") icase = true;
      else if (/\d/.test(f)) {
        const m = /^\d+/.exec(src.slice(i))!;
        nth = Number(m[0]);
        if (nth === 0) throw err("number option to `s' command may not be zero", i + 1);
        i += m[0].length - 1;
      } else if ("weMm".includes(f)) throw err(`'s///${f}' is not supported by the game`, i + 1);
      else throw err("unknown option to `s'", i + 1);
    }
    if (pat === "") throw err("no previous regular expression");
    const re = compile(pat, icase, true);
    const groups = new RegExp(`${re.source}|`).exec("")!.length - 1;
    for (const m of rep.matchAll(/\\([1-9])/g)) if (Number(m[1]) > groups) throw err(`invalid reference \\${m[1]} on \`s' command's RHS`);
    return { re, rep, global, nth, print };
  };
  while (i < src.length) {
    skipWs();
    if (src[i] === ";" || src[i] === "\n") {
      i++;
      continue;
    }
    if (i >= src.length) break;
    const a1 = addr();
    let a2: Addr | null = null;
    if (a1 && src[i] === ",") {
      i++;
      skipWs();
      a2 = addr();
      if (!a2) throw err("unexpected `,'");
    }
    skipWs();
    let neg = false;
    while (src[i] === "!") {
      neg = true;
      i++;
      skipWs();
    }
    const c = src[i];
    if (c === undefined || c === ";" || c === "\n") throw err("missing command", Math.max(i, 1));
    i++;
    const cmd: Cmd = { a1, a2, neg, op: "p", s: null, active: false };
    if (c === "p" || c === "d" || c === "q") cmd.op = c;
    else if (c === "s") {
      cmd.op = "s";
      cmd.s = subst();
    } else if (UNSUPPORTED.includes(c)) throw err(`'${c}' is not supported by the game`);
    else throw err(`unknown command: \`${c}'`);
    skipWs();
    if (i < src.length && src[i] !== ";" && src[i] !== "\n") throw err("extra characters after command", i + 1);
    cmds.push(cmd);
  }
  return cmds;
}

function expandRep(rep: string, m: RegExpMatchArray): string {
  let out = "";
  for (let i = 0; i < rep.length; i++) {
    const c = rep[i]!;
    if (c === "&") out += m[0];
    else if (c === "\\" && i + 1 < rep.length) {
      const n = rep[++i]!;
      out += /[1-9]/.test(n) ? (m[Number(n)] ?? "") : n === "n" ? "\n" : n === "t" ? "\t" : n;
    } else out += c;
  }
  return out;
}

/** The substituted line, or null when nothing was replaced. An empty match right after a match does not count, as in GNU. */
function substitute(line: string, s: Subst): string | null {
  let count = 0;
  let out = "";
  let last = 0;
  let prevEnd = -1;
  let done = false;
  for (const m of line.matchAll(s.re)) {
    const end = m.index + m[0].length;
    if (m[0] === "" && m.index === prevEnd) continue;
    prevEnd = end;
    if (++count < s.nth) continue;
    out += line.slice(last, m.index) + expandRep(s.rep, m);
    last = end;
    done = true;
    if (!s.global) break;
  }
  return done ? out + line.slice(last) : null;
}

const matches = (a: Addr, line: string, n: number, last: boolean): boolean => (a.k === "line" ? n === a.n : a.k === "last" ? last : a.re.test(line));

function selected(c: Cmd, line: string, n: number, last: boolean): boolean {
  let hit: boolean;
  if (!c.a1) hit = true;
  else if (!c.a2) hit = matches(c.a1, line, n, last);
  else if (c.active) {
    hit = true;
    if (c.a2.k === "line" ? n >= c.a2.n : matches(c.a2, line, n, last)) c.active = false;
  } else if (matches(c.a1, line, n, last)) {
    hit = true;
    // A line-number end at or before the start closes the range at once; a regex end is checked from the next line.
    c.active = !(c.a2.k === "line" && c.a2.n <= n) && !(c.a2.k === "last" && last);
  } else hit = false;
  return hit !== c.neg;
}

function runSed(cmds: readonly Cmd[], lines: readonly string[], quiet: boolean): string[] {
  for (const c of cmds) c.active = false;
  const out: string[] = [];
  for (let k = 0; k < lines.length; k++) {
    let ps = lines[k]!;
    const n = k + 1;
    const last = k === lines.length - 1;
    let deleted = false;
    let quit = false;
    for (const c of cmds) {
      if (!selected(c, ps, n, last)) continue;
      if (c.op === "p") out.push(ps);
      else if (c.op === "d") {
        deleted = true;
        break;
      } else if (c.op === "q") {
        quit = true;
        break;
      } else {
        const r = substitute(ps, c.s!);
        if (r !== null) {
          ps = r;
          if (c.s!.print) out.push(ps);
        }
      }
    }
    if (!deleted && !quiet) out.push(ps);
    if (quit) break;
  }
  // A replacement with \n makes several lines.
  return out.flatMap((p) => p.split("\n"));
}

const sedUsage = (first: string[]): CommandOut => ({ out: [], err: [...first, "Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]..."], code: 1 });

export const sed: Command = (args, ctx, input) => {
  let quiet = false;
  let inPlace = false;
  let extended = false;
  const scripts: string[] = [];
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--") {
      files.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) return sedUsage([`sed: unrecognized option '${a}'`]);
    if (!a.startsWith("-") || a === "-") {
      files.push(a);
      continue;
    }
    for (let k = 1; k < a.length; k++) {
      const f = a[k]!;
      if (f === "n") quiet = true;
      else if (f === "i") inPlace = true;
      else if (f === "E" || f === "r") extended = true;
      else if (f === "e") {
        const v = k + 1 < a.length ? a.slice(k + 1) : args[++i];
        if (v === undefined) return sedUsage(["sed: option requires an argument -- 'e'"]);
        scripts.push(v);
        break;
      } else return sedUsage([`sed: invalid option -- '${f}'`]);
    }
  }
  if (scripts.length === 0) {
    const s = files.shift();
    if (s === undefined) return sedUsage([]);
    scripts.push(s);
  }
  let cmds: Cmd[];
  try {
    cmds = scripts.flatMap((s, k) => parseScript(s, k + 1, extended));
  } catch (e) {
    if (e instanceof SedError) return fail([e.message]);
    throw e;
  }
  const fs = ctx.host.fs;
  if (inPlace) {
    if (files.length === 0) return fail(["sed: no input files"]);
    const err: string[] = [];
    let code = 0;
    for (const f of files) {
      const path = resolvePath(ctx.session.cwd, f);
      const text = readText(fs, path);
      if (text === undefined) {
        err.push(isDir(fs, path) ? `sed: couldn't edit ${f}: not a regular file` : `sed: can't read ${f}: No such file or directory`);
        code = Math.max(code, isDir(fs, path) ? 4 : 2);
        continue;
      }
      const problem = writeProblem(fs, path);
      if (problem) {
        err.push(`sed: couldn't edit ${f}: ${problem}`);
        code = 4;
        continue;
      }
      writeText(fs, path, linesText(runSed(cmds, fileLines(text), quiet)), false);
    }
    return { out: [], err, code };
  }
  const src = inputOf("sed", files, ctx, input, (name, why) => (why === "Is a directory" ? `sed: read error on ${name}: Is a directory` : `sed: can't read ${name}: ${why}`));
  if (typeof src === "string") return fail([src]);
  const out = runSed(cmds, src.sources.flatMap((s) => s.lines), quiet);
  return { out, err: src.errors, code: src.errors.length > 0 ? 2 : 0 };
};
