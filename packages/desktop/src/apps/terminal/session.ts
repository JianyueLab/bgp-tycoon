import type { Client, DeviceView, Effect, ShellResult } from "../../rpc.ts";
import { applyCompletion, completionWord, editLine, EMPTY_LINE, formatCandidates, parseKeys, type Key, type Line } from "./line.ts";
import { Pager } from "./pager.ts";

/** Where a session draws; `cols` and `rows` are the terminal size in cells. */
export interface TermIO {
  write(data: string): void;
  cols(): number;
  rows(): number;
}

/** A file `vi` or `file edit` opens in the tab. */
export type EditRequest = Extract<Effect, { kind: "openEditor" }>;

export interface TermHooks {
  /** Tab title: `workstation` or the device hostname. */
  onTitle(title: string): void;
  /** `exit` in the local shell: close the tab. */
  onExit(): void;
  /** Shows the editor on a file in place of the shell; resolves when the player quits it, and the prompt returns. */
  onEdit(request: EditRequest): Promise<void>;
}

export const LOCAL_TITLE = "workstation";
export const LOCAL_PROMPT = "noc@workstation:~$ ";
const LOCAL_COMMANDS = ["clear", "exit", "help", "ssh"];
const CLEAR = "\x1b[H\x1b[2J\x1b[3J";

/** Finds a device by hostname, short hostname or id; `root@` style user prefixes are ignored. */
export function resolveHost(devices: readonly DeviceView[], target: string): DeviceView | undefined {
  const host = target.slice(target.indexOf("@") + 1);
  return devices.find((d) => d.hostname === host || d.id === host || d.hostname.split(".")[0] === host);
}

/**
 * One terminal tab: a local workstation shell that can `ssh` into devices, with line editing,
 * history and tab completion. Input is processed strictly in order, waiting for RPC replies.
 */
export class TermSession {
  #line: Line = EMPTY_LINE;
  /** Cursor offset (prompt included) as last drawn, to redraw wrapped lines. */
  #drawn = 0;
  #prompt = LOCAL_PROMPT;
  #remote: { dev: DeviceView; session: string } | null = null;
  #history: string[] = [];
  #histIdx = 0;
  #draft = "";
  #sessions = 0;
  #queue: Promise<void> = Promise.resolve();
  /** The `man` pager while it is open; it takes every key. */
  #pager: Pager | null = null;
  /** Once the pager is closed: the rest of the line that opened it. */
  #afterPager: (() => Promise<void>) | null = null;

  constructor(
    private readonly client: Pick<Client, "shell" | "shellContinue" | "complete">,
    private readonly devices: () => readonly DeviceView[],
    private readonly prefix: string,
    private readonly io: TermIO,
    private readonly hooks: TermHooks,
  ) {}

  start(): void {
    this.io.write(`NetOS workstation. Type "help" for commands.\n`);
    this.#showPrompt();
  }

