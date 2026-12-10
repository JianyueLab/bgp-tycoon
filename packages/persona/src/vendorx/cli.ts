/**
 * The vendor-x CLI (spec §9, M4 plan decisions 2–3): operational mode (`noc@r3>`), configuration mode (`noc@r3#`)
 * with a shared candidate configuration, `commit` / `commit check` / `commit confirmed N` / `rollback N`.
 */
import { afOf, formatIp, parseIp, type IpAddr, type RunningConfig } from "@bgp-tycoon/net";
import type { Effect, ShellResult } from "../linux/host.ts";
import type { NetView } from "../linux/netview.ts";
import { compileTree, formatCommitError } from "./compile.ts";
import type { SNode } from "./schema.ts";
import { bgpNeighbor, bgpSummary, interfacesTerse, ospfNeighbors, routeQuery, showRoute, validationDatabase, validationSession } from "./show.ts";
import { compare, deletePath, formatCliError, nodeAt, parseConfig, renderKids, serialize, setLines, setPath, stepText, tokenize, walk, type TNode } from "./tree.ts";

/** Saved per device (M4 plan decision 2). */
export interface VxState {
  /** Committed configuration, set format. */
  committed: string;
  /** Candidate with uncommitted changes; null when it equals the committed one. */
  candidate: string | null;
  /** Earlier committed configurations, newest first: `rollback 1` is `history[0]`. */
  history: string[];
  /** Last game day on which a `commit confirmed` can be confirmed; the next morning rolls it back. */
  confirmDeadline: number | null;
}

export const MAX_HISTORY = 20;
export const VX_USER = "noc";
export const VX_VERSION = "vendor-x OS 23.4R1";

export const newVxState = (): VxState => ({ committed: "", candidate: null, history: [], confirmDeadline: null });

/** A `vendor-x` device: mutated in place by CLI commands. */
export interface VxDevice {
  hostname: string;
  model: string;
  state: VxState;
  /** Running config of the committed configuration. */
  applied: RunningConfig | null;
  /** Device files: `file edit`, `save` and `load set` use `/var/tmp/` (M4 Task 5). */
  fs: Record<string, string>;
  /** M7: the login (default `noc`). */
  user?: string;
  /**
   * M7: a login class with `view view-configuration network` only (an acquisition's due diligence): show commands,
   * ping and traceroute work; anything that changes the device is refused with `error: permission denied`.
   */
  readOnly?: true;
}

/** Where `file edit`, `save` and `load set` keep files; a bare file name lives here. */
export const VX_FILE_DIR = "/var/tmp/";

/** A file argument as its path in `/var/tmp/` (no subdirectories), or null. */
export function vxFilePath(name: string | undefined): string | null {
  if (name === undefined) return null;
  const path = name.startsWith("/") ? name : VX_FILE_DIR + name;
  const base = path.slice(VX_FILE_DIR.length);
  return path.startsWith(VX_FILE_DIR) && base !== "" && !base.includes("/") ? path : null;
}

export interface VxSession {
  mode: "operational" | "configuration";
  /** Current `[edit …]` level: statement texts from the top. */
  path: string[];
  history: string[];
}

export const newVxSession = (): VxSession => ({ mode: "operational", path: [], history: [] });

/** Prompt: `noc@r3> ` in operational mode, `noc@r3# ` in configuration mode. */
export function vxPrompt(dev: VxDevice, session: VxSession): string {
  const short = (dev.applied?.hostname ?? dev.hostname).split(".")[0];
  return `${dev.user ?? VX_USER}@${short}${session.mode === "operational" ? ">" : "#"} `;
}

/** Compiles the committed configuration (used when a device is created or loaded). */
export function appliedVx(dev: Pick<VxDevice, "hostname" | "state">): RunningConfig {
  const res = compileTree(parseConfig(dev.state.committed), { hostname: dev.hostname });
  if (!res.ok) throw new Error(`committed vendor-x configuration does not compile: ${res.errors.map(formatCommitError).join("; ")}`);
  return res.config;
}

