import { manPage, plainText, shortHelp } from "@bgp-tycoon/manual";
import { birdc } from "./birdc.ts";
import { diff } from "./diff.ts";
import { FILE_COMMANDS } from "./files.ts";
import { HOME, isDir, isFile, isWritable, listDir, resolvePath } from "./fs.ts";
import { fail, hostnameOf, ok, type Command, type CommandCtx, type CommandOut, type LinuxHost, type ShellResult, type ShellSession } from "./host.ts";
import { ip } from "./iproute.ts";
import type { NetView } from "./netview.ts";
import { networkctl, systemctl } from "./services.ts";
import { mtr, ping, traceroute } from "./trace.ts";

/** Real commands the game deliberately leaves out. */
const NOT_SUPPORTED = new Set(
  "chmod chown ln sudo su apt apt-get dnf yum nano emacs less more ssh scp curl wget tcpdump ifconfig route netstat ss dig nslookup host whois reboot shutdown top ps kill journalctl vtysh".split(" "),
);

type Token = { kind: "word"; text: string } | { kind: "pipe" };

/** Splits a command line into words and pipes; returns an error message for unsupported shell syntax. */
function lex(line: string): Token[] | string {
  const out: Token[] = [];
  let word: string | null = null;
  const flush = (): void => {
    if (word !== null) out.push({ kind: "word", text: word });
    word = null;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === " " || c === "\t") {
      flush();
    } else if (c === "'") {
      const end = line.indexOf("'", i + 1);
      if (end === -1) return "bash: syntax error: unexpected end of file";
      word = (word ?? "") + line.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      let text = "";
      let j = i + 1;
      for (; j < line.length && line[j] !== '"'; j++) {
        if (line[j] === "\\" && (line[j + 1] === '"' || line[j + 1] === "\\")) j++;
        text += line[j];
      }
      if (j >= line.length) return "bash: syntax error: unexpected end of file";
      word = (word ?? "") + text;
      i = j;
    } else if (c === "\\" && i + 1 < line.length) {
      word = (word ?? "") + line[++i];
    } else if (c === "#" && word === null) {
      break;
    } else if (c === "|" && line[i + 1] !== "|") {
      flush();
      out.push({ kind: "pipe" });
    } else if ("|><;&`".includes(c) || (c === "$" && line[i + 1] === "(")) {
      const op = c === "$" ? "$(" : line.slice(i, i + (line[i + 1] === c ? 2 : 1));
      return `bash: '${op}' is not supported by the game`;
    } else {
      word = (word ?? "") + c;
    }
  }
  flush();
  return out;
}

const fileLines = (text: string): string[] => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));

interface Source {
  name: string;
  lines: string[];
}

/** Reads files named by `args` (for cat/grep/head/tail); errors are reported as `cmd: path: …`. */
function readFiles(cmd: string, args: string[], ctx: CommandCtx): { sources: Source[]; errors: string[] } {
  const sources: Source[] = [];
  const errors: string[] = [];
  for (const a of args) {
    const path = resolvePath(ctx.session.cwd, a);
    const text = ctx.host.fs[path];
    if (text !== undefined) sources.push({ name: a, lines: fileLines(text) });
    else errors.push(`${cmd}: ${a}: ${isDir(ctx.host.fs, path) ? "Is a directory" : "No such file or directory"}`);
  }
  return { sources, errors };
}

/** Filters (`grep`, `head`, `tail`) read files or the previous pipeline stage. */
type Filter = (args: string[], ctx: CommandCtx, input: string[] | null) => CommandOut;

function inputOf(cmd: string, files: string[], ctx: CommandCtx, input: string[] | null): { sources: Source[]; errors: string[] } | string {
  if (files.length > 0) return readFiles(cmd, files, ctx);
  if (input === null) return `${cmd}: reading from the terminal is not supported by the game`;
  return { sources: [{ name: "(standard input)", lines: input }], errors: [] };
}

/** GNU grep's reply to a bad option or a missing pattern (exit status 2). */
const grepUsage = (first: string[]): CommandOut => ({ out: [], err: [...first, "Usage: grep [OPTION]... PATTERNS [FILE]...", "Try 'grep --help' for more information."], code: 2 });

