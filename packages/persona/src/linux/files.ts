import { dirOf, isBaseDir, isDir, isFile, isReadOnly, makeDir, removeTree, resolvePath, touchesReadOnly, treeKeys, type Files } from "./fs.ts";
import { ok, usage, type Command, type CommandCtx, type CommandOut } from "./host.ts";

/** File commands: `touch`, `mkdir`, `rmdir`, `rm`, `cp`, `mv`. Messages follow GNU coreutils. */

interface Parsed {
  flags: Set<string>;
  operands: string[];
}

/** Splits short flags (`-rf`) and operands; `--` ends options. An unknown flag gives the usage error to return. */
function parseArgs(cmd: string, args: string[], allowed: string): Parsed | CommandOut {
  const flags = new Set<string>();
  const operands: string[] = [];
  let options = true;
  for (const a of args) {
    if (options && a === "--") options = false;
    else if (options && a.startsWith("--")) return usage(cmd, `unrecognized option '${a}'`);
    else if (options && a.startsWith("-") && a.length > 1) {
      for (const f of a.slice(1)) {
        if (!allowed.includes(f)) return usage(cmd, `invalid option -- '${f}'`);
        flags.add(f);
      }
    } else operands.push(a);
  }
  return { flags, operands };
}

const done = (err: string[]): CommandOut => ({ out: [], err, code: err.length > 0 ? 1 : 0 });
const exists = (fs: Files, path: string): boolean => isFile(fs, path) || isDir(fs, path);
/** `inner` is `outer` or below it. */
const within = (inner: string, outer: string): boolean => inner === outer || inner.startsWith(outer === "/" ? "/" : `${outer}/`);

/** The last of `letters` among the short options (GNU: the final -f/-i/-n wins). */
function lastOf(args: readonly string[], letters: string): string | null {
  let r: string | null = null;
  for (const a of args) {
    if (a === "--") break;
    if (a.startsWith("-") && !a.startsWith("--")) for (const c of a.slice(1)) if (letters.includes(c)) r = c;
  }
  return r;
}

/** Flags for the resumed command: the others, then -i. */
const resumeFlags = (flags: ReadonlySet<string>): string => `-${[...flags].filter((c) => !"fin".includes(c)).join("")}i`;
const notYet = (cmd: string): CommandOut => ({ out: [], err: [`${cmd}: -i is not supported by the game yet`], code: 1 });

const touch: Command = (args, ctx) => {
  const p = parseArgs("touch", args, "c");
  if ("code" in p) return p;
  if (p.operands.length === 0) return usage("touch", "missing file operand");
  const fs = ctx.host.fs;
  const err: string[] = [];
  for (const a of p.operands) {
    const path = resolvePath(ctx.session.cwd, a);
    if (exists(fs, path) || p.flags.has("c")) continue;
    if (!isDir(fs, dirOf(path))) err.push(`touch: cannot touch '${a}': No such file or directory`);
    else if (isReadOnly(path)) err.push(`touch: cannot touch '${a}': Read-only file system`);
    else fs[path] = "";
  }
  return done(err);
};

const mkdir: Command = (args, ctx) => {
  const p = parseArgs("mkdir", args, "p");
  if ("code" in p) return p;
  if (p.operands.length === 0) return usage("mkdir");
  const fs = ctx.host.fs;
  const parents = p.flags.has("p");
  const err: string[] = [];
  for (const a of p.operands) {
    const path = resolvePath(ctx.session.cwd, a);
    const fail = (why: string): void => void err.push(`mkdir: cannot create directory '${a}': ${why}`);
    if (isDir(fs, path) && parents) continue;
    if (exists(fs, path)) fail("File exists");
    else if (!parents && !isDir(fs, dirOf(path))) fail("No such file or directory");
    else if (parents && ancestors(path).some((d) => isFile(fs, d))) fail("Not a directory");
    else if (isReadOnly(path)) fail("Read-only file system");
    else makeDir(fs, path);
  }
  return done(err);
};

/** Proper ancestors of an absolute path, nearest last. */
function ancestors(path: string): string[] {
  const out: string[] = [];
  for (let d = dirOf(path); d !== "/"; d = dirOf(d)) out.unshift(d);
  return out;
}

