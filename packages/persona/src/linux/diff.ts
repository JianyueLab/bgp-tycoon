/** `diff [-u] FILE1 FILE2`: GNU diff's normal and unified output for two files on the router. */
import { isDir, resolvePath } from "./fs.ts";
import type { Command } from "./host.ts";

/** The files carry no times; every listing (`ls -l`) shows the same one. */
const STAMP = "2026-01-01 00:00:00.000000000 +0000";
const CONTEXT = 3;
const NO_EOL = "\\ No newline at end of file";

type Op = { kind: "=" | "-" | "+"; a: number; b: number };

/** A shortest edit script by longest common subsequence: `a` and `b` are the line indexes before the op. */
function script(a: readonly string[], b: readonly string[]): Op[] {
  const n = a.length;
  const m = b.length;
  // lcs[i][j]: common lines of a[i..] and b[j..].
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) ops.push({ kind: "=", a: i++, b: j++ });
    else if (j < m && (i === n || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) ops.push({ kind: "+", a: i, b: j++ });
    else ops.push({ kind: "-", a: i++, b: j });
  }
  // GNU diff lists a change's deletions before its insertions.
  for (let k = 0; k < ops.length; k++) {
    if (ops[k]!.kind !== "+") continue;
    let e = k;
    while (e < ops.length && ops[e]!.kind !== "=") e++;
    const run = ops.slice(k, e);
    ops.splice(k, e - k, ...run.filter((o) => o.kind === "-"), ...run.filter((o) => o.kind === "+"));
    k = e - 1;
  }
  return ops;
}

interface Side {
  name: string;
  lines: string[];
  /** The file ends without a newline. */
  noEol: boolean;
}

const range = (from: number, to: number): string => (from === to ? `${from}` : `${from},${to}`);

/** A line of `side` as printed, with GNU's marker after a last line that has no newline. */
const shown = (prefix: string, side: Side, i: number): string[] => [`${prefix}${side.lines[i]}`, ...(side.noEol && i === side.lines.length - 1 ? [NO_EOL] : [])];

function normal(x: Side, y: Side, ops: Op[]): string[] {
  const out: string[] = [];
  for (let k = 0; k < ops.length; ) {
    if (ops[k]!.kind === "=") {
      k++;
      continue;
    }
    let e = k;
    while (e < ops.length && ops[e]!.kind !== "=") e++;
    const dels = ops.slice(k, e).filter((o) => o.kind === "-");
    const adds = ops.slice(k, e).filter((o) => o.kind === "+");
    const before = ops[k]!;
    const a = dels.length > 0 ? range(dels[0]!.a + 1, dels.at(-1)!.a + 1) : `${before.a}`;
    const b = adds.length > 0 ? range(adds[0]!.b + 1, adds.at(-1)!.b + 1) : `${before.b}`;
    out.push(`${a}${dels.length === 0 ? "a" : adds.length === 0 ? "d" : "c"}${b}`);
    for (const d of dels) out.push(...shown("< ", x, d.a));
    if (dels.length > 0 && adds.length > 0) out.push("---");
    for (const d of adds) out.push(...shown("> ", y, d.b));
    k = e;
  }
  return out;
}

const hunkRange = (start: number, len: number): string => `${len === 0 ? start : start + 1}${len === 1 ? "" : `,${len}`}`;

function unified(x: Side, y: Side, ops: Op[]): string[] {
  const changed = ops.flatMap((o, k) => (o.kind === "=" ? [] : [k]));
  if (changed.length === 0) return [];
  const out = [`--- ${x.name}\t${STAMP}`, `+++ ${y.name}\t${STAMP}`];
  // Changes with at most 2×CONTEXT unchanged lines between them share a hunk.
  const groups: [number, number][] = [];
  for (const c of changed) {
    const g = groups.at(-1);
    if (g && c - g[1] <= 2 * CONTEXT + 1) g[1] = c;
    else groups.push([c, c]);
  }
  for (const [first, last] of groups) {
    const part = ops.slice(Math.max(0, first - CONTEXT), Math.min(ops.length, last + CONTEXT + 1));
    const aLen = part.filter((o) => o.kind !== "+").length;
    const bLen = part.filter((o) => o.kind !== "-").length;
    out.push(`@@ -${hunkRange(part[0]!.a, aLen)} +${hunkRange(part[0]!.b, bLen)} @@`);
    for (const o of part) out.push(...(o.kind === "+" ? shown("+", y, o.b) : o.kind === "-" ? shown("-", x, o.a) : shown(" ", x, o.a)));
  }
  return out;
}

const tryHelp = "diff: Try 'diff --help' for more information.";

export const diff: Command = (args, ctx) => {
  let uni = false;
  const files: string[] = [];
  for (const a of args) {
    if (a === "-u") uni = true;
    else if (a.startsWith("--") && a.length > 2) return { out: [], err: [`diff: unrecognized option '${a}'`, tryHelp], code: 2 };
    else if (a.startsWith("-") && a.length > 1) return { out: [], err: [`diff: invalid option -- '${[...a.slice(1)].find((c) => c !== "u")}'`, tryHelp], code: 2 };
    else files.push(a);
  }
  if (files.length < 2) return { out: [], err: [files.length === 0 ? "diff: missing operand" : `diff: missing operand after '${files[0]}'`, tryHelp], code: 2 };
  if (files.length > 2) return { out: [], err: [`diff: extra operand '${files[2]}'`, tryHelp], code: 2 };
  const sides: Side[] = [];
  for (const name of files) {
    const path = resolvePath(ctx.session.cwd, name);
    const text = ctx.host.fs[path];
    if (isDir(ctx.host.fs, path)) return { out: [], err: ["diff: comparing directories is not supported by the game"], code: 2 };
    if (text === undefined) return { out: [], err: [`diff: ${name}: No such file or directory`], code: 2 };
    sides.push({ name, lines: text === "" ? [] : text.replace(/\n$/, "").split("\n"), noEol: text !== "" && !text.endsWith("\n") });
  }
  const [x, y] = sides as [Side, Side];
  // Same lines but one ends without a newline: the last lines differ.
  const ops = script(x.lines, y.lines);
  if (x.noEol !== y.noEol && x.lines.length > 0 && y.lines.length > 0 && ops.at(-1)?.kind === "=") {
    const tail = ops.pop()!;
    ops.push({ kind: "-", a: tail.a, b: tail.b }, { kind: "+", a: tail.a + 1, b: tail.b });
  }
  const out = uni ? unified(x, y, ops) : normal(x, y, ops);
  return { out, err: [], code: out.length > 0 ? 1 : 0 };
};
