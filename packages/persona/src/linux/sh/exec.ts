import { exportedEnv, setVar } from "../builtins.ts";
import type { ShellClock } from "../clock.ts";
import { DEV_NULL, isDir, readText, resolvePath, writeProblem, writeText } from "../fs.ts";
import type { CommandCtx, CommandOut, Effect, LinuxHost, PromptResume, Refresh, ShellResult, ShellSession, Stdin } from "../host.ts";
import type { NetView } from "../netview.ts";
import { linesText, textInput } from "../text/input.ts";
import type { List, ListItem, Pipeline, SimpleCommand } from "./ast.ts";
import { expandRedirect, expandWord, expandWords, type ExpandEnv } from "./expand.ts";

/** Where a stream goes. `capture`: the output of the `$(…)` being run. */
type Sink = { kind: "tty" } | { kind: "pipe" } | { kind: "capture" } | { kind: "null" } | { kind: "file"; path: string };

/** Runs one command by name with its arguments (the shell's command table); never sees redirects. */
export type Dispatch = (name: string, args: string[], ctx: CommandCtx, input: Stdin | null) => CommandOut;

/** An effect that takes over the terminal until the player closes it (an editor, the pager, an ssh session). */
type Screen = Extract<Effect, { kind: "openEditor" | "pager" | "ssh" }>;

const TTY: Sink = { kind: "tty" };
const NOTHING: Stdin = { lines: [], noNewline: false };
const sameSink = (a: Sink, b: Sink): boolean => a.kind === b.kind && (a.kind !== "file" || (b.kind === "file" && a.path === b.path));
const isScreen = (e: Effect): e is Screen => e.kind === "openEditor" || e.kind === "pager" || e.kind === "ssh";

/** Runs parsed command lines against one host and session; collects terminal text and effects. */
export class Exec {
  /** Everything written to the terminal, as text. */
  private term = "";
  /** Standard output of the innermost `$(…)` being run. */
  private captured: string[] = [];
  private depth = 0;
  /** Status of the last command substitution of the current command (an assignment-only command returns it). */
  private substStatus: number | null = null;
  private exited = false;
  /** The question a `-i` command asked: the line stops here and goes on in `resume`. */
  private pending: { text: string; cmd: string; args: string[] } | null = null;
  /** The editor or pager a command opened: the line stops after its pipeline and goes on once it is closed. */
  private screen: Screen | null = null;
  readonly effects: Effect[] = [];

  constructor(
    private readonly host: LinuxHost,
    private readonly session: ShellSession,
    private net: NetView,
    private readonly clock: ShellClock,
    private readonly dispatch: Dispatch,
    private readonly refresh?: Refresh,
  ) {}

  /** Writes a line of the shell's own to the terminal (an expanded history line, a syntax error). */
  echo(line: string): void {
    this.term += `${line}\n`;
  }

  run(list: List): void {
    this.items(this.pipeline(list.first), list.rest);
  }

  result(): ShellResult {
    const t = this.term;
    const noNewline = t !== "" && !t.endsWith("\n");
    return { output: noNewline ? t : t.slice(0, -1), effects: this.effects, ...(noNewline ? { noNewline: true } : {}) };
  }

  /** Goes on with a `-i` command after its question was answered, then the rest of its line. */
  resume(r: PromptResume, yes: boolean): void {
    const n = this.effects.length;
    const res = this.dispatch(r.cmd, r.args, this.ctxFor(r.cmd, TTY, exportedEnv(this.session), yes), null);
    this.ran(n);
    this.route(res, TTY, TTY);
    this.items(res.code, r.rest);
  }

  /** Runs the rest of a line once the editor or pager that stopped it is closed. */
  continue(rest: readonly ListItem[]): void {
    this.items(this.session.lastStatus, rest);
  }

  /** The items after a pipeline that returned `status`; `&&`/`||` skip a pipeline but keep the status. */
  private items(status: number, rest: readonly ListItem[]): number {
    this.session.lastStatus = status;
    for (let k = 0; ; k++) {
      if (this.pending) {
        // The line stops at the question; the effect carries what is left of it.
        if (this.depth === 0) this.effects.push({ kind: "prompt", text: this.pending.text, resume: { cmd: this.pending.cmd, args: this.pending.args, rest: rest.slice(k) } });
        break;
      }
      if (this.screen) {
        // The line stops at the editor or pager, which carries what is left of it.
        if (k < rest.length) this.screen.rest = rest.slice(k);
        break;
      }
      const item = rest[k];
      if (item === undefined || this.exited) break;
      if ((item.op === "&&" && status !== 0) || (item.op === "||" && status === 0)) continue;
      status = this.pipeline(item.pipeline);
      this.session.lastStatus = status;
    }
    return status;
  }

  /** A pipeline's status is its last command's. */
  private pipeline(p: Pipeline): number {
    let input: Stdin | null = null;
    let status = 0;
    for (const [k, c] of p.commands.entries()) {
      const r = this.simple(c, input, k === p.commands.length - 1);
      status = r.status;
      input = r.piped;
      if (this.exited || this.pending) break;
    }
    return status;
  }

  private expandEnv(): ExpandEnv {
    return { vars: this.session.env, lastStatus: this.session.lastStatus, fs: this.host.fs, cwd: this.session.cwd, substitute: (l) => this.substitute(l) };
  }

