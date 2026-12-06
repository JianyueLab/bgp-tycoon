import { manPage, plainText, shortHelp } from "@bgp-tycoon/manual";
import { echo, hostname, ls } from "./basic.ts";
import { birdc } from "./birdc.ts";
import { cd, exportCmd, set, unset } from "./builtins.ts";
import { DEFAULT_CLOCK, type ShellClock } from "./clock.ts";
import { diff } from "./diff.ts";
import { edit } from "./edit.ts";
import { FILE_COMMANDS } from "./files.ts";
import { HOME } from "./fs.ts";
import { fail, hostnameOf, ok, splitOptions, type Command, type CommandCtx, type CommandOut, type LinuxHost, type PromptResume, type Refresh, type ShellResult, type ShellSession, type Stdin } from "./host.ts";
import { date, env, falseCmd, id, printenv, trueCmd, uname, uptime, whoami } from "./info.ts";
import { ip } from "./iproute.ts";
import type { NetView } from "./netview.ts";
import { networkctl, systemctl } from "./services.ts";
import type { ListItem } from "./sh/ast.ts";
import { Exec } from "./sh/exec.ts";
import { expandHistory } from "./sh/history.ts";
import { parse } from "./sh/parse.ts";
import { awk } from "./text/awk.ts";
import { cat } from "./text/cat.ts";
import { find } from "./text/find.ts";
import { grep } from "./text/grep.ts";
import { headTail } from "./text/headtail.ts";
import { caseless, pager } from "./text/pager.ts";
import { sed } from "./text/sed.ts";
import { cut, sort, tee, tr, uniq, wc } from "./text/tools.ts";
import { mtr, ping, traceroute } from "./trace.ts";

/** Real commands the game deliberately leaves out. */
const NOT_SUPPORTED = new Set(
  "chmod chown ln su apt apt-get dnf yum emacs scp curl wget tcpdump ifconfig route netstat ss dig nslookup host whois reboot shutdown top ps kill journalctl vtysh".split(" "),
);

const HELP = [
  "Commands:",
  "  ls [-lahRtd1F] [path]  list a directory",
  "  cd [dir|-], pwd        change or show the working directory",
  "  cat [-n] [file]        print files or standard input",
  "  less, more [file]      page through a file or standard input",
  "  diff [-u] <a> <b>      compare two files",
  "  vi [+N] [file]         edit a file (vim)",
  "  nano [-l] [+N] [file]  edit a file (nano; also: editor)",
  "  echo [-neE] <text>     print text",
  "  cp, mv, rm [-r] <path> copy, move or remove files",
  "  touch, mkdir, rmdir    create a file or directory, remove an empty directory",
  "  find [path] [-name x]  search for files",
  "  grep, head, tail, wc, sort, uniq, cut, tr, tee, awk, sed: text tools",
  "  hostname [-sfiI]       show the host name (/etc/hostname)",
  "  ip addr|link|route     show interfaces and the kernel routing table",
  "  ping <address>         send ICMP echo requests",
  "  traceroute <address>   show the forwarding path",
  "  mtr <address>          path report with loss and latency",
  "  ssh [user@]host        log in to another device; exit comes back",
  "  networkctl [status|reload]   systemd-networkd links; reload applies /etc/systemd/network",
  "  systemctl reload|status bird|systemd-networkd",
  "  birdc <command>        BIRD control: configure, show protocols, show route, show ospf neighbors",
  "  export, unset, set, env, printenv   shell and environment variables",
  "  which, type, whoami, id, uname, date, uptime, true, false, sudo",
  "  history, clear, exit",
  "  man <topic>            manual page, e.g. man birdc, man bird-bgp, man ospf",
  "Syntax: a; b   a && b   a || b   a | b   > >> < 2> 2>&1 &>   $VAR $(cmd) ~ *.conf   !! !$",
  "Keys: Tab completes, Up/Down and Ctrl+R search history, Ctrl+Y pastes, Alt+Backspace deletes a word (the browser keeps Ctrl+W)",
  "Short help: <command> --help",
];

