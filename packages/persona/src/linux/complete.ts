import { appliedBird } from "./apply.ts";
import { isDir, listDir, resolvePath } from "./fs.ts";
import type { LinuxHost, ShellSession } from "./host.ts";
import { UNIT_NAMES } from "./services.ts";
import { COMMAND_NAMES } from "./shell.ts";

/**
 * What the next word of a command completes to, given the words after the command name (`args`) and the word being
 * typed; null hands it to path completion.
 */
type Table = (args: readonly string[], word: string, host: LinuxHost, hosts: readonly string[]) => readonly string[] | null;

const BIRDC_PROTOCOL_VERBS = new Set(["enable", "disable", "restart", "reload"]);

/** `ssh` targets: `user@` plus a host name once `@` is typed; host names and `root@` before. */
const sshTargets = (word: string, hosts: readonly string[]): string[] => {
  const at = word.indexOf("@");
  return at >= 0 ? hosts.map((h) => word.slice(0, at + 1) + h) : [...hosts, "root@"];
};

const TABLES = new Map<string, Table>([
  [
    "birdc",
    (a, _w, host) => {
      const names = (appliedBird(host)?.protocols ?? []).map((p) => p.name);
      if (a.length === 0) return ["show", "configure", "enable", "disable", "restart", "reload", "down"];
      if (a.length === 1 && a[0] === "show") return ["protocols", "route", "status", "interfaces", "ospf", "memory"];
      if (a.length === 2 && a[0] === "show" && a[1] === "ospf") return ["interface", "neighbors", "state", "topology"];
      if (a.length === 2 && a[0] === "show" && a[1] === "interfaces") return ["summary"];
      if (a.length === 1 && a[0] === "reload") return ["in", "out", ...names];
      if (a.length === 2 && a[0] === "reload" && (a[1] === "in" || a[1] === "out")) return names;
      if (a.length === 1 && BIRDC_PROTOCOL_VERBS.has(a[0]!)) return names;
      return null;
    },
  ],
  ["systemctl", (a) => (a.length === 0 ? ["start", "stop", "restart", "reload", "status", "enable", "disable", "is-active"] : a.length === 1 ? UNIT_NAMES : null)],
  [
    "ip",
    (a) => {
      const words = a.filter((x) => !x.startsWith("-"));
      if (words.length === 0) return ["addr", "link", "route", "neigh"];
      if (words.length === 1) return words[0] === "route" ? ["show", "get", "add", "del", "replace"] : ["show"];
      return null;
    },
  ],
  [
    "networkctl",
    (a, _w, host) => {
      if (a.length === 0) return ["list", "status", "reload", "reconfigure"];
      if (a.length === 1 && (a[0] === "status" || a[0] === "reconfigure")) return ["lo", ...host.ifaces, ...(host.applied?.interfaces ?? []).filter((i) => i.vlan || i.bond).map((i) => i.name)];
      return null;
    },
  ],
  ["ssh", (a, word, _h, hosts) => (a.length === 0 ? sshTargets(word, hosts) : null)],
]);

/** Paths for the word being typed, relative to the session's directory; directories end in `/`. */
function paths(host: LinuxHost, session: ShellSession, word: string): string[] {
  const cut = word.lastIndexOf("/") + 1;
  const dirPart = word.slice(0, cut);
  const prefix = word.slice(cut);
  const dir = resolvePath(session.cwd, dirPart === "" ? "." : dirPart);
  if (!isDir(host.fs, dir)) return [];
  return listDir(host.fs, dir)
    .filter((e) => e.name.startsWith(prefix) && (prefix.startsWith(".") || !e.name.startsWith(".")))
    .map((e) => `${dirPart}${e.name}${e.dir ? "/" : ""}`);
}

/**
 * Tab completion of the last word of `line`: command names for the first word; then the command's table (birdc,
 * systemctl, ip, networkctl, ssh with `hosts`); then paths.
 */
export function completeShell(host: LinuxHost, session: ShellSession, line: string, hosts: readonly string[] = []): string[] {
  const words = line.split(" ");
  const word = words.at(-1)!;
  if (words.length === 1) return COMMAND_NAMES.filter((c) => c.startsWith(word));
  const table = TABLES.get(words[0]!)?.(words.slice(1, -1).filter(Boolean), word, host, hosts) ?? null;
  if (table) return table.filter((c) => c.startsWith(word));
  return paths(host, session, word);
}