/**
 * What is wrong with a saved `VxState`, or null: its shape, whether every stored configuration reads back, and whether
 * the committed one and every earlier commit (`rollback N`, the morning rollback) compile.
 */
export function vxStateProblem(v: unknown): string | null {
  if (typeof v !== "object" || v === null) return "vendor-x state is missing";
  const s = v as Record<string, unknown>;
  const texts = [s.committed, ...(s.candidate === null ? [] : [s.candidate]), ...(Array.isArray(s.history) ? s.history : [null])];
  if (!texts.every((t) => typeof t === "string") || (s.confirmDeadline !== null && typeof s.confirmDeadline !== "number")) return "vendor-x state is malformed";
  if (Array.isArray(s.history) && s.history.length > MAX_HISTORY) return "vendor-x commit history is too long";
  try {
    for (const t of texts) parseConfig(t as string);
  } catch {
    return "a vendor-x configuration does not read back";
  }
  const commits = [s.committed as string, ...(s.history as string[])];
  if (!commits.every((t) => compileTree(parseConfig(t), { hostname: "vx" }).ok)) return "a committed vendor-x configuration does not compile";
  return null;
}

/** Matches `word` against keywords by exact name or unambiguous prefix. */
function keyword(word: string | undefined, options: readonly string[]): string | null {
  if (word === undefined) return null;
  if (options.includes(word)) return word;
  const hits = options.filter((o) => o.startsWith(word));
  return hits.length === 1 ? hits[0]! : null;
}

const pathWords = (path: string[]): string[] => path.flatMap((t) => {
  const r = tokenize(t);
  return typeof r === "string" ? [] : r.words;
});

interface Ctx {
  dev: VxDevice;
  session: VxSession;
  net: NetView;
  day: number;
  effects: Effect[];
  /** Characters before the command word on screen (prompt and `run `), for `^` markers. */
  col: number;
}

/** `^` under word `index` of `words`, then the message. */
function marker(ctx: Ctx, words: string[], index: number, message: string): string[] {
  const at = words.slice(0, index).reduce((n, w) => n + w.length + 1, 0);
  return [`${" ".repeat(ctx.col + at)}^`, message];
}

const candidateText = (s: VxState): string => s.candidate ?? s.committed;

/** Applies `| match`, `| except`, `| count`, `| no-more`, `| last N`; `display set` and `compare` are handled by `show`. */
function pipeOut(lines: string[], pipes: string[][]): string[] {
  let out = lines;
  for (const p of pipes) {
    const cmd = keyword(p[0], ["match", "except", "count", "no-more", "last", "display", "compare"]);
    const arg = p.slice(1).join(" ");
    if (cmd === "match" || cmd === "except") {
      let re: RegExp;
      try {
        re = new RegExp(arg, "i");
      } catch {
        return ["error: invalid regular expression"];
      }
      out = out.filter((l) => re.test(l) === (cmd === "match"));
    } else if (cmd === "count") out = [`Count: ${out.length} lines`];
    else if (cmd === "last") out = out.slice(-Math.max(1, Number(arg) || 1));
    else if (cmd === "display" || cmd === "compare" || cmd === "no-more") continue;
    else return [`error: pipe '${p[0] ?? ""}' is not supported by the game`];
  }
  return out;
}

const hasPipe = (pipes: string[][], ...names: string[]): boolean => pipes.some((p) => p.slice(0, names.length).every((w, i) => keyword(w, [names[i]!]) === names[i]));

/** Brace or set display of a tree (or one statement of it), per the pipes. */
function showTree(t: TNode | undefined, pipes: string[][], prefix: string[]): string[] {
  if (!t) return [];
  return hasPipe(pipes, "display", "set") ? setLines(t, prefix) : renderKids(t);
}

