import { isDir, isFile, listDir, resolvePath } from "../fs.ts";
import { fail, type Command } from "../host.ts";
import { globRegExp } from "../sh/glob.ts";

/** GNU find predicates and operators the game leaves out. */
const REAL = new Set(["-exec", "-execdir", "-ok", "-okdir", "-delete", "-newer", "-mtime", "-mmin", "-atime", "-ctime", "-size", "-perm", "-user", "-group", "-path", "-ipath", "-wholename", "-regex", "-iregex", "-prune", "-o", "-or", "-a", "-and", "-not", "!", "(", ")", ",", "-empty", "-ls", "-printf", "-fprint", "-print0", "-links", "-inum", "-samefile", "-lname", "-xdev", "-depth", "-follow"]);

/** `find [path…] [-name GLOB] [-iname GLOB] [-type f|d] [-maxdepth N] [-mindepth N]`: paths as given, depth first, names sorted. */
export const find: Command = (args, ctx) => {
  const paths: string[] = [];
  let k = 0;
  while (k < args.length && !args[k]!.startsWith("-") && args[k] !== "!" && args[k] !== "(") paths.push(args[k++]!);
  const tests: ((name: string, dir: boolean) => boolean)[] = [];
  let maxdepth = Number.POSITIVE_INFINITY;
  let mindepth = 0;
  for (; k < args.length; k++) {
    const a = args[k]!;
    if (a === "-print") continue;
    if (a === "-name" || a === "-iname" || a === "-type" || a === "-maxdepth" || a === "-mindepth") {
      const v = args[++k];
      if (v === undefined) return fail([`find: missing argument to \`${a}'`]);
      if (a === "-type") {
        if (v !== "f" && v !== "d") return fail([`find: Unknown argument to -type: ${v}`]);
        tests.push((_, dir) => dir === (v === "d"));
      } else if (a === "-maxdepth" || a === "-mindepth") {
        if (!/^\d+$/.test(v)) return fail([`find: Expected a positive decimal integer argument to ${a}, but got '${v}'`]);
        if (a === "-maxdepth") maxdepth = Number(v);
        else mindepth = Number(v);
      } else {
        const re = globRegExp(v, a === "-iname");
        tests.push((name) => re.test(name));
      }
    } else if (REAL.has(a)) return fail([`find: '${a}' is not supported by the game`]);
    else if (a.startsWith("-")) return fail([`find: unknown predicate \`${a}'`]);
    else return fail([`find: paths must precede expression: \`${a}'`]);
  }
  if (paths.length === 0) paths.push(".");
  const fs = ctx.host.fs;
  const out: string[] = [];
  const err: string[] = [];
  const visit = (path: string, shown: string, name: string, depth: number): void => {
    const dir = isDir(fs, path);
    if (depth >= mindepth && tests.every((t) => t(name, dir))) out.push(shown);
    if (!dir || depth >= maxdepth) return;
    for (const e of listDir(fs, path)) visit(path === "/" ? `/${e.name}` : `${path}/${e.name}`, shown.endsWith("/") ? shown + e.name : `${shown}/${e.name}`, e.name, depth + 1);
  };
  for (const p of paths) {
    const path = resolvePath(ctx.session.cwd, p);
    if (!isFile(fs, path) && !isDir(fs, path)) {
      err.push(`find: '${p}': No such file or directory`);
      continue;
    }
    visit(path, p, p.split("/").filter(Boolean).at(-1) ?? p, 0);
  }
  return { out, err, code: err.length > 0 ? 1 : 0 };
};
