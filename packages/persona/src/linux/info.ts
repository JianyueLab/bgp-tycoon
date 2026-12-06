import { formatDate, gameDate, uptimeLine } from "./clock.ts";
import { fail, hostnameOf, ok, usage, type Command } from "./host.ts";

/** Identity, system and environment commands. Debian 12 on x86_64, logged in as root. */

export const whoami: Command = (args) => (args.length > 0 ? usage("whoami", `extra operand '${args[0]}'`) : ok(["root"]));

export const id: Command = (args) => {
  const opts = args.filter((a) => a.startsWith("-"));
  const users = args.filter((a) => !a.startsWith("-"));
  if (users.length > 0 && users[0] !== "root") return fail([`id: '${users[0]}': no such user`]);
  const letters = opts.join("").replaceAll("-", "");
  const bad = [...letters].find((c) => !"ugGn".includes(c));
  if (bad !== undefined) return usage("id", `invalid option -- '${bad}'`);
  if (/[ugG]/.test(letters)) return ok([letters.includes("n") ? "root" : "0"]);
  return ok(["uid=0(root) gid=0(root) groups=0(root)"]);
};

const KERNEL = { s: "Linux", r: "6.1.0-28-amd64", v: "#1 SMP PREEMPT_DYNAMIC Debian 6.1.119-1 (2024-11-22)", m: "x86_64", o: "GNU/Linux" };

export const uname: Command = (args, ctx) => {
  const flags = new Set<string>();
  for (const a of args) {
    if (!a.startsWith("-")) return usage("uname", `extra operand '${a}'`);
    const bad = [...a.slice(1)].find((c) => !"asnrvmpio".includes(c));
    if (bad !== undefined) return usage("uname", `invalid option -- '${bad}'`);
    for (const f of a.slice(1)) flags.add(f);
  }
  const node = hostnameOf(ctx.host.fs);
  // -a leaves out -p and -i when they are unknown, as on Debian.
  if (flags.has("a")) return ok([[KERNEL.s, node, KERNEL.r, KERNEL.v, KERNEL.m, KERNEL.o].join(" ")]);
  if (flags.size === 0) flags.add("s");
  const order: [string, string][] = [["s", KERNEL.s], ["n", node], ["r", KERNEL.r], ["v", KERNEL.v], ["m", KERNEL.m], ["p", "unknown"], ["i", "unknown"], ["o", KERNEL.o]];
  return ok([order.filter(([f]) => flags.has(f)).map(([, v]) => v).join(" ")]);
};

export const env: Command = (args, ctx) =>
  args.length > 0 ? fail(["env: running a command is not supported by the game; run it directly"]) : ok(Object.entries(ctx.env).map(([k, v]) => `${k}=${v}`));

export const printenv: Command = (args, ctx, input) => {
  if (args.length === 0) return env([], ctx, input);
  const out = args.filter((n) => Object.hasOwn(ctx.env, n)).map((n) => ctx.env[n]!);
  return { out, err: [], code: out.length === args.length ? 0 : 1 };
};

export const trueCmd: Command = () => ok();
export const falseCmd: Command = () => ({ out: [], err: [], code: 1 });

export const date: Command = (args, ctx) => {
  const d = gameDate(ctx.clock.day);
  if (args.length === 0 || (args.length === 1 && args[0] === "-u")) return ok([formatDate(d)]);
  const a = args[0]!;
  if (a === "-s" || a.startsWith("--set")) return fail(["date: setting the date is not supported by the game"]);
  if (args.length === 1 && a.startsWith("+")) return ok([formatDate(d, a.slice(1))]);
  if (a.startsWith("-")) return usage("date", `invalid option -- '${a[1]}'`);
  return fail([`date: invalid date '${a}'`]);
};

export const uptime: Command = (args, ctx) => (args.length === 0 ? ok([uptimeLine(ctx.clock)]) : usage("uptime", `invalid option -- '${args[0]!.replace(/^-+/, "")[0] ?? ""}'`));