const OP_SHOW = ["bgp", "configuration", "interfaces", "ospf", "ospf3", "route", "system", "validation", "version"] as const;
const OP_COMMANDS = ["clear", "configure", "exit", "file", "help", "ping", "quit", "show", "traceroute"] as const;
const OP_UNSUPPORTED = new Set("request restart monitor start set test op ssh telnet mtrace".split(" "));
const CONF_COMMANDS = ["commit", "delete", "edit", "exit", "help", "load", "quit", "rollback", "run", "save", "set", "show", "top", "up"] as const;
const CONF_UNSUPPORTED = new Set("activate deactivate annotate copy rename insert replace protect unprotect wildcard status".split(" "));

const HELP_OP = [
  "configure            Enter configuration mode",
  "show bgp summary     BGP sessions and route counts",
  "show bgp neighbor [ADDRESS]  BGP neighbors in detail (local AS, policies, prefixes)",
  "show route [x]       Routing table (prefix, address, protocol, table, exact, hidden)",
  "show validation session|database  RPKI cache sessions and records",
  "show ospf neighbor   OSPF (and ospf3) neighbors",
  "show interfaces terse",
  "show configuration   Committed configuration (| display set)",
  "show system commit   Commit history",
  "show version",
  "ping ADDRESS [count N] [source ADDRESS]",
  "traceroute ADDRESS [source ADDRESS]",
  "clear bgp neighbor [ADDRESS]  Reset BGP sessions (all, or one)",
  "file list|show|edit  Files in /var/tmp; file edit FILE opens it in the editor",
  "exit                 Log out",
];
const HELP_CONF = [
  "set STATEMENT        Add or change a statement",
  "delete STATEMENT     Remove a statement",
  "edit PATH / up / top Move in the hierarchy",
  "show [| compare | display set]",
  "commit [check | confirmed N | and-quit]",
  "rollback [N]         Load a previous configuration into the candidate",
  "load set FILE        Apply the set and delete commands in a file to the candidate",
  "save FILE            Write the candidate to a file as set commands",
  "run COMMAND          Run an operational command",
  "exit                 Leave configuration mode",
];

function showOp(words: string[], pipes: string[][], ctx: Ctx): string[] {
  const sub = keyword(words[1], OP_SHOW);
  const arg = (i: number, opts: readonly string[]) => keyword(words[i], opts);
  const { dev, net } = ctx;
  switch (sub) {
    case "bgp":
      if (arg(2, ["summary"]) === "summary") return bgpSummary(net, dev.applied);
      if (arg(2, ["neighbor"]) === "neighbor") {
        const peer = words[3] === undefined ? null : parseIp(words[3]);
        if (words[3] !== undefined && peer === null) return marker(ctx, words, 3, "syntax error.");
        return bgpNeighbor(net, dev.applied, parseConfig(dev.state.committed), peer);
      }
      if (words[2] !== undefined && keyword(words[2], ["group"]) !== null) return [`'show bgp ${words[2]}' is not supported by the game; use show bgp summary or show bgp neighbor`];
      return marker(ctx, words, 2, "syntax error, expecting <command>.");
    case "route": {
      const q = routeQuery(words.slice(2));
      return typeof q === "string" ? [q] : showRoute(net, q, dev.applied);
    }
    case "validation": {
      const what = arg(2, ["session", "database", "statistics", "replication"]);
      if (what === "session") return validationSession(net, dev.applied);
      if (what === "database") return validationDatabase(net);
      if (what !== null) return [`'show validation ${what}' is not supported by the game; use show validation session or show validation database`];
      return marker(ctx, words, 2, "syntax error, expecting <command>.");
    }
    case "ospf":
    case "ospf3":
      if (arg(2, ["neighbor"]) === "neighbor") return ospfNeighbors(net, sub === "ospf" ? 2 : 3);
      return marker(ctx, words, 2, "syntax error, expecting <command>.");
    case "interfaces":
      if (arg(2, ["terse"]) === "terse") return interfacesTerse(net, dev.applied, words[3]);
      return [`'show interfaces' without 'terse' is not supported by the game; use show interfaces terse`];
    case "configuration": {
      const tree = parseConfig(dev.state.committed);
      const w = walk(words.slice(2), "show");
      if ("message" in w) return formatCliError(w);
      return showTree(nodeAt(tree, w.steps), pipes, w.steps.map(stepText));
    }
    case "system":
      if (arg(2, ["commit"]) !== "commit") return marker(ctx, words, 2, "syntax error, expecting <command>.");
      return [
        `0   by ${VX_USER} via cli${dev.state.confirmDeadline !== null ? ` commit confirmed, rolled back unless confirmed by day ${dev.state.confirmDeadline}` : ""}`,
        ...dev.state.history.map((_, i) => `${i + 1}   by ${VX_USER} via cli`),
      ];
    case "version":
      return [`Hostname: ${(dev.applied?.hostname ?? dev.hostname).split(".")[0]}`, `Model: ${dev.model}`, VX_VERSION];
    default:
      return marker(ctx, words, 1, "syntax error, expecting <command>.");
  }
}