/** `man [-i|-I] TOPIC`: the manual page goes to the terminal pager, or as text into a pipe or file. */
function man(args: string[], ctx: CommandCtx): CommandOut {
  const topics = args.filter((a) => !/^-[iI]+$/.test(a));
  if (topics.length === 0) return fail(["What manual page do you want?", "For example, try 'man man'."]);
  if (topics.length > 1) return fail(["man: give one topic, e.g. man birdc"]);
  const page = manPage(topics[0]!, ctx.session.locale);
  if (!page) return { out: [], err: [`No manual entry for ${topics[0]}`], code: 16 };
  if (!ctx.tty) return ok(plainText(page).split("\n"));
  ctx.effects.push({ kind: "pager", title: page.title, text: plainText(page), ...caseless(args) });
  return ok();
}

function history(args: string[], ctx: CommandCtx): CommandOut {
  if (args[0] === "-c") {
    ctx.session.history.length = 0;
    ctx.effects.push({ kind: "historyClear" });
    return ok();
  }
  return ok(ctx.session.history.map((l, i) => `${String(i + 1).padStart(5)}  ${l}`));
}

const SSH_USAGE = [
  "usage: ssh [-46AaCfGgKkMNnqsTtVvXxYy] [-B bind_interface] [-b bind_address]",
  "           [-c cipher_spec] [-D [bind_address:]port] [-E log_file]",
  "           [-e escape_char] [-F configfile] [-I pkcs11] [-i identity_file]",
  "           [-J destination] [-L address] [-l login_name] [-m mac_spec]",
  "           [-O ctl_cmd] [-o option] [-p port] [-Q query_option] [-R address]",
  "           [-S ctl_path] [-W host:port] [-w local_tun[:remote_tun]]",
  "           destination [command [argument ...]]",
];

/** `ssh [user@]host`: the terminal logs in to another device and comes back here when that session exits. */
const ssh: Command = (args, ctx) => {
  const refuse = (message: string): CommandOut => ({ out: [], err: [message], code: 255 });
  if (args.length === 0) return { out: [], err: SSH_USAGE, code: 255 };
  if (args.some((a) => a.startsWith("-"))) return refuse("ssh: options are not supported by the game");
  if (args.length > 1) return refuse("ssh: running a remote command is not supported by the game");
  if (ctx.subst || !ctx.tty) return refuse("ssh: logging in from a pipe or $(…) is not supported by the game");
  ctx.effects.push({ kind: "ssh", target: args[0]! });
  return ok();
};

/** Commands bash runs itself (`type` says "shell builtin"). */
const BUILTINS = new Set(["cd", "pwd", "echo", "export", "unset", "set", "history", "help", "exit", "logout", "true", "false", "type"]);
/** Builtins with no program in PATH: `which` finds nothing, `sudo` cannot run them. */
const SHELL_ONLY = new Set(["cd", "export", "unset", "set", "history", "help", "exit", "logout", "type"]);
const SBIN = new Set(["ip", "birdc"]);
const binPath = (name: string): string | null => (COMMANDS.has(name) && !SHELL_ONLY.has(name) ? `/usr/${SBIN.has(name) ? "sbin" : "bin"}/${name}` : null);

/** debianutils which: `-a` (every match; there is one) and `-s` (status only). */
const which: Command = (args) => {
  const [opts, operands] = splitOptions(args);
  let silent = false;
  const names: string[] = [];
  for (const a of opts) {
    if (!a.startsWith("-") || a === "-") {
      names.push(a);
      continue;
    }
    const bad = [...a.slice(1)].find((c) => c !== "a" && c !== "s");
    if (bad !== undefined) return { out: [], err: [`Illegal option -${bad}`, "Usage: /usr/bin/which [-as] args"], code: 2 };
    if (a.includes("s")) silent = true;
  }
  names.push(...operands);
  const out = names.flatMap((n) => {
    const p = binPath(n);
    return p ? [p] : [];
  });
  return { out: silent ? [] : out, err: [], code: names.length > 0 && out.length === names.length ? 0 : 1 };
};

