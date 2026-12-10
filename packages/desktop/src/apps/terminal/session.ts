import type { Client, DeviceView, Effect, ShellResult } from "../../rpc.ts";
import { applyCompletion, completionWord, editLine, EMPTY_LINE, formatCandidates, killed, lastWord, parseKeys, type Key, type Line } from "./line.ts";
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
/** History key of the workstation's own shell. */
export const LOCAL_HOST = "localhost";
const LOCAL_COMMANDS = ["clear", "exit", "help", "history", "ls", "ping", "ssh"];
const CLEAR = "\x1b[H\x1b[2J\x1b[3J";

/** Finds a device by hostname, short hostname or id; `root@` style user prefixes are ignored. */
export function resolveHost(devices: readonly DeviceView[], target: string): DeviceView | undefined {
  const host = target.slice(target.indexOf("@") + 1);
  return devices.find((d) => d.hostname === host || d.id === host || d.hostname.split(".")[0] === host);
}

/** A reverse incremental history search (Ctrl+R) in progress. */
interface Search {
  text: string;
  /** Index of the history entry shown, or -1 before anything matched. */
  at: number;
  failed: boolean;
  /** The line before the search, which Ctrl+G brings back. */
  saved: Line;
}

/**
 * One terminal tab: a local workstation shell that can `ssh` into devices, with readline-style line editing,
 * history per host and tab completion. Input is processed strictly in order, waiting for RPC replies.
 */
export class TermSession {
  #line: Line = EMPTY_LINE;
  /** Cursor offset (prompt included) as last drawn, to redraw wrapped lines. */
  #drawn = 0;
  #prompt = LOCAL_PROMPT;
  /** The device session of the tab; `host` names the device whose prompt shows (its history key). */
  #remote: { dev: DeviceView; session: string; host: string } | null = null;
  /** Command history per host name: the workstation's (`localhost`) is the tab's own, a device's mirrors the device. */
  #histories = new Map<string, string[]>();
  #histIdx = 0;
  #draft = "";
  /** What the last Ctrl+U, Ctrl+K, Ctrl+W, Alt+Backspace or Alt+D cut; Ctrl+Y inserts it. */
  #kill = "";
  /** The word the previous key (Alt+.) inserted: how many entries back it came from, where it starts, its length. */
  #lastArg: { depth: number; start: number; len: number } | null = null;
  #search: Search | null = null;
  /** A device asked a `-i` question: the line typed next is its answer. */
  #asking: { dev: DeviceView; session: string; host: string } | null = null;
  #sessions = 0;
  #queue: Promise<void> = Promise.resolve();
  /** The `man` pager while it is open; it takes every key. */
  #pager: Pager | null = null;
  /** Once the pager is closed: the rest of the line that opened it. */
  #afterPager: (() => Promise<void>) | null = null;

