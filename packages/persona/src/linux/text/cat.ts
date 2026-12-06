import { fail, splitOptions, usage, type Command } from "../host.ts";
import { inputOf, terminalInput } from "./input.ts";

/** Appends `lines` to `to`; when `joined`, the first goes on the end of the last line, which had no newline. */
function append(to: string[], lines: readonly string[], joined: boolean): void {
  if (joined && to.length > 0 && lines.length > 0) {
    to[to.length - 1] += lines[0]!;
    to.push(...lines.slice(1));
  } else to.push(...lines);
}

/** GNU cat: files in order (`-` and no file: standard input); -n numbers every line, `%6d\t`, across files. */
export const cat: Command = (args, ctx, input) => {
  let number = false;
  const [opts, operands] = splitOptions(args);
  const files: string[] = [];
  for (const a of opts) {
    if (a === "-n" || a === "--number") number = true;
    else if (a.startsWith("--")) return usage("cat", `unrecognized option '${a}'`);
    else if (a.startsWith("-") && a !== "-") return usage("cat", `invalid option -- '${[...a.slice(1)].find((c) => c !== "n") ?? a[1]}'`);
    else files.push(a);
  }
  files.push(...operands);
  if (files.length === 0 && input === null) return fail([terminalInput("cat")]);
  const out: string[] = [];
  const err: string[] = [];
  const terminal: string[] = [];
  let n = 0;
  // The last line of standard output, and of the terminal, has no newline yet: the next text goes on after it.
  let open = false;
  let termOpen = false;
  // File by file, so an error shows up between the contents around it.
  for (const a of files.length > 0 ? files : ["-"]) {
    const src = inputOf("cat", [a], ctx, input);
    if (typeof src === "string") continue;
    for (const s of src.sources) {
      if (s.lines.length === 0) continue;
      // A line that goes on from the previous file keeps that line's number.
      const lines = s.lines.map((l, k) => (number && !(k === 0 && open) ? `${String(++n).padStart(6)}\t${l}` : l));
      append(out, lines, open);
      append(terminal, lines, termOpen);
      open = termOpen = s.noNewline;
    }
    err.push(...src.errors);
    terminal.push(...src.errors);
    if (src.errors.length > 0) termOpen = false;
  }
  return { out, err, terminal, code: err.length > 0 ? 1 : 0, ...(open && termOpen ? { noNewline: true } : {}) };
};
