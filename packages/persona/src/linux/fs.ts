/**
 * Virtual filesystem over a plain path → contents record (serialisable game state).
 * Directories are implied: the fixed base set plus every ancestor of a file.
 */
export type Files = Record<string, string>;

export const HOME = "/root";
export const NETWORKD_DIR = "/etc/systemd/network";
export const BIRD_CONF = "/etc/bird/bird.conf";
export const BIRD_LOG = "/var/log/bird.log";
export const HOSTNAME_FILE = "/etc/hostname";
/** Snapshots of the last applied configuration (written by `networkctl reload` and `birdc configure`). */
export const RUN_NETWORKD_DIR = "/run/systemd/network";
export const RUN_BIRD_CONF = "/run/bird/bird.conf";

const BASE_DIRS = ["/", "/etc", "/etc/bird", "/etc/systemd", NETWORKD_DIR, "/var", "/var/log", HOME, "/run"];

/** Resolves `path` against `cwd` (absolute, `~`, `.`, `..`, repeated slashes). */
export function resolvePath(cwd: string, path: string): string {
  let p = path;
  if (p === "~" || p.startsWith("~/")) p = HOME + p.slice(1);
  const parts = (p.startsWith("/") ? p : `${cwd}/${p}`).split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return `/${out.join("/")}`;
}

export function isFile(fs: Files, path: string): boolean {
  return Object.hasOwn(fs, path);
}

export function isDir(fs: Files, path: string): boolean {
  if (BASE_DIRS.includes(path)) return true;
  const prefix = path === "/" ? "/" : `${path}/`;
  return Object.keys(fs).some((f) => f.startsWith(prefix));
}

/** Entries directly inside `dir`, sorted by name. */
export function listDir(fs: Files, dir: string): { name: string; dir: boolean }[] {
  const prefix = dir === "/" ? "/" : `${dir}/`;
  const entries = new Map<string, boolean>();
  for (const path of [...BASE_DIRS, ...Object.keys(fs)]) {
    if (!path.startsWith(prefix) || path === prefix) continue;
    const rest = path.slice(prefix.length);
    const slash = rest.indexOf("/");
    const name = slash === -1 ? rest : rest.slice(0, slash);
    const dirEntry = slash !== -1 || BASE_DIRS.includes(path);
    entries.set(name, (entries.get(name) ?? false) || dirEntry);
  }
  return [...entries].map(([name, d]) => ({ name, dir: d })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Files directly inside `dir` whose name ends with `suffix`, sorted by name (networkd order). */
export function filesIn(fs: Files, dir: string, suffix: string): string[] {
  return listDir(fs, dir)
    .filter((e) => !e.dir && e.name.endsWith(suffix))
    .map((e) => `${dir}/${e.name}`);
}

/** The player may edit files outside `/run` and `/var/log` whose parent directory exists. */
export function isWritable(fs: Files, path: string): boolean {
  if (path.startsWith("/run/") || path.startsWith("/var/log/")) return false;
  if (isDir(fs, path)) return false;
  const parent = path.slice(0, path.lastIndexOf("/")) || "/";
  return isDir(fs, parent);
}

/** Appends lines to a log file, keeping the last `keep` lines. */
export function appendLog(fs: Files, path: string, lines: string[], keep = 200): void {
  const text = fs[path];
  const old = text ? text.replace(/\n$/, "").split("\n") : [];
  fs[path] = `${[...old, ...lines].slice(-keep).join("\n")}\n`;
}
