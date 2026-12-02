import { afOf, formatIp, parseIp, type IpAddr } from "@bgp-tycoon/net";
import { hostnameOf, fail, ok, type CommandCtx, type CommandOut } from "./host.ts";

const MAX_HOPS = 30;

/** Parses `[flags…] <address>`: `-4`/`-6` restrict the family; flags in `valued` take a number. */
function target(
  cmd: string,
  args: string[],
  valued: string[],
  ignored: string[],
): { dst: IpAddr; opts: Map<string, number> } | CommandOut {
  const opts = new Map<string, number>();
  let family: 4 | 6 | null = null;
  let host: string | null = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "-4" || a === "-6") family = a === "-4" ? 4 : 6;
    else if (valued.includes(a)) {
      const v = args[++i];
      if (v === undefined || !/^\d+$/.test(v)) return fail([`${cmd}: option requires a numeric argument -- '${a.slice(1)}'`]);
      opts.set(a, Number(v));
    } else if (ignored.includes(a)) opts.set(a, 1);
    else if (a.startsWith("-")) return fail([`${cmd}: invalid option -- '${a.slice(1)}'`]);
    else if (host === null) host = a;
    else return fail([`${cmd}: too many arguments`]);
  }
  if (host === null) return fail([`${cmd}: usage error: Destination address required`]);
  const dst = parseIp(host);
  if (dst === null) return fail([`${cmd}: ${host}: Name or service not known (the game has no DNS; use an address)`]);
  if (family !== null && afOf(dst) !== family) return fail([`${cmd}: ${host}: Address family for hostname not supported`]);
  return { dst, opts };
}

const ms = (v: number): string => v.toFixed(3);

/** Deterministic per-probe variation (0–6%), so repeated probes do not print identical times. */
function sample(rttMs: number, probe: number): number {
  const h = Math.imul((Math.round(rttMs * 1000) ^ Math.imul(probe + 1, 0x9e3779b1)) >>> 0, 0x85ebca6b) >>> 0;
  return rttMs * (1 + (h % 61) / 1000);
}

/** Minimum, mean, maximum and population standard deviation. */
function stats(v: number[]): { min: number; avg: number; max: number; dev: number } {
  const avg = v.reduce((a, b) => a + b, 0) / v.length;
  return { min: Math.min(...v), avg, max: Math.max(...v), dev: Math.sqrt(v.reduce((a, b) => a + (b - avg) ** 2, 0) / v.length) };
}

/** `ping [-4|-6] [-c COUNT] ADDRESS`; without `-c` sends 4 (the game has no Ctrl-C). */
export function ping(args: string[], ctx: CommandCtx): CommandOut {
  const t = target("ping", args, ["-c"], ["-n"]);
  if ("out" in t) return t;
  const { dst, opts } = t;
  const count = Math.min(Math.max(opts.get("-c") ?? 4, 1), 100);
  const tr = ctx.net.trace(dst);
  if (tr.outcome === "noRoute") return fail(["ping: connect: Network is unreachable"]);
  const d = formatIp(dst);
  const out = [afOf(dst) === 4 ? `PING ${d} (${d}) 56(84) bytes of data.` : `PING ${d} (${d}) 56 data bytes`];
  const last = tr.hops[tr.hops.length - 1];
  const times: number[] = [];
  let errors = 0;
  for (let seq = 1; seq <= count; seq++) {
    if (tr.outcome === "reached" && last) {
      const v = sample(last.rttMs, seq);
      times.push(v);
      // iputils prints three significant digits: 0.512, 4.25, 12.5, 102
      out.push(`64 bytes from ${d}: icmp_seq=${seq} ttl=${64 - tr.hops.length + 1} time=${v.toFixed(v < 1 ? 3 : v < 10 ? 2 : v < 100 ? 1 : 0)} ms`);
    } else if (tr.outcome === "unreachable" && last?.addr) {
      errors++;
      out.push(`From ${formatIp(last.addr)} icmp_seq=${seq} Destination ${afOf(dst) === 4 ? "Net Unreachable" : "unreachable: No route"}`);
    }
  }
  const received = times.length;
  const loss = Math.round(((count - received) / count) * 100);
  out.push("", `--- ${d} ping statistics ---`);
  out.push(`${count} packets transmitted, ${received} received,${errors > 0 ? ` +${errors} errors,` : ""} ${loss}% packet loss, time ${(count - 1) * 1000}ms`);
  if (received > 0) {
    const s = stats(times);
    out.push(`rtt min/avg/max/mdev = ${ms(s.min)}/${ms(s.avg)}/${ms(s.max)}/${ms(s.dev)} ms`);
  }
  return { out, err: [], code: received > 0 ? 0 : 1 };
}