  /** Feeds xterm `onData`; resolves once this input (and everything before it) is handled. */
  input(data: string): Promise<void> {
    this.#queue = this.#queue.then(async () => {
      for (const key of parseKeys(data)) await this.#key(key);
    });
    return this.#queue;
  }

  async #key(key: Key): Promise<void> {
    if (this.#pager) {
      const { out, done } = this.#pager.key(key);
      this.io.write(out);
      if (done) {
        this.#pager = null;
        const next = this.#afterPager;
        this.#afterPager = null;
        if (next) await next();
        else this.#showPrompt();
      }
      return;
    }
    const edited = editLine(this.#line, key);
    if (edited) return this.#redraw(edited);
    switch (key.kind) {
      case "enter":
        return this.#enter();
      case "tab":
        return this.#complete();
      case "up":
        return this.#recall(-1);
      case "down":
        return this.#recall(1);
      case "ctrl":
        if (key.char === "c") {
          this.#redraw({ ...this.#line, cur: this.#line.buf.length });
          this.io.write("^C\n");
          return this.#showPrompt();
        }
        if (key.char === "l") {
          this.io.write(CLEAR);
          this.#drawn = 0;
          return this.#redraw(this.#line, true);
        }
        if (key.char === "d") {
          if (this.#line.buf === "") return this.#run("exit", true);
          return this.#redraw(editLine(this.#line, { kind: "delete" })!);
        }
    }
  }

  /** Redraws prompt and line from the start of the prompt, then places the cursor. */
  #redraw(line: Line, fromHome = false): void {
    const cols = Math.max(1, this.io.cols());
    const p = this.#prompt.length;
    const up = fromHome ? 0 : Math.floor(this.#drawn / cols);
    const end = p + line.buf.length;
    const target = p + line.cur;
    let out = `${up ? `\x1b[${up}A` : ""}\r\x1b[J${this.#prompt}${line.buf}`;
    // Leave the pending-wrap state so the cursor sits at (end / cols, end % cols).
    if (end > 0 && end % cols === 0) out += " \b";
    const rowsBack = Math.floor(end / cols) - Math.floor(target / cols);
    if (rowsBack) out += `\x1b[${rowsBack}A`;
    out += "\r";
    if (target % cols) out += `\x1b[${target % cols}C`;
    this.io.write(out);
    this.#line = line;
    this.#drawn = target;
  }

  #showPrompt(): void {
    this.#line = EMPTY_LINE;
    this.#drawn = 0;
    this.#histIdx = this.#history.length;
    this.io.write(this.#prompt);
    this.#drawn = this.#prompt.length;
  }

  #recall(step: number): void {
    const idx = this.#histIdx + step;
    if (idx < 0 || idx > this.#history.length) return;
    if (this.#histIdx === this.#history.length) this.#draft = this.#line.buf;
    this.#histIdx = idx;
    const buf = idx === this.#history.length ? this.#draft : this.#history[idx]!;
    this.#redraw({ buf, cur: buf.length });
  }

  async #enter(): Promise<void> {
    const line = this.#line.buf;
    if (line.trim() && this.#history.at(-1) !== line) this.#history.push(line);
    await this.#run(line, false);
  }

  /** Ends the current input line and runs `line` locally or in the device session. */
  async #run(line: string, echo: boolean): Promise<void> {
    this.#redraw(echo ? { buf: line, cur: line.length } : { ...this.#line, cur: this.#line.buf.length });
    this.io.write("\n");
    if (this.#remote) {
      const { dev, session } = this.#remote;
      await this.#runRemote(this.#remote, () => this.client.shell(dev.id, session, line));
    } else await this.#runLocal(line);
  }

  /** Shows a device session's reply; a line stopped at an editor or pager goes on (`shellContinue`) once it is closed. */
  async #runRemote(remote: { dev: DeviceView; session: string }, call: () => Promise<ShellResult>): Promise<void> {
    let more = false;
    try {
      const res = await call();
      // `clear; ls`: the screen is cleared first, then what the line printed after `clear` is shown.
      if (res.effects.some((e) => e.kind === "clear")) this.io.write(CLEAR);
      this.#print(res.output, res.noNewline === true);
      this.#prompt = res.prompt;
      for (const e of res.effects) {
        if (e.kind === "exit") this.#disconnect(`Connection to ${remote.dev.hostname} closed.`);
        else if (e.kind === "pager") this.#pager = new Pager(e.title, e.text, this.io.cols(), this.io.rows());
        // Input waits in the queue until the editor is closed, as a shell waits for vi.
        else if (e.kind === "openEditor") await this.hooks.onEdit(e);
      }
      more = res.more === true;
    } catch (e) {
      this.#print(`error: ${e instanceof Error ? e.message : String(e)}`);
    }
    const next = more ? () => this.#runRemote(remote, () => this.client.shellContinue(remote.dev.id, remote.session)) : null;
    if (this.#pager) {
      this.#afterPager = next;
      this.io.write(this.#pager.open());
    } else if (next) await next();
    else this.#showPrompt();
  }

  async #runLocal(line: string): Promise<void> {
    const [cmd = "", ...args] = line.trim().split(/\s+/);
    switch (cmd) {
      case "":
        break;
      case "help":
        this.#print(
          [
            "Workstation commands:",
            "  ssh <host>   log in to a device",
            "  clear        clear the screen",
            "  exit         close this tab",
            `Devices: ${this.devices().map((d) => d.hostname).join(", ") || "none"}`,
          ].join("\n"),
        );
        break;
      case "clear":
        this.io.write(CLEAR);
        break;
      case "exit":
      case "logout":
        this.hooks.onExit();
        return;
      case "ssh":
        if (await this.#connect(args)) return;
        break;
      default:
        this.#print(`${cmd}: command not found`);
    }
    this.#showPrompt();
  }

  /** Opens a device session; returns whether the device prompt is showing. */
  async #connect(args: string[]): Promise<boolean> {
    if (args.length !== 1) {
      this.#print("usage: ssh <host>");
      return false;
    }
    const dev = resolveHost(this.devices(), args[0]!);
    if (!dev) {
      this.#print(`ssh: Could not resolve hostname ${args[0]}: Name or service not known`);
      return false;
    }
    const session = `${this.prefix}.${++this.#sessions}`;
    try {
      const res = await this.client.shell(dev.id, session, "");
      this.#print(res.output);
      this.#prompt = res.prompt;
    } catch (e) {
      this.#print(`ssh: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    this.#remote = { dev, session };
    this.hooks.onTitle(dev.hostname);
    this.#showPrompt();
    return true;
  }

  #disconnect(message: string): void {
    this.#print(message);
    this.#remote = null;
    this.#prompt = LOCAL_PROMPT;
    this.hooks.onTitle(LOCAL_TITLE);
  }

  #print(text: string, noNewline = false): void {
    if (text) this.io.write(noNewline || text.endsWith("\n") ? text : `${text}\n`);
  }

  async #complete(): Promise<void> {
    const left = this.#line.buf.slice(0, this.#line.cur);
    let candidates: string[];
    try {
      candidates = this.#remote ? await this.client.complete(this.#remote.dev.id, this.#remote.session, left) : this.#completeLocal(left);
    } catch {
      return;
    }
    const { line, list } = applyCompletion(this.#line, candidates);
    if (!list) return this.#redraw(line);
    const keep = this.#line;
    this.#redraw({ ...keep, cur: keep.buf.length });
    this.io.write(`\n${formatCandidates(list, this.io.cols())}\n`);
    this.io.write(this.#prompt);
    this.#drawn = this.#prompt.length;
    this.#line = { buf: "", cur: 0 };
    this.#redraw(keep);
  }

  #completeLocal(left: string): string[] {
    const { start, word } = completionWord({ buf: left, cur: left.length });
    const before = left.slice(0, start).trim().split(/\s+/).filter(Boolean);
    if (before.length === 0) return LOCAL_COMMANDS.filter((c) => c.startsWith(word));
    if (before.length === 1 && before[0] === "ssh") return this.devices().map((d) => d.hostname).filter((h) => h.startsWith(word));
    return [];
  }
}
