import type { Locale } from "@bgp-tycoon/manual";
import type { IpAddr, RunningConfig } from "@bgp-tycoon/net";
import type { ShellClock } from "./clock.ts";
import { HOME, HOSTNAME_FILE, type Files } from "./fs.ts";
import type { NetView } from "./netview.ts";
import type { ListItem } from "./sh/ast.ts";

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
  /** Shell variables (`$NAME`, `set`), exported or not. Write through `setVar`. */
  env: Record<string, string>;
  /** Names `env` prints, in the order they were exported. */
  exported: string[];
  /** `$?`: status of the last pipeline. */
  lastStatus: number;
  /** cp/mv/rm -i may ask; the game's terminal sessions turn this on. */
  interactive: boolean;
}

/** Where a `-i` command goes on once answered: the command with its remaining operands, then the rest of the line. */
export interface PromptResume {
  cmd: string;
  args: string[];
  /** Where the command's standard output and error went, and what it read: the answer keeps its redirects. */
  stdout: Sink;
  stderr: Sink;
  stdin: Stdin | null;
  rest: ListItem[];
}

/** Where a stream goes. `capture`: the output of the `$(…)` being run. */
export type Sink = { kind: "tty" } | { kind: "pipe" } | { kind: "capture" } | { kind: "null" } | { kind: "file"; path: string };

/** The rest of a line stopped by an editor or pager; `continueShell` runs it once that is closed. Absent when nothing is left. */
type Rest = { rest?: ListItem[] };

export type Effect =
  /**
   * Open `editor` on `path` (the file may not exist yet; `""` for a new unnamed buffer) in the terminal; `name` is the
   * file as the player typed it, `cwd` the shell's directory (save-as and insert names are relative to it). `line`
   * (1-based, past the end means the last line), `col` and `lineNumbers` come from `+N[,C]` and `nano -l`.
   */
  | ({ kind: "openEditor"; path: string; name: string; readOnly: boolean; editor: "vim" | "nano"; cwd: string; line?: number; col?: number; lineNumbers?: true } & Rest)
  | { kind: "clear" }
  | { kind: "exit" }
  /** `host.applied` changed; recompute the network. */
  | { kind: "applied"; what: "networkd" | "bird" | "vendor-x" | "ip" }
  /** `birdc enable`: BIRD protocol `proto`, disabled by a route limit, runs again; recompute the network. */
  | { kind: "enable"; proto: string }
  /** vendor-x `clear bgp neighbor`: session `proto`, down for a route limit, reconnects; recompute the network. */
  | { kind: "clearBgp"; proto: string }
  | { kind: "trace"; dst: IpAddr; reached: boolean }
  /** The terminal pager; `caseless`: `less -i` (ignore case unless the pattern has a capital) or `-I` (always). */
  | ({ kind: "pager"; title: string; text: string; caseless?: "smart" | "always" } & Rest)
  /** `ssh [user@]host`: the terminal logs in to `target`; the rest of the line runs here once that session exits. */
  | ({ kind: "ssh"; target: string } & Rest)
  /**
   * cp/mv/rm -i, while `session.interactive`: show `text` and read a line; `resumeShell` with that line goes on from
   * the operand asked about.
   */
  | { kind: "prompt"; text: string; resume: PromptResume };

/**
 * Called after a command changed what the network sees (its `applied`, `enable` and `clearBgp` effects): the game
 * applies them and returns the network as it is now, for the rest of the line.
 */
export type Refresh = (effects: Effect[]) => NetView;

/** Standard input from a pipe or `<file`; `noNewline` when its text does not end in a newline (`echo -n hi |`). */
export interface Stdin {
  lines: string[];
  noNewline: boolean;
}

export interface ShellResult {
  /** Output lines joined by `\n`, without a trailing newline; empty when silent. */
  output: string;
  effects: Effect[];
  /** The output ends without a newline (`echo -n`): the prompt follows on the same line. */
  noNewline?: boolean;
}

export interface CommandCtx {
  host: LinuxHost;
  session: ShellSession;
  net: NetView;
  /** In-game date and the device's install day (`date`, `uptime`). */
  clock: ShellClock;
  effects: Effect[];
  /** Standard output is the terminal: the last command of its pipeline, not redirected, not inside `$(…)`. */
  tty: boolean;
  /** The environment the command sees: exported variables plus its own `NAME=value` prefixes, in order. */
  env: Record<string, string>;
  /** Inside `$(…)`: `exit` does nothing. */
  subst: boolean;
  /** Runs another command with this context (`sudo`). */
  exec(name: string, args: string[], input: Stdin | null): CommandOut;
  /** -i: asks `question`; the command must stop now and is run again as `args` once answered. */
  ask(question: string, args: string[]): void;
  /** When resumed: the answer to the first question the command would ask. */
  answer?: boolean;
}

export interface CommandOut {
  /** Standard output: what a pipe passes on to the next command. */
  out: string[];
  /** Standard error: always goes to the terminal unless redirected. */
  err: string[];
  code: number;
  /**
   * Both streams in the order the command wrote them, for a command that interleaves them (e.g. `cat a /nope b`).
   * Used when both streams go to the same place.
   */
  terminal?: string[];
  /** The last line of `out` has no newline (`echo -n`, `printf` in awk). */
  noNewline?: boolean;
}

/** `input`: the previous pipeline stage's output or `<file`; null when standard input is the terminal. */
export type Command = (args: string[], ctx: CommandCtx, input: Stdin | null) => CommandOut;

export const ok = (out: string[] = []): CommandOut => ({ out, err: [], code: 0 });
/** Exit status 1 with `err` on standard error. */
export const fail = (err: string[]): CommandOut => ({ out: [], err, code: 1 });
/** A usage error as coreutils prints it: `cmd: what` and the `--help` hint. */
export const usage = (cmd: string, what = "missing operand", code = 1): CommandOut => ({ out: [], err: [`${cmd}: ${what}`, `Try '${cmd} --help' for more information.`], code });
/** getopt's `--`: arguments before the first `--` may be options; every argument after it is an operand. */
export function splitOptions(args: readonly string[]): [options: string[], operands: string[]] {
  const k = args.indexOf("--");
  return k === -1 ? [[...args], []] : [args.slice(0, k), args.slice(k + 1)];
}

export const DEFAULT_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

/** A login shell; `hostname` is the short host name (`HOSTNAME`). */
export function newSession(locale: Locale = "en", hostname = "localhost"): ShellSession {
  const env: Record<string, string> = { HOME, USER: "root", LOGNAME: "root", HOSTNAME: hostname, PWD: HOME, PATH: DEFAULT_PATH, SHELL: "/bin/bash", TERM: "xterm-256color" };
  return { cwd: HOME, history: [], locale, env, exported: ["HOME", "USER", "LOGNAME", "PWD", "PATH", "SHELL", "TERM"], lastStatus: 0, interactive: false };
}

/** First line of `/etc/hostname`, or `localhost`. */
export function hostnameOf(fs: Files): string {
  return fs[HOSTNAME_FILE]?.split("\n")[0]?.trim() || "localhost";
}