const grep: Filter = (args, ctx, input) => {
  let invert = false;
  let icase = false;
  let regex = false;
  let count = false;
  let numbers = false;
  const rest: string[] = [];
  for (const a of args) {
    if (/^-[ivEcn]+$/.test(a)) {
      invert ||= a.includes("v");
      icase ||= a.includes("i");
      regex ||= a.includes("E");
      count ||= a.includes("c");
      numbers ||= a.includes("n");
    } else if (a.startsWith("--") && a.length > 2 && rest.length === 0) return grepUsage([`grep: unrecognized option '${a}'`]);
    else if (a.startsWith("-") && a.length > 1 && rest.length === 0) return grepUsage([`grep: invalid option -- '${[...a.slice(1)].find((c) => !"ivEcn".includes(c))}'`]);
    else rest.push(a);
  }
  const pattern = rest.shift();
  if (pattern === undefined) return grepUsage([]);
  let test: (s: string) => boolean;
  if (regex) {
    let re: RegExp;
    try {
      re = new RegExp(pattern, icase ? "i" : "");
    } catch {
      return fail(["grep: Invalid regular expression"]);
    }
    test = (s) => re.test(s);
  } else {
    const p = icase ? pattern.toLowerCase() : pattern;
    test = (s) => (icase ? s.toLowerCase() : s).includes(p);
  }
  const src = inputOf("grep", rest, ctx, input);
  if (typeof src === "string") return fail([src]);
  // Like grep, prefix file names whenever several files were named, even if some could not be read; -n adds the line number.
  const label = (s: Source): string => (rest.length > 1 ? `${s.name}:` : "");
  let total = 0;
  const out = src.sources.flatMap((s) => {
    const hits = s.lines.flatMap((l, i) => (test(l) !== invert ? [`${label(s)}${numbers ? `${i + 1}:` : ""}${l}`] : []));
    total += hits.length;
    return count ? [`${label(s)}${hits.length}`] : hits;
  });
  return { out, err: src.errors, code: total > 0 ? 0 : 1 };
};

function headTail(cmd: "head" | "tail"): Filter {
  return (args, ctx, input) => {
    let n = 10;
    const files: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      const m = /^-(?:n)?(\d+)$/.exec(a);
      if (m) n = Number(m[1]);
      else if (a === "-n" && /^\d+$/.test(args[i + 1] ?? "")) n = Number(args[++i]);
      else if (a.startsWith("-")) return fail([`${cmd}: invalid option -- '${a.slice(1)}'`]);
      else files.push(a);
    }
    const src = inputOf(cmd, files, ctx, input);
    if (typeof src === "string") return fail([src]);
    const many = files.length > 1;
    const out = src.sources.flatMap((s, i) => [
      ...(many ? [...(i > 0 ? [""] : []), `==> ${s.name} <==`] : []),
      ...(cmd === "head" ? s.lines.slice(0, n) : n === 0 ? [] : s.lines.slice(-n)),
    ]);
    return { out, err: src.errors, code: src.errors.length > 0 ? 1 : 0 };
  };
}

const FILTERS = new Map<string, Filter>([
  ["grep", grep],
  ["head", headTail("head")],
  ["tail", headTail("tail")],
]);

const HELP = [
  "Commands:",
  "  ls [-la] [path]        list a directory",
  "  cd [dir], pwd          change or show the working directory",
  "  cat <file>             print a file",
  "  diff [-u] <a> <b>      compare two files",
  "  vi <file>              edit a file (vim)",
  "  nano <file>            edit a file (nano; also: editor)",
  "  echo <text>            print text",
  "  cp, mv, rm [-r] <path> copy, move or remove files",
  "  touch, mkdir, rmdir    create a file or directory, remove an empty directory",
  "  hostname               show the host name (/etc/hostname)",
  "  ip addr|link|route     show interfaces and the kernel routing table",
  "  ping <address>         send ICMP echo requests",
  "  traceroute <address>   show the forwarding path",
  "  mtr <address>          path report with loss and latency",
  "  networkctl [status|reload]   systemd-networkd links; reload applies /etc/systemd/network",
  "  systemctl reload|status bird|systemd-networkd",
  "  birdc <command>        BIRD control: configure, show protocols, show route, show ospf neighbors",
  "  history, clear, exit",
  "  man <topic>            manual page, e.g. man birdc, man bird-bgp, man ospf",
  "Pipes: <command> | grep|head|tail",
  "Short help: <command> --help",
];

/** `man TOPIC`: the manual page goes to the terminal pager. */
function man(args: string[], ctx: CommandCtx): CommandOut {
  if (args.length === 0) return fail(["What manual page do you want?", "For example, try 'man man'."]);
  if (args.length > 1) return fail(["man: give one topic, e.g. man birdc"]);
  const page = manPage(args[0]!, ctx.session.locale);
  if (!page) return { out: [], err: [`No manual entry for ${args[0]}`], code: 16 };
  ctx.effects.push({ kind: "pager", title: page.title, text: plainText(page) });
  return ok();
}