  constructor(
    private readonly client: Pick<Client, "shell" | "shellContinue" | "shellAnswer" | "shellClose" | "complete">,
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

  /** The terminal changed size: an open pager wraps its text again. */
  resize(): void {
    if (this.#pager) this.io.write(this.#pager.resize(this.io.cols(), this.io.rows()));
  }

  /** The tab is closing: the engine ends every level of its device session. */
  close(): void {
    // A worker that is gone has nothing left to close.
    if (this.#remote) void this.client.shellClose(this.#remote.dev.id, this.#remote.session).catch(() => {});
    this.#remote = null;
  }

  /** The history of `host`, the current one by default. */
  #hist(host = this.#remote?.host ?? LOCAL_HOST): string[] {
    let h = this.#histories.get(host);
    if (!h) this.#histories.set(host, (h = []));
    return h;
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
    if (this.#search) return this.#searchKey(key);
    if (this.#asking) return this.#answerKey(key);
    const lastArg = this.#lastArg;
    this.#lastArg = null;
    const cut = killed(this.#line, key);
    if (cut !== null) this.#kill = cut;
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
      case "lastArg":
        return this.#insertLastArg(lastArg);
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
        if (key.char === "r") return this.#startSearch();
        if (key.char === "y") return this.#redraw(editLine(this.#line, { kind: "text", text: this.#kill })!);
    }
  }

  /** Redraws `prompt` and line from the start of the prompt, then places the cursor. */
  #redraw(line: Line, fromHome = false, prompt = this.#prompt): void {
    const cols = Math.max(1, this.io.cols());
    const p = prompt.length;
    const up = fromHome ? 0 : Math.floor(this.#drawn / cols);
    const end = p + line.buf.length;
    const target = p + line.cur;
    let out = `${up ? `\x1b[${up}A` : ""}\r\x1b[J${prompt}${line.buf}`;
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
    this.#histIdx = this.#hist().length;
    this.io.write(this.#prompt);
    this.#drawn = this.#prompt.length;
  }

  #recall(step: number): void {
    const hist = this.#hist();
    const idx = this.#histIdx + step;
    if (idx < 0 || idx > hist.length) return;
    if (this.#histIdx === hist.length) this.#draft = this.#line.buf;
    this.#histIdx = idx;
    const buf = idx === hist.length ? this.#draft : hist[idx]!;
    this.#redraw({ buf, cur: buf.length });
  }

  /** Alt+.: the last word of the previous entry; pressed again, of the one before, replacing the word inserted. */
  #insertLastArg(prev: { depth: number; start: number; len: number } | null): void {
    const hist = this.#hist();
    const depth = prev ? prev.depth + 1 : 1;
    const entry = hist[hist.length - depth];
    if (entry === undefined) {
      this.#lastArg = prev;
      return;
    }
    const word = lastWord(entry);
    const { buf } = this.#line;
    const base = prev ? { buf: buf.slice(0, prev.start) + buf.slice(prev.start + prev.len), cur: prev.start } : this.#line;
    const start = base.cur;
    this.#lastArg = { depth, start, len: word.length };
    this.#redraw({ buf: base.buf.slice(0, start) + word + base.buf.slice(start), cur: start + word.length });
  }

  #startSearch(): void {
    this.#search = { text: "", at: -1, failed: false, saved: this.#line };
    this.#drawSearch();
  }

  /** Finds the newest entry at or before index `from` that contains the search text. */
  #find(s: Search, from: number): void {
    const hist = this.#hist();
    for (let i = Math.min(from, hist.length - 1); i >= 0; i--) {
      if (hist[i]!.includes(s.text)) {
        s.at = i;
        s.failed = false;
        return;
      }
    }
    s.failed = true;
  }

  /** The line a search shows: the match with the cursor where it matched, or the line from before the search. */
  #found(s: Search): Line {
    if (s.at < 0) return s.saved;
    const entry = this.#hist()[s.at]!;
    const pos = entry.indexOf(s.text);
    return { buf: entry, cur: pos < 0 ? entry.length : pos };
  }

  #drawSearch(): void {
    const s = this.#search!;
    this.#redraw(this.#found(s), false, `(${s.failed ? "failed " : ""}reverse-i-search)\`${s.text}': `);
  }

  /** Keys during Ctrl+R: typing searches, Ctrl+R goes older, Ctrl+G restores, Enter runs, Esc and other keys accept. */
  async #searchKey(key: Key): Promise<void> {
    const s = this.#search!;
    const newest = this.#hist().length - 1;
    if (key.kind === "text") {
      s.text += key.text;
      this.#find(s, s.at < 0 ? newest : s.at);
      return this.#drawSearch();
    }
    if (key.kind === "backspace") {
      s.text = s.text.slice(0, -1);
      s.at = -1;
      s.failed = false;
      if (s.text !== "") this.#find(s, newest);
      return this.#drawSearch();
    }
    if (key.kind === "ctrl" && key.char === "r") {
      if (s.text !== "") this.#find(s, s.at - 1);
      return this.#drawSearch();
    }
    this.#search = null;
    if (key.kind === "ctrl" && key.char === "g") return this.#redraw(s.saved);
    this.#redraw(this.#found(s));
    if (key.kind === "enter") return this.#enter();
    if (key.kind !== "escape") return this.#key(key);
  }

