import type { Locale } from "@bgp-tycoon/manual";
import type { IpAddr, RunningConfig } from "@bgp-tycoon/net";
import { HOME, HOSTNAME_FILE, type Files } from "./fs.ts";
import type { NetView } from "./netview.ts";

/** A `linux-bird` device: mutated in place by shell commands. */
export interface LinuxHost {
  /** Physical interface names from the topology. */
  ifaces: string[];
  fs: Files;
  /** Running config from the last successful apply; `null` before anything was applied. */
  applied: RunningConfig | null;
}

export interface ShellSession {
  cwd: string;
  history: string[];
  /** Language of `man` and `--help`; the game keeps it in step with its locale. */
  locale: Locale;
}

export type Effect =
  /**
   * Open `editor` on `path` (the file may not exist yet) in the terminal; `name` is the file as the player typed it,
   * which the editor shows.
   */
  | { kind: "openEditor"; path: string; name: string; readOnly: boolean; editor: "vim" | "nano" }
  | { kind: "clear" }
  | { kind: "exit" }
  /** `host.applied` changed; recompute the network. */
  | { kind: "applied"; what: "networkd" | "bird" | "vendor-x" }
  /** `birdc enable`: BIRD protocol `proto`, disabled by a route limit, runs again; recompute the network. */
  | { kind: "enable"; proto: string }
  /** vendor-x `clear bgp neighbor`: session `proto`, down for a route limit, reconnects; recompute the network. */
  | { kind: "clearBgp"; proto: string }
  | { kind: "trace"; dst: IpAddr; reached: boolean }
  /** `man`: show `text` in the terminal pager. */
  | { kind: "pager"; title: string; text: string };

export interface ShellResult {
  /** Output lines joined by `\n`, without a trailing newline; empty when silent. */
  output: string;
  effects: Effect[];
}

export interface CommandCtx {
  host: LinuxHost;
  session: ShellSession;
  net: NetView;
  effects: Effect[];
}

export interface CommandOut {
  /** Standard output: what a pipe passes on to the next command. */
  out: string[];
  /** Standard error: always goes to the terminal. */
  err: string[];
  code: number;
  /**
   * Both streams in the order the command wrote them, for a command that interleaves them (e.g. `cat a /nope b`).
   * Shown when the command is the last in its pipeline; otherwise standard error comes before standard output.
   */
  terminal?: string[];
}

export type Command = (args: string[], ctx: CommandCtx) => CommandOut;

export const ok = (out: string[] = []): CommandOut => ({ out, err: [], code: 0 });
/** Exit status 1 with `err` on standard error. */
export const fail = (err: string[]): CommandOut => ({ out: [], err, code: 1 });

export function newSession(locale: Locale = "en"): ShellSession {
  return { cwd: HOME, history: [], locale };
}

/** First line of `/etc/hostname`, or `localhost`. */
export function hostnameOf(fs: Files): string {
  return fs[HOSTNAME_FILE]?.split("\n")[0]?.trim() || "localhost";
}