/**
 * `clear bgp neighbor [ADDRESS]`: resets the sessions (all, or the neighbor's); one a prefix-limit teardown keeps
 * Idle reconnects. Junos prints nothing back.
 */
function clearOp(words: string[], ctx: Ctx): string[] {
  if (keyword(words[1], ["bgp"]) !== "bgp") return words[1] === undefined ? marker(ctx, words, 1, "syntax error, expecting <command>.") : [`'clear ${words[1]}' is not supported by the game; use clear bgp neighbor`];
  if (keyword(words[2], ["neighbor"]) !== "neighbor") return words[2] === undefined ? marker(ctx, words, 2, "syntax error, expecting <command>.") : [`'clear bgp ${words[2]}' is not supported by the game; use clear bgp neighbor`];
  const peer = words[3] === undefined ? null : parseIp(words[3]);
  if (words[3] !== undefined && peer === null) {
    if (["soft", "soft-inbound", "all", "as", "instance", "logical-system", "gracefully"].includes(words[3])) return [`'clear bgp neighbor ${words[3]}' is not supported by the game; use clear bgp neighbor [ADDRESS]`];
    return marker(ctx, words, 3, "syntax error.");
  }
  if (words.length > 4) return [`'clear bgp neighbor ${words[3]} ${words[4]}' is not supported by the game; use clear bgp neighbor [ADDRESS]`];
  for (const s of ctx.dev.applied?.bgp?.sessions ?? []) if (peer === null || s.peer === peer) ctx.effects.push({ kind: "clearBgp", proto: s.name });
  return [];
}

