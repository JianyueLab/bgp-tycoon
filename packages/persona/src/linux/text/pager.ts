import { isDir, readText, resolvePath } from "../fs.ts";
import { fail, type Command } from "../host.ts";
import { STDIN, textInput, type Source } from "./input.ts";

/** less's `-i` (smart case) and `-I` (always) among short options, e.g. `-iN`; the later flag does not matter, `-I` wins. */
export function caseless(args: readonly string[]): { caseless?: "smart" | "always" } {
  const flags = args.filter((a) => /^-[A-Za-z]+$/.test(a)).join("");
  if (flags.includes("I")) return { caseless: "always" };
  if (flags.includes("i")) return { caseless: "smart" };
  return {};
}

/**
 * less and more open the terminal pager on a file or on standard input. When standard output is not the terminal
 * (not the last command, or redirected) they copy their input through, as less does.
 */
export function pager(cmd: "less" | "more"): Command {
  return (args, ctx, input) => {
    // Other options are accepted and ignored: the game's pager has its own keys.
    const files = args.filter((a) => !a.startsWith("-") || a === "-");
    const sources: Source[] = [];
    const err: string[] = [];
    if (files.length === 0 || (files.length === 1 && files[0] === "-")) {
      if (input === null) return cmd === "less" ? fail(['Missing filename ("less --help" for help)']) : fail(["more: bad usage", "Try 'more --help' for more information."]);
      sources.push({ name: STDIN, ...input });
    } else {
      for (const f of files) {
        const path = resolvePath(ctx.session.cwd, f);
        const text = readText(ctx.host.fs, path);
        if (text !== undefined) sources.push({ name: f, ...textInput(text) });
        else if (isDir(ctx.host.fs, path)) err.push(cmd === "less" ? `${f} is a directory` : `more: ${f}: Is a directory`);
        else err.push(cmd === "less" ? `${f}: No such file or directory` : `more: cannot open ${f}: No such file or directory`);
      }
    }
    const code = err.length > 0 ? 1 : 0;
    if (sources.length === 0) return { out: [], err, code };
    // Several files are shown one after another with more's headers.
    const lines = sources.length === 1 ? sources[0]!.lines : sources.flatMap((s) => ["::::::::::::::", s.name, "::::::::::::::", ...s.lines]);
    if (!ctx.tty) return { out: lines, err, code };
    ctx.effects.push({ kind: "pager", title: sources[0]!.name, text: lines.join("\n"), ...caseless(args) });
    return { out: [], err, code };
  };
}
