import { formatIp } from "@bgp-tycoon/net";
import { isDir, isFile, listDir, resolvePath } from "./fs.ts";
import { fail, hostnameOf, ok, splitOptions, usage, type Command, type LinuxHost } from "./host.ts";

/** echo, hostname and ls. */

/** bash's `echo -e` escapes: \n \t \\ and \c (stop, no newline); others stay as typed. */
function escapes(s: string): { text: string; stop: boolean } {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c !== "\\" || i + 1 >= s.length) {
      out += c;
      continue;
    }
    const n = s[++i]!;
    if (n === "c") return { text: out, stop: true };
    out += n === "n" ? "\n" : n === "t" ? "\t" : n === "\\" ? "\\" : `\\${n}`;
  }
  return { text: out, stop: false };
}

export const echo: Command = (args) => {
  let newline = true;
  let interpret = false;
  let k = 0;
  for (; k < args.length && /^-[neE]+$/.test(args[k]!); k++) {
    for (const f of args[k]!.slice(1)) {
      if (f === "n") newline = false;
      else interpret = f === "e";
    }
  }
  const joined = args.slice(k).join(" ");
  const { text, stop } = interpret ? escapes(joined) : { text: joined, stop: false };
  const open = !newline || stop;
  if (open && text === "") return ok();
  return { out: text.split("\n"), err: [], code: 0, ...(open ? { noNewline: true } : {}) };
};

/** IPv4 addresses of the applied configuration's up interfaces, loopback excluded. */
const ipv4Addrs = (host: LinuxHost): string[] =>
  (host.applied?.interfaces ?? []).filter((i) => i.up && i.name !== "lo").flatMap((i) => i.addrs.filter((a) => typeof a.addr === "number").map((a) => formatIp(a.addr)));

export const hostname: Command = (args, ctx) => {
  const full = hostnameOf(ctx.host.fs);
  if (args.length === 0) return ok([full]);
  if (args.length === 1) {
    const a = args[0]!;
    if (a === "-s" || a === "--short") return ok([full.split(".")[0]!]);
    if (a === "-f" || a === "--fqdn" || a === "--long") return ok([full]);
    if (a === "-i" || a === "--ip-address") return ok(["127.0.1.1"]);
    if (a === "-I" || a === "--all-ip-addresses") return ok([ipv4Addrs(ctx.host).join(" ")]);
  }
  return fail(["hostname: setting the host name is not supported by the game; edit /etc/hostname"]);
};

/** `ls -h` sizes: bytes below 1K, then K/M/G rounded up, one decimal below 10. */
function human(n: number): string {
  if (n < 1024) return String(n);
  const units = "KMGTPE";
  let v = n;
  let u = -1;
  do {
    v /= 1024;
    u++;
  } while (v >= 1024 && u < units.length - 1);
  return `${v < 10 ? (Math.ceil(v * 10) / 10).toFixed(1) : String(Math.ceil(v))}${units[u]}`;
}

interface Entry {
  name: string;
  dir: boolean;
  size: number;
}

export const ls: Command = (args, ctx) => {
  const o = { long: false, all: false, human: false, recursive: false, self: false, one: false, classify: false };
  const [opts, operands] = splitOptions(args);
  const paths: string[] = [];
  for (const a of opts) {
    if (/^--colou?r(?:=(?:always|never|auto))?$/.test(a)) continue;
    if (a.startsWith("--")) return usage("ls", `unrecognized option '${a}'`, 2);
    if (a.startsWith("-") && a.length > 1) {
      for (const f of a.slice(1)) {
        if (f === "l") o.long = true;
        else if (f === "a") o.all = true;
        else if (f === "h") o.human = true;
        else if (f === "R") o.recursive = true;
        else if (f === "d") o.self = true;
        else if (f === "1") o.one = true;
        else if (f === "F") o.classify = true;
        // -t: every file has the same mtime, so the order stays by name.
        else if (f !== "t") return usage("ls", `invalid option -- '${f}'`, 2);
      }
    } else paths.push(a);
  }
  paths.push(...operands);
  if (paths.length === 0) paths.push(".");
  const fs = ctx.host.fs;
  const onePerLine = o.one || o.long || !ctx.tty;
  const childOf = (dir: string, name: string): string => (dir === "/" ? `/${name}` : `${dir}/${name}`);
  const sizeOf = (path: string, dir: boolean): number => (dir ? 4096 : fs[path]!.length);
  const row = (e: Entry): string => {
    const name = e.name + (o.classify && e.dir ? "/" : "");
    return o.long ? `${e.dir ? "drwxr-xr-x 2" : "-rw-r--r-- 1"} root root ${(o.human ? human(e.size) : String(e.size)).padStart(5)} Jan  1 00:00 ${name}` : name;
  };
  const render = (entries: Entry[], total: boolean): string[] => {
    const rows = entries.map(row);
    if (o.long && total) return [`total ${o.human ? human(entries.length * 4096) : entries.length * 4}`, ...rows];
    if (onePerLine) return rows;
    return rows.length === 0 ? [] : [rows.join("  ")];
  };
  const entriesOf = (path: string): Entry[] => {
    const es = listDir(fs, path)
      .filter((e) => o.all || !e.name.startsWith("."))
      .map((e) => ({ name: e.name, dir: e.dir, size: sizeOf(childOf(path, e.name), e.dir) }));
    if (o.all) es.unshift({ name: ".", dir: true, size: 4096 }, { name: "..", dir: true, size: 4096 });
    return es;
  };
  const out: string[] = [];
  const errors: string[] = [];
  const files: Entry[] = [];
  const dirs: { shown: string; path: string }[] = [];
  for (const p of paths) {
    const path = resolvePath(ctx.session.cwd, p);
    const dir = isDir(fs, path);
    if (isFile(fs, path) || (dir && o.self)) files.push({ name: p, dir, size: sizeOf(path, dir) });
    else if (dir) dirs.push({ shown: p, path });
    else errors.push(`ls: cannot access '${p}': No such file or directory`);
  }
  out.push(...render(files, false));
  const headers = paths.length > 1 || o.recursive;
  const list = (shown: string, path: string): void => {
    if (headers) out.push(...(out.length > 0 ? [""] : []), `${shown}:`);
    const es = entriesOf(path);
    out.push(...render(es, true));
    if (!o.recursive) return;
    for (const e of es) if (e.dir && e.name !== "." && e.name !== "..") list(shown.endsWith("/") ? shown + e.name : `${shown}/${e.name}`, childOf(path, e.name));
  };
  for (const d of dirs) list(d.shown, d.path);
  return { out, err: errors, code: errors.length > 0 ? 2 : 0 };
};