/** `traceroute [-4|-6] [-n] [-m MAX] ADDRESS`. */
export function traceroute(args: string[], ctx: CommandCtx): CommandOut {
  const t = target("traceroute", args, ["-m"], ["-n", "-I", "-T", "-U"]);
  if ("out" in t) return t;
  const { dst, opts } = t;
  const max = Math.min(Math.max(opts.get("-m") ?? MAX_HOPS, 1), 255);
  const tr = ctx.net.trace(dst);
  if (tr.outcome === "noRoute") return fail(["connect: Network is unreachable"]);
  const d = formatIp(dst);
  const out = [`traceroute to ${d} (${d}), ${max} hops max, ${afOf(dst) === 4 ? 60 : 80} byte packets`];
  for (let n = 1; n <= max; n++) {
    const hop = tr.hops[n - 1];
    const num = String(n).padStart(2);
    if (!hop) {
      if (tr.outcome !== "timeout") break;
      out.push(`${num}  * * *`);
      continue;
    }
    if (hop.addr === null) {
      out.push(`${num}  * * *`);
      continue;
    }
    const mark = tr.outcome === "unreachable" && n === tr.hops.length ? " !N" : "";
    const a = formatIp(hop.addr);
    const who = opts.has("-n") ? a : `${a} (${a})`;
    out.push(`${num}  ${who}  ${[0, 1, 2].map((k) => `${ms(sample(hop.rttMs, n * 3 + k))} ms${mark}`).join("  ")}`);
  }
  ctx.effects.push({ kind: "trace", dst, reached: tr.outcome === "reached" });
  return ok(out);
}

/** `mtr [-r] [-n] [-c COUNT] ADDRESS`: always prints the report (the game has no curses mode). */
export function mtr(args: string[], ctx: CommandCtx): CommandOut {
  const t = target("mtr", args, ["-c"], ["-r", "--report", "-n", "-w", "--report-wide", "-b"]);
  if ("out" in t) return t;
  const { dst, opts } = t;
  const count = Math.min(Math.max(opts.get("-c") ?? 10, 1), 100);
  const tr = ctx.net.trace(dst);
  if (tr.outcome === "noRoute") return fail(["mtr: Failed to resolve route: Network is unreachable"]);
  const rows = tr.hops.map((h) => ({ host: h.addr === null ? "???" : formatIp(h.addr), rtt: h.addr === null ? null : h.rttMs }));
  if (tr.outcome === "timeout") rows.push({ host: "???", rtt: null });
  const width = Math.max(26, ...rows.map((r) => r.host.length + 8));
  const out = [`HOST: ${hostnameOf(ctx.host.fs).padEnd(width - 6)}Loss%   Snt   Last   Avg  Best  Wrst StDev`];
  rows.forEach((r, i) => {
    const label = `${String(i + 1).padStart(3)}.|-- ${r.host}`.padEnd(width);
    const rtt = r.rtt;
    let cols = [0, 0, 0, 0, 0];
    if (rtt !== null) {
      const samples = Array.from({ length: count }, (_, k) => sample(rtt, (i + 1) * 100 + k));
      const s = stats(samples);
      cols = [samples[count - 1]!, s.avg, s.min, s.max, s.dev];
    }
    out.push(`${label}${`${(rtt === null ? 100 : 0).toFixed(1)}%`.padStart(5)}${String(count).padStart(6)}${cols.map((v) => v.toFixed(1).padStart(6)).join("")}`);
  });
  ctx.effects.push({ kind: "trace", dst, reached: tr.outcome === "reached" });
  return ok(out);
}
