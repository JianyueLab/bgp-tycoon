/**
 * Virtual filesystem over a plain path → contents record (serialisable game state).
 * Directories are implied: the fixed base set, every ancestor of a file, and every key ending in `/` (a directory
 * made by `mkdir`, or kept after its last entry was removed; the value is empty).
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
/** Snapshots of the files `bird.conf` included, each under its own absolute path. */
export const RUN_BIRD_INCLUDE_DIR = "/run/bird/include";
/** Protocols BIRD runs disabled: `NAME` or `NAME<TAB>MESSAGE` per line (`birdc disable`, `disable after error`). */
export const RUN_BIRD_DISABLED = "/run/bird/disabled";
/** When BIRD or one of its protocols last (re)started: `NAME DAY` per line, `*` for the daemon. */
export const RUN_BIRD_SINCE = "/run/bird/since";

const BASE_DIRS = ["/", "/etc", "/etc/bird", "/etc/systemd", NETWORKD_DIR, "/var", "/var/log", HOME, "/run"];
/** System directories: they always exist, and the player cannot change anything under them. */
const READ_ONLY_DIRS = ["/run", "/var/log"];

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
  return Object.hasOwn(fs, path) && !path.endsWith("/");
}

export const isBaseDir = (path: string): boolean => BASE_DIRS.includes(path);

/** `/run` and `/var/log` and everything under them belong to the system. */
export const isReadOnly = (path: string): boolean => READ_ONLY_DIRS.some((d) => path === d || path.startsWith(`${d}/`));

/** Removing or moving the tree at `path` would change something read-only: it is read-only or holds a read-only directory. */
export const touchesReadOnly = (path: string): boolean => isReadOnly(path) || READ_ONLY_DIRS.some((d) => path === "/" || d.startsWith(`${path}/`));

/** Parent directory of an absolute path. */
export const dirOf = (path: string): string => path.slice(0, path.lastIndexOf("/")) || "/";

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
  if (isReadOnly(path)) return false;
  if (isDir(fs, path)) return false;
  return isDir(fs, dirOf(path));
}

/** Keys of the file or directory tree at `path`: the file itself, or every file and marker below the directory. */
export function treeKeys(fs: Files, path: string): string[] {
  if (isFile(fs, path)) return [path];
  const prefix = path === "/" ? "/" : `${path}/`;
  return Object.keys(fs).filter((k) => k.startsWith(prefix));
}

/** Records `path` as a directory, so it exists without files in it. */
export function makeDir(fs: Files, path: string): void {
  if (!isBaseDir(path)) fs[`${path}/`] = "";
}

/** Removes the file or directory tree at `path`; its parent directory stays. */
export function removeTree(fs: Files, path: string): void {
  const parent = dirOf(path);
  const parentExisted = isDir(fs, parent);
  for (const k of treeKeys(fs, path)) delete fs[k];
  if (parentExisted && !isDir(fs, parent)) makeDir(fs, parent);
}

/** Appends lines to a log file, keeping the last `keep` lines. */
export function appendLog(fs: Files, path: string, lines: string[], keep = 200): void {
  const text = fs[path];
  const old = text ? text.replace(/\n$/, "").split("\n") : [];
  fs[path] = `${[...old, ...lines].slice(-keep).join("\n")}\n`;
}

/** The bit bucket: writes vanish, reads are empty. It is not a key of the file system. */
export const DEV_NULL = "/dev/null";

/** Contents of the file at `path` (`/dev/null` reads as empty), or undefined when there is no such file. */
export function readText(fs: Files, path: string): string | undefined {
  if (path === DEV_NULL) return "";
  return isFile(fs, path) ? fs[path] : undefined;
}

/** Why writing the file at `path` fails, in strerror's words, or null when it can be written. */
export function writeProblem(fs: Files, path: string): string | null {
  if (path === DEV_NULL) return null;
  if (isDir(fs, path)) return "Is a directory";
  const parent = dirOf(path);
  if (isFile(fs, parent)) return "Not a directory";
  if (!isDir(fs, parent)) return "No such file or directory";
  if (isReadOnly(path)) return "Read-only file system";
  return null;
}

/** Writes or appends `text` at `path` (which `writeProblem` allowed); `/dev/null` drops it. */
export function writeText(fs: Files, path: string, text: string, append: boolean): void {
  if (path === DEV_NULL) return;
  fs[path] = append ? (fs[path] ?? "") + text : text;
}

/** Absolute paths of every file below `dir`, depth-first in name order. */
export function walkFiles(fs: Files, dir: string): string[] {
  return listDir(fs, dir).flatMap((e) => {
    const p = dir === "/" ? `/${e.name}` : `${dir}/${e.name}`;
    return e.dir ? walkFiles(fs, p) : [p];
  });
}