function ls(args: string[], ctx: CommandCtx): CommandOut {
  let long = false;
  let all = false;
  const paths: string[] = [];
  for (const a of args) {
    if (/^-[la1]+$/.test(a)) {
      long ||= a.includes("l");
      all ||= a.includes("a");
    } else if (a.startsWith("-")) return fail([`ls: invalid option -- '${a.slice(1)}'`]);
    else paths.push(a);
  }
  if (paths.length === 0) paths.push(".");
  const fs = ctx.host.fs;
  const row = (name: string, dir: boolean, size: number): string =>
    long ? `${dir ? "drwxr-xr-x 2" : "-rw-r--r-- 1"} root root ${String(size).padStart(5)} Jan  1 00:00 ${name}` : name;
  const render = (entries: { name: string; dir: boolean; size: number }[]): string[] => {
    if (long) return [`total ${entries.length * 4}`, ...entries.map((e) => row(e.name, e.dir, e.size))];
    return entries.length === 0 ? [] : [entries.map((e) => e.name).join("  ")];
  };
  const out: string[] = [];
  const errors: string[] = [];
  const files: { name: string; dir: boolean; size: number }[] = [];
  const dirs: string[] = [];
  for (const p of paths) {
    const path = resolvePath(ctx.session.cwd, p);
    if (isFile(fs, path)) files.push({ name: p, dir: false, size: fs[path]!.length });
    else if (isDir(fs, path)) dirs.push(p);
    else errors.push(`ls: cannot access '${p}': No such file or directory`);
  }
  out.push(...(files.length > 0 ? render(files) : []));
  for (const p of dirs) {
    const path = resolvePath(ctx.session.cwd, p);
    const entries = listDir(fs, path)
      .filter((e) => all || !e.name.startsWith("."))
      .map((e) => ({ ...e, size: e.dir ? 4096 : fs[`${path === "/" ? "" : path}/${e.name}`]!.length }));
    if (all) entries.unshift({ name: ".", dir: true, size: 4096 }, { name: "..", dir: true, size: 4096 });
    if (paths.length > 1) out.push(...(out.length > 0 ? [""] : []), `${p}:`);
    out.push(...render(entries));
  }
  return { out, err: errors, code: errors.length > 0 ? 2 : 0 };
}

function cat(args: string[], ctx: CommandCtx): CommandOut {
  if (args.length === 0) return fail(["cat: reading from the terminal is not supported by the game"]);
  const res: Required<CommandOut> = { out: [], err: [], code: 0, terminal: [] };
  // File by file, so an error shows up between the contents around it.
  for (const a of args) {
    const { sources, errors } = readFiles("cat", [a], ctx);
    const lines = sources.flatMap((s) => s.lines);
    res.out.push(...lines);
    res.err.push(...errors);
    res.terminal.push(...lines, ...errors);
  }
  if (res.err.length > 0) res.code = 1;
  return res;
}

function cd(args: string[], ctx: CommandCtx): CommandOut {
  if (args.length > 1) return fail(["bash: cd: too many arguments"]);
  const target = args[0] ?? HOME;
  const path = resolvePath(ctx.session.cwd, target);
  if (isFile(ctx.host.fs, path)) return fail([`bash: cd: ${target}: Not a directory`]);
  if (!isDir(ctx.host.fs, path)) return fail([`bash: cd: ${target}: No such file or directory`]);
  ctx.session.cwd = path;
  return ok();
}

/** `vi`/`vim` open vim, `nano` and `editor` (Debian's default editor) open nano, full-screen in the terminal. */
const edit =
  (cmd: string, editor: "vim" | "nano"): Command =>
  (args, ctx) => {
    const files = args.filter((a) => !a.startsWith("-"));
    if (files.length !== 1) return fail([`${cmd}: give exactly one file to edit`]);
    const path = resolvePath(ctx.session.cwd, files[0]!);
    const fs = ctx.host.fs;
    if (isDir(fs, path)) return fail([`${cmd}: ${files[0]}: is a directory`]);
    const parent = path.slice(0, path.lastIndexOf("/")) || "/";
    if (!isFile(fs, path) && !isDir(fs, parent)) return fail([`${cmd}: ${files[0]}: No such file or directory`]);
    ctx.effects.push({ kind: "openEditor", path, name: files[0]!, readOnly: !isWritable(fs, path), editor });
    return ok();
  };