  /** Keys while a `-i` question waits: line editing, then Enter answers, Ctrl+C declines and drops the rest of the line. */
  async #answerKey(key: Key): Promise<void> {
    const remote = this.#asking!;
    const cut = killed(this.#line, key);
    if (cut !== null) this.#kill = cut;
    const edited = editLine(this.#line, key);
    if (edited) return this.#redraw(edited);
    let answer: string | null;
    if (key.kind === "enter") answer = this.#line.buf;
    else if (key.kind === "ctrl" && key.char === "c") answer = null;
    else if (key.kind === "ctrl" && key.char === "d" && this.#line.buf === "") answer = "";
    else if (key.kind === "ctrl" && key.char === "y") return this.#redraw(editLine(this.#line, { kind: "text", text: this.#kill })!);
    else return;
    this.#asking = null;
    this.#redraw({ ...this.#line, cur: this.#line.buf.length });
    this.io.write(answer === null ? "^C\n" : "\n");
    await this.#runRemote(remote, () => this.client.shellAnswer(remote.dev.id, remote.session, answer));
  }

  async #enter(): Promise<void> {
    const line = this.#line.buf;
    // A device keeps its own history; the workstation's is the tab's.
    if (!this.#remote && line.trim() && this.#hist().at(-1) !== line) this.#hist().push(line);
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
  async #runRemote(remote: { dev: DeviceView; session: string; host: string }, call: () => Promise<ShellResult>): Promise<void> {
    let more = false;
    try {
      const res = await call();
      // `ssh` or `exit` on the device changed the level the keyboard reaches.
      if (res.host) {
        remote.host = res.host.hostname;
        this.hooks.onTitle(res.host.hostname);
      }
      if (res.history) this.#histories.set(remote.host, res.history);
      // `clear; ls`: the screen is cleared first, then what the line printed after `clear` is shown.
      if (res.effects.some((e) => e.kind === "clear")) this.io.write(CLEAR);
      this.#print(res.output, res.noNewline === true);
      this.#prompt = res.prompt;
      let question: string | null = null;
      for (const e of res.effects) {
        if (e.kind === "exit") this.#disconnect(`Connection to ${remote.dev.hostname} closed.`);
        else if (e.kind === "pager") this.#pager = new Pager(e.title, e.text, this.io.cols(), this.io.rows(), e.caseless);
        else if (e.kind === "prompt") question = e.text;
        // Input waits in the queue until the editor is closed, as a shell waits for vi.
        else if (e.kind === "openEditor") await this.hooks.onEdit(e);
      }
      if (question !== null) {
        // The question is the prompt of the line typed next.
        this.#asking = remote;
        this.#prompt = question;
        this.#line = EMPTY_LINE;
        this.io.write(question);
        this.#drawn = question.length;
        return;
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
            "  ping <host>  check that a device answers",
            "  ls           list the devices you can log in to",
            "  history      this tab's commands (history -c clears them)",
            "  clear        clear the screen",
            "  exit         close this tab",
            "Keys: Tab completes, Up/Down and Ctrl+R search the history, Alt+Backspace deletes a word (the browser keeps Ctrl+W)",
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
      case "history":
        if (args[0] === "-c") this.#hist(LOCAL_HOST).length = 0;
        else this.#print(this.#hist(LOCAL_HOST).map((l, i) => `${String(i + 1).padStart(5)}  ${l}`).join("\n"));
        break;
      case "ls": {
        const operand = args.find((a) => !a.startsWith("-"));
        const names = this.devices().map((d) => d.hostname).sort();
        if (operand !== undefined) this.#print(`ls: cannot access '${operand}': No such file or directory`);
        else if (names.length > 0) this.#print(formatCandidates(names, this.io.cols()));
        break;
      }
      case "ping": {
        const target = args.filter((a) => !a.startsWith("-")).at(-1);
        if (target === undefined) this.#print("ping: usage error: Destination address required");
        else this.#print(resolveHost(this.devices(), target) ? `${target} is alive` : `ping: ${target}: Name or service not known`);
        break;
      }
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
      this.#histories.set(dev.hostname, res.history ?? []);
    } catch (e) {
      this.#print(`ssh: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    this.#remote = { dev, session, host: dev.hostname };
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
    if (before.length !== 1 || (before[0] !== "ssh" && before[0] !== "ping")) return [];
    const hosts = this.devices().map((d) => d.hostname);
    const at = word.indexOf("@");
    // ssh takes a user: root@ first, then root@HOST.
    const candidates = at >= 0 ? hosts.map((h) => word.slice(0, at + 1) + h) : before[0] === "ssh" ? [...hosts, "root@"] : hosts;
    return candidates.filter((c) => c.startsWith(word));
  }
}
