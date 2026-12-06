import { isDir, isFile, resolvePath } from "./fs.ts";
import { fail, ok, type Command, type ShellSession } from "./host.ts";

/** bash builtins that change the session: `cd`, `export`, `unset`, `set`. */

const NAME = /^[A-Za-z_]\w*$/;

/** Sets a variable as an own property, so names such as `__proto__` are ordinary variables. */
export function setVar(env: Record<string, string>, name: string, value: string): void {
  Object.defineProperty(env, name, { value, writable: true, enumerable: true, configurable: true });
}

const exportName = (s: ShellSession, name: string): void => {
  if (!s.exported.includes(name)) s.exported.push(name);
};

/** The environment a command sees: exported variables with a value, in export order. */
export function exportedEnv(s: ShellSession): Record<string, string> {
  const env: Record<string, string> = {};
  for (const n of s.exported) if (Object.hasOwn(s.env, n)) setVar(env, n, s.env[n]!);
  return env;
}

/** A value as bash's `set` prints it: bare when safe, else in single quotes. */
export const shellQuote = (v: string): string => (/^[\w@%+=:,./-]*$/.test(v) ? v : `'${v.replaceAll("'", "'\\''")}'`);

export const cd: Command = (args, ctx) => {
  const s = ctx.session;
  if (args.length > 1) return fail(["bash: cd: too many arguments"]);
  let target = args[0];
  let print = false;
  if (target === undefined) {
    if (!Object.hasOwn(s.env, "HOME")) return fail(["bash: cd: HOME not set"]);
    target = s.env.HOME!;
  } else if (target === "-") {
    if (!Object.hasOwn(s.env, "OLDPWD")) return fail(["bash: cd: OLDPWD not set"]);
    target = s.env.OLDPWD!;
    print = true;
  }
  const path = resolvePath(s.cwd, target);
  if (isFile(ctx.host.fs, path)) return fail([`bash: cd: ${target}: Not a directory`]);
  if (!isDir(ctx.host.fs, path)) return fail([`bash: cd: ${target}: No such file or directory`]);
  setVar(s.env, "OLDPWD", s.cwd);
  exportName(s, "OLDPWD");
  s.cwd = path;
  setVar(s.env, "PWD", path);
  return ok(print ? [path] : []);
};

export const exportCmd: Command = (args, ctx) => {
  const s = ctx.session;
  const names = args[0] === "-p" ? args.slice(1) : args;
  if (names.length === 0) {
    return ok([...s.exported].sort().map((n) => (Object.hasOwn(s.env, n) ? `declare -x ${n}="${s.env[n]!.replace(/["\\$`]/g, "\\$&")}"` : `declare -x ${n}`)));
  }
  const err: string[] = [];
  for (const a of names) {
    if (a.startsWith("-")) return { out: [], err: [`bash: export: ${a}: invalid option`, "export: usage: export [-fn] [name[=value] ...] or export -p"], code: 2 };
    const eq = a.indexOf("=");
    const name = eq === -1 ? a : a.slice(0, eq);
    if (!NAME.test(name)) {
      err.push(`bash: export: \`${a}': not a valid identifier`);
      continue;
    }
    if (eq !== -1) setVar(s.env, name, a.slice(eq + 1));
    exportName(s, name);
  }
  return { out: [], err, code: err.length > 0 ? 1 : 0 };
};

export const unset: Command = (args, ctx) => {
  const s = ctx.session;
  const err: string[] = [];
  for (const a of args[0] === "-v" ? args.slice(1) : args) {
    if (!NAME.test(a)) {
      err.push(`bash: unset: \`${a}': not a valid identifier`);
      continue;
    }
    delete s.env[a];
    s.exported = s.exported.filter((n) => n !== a);
  }
  return { out: [], err, code: err.length > 0 ? 1 : 0 };
};

export const set: Command = (args, ctx) => {
  if (args.length > 0) return fail(["bash: set: shell options are not supported by the game"]);
  const env = ctx.session.env;
  return ok(Object.keys(env).sort().map((n) => `${n}=${shellQuote(env[n]!)}`));
};