function history(args: string[], ctx: CommandCtx): CommandOut {
  if (args[0] === "-c") {
    ctx.session.history.length = 0;
    return ok();
  }
  return ok(ctx.session.history.map((l, i) => `${String(i + 1).padStart(5)}  ${l}`));
}

const COMMANDS = new Map<string, Command>(Object.entries({
  help: () => ok(HELP),
  ...FILE_COMMANDS,
  ls,
  cat,
  diff,
  cd,
  pwd: (_, ctx) => ok([ctx.session.cwd]),
  echo: (args) => ok([(args[0] === "-n" ? args.slice(1) : args).join(" ")]),
  vi: edit("vi", "vim"),
  vim: edit("vim", "vim"),
  nano: edit("nano", "nano"),
  editor: edit("editor", "nano"),
  hostname: (args, ctx) =>
    args.length > 0 ? fail(["hostname: setting the host name is not supported by the game; edit /etc/hostname"]) : ok([hostnameOf(ctx.host.fs)]),
  ip,
  ping,
  ping6: (args, ctx) => ping(["-6", ...args], ctx),
  traceroute,
  traceroute6: (args, ctx) => traceroute(["-6", ...args], ctx),
  mtr,
  networkctl,
  systemctl,
  birdc,
  clear: (_, ctx) => {
    ctx.effects.push({ kind: "clear" });
    return ok();
  },
  exit: (_, ctx) => {
    ctx.effects.push({ kind: "exit" });
    return ok(["logout"]);
  },
  logout: (_, ctx) => {
    ctx.effects.push({ kind: "exit" });
    return ok(["logout"]);
  },
  history,
  man,
} satisfies Record<string, Command>));

/** Command names for completion. */
export const COMMAND_NAMES: readonly string[] = [...COMMANDS.keys(), ...FILTERS.keys()].sort();

function runCommand(name: string, args: string[], ctx: CommandCtx, input: string[] | null): CommandOut {
  // `--help` anywhere prints the manual's short help; echo prints it as text, as in bash.
  const help = name !== "echo" && args.includes("--help") ? shortHelp(name, ctx.session.locale) : undefined;
  if (help !== undefined && (FILTERS.has(name) || COMMANDS.has(name))) return ok(help.split("\n"));
  const filter = FILTERS.get(name);
  if (filter) return filter(args, ctx, input);
  if (input !== null) return fail([`bash: ${name}: only grep, head and tail can read a pipe in this game`]);
  const cmd = COMMANDS.get(name);
  if (cmd) return cmd(args, ctx);
  if (NOT_SUPPORTED.has(name)) return { out: [], err: [`bash: ${name}: not supported by the game`], code: 127 };
  return { out: [], err: [`bash: ${name}: command not found`], code: 127 };
}

/** Runs one command line. Mutates `host` (files, applied config) and `session` (cwd, history). */
export function runShell(host: LinuxHost, session: ShellSession, line: string, net: NetView): ShellResult {
  const ctx: CommandCtx = { host, session, net, effects: [] };
  const trimmed = line.trim();
  if (trimmed === "") return { output: "", effects: [] };
  session.history.push(trimmed);
  const tokens = lex(trimmed);
  if (typeof tokens === "string") return { output: tokens, effects: [] };
  const stages: string[][] = [[]];
  for (const t of tokens) {
    if (t.kind === "pipe") stages.push([]);
    else stages[stages.length - 1]!.push(t.text);
  }
  if (stages.some((s) => s.length === 0)) {
    return { output: tokens.length === 0 ? "" : "bash: syntax error near unexpected token `|'", effects: [] };
  }
  let errors: string[] = [];
  let last: CommandOut = { out: [], err: [], code: 0 };
  for (const [i, [name, ...args]] of stages.entries()) {
    last = runCommand(name!, args, ctx, i === 0 ? null : last.out);
    // Standard error of every stage goes to the terminal; standard output feeds the next stage.
    if (i < stages.length - 1) errors = [...errors, ...last.err];
  }
  return { output: [...errors, ...(last.terminal ?? [...last.err, ...last.out])].join("\n"), effects: ctx.effects };
}

/** Bash prompt, e.g. `root@r1:~# `. */
export function prompt(host: LinuxHost, session: ShellSession): string {
  const short = hostnameOf(host.fs).split(".")[0];
  const cwd = session.cwd === HOME ? "~" : session.cwd.startsWith(`${HOME}/`) ? `~${session.cwd.slice(HOME.length)}` : session.cwd;
  return `root@${short}:${cwd}# `;
}