/** `ping ADDRESS [count N] [source ADDRESS]` and `traceroute ADDRESS [source ADDRESS]`, Junos style. */
function probe(cmd: "ping" | "traceroute", words: string[], ctx: Ctx): string[] {
  const dst = words[1] === undefined ? null : parseIp(words[1]);
  if (dst === null) return marker(ctx, words, 1, "syntax error, expecting <host>.");
  let count = 5;
  let src: IpAddr | undefined;
  for (let i = 2; i < words.length; i += 2) {
    const opt = keyword(words[i], cmd === "ping" ? ["count", "source"] : ["source"]);
    const arg = words[i + 1];
    if (opt === "count" && arg !== undefined && /^\d+$/.test(arg)) count = Math.min(100, Math.max(1, Number(arg)));
    else if (opt === "source" && arg !== undefined && parseIp(arg) !== null) src = parseIp(arg)!;
    else return marker(ctx, words, opt === null ? i : i + 1, "syntax error.");
  }
  if (src !== undefined && !ctx.net.ifaces().some((f) => f.addrs.some((a) => a.addr === src))) return [`${cmd}: bind: Can't assign requested address`];
  const d = formatIp(dst);
  const tr = ctx.net.trace(dst, src);
  if (cmd === "traceroute") {
    ctx.effects.push({ kind: "trace", dst, reached: tr.outcome === "reached" });
    if (tr.outcome === "noRoute") return [`traceroute: sendto: No route to host`];
    const out = [`traceroute to ${d} (${d}), 30 hops max, ${afOf(dst) === 4 ? 52 : 72} byte packets`];
    tr.hops.forEach((h, i) => {
      const n = String(i + 1).padStart(2);
      if (h.addr === null) out.push(`${n}  * * *`);
      else out.push(`${n}  ${formatIp(h.addr)} (${formatIp(h.addr)})  ${[0, 1, 2].map((k) => `${(h.rttMs * (1 + k / 50)).toFixed(3)} ms`).join("  ")}${tr.outcome === "unreachable" && i === tr.hops.length - 1 ? " !N" : ""}`);
    });
    if (tr.outcome === "timeout") out.push(`${String(tr.hops.length + 1).padStart(2)}  * * *`);
    return out;
  }
  // Without `count` the game sends 5 (there is no Ctrl-C).
  const out = [`PING ${d} (${d}): 56 data bytes`];
  const last = tr.hops.at(-1);
  const reached = tr.outcome === "reached" && last !== undefined;
  for (let seq = 0; seq < count; seq++) {
    if (reached) out.push(`64 bytes from ${d}: icmp_seq=${seq} ttl=${64 - tr.hops.length + 1} time=${(last.rttMs * (1 + seq / 100)).toFixed(3)} ms`);
    else if (tr.outcome === "unreachable" && last?.addr) out.push(`92 bytes from ${formatIp(last.addr)}: Destination Net Unreachable`);
  }
  out.push("", `--- ${d} ping statistics ---`, `${count} packets transmitted, ${reached ? count : 0} packets received, ${reached ? 0 : 100}% packet loss`);
  if (reached) out.push(`round-trip min/avg/max/stddev = ${last.rttMs.toFixed(3)}/${(last.rttMs * (1 + (count - 1) / 200)).toFixed(3)}/${(last.rttMs * (1 + (count - 1) / 100)).toFixed(3)}/0.000 ms`);
  return out;
}

/** `file list`, `file show FILE`, `file edit FILE` (opens vi in the terminal, standing in for `start shell` and vi). */
function fileOp(words: string[], ctx: Ctx): string[] {
  const sub = keyword(words[1], ["list", "show", "edit"]);
  const fs = ctx.dev.fs;
  if (sub === null) return words[1] === undefined ? marker(ctx, words, 1, "syntax error, expecting <command>.") : [`'file ${words[1]}' is not supported by the game`];
  if (sub === "list") return [`${VX_FILE_DIR}:`, ...Object.keys(fs).filter((p) => vxFilePath(p) === p).sort().map((p) => p.slice(VX_FILE_DIR.length))];
  const path = vxFilePath(words[2]);
  if (path === null) return words[2] === undefined ? marker(ctx, words, 2, "syntax error, expecting <filename>.") : [`error: files live in ${VX_FILE_DIR}`];
  if (sub === "edit") {
    ctx.effects.push({ kind: "openEditor", path, name: words[2]!, readOnly: false, editor: "vim", cwd: VX_FILE_DIR.slice(0, -1) });
    return [];
  }
  const text = fs[path];
  return text === undefined ? [`error: could not resolve file: ${words[2]}`] : text.replace(/\n$/, "").split("\n");
}

/** `load set FILE`: the file's `set` and `delete` lines (from the top of the hierarchy) applied to the candidate, all or nothing. */
function loadSet(words: string[], ctx: Ctx, edited: (t: TNode) => void): string[] {
  const how = keyword(words[1], ["set", "merge", "override", "replace", "update", "patch"]);
  if (how === null) return marker(ctx, words, 1, "syntax error, expecting <command>.");
  if (how !== "set") return [`'load ${how}' is not supported by the game; use load set FILE`];
  if (words[2] === "terminal") return ["'load set terminal' is not supported by the game; use file edit FILE, then load set FILE"];
  const path = vxFilePath(words[2]);
  if (path === null) return words[2] === undefined ? marker(ctx, words, 2, "syntax error, expecting <filename>.") : [`error: files live in ${VX_FILE_DIR}`];
  const text = ctx.dev.fs[path];
  if (text === undefined) return [`error: could not resolve file: ${words[2]}`];
  const tree = parseConfig(candidateText(ctx.dev.state));
  for (const [n, line] of text.split("\n").entries()) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const t = tokenize(trimmed);
    const cmd = typeof t === "string" || t.pipes.length ? null : (keyword(t.words[0], ["set", "delete"]) as "set" | "delete" | null);
    if (cmd === null || typeof t === "string") return [`${words[2]}:${n + 1}: expected a set or delete command`, "error: load failed"];
    const w = walk(t.words.slice(1), cmd);
    if ("message" in w) return [`${words[2]}:${n + 1}:`, ...formatCliError(w), "error: load failed"];
    if (cmd === "set") setPath(tree, w.steps);
    else if (w.steps.length === 0) tree.kids = [];
    else deletePath(tree, w.steps);
  }
  edited(tree);
  return ["load complete"];
}

