import { isDir, isFile, isWritable, resolvePath } from "./fs.ts";
import { fail, ok, type Command, type CommandOut } from "./host.ts";

interface EditArgs {
  files: string[];
  line?: number;
  col?: number;
  lineNumbers: boolean;
}

/** nano's getopt messages (status 1); `cmd` is the name it was run as (`editor` is nano too). */
const nanoError = (cmd: string, first: string): CommandOut => ({ out: [], err: [first, `Type '${cmd} -h' for a list of available options.`], code: 1 });

/** vim's message for an option it does not know. */
const vimError = (cmd: string, arg: string): CommandOut => ({
  out: [],
  err: ["VIM - Vi IMproved 9.1 (2024 Jan 02)", `Unknown option argument: "${arg}"`, `More info with: "${cmd} -h"`],
  code: 1,
});

/** nano: `-l`, `--linenumbers`, `+LINE[,COLUMN]`; vim: `+N`, `+` (the last line). Anything else starting with `-` is an error. */
function parseArgs(cmd: string, editor: "vim" | "nano", args: readonly string[]): EditArgs | CommandOut {
  const parsed: EditArgs = { files: [], lineNumbers: false };
  for (const a of args) {
    const pos = editor === "nano" ? /^\+(\d+)(?:,(\d+))?$/.exec(a) : /^\+(\d*)$/.exec(a);
    if (pos) {
      parsed.line = pos[1] === "" ? Number.MAX_SAFE_INTEGER : Number(pos[1]);
      if (pos[2] !== undefined) parsed.col = Number(pos[2]);
      continue;
    }
    if (!a.startsWith("-")) {
      parsed.files.push(a);
      continue;
    }
    if (editor === "vim") return vimError(cmd, a);
    if (a === "--linenumbers") {
      parsed.lineNumbers = true;
      continue;
    }
    if (a.startsWith("--")) return nanoError(cmd, `${cmd}: unrecognized option '${a}'`);
    for (const c of a.slice(1)) {
      if (c !== "l") return nanoError(cmd, `${cmd}: invalid option -- '${c}'`);
      parsed.lineNumbers = true;
    }
  }
  return parsed;
}

/** `vi`/`vim` open vim, `nano` and `editor` (Debian's default editor) open nano, full-screen in the terminal. */
export const edit =
  (cmd: string, editor: "vim" | "nano"): Command =>
  (args, ctx) => {
    const parsed = parseArgs(cmd, editor, args);
    if ("code" in parsed) return parsed;
    if (parsed.files.length > 1) return fail([`${cmd}: editing several files is not supported by the game`]);
    const cwd = ctx.session.cwd;
    const where = {
      cwd,
      ...(parsed.line !== undefined ? { line: parsed.line } : {}),
      ...(parsed.col !== undefined ? { col: parsed.col } : {}),
      ...(parsed.lineNumbers ? { lineNumbers: true as const } : {}),
    };
    const name = parsed.files[0];
    if (name === undefined) {
      ctx.effects.push({ kind: "openEditor", path: "", name: "", readOnly: false, editor, ...where });
      return ok();
    }
    const path = resolvePath(cwd, name);
    const fs = ctx.host.fs;
    if (isDir(fs, path)) return fail([`${cmd}: ${name}: is a directory`]);
    const parent = path.slice(0, path.lastIndexOf("/")) || "/";
    if (!isFile(fs, path) && !isDir(fs, parent)) return fail([`${cmd}: ${name}: No such file or directory`]);
    ctx.effects.push({ kind: "openEditor", path, name, readOnly: !isWritable(fs, path), editor, ...where });
    return ok();
  };