  private ctxFor(name: string, fd1: Sink, env: Record<string, string>, answer?: boolean): CommandCtx {
    return {
      host: this.host,
      session: this.session,
      net: this.net,
      clock: this.clock,
      effects: this.effects,
      tty: fd1.kind === "tty",
      env,
      subst: this.depth > 0,
      // The command run asks its own questions (`sudo rm -i` resumes as `rm`).
      exec: (n, a, i) => this.dispatch(n, a, this.ctxFor(n, fd1, env, answer), i),
      ask: (text, args) => {
        this.pending = { text, cmd: name, args };
      },
      ...(answer === undefined ? {} : { answer }),
    };
  }

  /** After a command that pushed effects from index `n` on: the network, the screen and the line follow them. */
  private ran(n: number): void {
    const fresh = this.effects.slice(n);
    const net = fresh.filter((e) => e.kind === "applied" || e.kind === "enable" || e.kind === "clearBgp");
    // The rest of the line sees the network as the change left it (`birdc configure && birdc show protocols`).
    if (net.length > 0 && this.refresh) this.net = this.refresh(net);
    if (this.depth > 0) return;
    // `clear` (only on the terminal) wipes what is on the screen so far.
    if (fresh.some((e) => e.kind === "clear")) this.term = "";
    if (fresh.some((e) => e.kind === "exit")) this.exited = true;
    this.screen ??= fresh.find(isScreen) ?? null;
  }

  private simple(c: SimpleCommand, input: Stdin | null, last: boolean): { status: number; piped: Stdin } {
    this.substStatus = null;
    const env = this.expandEnv();
    const fields = expandWords(c.words, env);
    const assigns = c.assigns.map((a) => [a.name, expandWord(a.value, env)] as const);
    let fd1: Sink = last ? (this.depth > 0 ? { kind: "capture" } : TTY) : { kind: "pipe" };
    let fd2: Sink = TTY;
    for (const r of c.redirects) {
      if (r.op === "2>&1") {
        fd2 = fd1;
        continue;
      }
      const target = expandRedirect(r.target, env);
      if (target === null) return this.redirectError(`bash: ${r.target.src}: ambiguous redirect`);
      const path = resolvePath(this.session.cwd, target);
      if (r.op === "<") {
        const text = readText(this.host.fs, path);
        if (text === undefined) return this.redirectError(`bash: ${target}: ${isDir(this.host.fs, path) ? "Is a directory" : "No such file or directory"}`);
        input = textInput(text);
        continue;
      }
      const problem = writeProblem(this.host.fs, path);
      if (problem) return this.redirectError(`bash: ${target}: ${problem}`);
      // The file is created or truncated when the redirect opens, even if the command then fails.
      writeText(this.host.fs, path, "", r.op === ">>" || r.op === "2>>");
      const sink: Sink = path === DEV_NULL ? { kind: "null" } : { kind: "file", path };
      if (r.op === "&>") fd1 = fd2 = sink;
      else if (r.op === "2>" || r.op === "2>>") fd2 = sink;
      else fd1 = sink;
    }
    if (fields.length === 0) {
      for (const [n, v] of assigns) setVar(this.session.env, n, v);
      return { status: this.substStatus ?? 0, piped: NOTHING };
    }
    const [name, ...args] = fields as [string, ...string[]];
    const cmdEnv = exportedEnv(this.session);
    for (const [n, v] of assigns) setVar(cmdEnv, n, v);
    const n = this.effects.length;
    const res = this.dispatch(name, args, this.ctxFor(name, fd1, cmdEnv), input);
    this.ran(n);
    return { status: res.code, piped: this.route(res, fd1, fd2) };
  }

  private redirectError(message: string): { status: number; piped: Stdin } {
    this.term += `${message}\n`;
    return { status: 1, piped: NOTHING };
  }

  /** Sends a command's streams to their sinks; returns what goes down the pipe. */
  private route(res: CommandOut, fd1: Sink, fd2: Sink): Stdin {
    const piped: Stdin = { lines: [], noNewline: false };
    const deliver = (lines: readonly string[], sink: Sink, noNewline: boolean): void => {
      if (lines.length === 0) return;
      if (sink.kind === "tty") this.term += linesText(lines, noNewline);
      else if (sink.kind === "pipe") {
        piped.lines.push(...lines);
        piped.noNewline = noNewline;
      } else if (sink.kind === "capture") this.captured.push(...lines);
      else if (sink.kind === "file") writeText(this.host.fs, sink.path, linesText(lines, noNewline), true);
    };
    const noNewline = res.noNewline === true && res.out.length > 0;
    if (sameSink(fd1, fd2)) deliver(res.terminal ?? [...res.err, ...res.out], fd1, noNewline);
    else {
      deliver(res.err, fd2, false);
      deliver(res.out, fd1, noNewline);
    }
    return piped;
  }

  /** `$(…)`: runs in this shell (cd applies), standard error to the terminal, trailing newlines removed. */
  private substitute(list: List | null): string {
    if (list === null) return "";
    const saved = this.captured;
    this.captured = [];
    this.depth++;
    const status = this.items(this.pipeline(list.first), list.rest);
    this.depth--;
    const text = this.captured.join("\n").replace(/\n+$/, "");
    this.captured = saved;
    this.substStatus = status;
    return text;
  }
}