function operational(words: string[], pipes: string[][], ctx: Ctx): string[] {
  const cmd = keyword(words[0], OP_COMMANDS);
  // A read-only login class: commands that change the device are refused before they run.
  if (ctx.dev.readOnly && (cmd === "configure" || cmd === "clear" || (cmd === "file" && keyword(words[1], ["list", "show", "edit"]) === "edit"))) return ["error: permission denied"];
  switch (cmd) {
    case "configure": {
      if (words.length > 1) return [`'configure ${words.slice(1).join(" ")}' is not supported by the game; use configure`];
      ctx.session.mode = "configuration";
      ctx.session.path = [];
      return ["Entering configuration mode", ...(ctx.dev.state.candidate !== null ? ["The configuration has been changed but not committed"] : []), "", "[edit]"];
    }
    case "show":
      return pipeOut(showOp(words, pipes, ctx), pipes);
    case "file":
      return pipeOut(fileOp(words, ctx), pipes);
    case "ping":
    case "traceroute":
      return pipeOut(probe(cmd, words, ctx), pipes);
    case "clear":
      return clearOp(words, ctx);
    case "help":
      return HELP_OP;
    case "exit":
    case "quit":
      ctx.effects.push({ kind: "exit" });
      return [];
    default:
      if (OP_UNSUPPORTED.has(words[0]!)) return [`'${words[0]}' is not supported by the game`];
      return marker(ctx, words, 0, "unknown command.");
  }
}

