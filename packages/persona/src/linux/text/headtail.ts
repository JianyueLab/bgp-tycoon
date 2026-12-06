import { fail, splitOptions, usage, type Command } from "../host.ts";
import { inputOf, inputText, textInput, type Source } from "./input.ts";

/** GNU head/tail: -n N, -N, -n +N (tail: from line N), -n -N (head: all but the last N), -c N. */

interface Count {
  n: number;
  sign: "" | "+" | "-";
  bytes: boolean;
}

/** What head or tail prints of one source; it lacks a final newline when it ends where a source without one does. */
function pick(cmd: "head" | "tail", c: Count, s: Source): { lines: string[]; noNewline: boolean } {
  if (c.bytes) {
    const text = inputText(s);
    const t =
      cmd === "head"
        ? c.sign === "-" ? text.slice(0, Math.max(0, text.length - c.n)) : text.slice(0, c.n)
        : c.sign === "+" ? text.slice(Math.max(0, c.n - 1)) : c.n === 0 ? "" : text.slice(-c.n);
    return textInput(t);
  }
  const lines = s.lines;
  if (cmd === "head") {
    const picked = c.sign === "-" ? lines.slice(0, Math.max(0, lines.length - c.n)) : lines.slice(0, c.n);
    return { lines: picked, noNewline: s.noNewline && picked.length > 0 && picked.length === lines.length };
  }
  const picked = c.sign === "+" ? lines.slice(Math.max(0, c.n - 1)) : c.n === 0 ? [] : lines.slice(-c.n);
  return { lines: picked, noNewline: s.noNewline && picked.length > 0 };
}

export function headTail(cmd: "head" | "tail"): Command {
  return (args, ctx, input) => {
    let count: Count = { n: 10, sign: "", bytes: false };
    const [opts, operands] = splitOptions(args);
    const files: string[] = [];
    for (let i = 0; i < opts.length; i++) {
      const a = opts[i]!;
      const short = /^-(\d+)$/.exec(a);
      const opt = /^-([nc])(.*)$/.exec(a);
      if (short) count = { n: Number(short[1]), sign: "", bytes: false };
      else if (opt) {
        const v = opt[2] !== "" ? opt[2]! : opts[++i];
        if (v === undefined) return usage(cmd, `option requires an argument -- '${opt[1]}'`);
        const m = /^([+-]?)(\d+)$/.exec(v);
        if (!m) return fail([`${cmd}: invalid number of ${opt[1] === "n" ? "lines" : "bytes"}: '${v}'`]);
        count = { n: Number(m[2]), sign: m[1] as Count["sign"], bytes: opt[1] === "c" };
      } else if (cmd === "tail" && (a === "-f" || a === "-F")) return fail(["tail: following a file is not supported by the game"]);
      else if (a.startsWith("-") && a !== "-") return usage(cmd, `invalid option -- '${a[1]}'`);
      else files.push(a);
    }
    files.push(...operands);
    const src = inputOf(cmd, files, ctx, input, (name, why) => (why === "Is a directory" ? `${cmd}: error reading '${name}': Is a directory` : `${cmd}: cannot open '${name}' for reading: ${why}`));
    if (typeof src === "string") return fail([src]);
    const many = files.length > 1;
    const out: string[] = [];
    let noNewline = false;
    src.sources.forEach((s, k) => {
      if (many) out.push(...(k > 0 ? [""] : []), `==> ${s.name} <==`);
      const r = pick(cmd, count, s);
      out.push(...r.lines);
      noNewline = r.noNewline;
    });
    return { out, err: src.errors, code: src.errors.length > 0 ? 1 : 0, ...(noNewline ? { noNewline: true } : {}) };
  };
}