/** bash `type [-afptP] name…`: -t prints the kind, -p/-P the path, -a every way the name runs. */
const type: Command = (args) => {
  const [opts, operands] = splitOptions(args);
  const flags = new Set<string>();
  const names: string[] = [];
  for (const a of opts) {
    if (!a.startsWith("-") || a === "-" || names.length > 0) {
      names.push(a);
      continue;
    }
    const bad = [...a.slice(1)].find((c) => !"afptP".includes(c));
    if (bad !== undefined) return { out: [], err: [`bash: type: -${bad}: invalid option`, "type: usage: type [-afptP] name [name ...]"], code: 2 };
    for (const c of a.slice(1)) flags.add(c);
  }
  names.push(...operands);
  // -t, -p and -P say nothing about a name they cannot find.
  const quiet = flags.has("t") || flags.has("p") || flags.has("P");
  const res = { out: [] as string[], err: [] as string[], terminal: [] as string[], code: 0 };
  for (const n of names) {
    const builtin = BUILTINS.has(n);
    const p = binPath(n);
    let lines: string[];
    if (flags.has("P")) lines = p ? [p] : [];
    else if (flags.has("t")) lines = builtin ? ["builtin"] : p ? ["file"] : [];
    else if (flags.has("p")) lines = !builtin && p ? [p] : [];
    else lines = [...(builtin ? [`${n} is a shell builtin`] : []), ...(p && (flags.has("a") || !builtin) ? [`${n} is ${p}`] : [])];
    if (!flags.has("a")) lines = lines.slice(0, 1);
    if (!builtin && p === null) {
      res.code = 1;
      if (!quiet) lines = [`bash: type: ${n}: not found`];
      res.err.push(...lines);
    } else res.out.push(...lines);
    res.terminal.push(...lines);
  }
  return res;
};

const SUDO_USAGE = [
  "usage: sudo -h | -K | -k | -V",
  "usage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]",
  "usage: sudo -l [-ABkNnS] [-g group] [-h host] [-p prompt] [-U user] [-u user] [command [arg ...]]",
  "usage: sudo [-ABbEHkNnPS] [-r role] [-t type] [-C num] [-D directory] [-g group] [-h host] [-p prompt] [-R directory] [-T timeout] [-u user] [VAR=value] [-i | -s] [command [arg ...]]",
  "usage: sudo -e [-ABkNnS] [-r role] [-t type] [-C num] [-D directory] [-g group] [-h host] [-p prompt] [-R directory] [-T timeout] [-u user] file ...",
];

/** We are root already: sudo just runs the command. */
const sudo: Command = (args, ctx, input) => {
  const [name, ...rest] = args;
  if (name === undefined) return { out: [], err: SUDO_USAGE, code: 1 };
  if (name.startsWith("-")) return fail(["sudo: options are not supported by the game"]);
  if (NOT_SUPPORTED.has(name)) return fail([`sudo: ${name}: not supported by the game`]);
  if (!COMMANDS.has(name) || SHELL_ONLY.has(name)) return fail([`sudo: ${name}: command not found`]);
  return ctx.exec(name, rest, input);
};