/** Runs a configuration command; returns its output without the `[edit]` banner. */
function configuration(words: string[], pipes: string[][], ctx: Ctx): string[] {
  const { dev, session } = ctx;
  const s = dev.state;
  const cmd = keyword(words[0], CONF_COMMANDS);
  const here = pathWords(session.path);
  const edited = (t: TNode): void => {
    const text = serialize(t);
    s.candidate = text === s.committed ? null : text;
  };
  switch (cmd) {
    case "set":
    case "delete": {
      if (cmd === "set" && words.length === 1) return marker(ctx, words, 1, "syntax error, expecting <statement>.");
      const w = walk([...here, ...words.slice(1)], cmd);
      if ("message" in w) return formatCliError(w);
      const tree = parseConfig(candidateText(s));
      if (cmd === "set") setPath(tree, w.steps);
      else if (w.steps.length === 0) tree.kids = [];
      else if (!deletePath(tree, w.steps)) return ["warning: statement not found"];
      edited(tree);
      return [];
    }
    case "edit": {
      const w = walk([...here, ...words.slice(1)], "edit");
      if ("message" in w) return formatCliError(w);
      session.path = w.steps.map(stepText);
      return [];
    }
    case "up": {
      const n = words[1] === undefined ? 1 : Number(words[1]);
      if (!Number.isInteger(n) || n < 1) return marker(ctx, words, 1, "syntax error, expecting <number>.");
      if (session.path.length === 0) return ["warning: already at the top of the hierarchy"];
      session.path = session.path.slice(0, Math.max(0, session.path.length - n));
      return [];
    }
    case "top":
      session.path = [];
      return [];
    case "show": {
      if (hasPipe(pipes, "compare")) return pipeOut(compare(parseConfig(s.committed), parseConfig(candidateText(s))), pipes);
      const w = walk([...here, ...words.slice(1)], "show");
      if ("message" in w) return formatCliError(w);
      const t = nodeAt(parseConfig(candidateText(s)), w.steps);
      return pipeOut(showTree(t, pipes, w.steps.map(stepText)), pipes);
    }
    case "run":
      if (words.length === 1) return marker(ctx, words, 1, "syntax error, expecting <command>.");
      return operational(words.slice(1), pipes, { ...ctx, col: ctx.col + 4, session: { ...session, mode: "operational" } });
    case "commit":
      return commit(words, ctx);
    case "load":
      return loadSet(words, ctx, edited);
    case "save": {
      const path = vxFilePath(words[1]);
      if (path === null) return words[1] === undefined ? marker(ctx, words, 1, "syntax error, expecting <filename>.") : [`error: files live in ${VX_FILE_DIR}`];
      const lines = setLines(parseConfig(candidateText(s)));
      ctx.dev.fs[path] = lines.map((l) => `${l}\n`).join("");
      return [`Wrote ${lines.length} lines of configuration to '${words[1]}'`];
    }
    case "rollback": {
      const n = words[1] === undefined ? 0 : Number(words[1]);
      if (!Number.isInteger(n) || n < 0 || n > MAX_HISTORY) return marker(ctx, words, 1, "syntax error, expecting <number>.");
      if (n === 0) s.candidate = null;
      else {
        const old = s.history[n - 1];
        if (old === undefined) return [`error: rollback ${n} does not exist`];
        s.candidate = old === s.committed ? null : old;
      }
      return ["load complete"];
    }
    case "exit":
    case "quit": {
      if (words[1] !== undefined && keyword(words[1], ["configuration-mode"]) === null) return marker(ctx, words, 1, "syntax error.");
      if (session.path.length > 0 && words[1] === undefined) {
        session.path = [];
        return [];
      }
      session.mode = "operational";
      session.path = [];
      return [...(s.candidate !== null ? ["The configuration has been changed but not committed"] : []), "Exiting configuration mode"];
    }
    case "help":
      return HELP_CONF;
    default:
      if (CONF_UNSUPPORTED.has(words[0]!)) return [`'${words[0]}' is not supported by the game`];
      return marker(ctx, words, 0, "unknown command.");
  }
}

function commit(words: string[], ctx: Ctx): string[] {
  const { dev, session, day } = ctx;
  const s = dev.state;
  const sub = keyword(words[1], ["check", "confirmed", "and-quit", "comment", "synchronize", "at"]);
  if (words[1] !== undefined && sub === null) return marker(ctx, words, 1, "syntax error, expecting <command>.");
  if (sub === "comment" || sub === "synchronize" || sub === "at") return [`'commit ${sub}' is not supported by the game`];
  let days: number | null = null;
  if (sub === "confirmed") {
    days = words[2] === undefined ? 1 : Number(words[2]);
    if (!Number.isInteger(days) || days < 1 || days > 30) return marker(ctx, words, 2, "syntax error, expecting <working-days 1..30>.");
  }
  const text = candidateText(s);
  const res = compileTree(parseConfig(text), { hostname: dev.hostname });
  if (!res.ok) return [...res.errors.map(formatCommitError), "error: configuration check-out failed"];
  if (sub === "check") return ["configuration check succeeds"];
  s.history = [s.committed, ...s.history].slice(0, MAX_HISTORY);
  s.committed = text;
  s.candidate = null;
  s.confirmDeadline = days === null ? null : day + days - 1;
  dev.applied = res.config;
  ctx.effects.push({ kind: "applied", what: "vendor-x" });
  const out = days === null ? [] : [`commit confirmed will be automatically rolled back in ${days} working day${days > 1 ? "s" : ""} unless confirmed`];
  out.push("commit complete");
  if (sub === "and-quit") {
    session.mode = "operational";
    session.path = [];
    out.push("Exiting configuration mode");
  }
  return out;
}