const rmdir: Command = (args, ctx) => {
  const p = parseArgs("rmdir", args, "");
  if ("code" in p) return p;
  if (p.operands.length === 0) return usage("rmdir");
  const fs = ctx.host.fs;
  const err: string[] = [];
  for (const a of p.operands) {
    const path = resolvePath(ctx.session.cwd, a);
    const fail = (why: string): void => void err.push(`rmdir: failed to remove '${a}': ${why}`);
    if (isFile(fs, path)) fail("Not a directory");
    else if (!isDir(fs, path)) fail("No such file or directory");
    else if (treeKeys(fs, path).some((k) => k !== `${path}/`)) fail("Directory not empty");
    else if (isReadOnly(path)) fail("Read-only file system");
    else if (isBaseDir(path)) fail("Device or resource busy");
    else removeTree(fs, path);
  }
  return done(err);
};

const rm: Command = (args, ctx) => {
  const p = parseArgs("rm", args, "rRfi");
  if ("code" in p) return p;
  const mode = lastOf(args, "fi");
  const force = mode === "f";
  const ask = mode === "i";
  if (ask && !ctx.session.interactive) return notYet("rm");
  const recursive = p.flags.has("r") || p.flags.has("R");
  if (p.operands.length === 0) return force ? ok() : usage("rm");
  const fs = ctx.host.fs;
  const err: string[] = [];
  let answer = ctx.answer;
  for (const [k, a] of p.operands.entries()) {
    const path = resolvePath(ctx.session.cwd, a);
    const fail = (why: string): void => void err.push(`rm: cannot remove '${a}': ${why}`);
    if (!exists(fs, path)) {
      if (!force) fail("No such file or directory");
    } else if (isDir(fs, path) && !recursive) fail("Is a directory");
    else if (path === "/") err.push("rm: it is dangerous to operate recursively on '/'", "rm: use --no-preserve-root to override this failsafe");
    else if (touchesReadOnly(path)) fail("Read-only file system");
    else {
      if (ask) {
        if (answer === undefined) {
          const what = isDir(fs, path) ? "directory" : fs[path] === "" ? "regular empty file" : "regular file";
          ctx.ask(`rm: remove ${what} '${a}'? `, [resumeFlags(p.flags), ...p.operands.slice(k)]);
          return done(err);
        }
        const yes = answer;
        answer = undefined;
        if (!yes) continue;
      }
      // The system's base directories always exist: removing one empties it.
      removeTree(fs, path);
    }
  }
  return done(err);
};

interface Target {
  path: string;
  /** The destination as the user would name it, for messages. */
  shown: string;
}

/** Destination for each source of `cp`/`mv`: into `DEST` when it is a directory, else `DEST` itself (one source). */
function targets(cmd: string, operands: string[], ctx: CommandCtx): { sources: string[]; destArg: string; dest: (src: string) => Target } | CommandOut {
  if (operands.length === 0) return usage(cmd, "missing file operand");
  if (operands.length === 1) return usage(cmd, `missing destination file operand after '${operands[0]}'`);
  const destArg = operands.at(-1)!;
  const destPath = resolvePath(ctx.session.cwd, destArg);
  const sources = operands.slice(0, -1);
  const intoDir = isDir(ctx.host.fs, destPath);
  if (sources.length > 1 && !intoDir) return { out: [], err: [`${cmd}: target '${destArg}' is not a directory`], code: 1 };
  return {
    sources,
    destArg,
    dest: (src) => {
      if (!intoDir) return { path: destPath, shown: destArg };
      const name = resolvePath(ctx.session.cwd, src).split("/").at(-1)!;
      return { path: resolvePath(destPath, name), shown: `${destArg.replace(/\/+$/, "")}/${name}` };
    },
  };
}

/** Copies the file or tree at `from` to `to`, replacing whatever file was there. */
function copyTree(fs: Files, from: string, to: string): void {
  if (isFile(fs, from)) {
    fs[to] = fs[from]!;
    return;
  }
  makeDir(fs, to);
  for (const k of treeKeys(fs, from)) fs[to + k.slice(from.length)] = fs[k]!;
}

