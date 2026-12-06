import { isDir, readText, resolvePath } from "../fs.ts";
import type { CommandCtx, Stdin } from "../host.ts";

/** Where text tools read: named files, `-` for standard input, or standard input when no file is named. */

/** A file or standard input as lines; `noNewline` when its text does not end in a newline. */
export interface Source extends Stdin {
  name: string;
}

/** File text → lines, without the empty line after the final newline. */
export const fileLines = (text: string): string[] => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));
/** Lines → text with a final newline, unless `noNewline`. */
export const linesText = (lines: readonly string[], noNewline = false): string => (lines.length === 0 ? "" : `${lines.join("\n")}${noNewline ? "" : "\n"}`);
/** Text → lines, marking a missing final newline. */
export const textInput = (text: string): Stdin => ({ lines: fileLines(text), noNewline: text !== "" && !text.endsWith("\n") });
/** The text of standard input or a source, as it was. */
export const inputText = (s: Stdin): string => linesText(s.lines, s.noNewline);
/** Text → a command's standard output, keeping a missing final newline. */
export const textOut = (text: string): { out: string[]; noNewline?: true } => {
  const t = textInput(text);
  return { out: t.lines, ...(t.noNewline ? { noNewline: true as const } : {}) };
};
export const STDIN = "(standard input)";
export const terminalInput = (cmd: string): string => `${cmd}: reading from the terminal is not supported by the game`;

export type ReadError = (name: string, why: "No such file or directory" | "Is a directory") => string;

/**
 * The sources a command reads: each named file (`-` is standard input), or standard input when none is named.
 * A string is the whole command's error: no file named and nothing on standard input.
 */
export function inputOf(cmd: string, files: readonly string[], ctx: CommandCtx, input: Stdin | null, error: ReadError = (name, why) => `${cmd}: ${name}: ${why}`): { sources: Source[]; errors: string[] } | string {
  if (files.length === 0 && input === null) return terminalInput(cmd);
  const sources: Source[] = [];
  const errors: string[] = [];
  for (const a of files.length > 0 ? files : ["-"]) {
    if (a === "-") {
      if (input === null) errors.push(terminalInput(cmd));
      else sources.push({ name: STDIN, ...input });
      continue;
    }
    const path = resolvePath(ctx.session.cwd, a);
    const text = readText(ctx.host.fs, path);
    if (text !== undefined) sources.push({ name: a, ...textInput(text) });
    else errors.push(error(a, isDir(ctx.host.fs, path) ? "Is a directory" : "No such file or directory"));
  }
  return { sources, errors };
}