/** Junos `?`: possible completions after `words` for the partial word `part`. */
function possible(words: string[], part: string, session: VxSession): string[] {
  const rows: [string, string][] = [];
  if (words.length === 0) {
    const cmds = session.mode === "operational" ? OP_COMMANDS : CONF_COMMANDS;
    for (const c of cmds) rows.push([c, ""]);
  } else if (session.mode === "operational" && keyword(words[0], ["show"]) === "show" && words.length === 1) {
    for (const c of OP_SHOW) rows.push([c, ""]);
  } else {
    const cmd = keyword(words[0], ["set", "delete", "edit", "show"]);
    if (cmd === null || session.mode === "operational") return ["error: no help for this command"];
    // Help lists what `set` would accept here, for every command that names statements.
    const w = walk([...pathWords(session.path), ...words.slice(1)], "set");
    let next: SNode | null = null;
    if ("message" in w) {
      if (!w.expect) return formatCliError(w);
      for (const o of w.expect.options ?? []) rows.push([o, ""]);
      if (!w.expect.options) rows.push([w.expect.label, ""]);
    } else next = w.next;
    if (next?.k === "box") {
      for (const k of next.kids) if (k.node.k !== "unsupported") rows.push([k.name, k.help]);
      if (next.any) rows.push([next.any.v.label, next.any.help]);
    } else if (next) rows.push(["<[Enter]>", "Execute this command"]);
  }
  const hits = rows.filter(([name]) => name.startsWith("<") || name.startsWith(part));
  return ["Possible completions:", ...hits.map(([name, help]) => `  ${name.padEnd(21)}${help}`.trimEnd())];
}

/** Runs one CLI line. Mutates `dev` (candidate, committed, applied) and `session`. */
export function runVx(dev: VxDevice, session: VxSession, line: string, net: NetView, day: number): ShellResult {
  const ctx: Ctx = { dev, session, net, day, effects: [], col: vxPrompt(dev, session).length };
  const trimmed = line.trim();
  const conf = session.mode === "configuration";
  const banner = (): string[] => (session.mode === "configuration" ? ["", `[edit${session.path.length ? ` ${session.path.join(" ")}` : ""}]`] : []);
  if (trimmed === "") return { output: "", effects: [] };
  session.history.push(trimmed);
  let out: string[];
  if (trimmed.endsWith("?")) {
    const body = trimmed.slice(0, -1);
    const t = tokenize(body);
    if (typeof t === "string") out = [t];
    else {
      const words = t.words;
      const part = body.endsWith(" ") || body === "" ? "" : (words.pop() ?? "");
      out = possible(words, part, session);
    }
  } else {
    const t = tokenize(trimmed);
    if (typeof t === "string") out = [t];
    else out = conf ? configuration(t.words, t.pipes, ctx) : operational(t.words, t.pipes, ctx);
  }
  // Configuration mode prints the `[edit …]` level after every command that stays in it.
  const stays = conf && session.mode === "configuration";
  return { output: [...out, ...(stays ? banner() : [])].join("\n"), effects: ctx.effects };
}

/** Tab completion: words that complete the last (partial) word of `line`. */
export function vxComplete(dev: VxDevice, session: VxSession, line: string): string[] {
  const t = tokenize(line);
  if (typeof t === "string") return [];
  const words = t.words;
  const part = line.endsWith(" ") || line === "" ? "" : (words.pop() ?? "");
  const rows = possible(words, part, session).slice(1).map((r) => r.trim().split(/\s+/)[0]!);
  return rows.filter((r) => !r.startsWith("<") && r.startsWith(part) && r !== "error:");
}

/** Morning: an unconfirmed `commit confirmed` past its deadline is rolled back. Returns whether it was. */
export function vxMorning(dev: VxDevice, day: number): boolean {
  const s = dev.state;
  if (s.confirmDeadline === null || day <= s.confirmDeadline) return false;
  const previous = s.history[0] ?? "";
  s.history = [s.committed, ...s.history].slice(0, MAX_HISTORY);
  s.committed = previous;
  s.confirmDeadline = null;
  dev.applied = appliedVx(dev);
  return true;
}