const COMMANDS = new Map<string, Command>(Object.entries({
  help: () => ok(HELP),
  ...FILE_COMMANDS,
  ls,
  cat,
  diff,
  cd,
  export: exportCmd,
  unset,
  set,
  pwd: (_, ctx) => ok([ctx.session.cwd]),
  echo,
  vi: edit("vi", "vim"),
  vim: edit("vim", "vim"),
  nano: edit("nano", "nano"),
  editor: edit("editor", "nano"),
  hostname,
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
    // On the terminal only: the shell then drops what the line printed before it.
    if (ctx.tty) ctx.effects.push({ kind: "clear" });
    return ok();
  },
  exit: (_, ctx) => {
    if (ctx.subst) return ok();
    ctx.effects.push({ kind: "exit" });
    return ok(["logout"]);
  },
  logout: (_, ctx) => {
    if (ctx.subst) return ok();
    ctx.effects.push({ kind: "exit" });
    return ok(["logout"]);
  },
  grep,
  head: headTail("head"),
  tail: headTail("tail"),
  wc,
  sort,
  uniq,
  tee,
  cut,
  tr,
  awk,
  sed,
  less: pager("less"),
  more: pager("more"),
  find,
  history,
  man,
  ssh,
  which,
  type,
  sudo,
  whoami,
  id,
  uname,
  env,
  printenv,
  true: trueCmd,
  false: falseCmd,
  date,
  uptime,
} satisfies Record<string, Command>));

/** Command names for completion. */
export const COMMAND_NAMES: readonly string[] = [...COMMANDS.keys()].sort();

function runCommand(name: string, args: string[], ctx: CommandCtx, input: Stdin | null): CommandOut {
  const cmd = COMMANDS.get(name);
  // `--help` anywhere prints the manual's short help; echo prints it as text, as in bash; sudo's own options come
  // first (`sudo ls --help` is ls's help).
  const help = cmd && name !== "echo" && (name === "sudo" ? args[0] === "--help" : args.includes("--help")) ? shortHelp(name, ctx.session.locale) : undefined;
  if (help !== undefined) return ok(help.split("\n"));
  if (cmd) return cmd(args, ctx, input);
  if (NOT_SUPPORTED.has(name)) return { out: [], err: [`bash: ${name}: not supported by the game`], code: 127 };
  return { out: [], err: [`bash: ${name}: command not found`], code: 127 };
}

/**
 * Runs one command line. Mutates `host` (files, applied config) and `session` (cwd, history, variables, `$?`).
 * `refresh` gives later commands of the line the network after one changed it.
 */
export function runShell(host: LinuxHost, session: ShellSession, line: string, net: NetView, clock: ShellClock = DEFAULT_CLOCK, refresh?: Refresh): ShellResult {
  const trimmed = line.trim();
  if (trimmed === "") return { output: "", effects: [] };
  const hist = expandHistory(trimmed, session.history);
  if ("error" in hist) return { output: hist.error, effects: [] };
  session.history.push(hist.line);
  const ex = new Exec(host, session, net, clock, runCommand, refresh);
  if (hist.changed) ex.echo(hist.line);
  const list = parse(hist.line);
  if (list !== null && "error" in list) {
    ex.echo(list.error);
    session.lastStatus = 2;
  } else if (list !== null) ex.run(list);
  return ex.result();
}

/** Goes on with a `-i` command once its question is answered (`answer` starting with y or Y is yes). */
export function resumeShell(host: LinuxHost, session: ShellSession, resume: PromptResume, answer: string, net: NetView, clock: ShellClock = DEFAULT_CLOCK, refresh?: Refresh): ShellResult {
  const ex = new Exec(host, session, net, clock, runCommand, refresh);
  ex.resume(resume, /^[yY]/.test(answer.trim()));
  return ex.result();
}

/** Runs the `rest` of a line an editor or pager stopped (its effect's `rest`), once the player closed it. */
export function continueShell(host: LinuxHost, session: ShellSession, rest: ListItem[], net: NetView, clock: ShellClock = DEFAULT_CLOCK, refresh?: Refresh): ShellResult {
  const ex = new Exec(host, session, net, clock, runCommand, refresh);
  ex.continue(rest);
  return ex.result();
}

/** Bash prompt, e.g. `root@r1:~# `. */
export function prompt(host: LinuxHost, session: ShellSession): string {
  const short = hostnameOf(host.fs).split(".")[0];
  const cwd = session.cwd === HOME ? "~" : session.cwd.startsWith(`${HOME}/`) ? `~${session.cwd.slice(HOME.length)}` : session.cwd;
  return `root@${short}:${cwd}# `;
}