/** `-a` copies recursively; `-p` is accepted (the game keeps no modes or times). */
const cp: Command = (args, ctx) => {
  const p = parseArgs("cp", args, "rRapi");
  if ("code" in p) return p;
  const ask = p.flags.has("i");
  if (ask && !ctx.session.interactive) return notYet("cp");
  const recursive = p.flags.has("r") || p.flags.has("R") || p.flags.has("a");
  const t = targets("cp", p.operands, ctx);
  if ("code" in t) return t;
  const fs = ctx.host.fs;
  const err: string[] = [];
  let answer = ctx.answer;
  for (const [k, a] of t.sources.entries()) {
    const src = resolvePath(ctx.session.cwd, a);
    const { path: dst, shown } = t.dest(a);
    const srcIsDir = isDir(fs, src);
    if (!exists(fs, src)) err.push(`cp: cannot stat '${a}': No such file or directory`);
    else if (srcIsDir && !recursive) err.push(`cp: -r not specified; omitting directory '${a}'`);
    else if (src === dst) err.push(`cp: '${a}' and '${shown}' are the same file`);
    else if (srcIsDir && within(dst, src)) err.push(`cp: cannot copy a directory, '${a}', into itself, '${shown}'`);
    else if (!srcIsDir && isDir(fs, dst)) err.push(`cp: cannot overwrite directory '${shown}' with non-directory`);
    else if (srcIsDir && isFile(fs, dst)) err.push(`cp: cannot overwrite non-directory '${shown}' with directory '${a}'`);
    else if (!isDir(fs, dirOf(dst))) err.push(`cp: cannot create ${srcIsDir ? "directory" : "regular file"} '${shown}': No such file or directory`);
    else if (isReadOnly(dst)) err.push(`cp: cannot create ${srcIsDir ? "directory" : "regular file"} '${shown}': Read-only file system`);
    else {
      if (ask && isFile(fs, dst)) {
        if (answer === undefined) {
          ctx.ask(`cp: overwrite '${shown}'? `, [resumeFlags(p.flags), ...t.sources.slice(k), t.destArg]);
          return done(err);
        }
        const yes = answer;
        answer = undefined;
        if (!yes) continue;
      }
      copyTree(fs, src, dst);
    }
  }
  return done(err);
};

/** The last of -f, -i and -n wins: -n never replaces, -i asks first, -f replaces. */
const mv: Command = (args, ctx) => {
  const p = parseArgs("mv", args, "fni");
  if ("code" in p) return p;
  const mode = lastOf(args, "fin");
  if (mode === "i" && !ctx.session.interactive) return notYet("mv");
  const t = targets("mv", p.operands, ctx);
  if ("code" in t) return t;
  const fs = ctx.host.fs;
  const err: string[] = [];
  let answer = ctx.answer;
  for (const [k, a] of t.sources.entries()) {
    const src = resolvePath(ctx.session.cwd, a);
    const { path: dst, shown } = t.dest(a);
    const srcIsDir = isDir(fs, src);
    const fail = (why: string): void => void err.push(`mv: cannot move '${a}' to '${shown}': ${why}`);
    if (!exists(fs, src)) err.push(`mv: cannot stat '${a}': No such file or directory`);
    else if (src === dst) err.push(`mv: '${a}' and '${shown}' are the same file`);
    else if (mode === "n" && exists(fs, dst)) continue;
    else if (srcIsDir && within(dst, src)) err.push(`mv: cannot move '${a}' to a subdirectory of itself, '${shown}'`);
    else if (!srcIsDir && isDir(fs, dst)) err.push(`mv: cannot overwrite directory '${shown}' with non-directory`);
    else if (srcIsDir && isFile(fs, dst)) err.push(`mv: cannot overwrite non-directory '${shown}' with directory '${a}'`);
    else if (!isDir(fs, dirOf(dst))) fail("No such file or directory");
    else if (srcIsDir && isDir(fs, dst) && treeKeys(fs, dst).some((x) => x !== `${dst}/`)) fail("Directory not empty");
    else if (touchesReadOnly(src) || isReadOnly(dst)) fail("Read-only file system");
    else if (isBaseDir(src)) fail("Device or resource busy");
    else {
      if (mode === "i" && isFile(fs, dst)) {
        if (answer === undefined) {
          ctx.ask(`mv: overwrite '${shown}'? `, [resumeFlags(p.flags), ...t.sources.slice(k), t.destArg]);
          return done(err);
        }
        const yes = answer;
        answer = undefined;
        if (!yes) continue;
      }
      // An existing empty directory at the destination is replaced by the moved one.
      if (srcIsDir) removeTree(fs, dst);
      copyTree(fs, src, dst);
      removeTree(fs, src);
    }
  }
  return done(err);
};

export const FILE_COMMANDS: Record<string, Command> = { touch, mkdir, rmdir, rm, cp, mv };
