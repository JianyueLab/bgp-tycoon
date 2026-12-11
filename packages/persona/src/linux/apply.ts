import type { KernelStatic, Policy, RunningConfig } from "@bgp-tycoon/net";
import { compileBird, compileBirdWhere, type BirdConfig, type ProtocolInfo } from "./bird/compile.ts";
import type { Diagnostic, IncludeSource } from "./bird/lexer.ts";
import { formatDate, gameDate, type ShellClock } from "./clock.ts";
import { appendLog, BIRD_CONF, BIRD_LOG, filesIn, NETWORKD_DIR, RUN_BIRD_CONF, RUN_BIRD_DISABLED, RUN_BIRD_INCLUDE_DIR, RUN_BIRD_SINCE, RUN_NETWORKD_DIR, type Files } from "./fs.ts";
import { hostnameOf, type Effect, type LinuxHost } from "./host.ts";
import { compileNetworkd, formatNetworkdDiag } from "./networkd.ts";
import type { NetView } from "./netview.ts";

export const BIRD_VERSION = "2.15";
export const BIRD_READY = `BIRD ${BIRD_VERSION} ready.`;

/** systemd-networkd's files in `dir`: `.netdev` and `.network`. */
const networkFiles = (fs: Files, dir: string): { path: string; text: string }[] => [...filesIn(fs, dir, ".netdev"), ...filesIn(fs, dir, ".network")].map((path) => ({ path, text: fs[path]! }));

/**
 * The applied BIRD configuration as files at their original paths: `bird.conf` and every file it included, from the
 * `/run` snapshot, so a later recompile never sees edits made after `birdc configure`.
 */
function appliedBirdSource(fs: Files): IncludeSource {
  const files: Files = { [BIRD_CONF]: fs[RUN_BIRD_CONF]! };
  for (const [k, text] of Object.entries(fs)) {
    if (k.startsWith(`${RUN_BIRD_INCLUDE_DIR}/`)) files[k.slice(RUN_BIRD_INCLUDE_DIR.length)] = text;
  }
  return { path: BIRD_CONF, files };
}

export interface Disabled {
  name: string;
  message: string;
}

export function disabledProtocols(fs: Files): Disabled[] {
  return (fs[RUN_BIRD_DISABLED] ?? "")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name, ...rest] = line.split("\t");
      return { name: name!, message: rest.join("\t") };
    });
}

export function setDisabled(fs: Files, list: readonly Disabled[]): void {
  if (list.length === 0) delete fs[RUN_BIRD_DISABLED];
  else fs[RUN_BIRD_DISABLED] = list.map((d) => (d.message === "" ? d.name : `${d.name}\t${d.message}`)).join("\n") + "\n";
}

/** The Since column (Resolution 24): restarted today at 09:00:00, on an earlier day by date, never: 00:00:00. */
export function sinceOf(fs: Files, clock: ShellClock, name: string): string {
  let day: number | null = null;
  for (const line of (fs[RUN_BIRD_SINCE] ?? "").split("\n")) {
    const [who, d] = line.split(" ");
    if ((who === "*" || who === name) && d !== undefined) day = Math.max(day ?? 0, Number(d));
  }
  if (day === null) return "00:00:00";
  return day === clock.day ? "09:00:00" : formatDate(gameDate(day), "%F");
}

/** `name` (`*`: all of BIRD) (re)started on `day`. */
export function markSince(fs: Files, name: string, day: number): void {
  const kept = name === "*" ? [] : (fs[RUN_BIRD_SINCE] ?? "").split("\n").filter((l) => l !== "" && l.split(" ")[0] !== name);
  fs[RUN_BIRD_SINCE] = [...kept, `${name} ${day}`].join("\n") + "\n";
}

/**
 * `disable after error` (Resolution 22): BGP protocols with the option whose session now has an error — Bad peer AS
 * on either side, or a restart route limit taking it down — are listed in `/run/bird/disabled` with the error, and the
 * running config is rebuilt. Returns whether a protocol was disabled.
 */
export function disableAfterErrors(host: LinuxHost, net: NetView): boolean {
  const off = disabledProtocols(host.fs);
  const views = new Map(net.sessions().map((v) => [v.name, v]));
  const added: Disabled[] = [];
  for (const s of host.applied?.bgp?.sessions ?? []) {
    if (!s.disableAfterError || s.disabled) continue;
    const v = views.get(s.name);
    if (v?.badPeerAs || v?.holdTimer || v?.limit?.action === "restart") added.push({ name: s.name, message: v.info });
  }
  if (added.length === 0) return false;
  setDisabled(host.fs, [...off, ...added]);
  host.applied = assemble(host, host.applied!.interfaces);
  return true;
}

/** Interface names BIRD can match (the compiler adds `lo`): the ports, then networkd's bonds and VLANs. */
const birdIfaceNames = (host: LinuxHost, interfaces: RunningConfig["interfaces"]): string[] => [...host.ifaces, ...interfaces.filter((i) => i.vlan || i.bond).map((i) => i.name)];

/** The compile context of the running BIRD: applied interfaces, its router id, the protocols it runs disabled. */
const runningContext = (host: LinuxHost, interfaces: RunningConfig["interfaces"]) => ({
  ifaces: birdIfaceNames(host, interfaces),
  interfaces,
  runningRouterId: host.applied?.routerId,
  disabled: disabledProtocols(host.fs).map((d) => d.name),
});

/** Interface → the applied `.network` file configuring it (shown by `networkctl status`). */
export function appliedNetworkFiles(host: LinuxHost): Record<string, string> {
  const res = compileNetworkd(networkFiles(host.fs, RUN_NETWORKD_DIR), host.ifaces);
  if (!res.ok) return {};
  // Show the /etc path the snapshot came from.
  return Object.fromEntries(Object.entries(res.files).map(([iface, path]) => [iface, `${NETWORKD_DIR}${path.slice(RUN_NETWORKD_DIR.length)}`]));
}

/**
 * The running BIRD configuration: the `/run` snapshot compiled against the applied interfaces. A networkd reload can
 * leave no IPv4 address for the default router id; BIRD keeps running with the id it has, and so does this.
 */
export function appliedBird(host: LinuxHost): BirdConfig | null {
  const text = host.fs[RUN_BIRD_CONF];
  if (text === undefined) return null;
  const res = compileBird(text, runningContext(host, host.applied?.interfaces ?? []), appliedBirdSource(host.fs));
  return res.ok ? res.config : null;
}

/** `birdc show route where COND` against the running configuration; null when BIRD runs no configuration. */
export function appliedBirdWhere(host: LinuxHost, cond: string): { ok: true; policy: Policy } | { ok: false; error: Diagnostic } | null {
  const text = host.fs[RUN_BIRD_CONF];
  if (text === undefined) return null;
  return compileBirdWhere(text, runningContext(host, host.applied?.interfaces ?? []), appliedBirdSource(host.fs), cond);
}

/**
 * Running config for `interfaces` plus the BIRD snapshot under `/run`. The BIRD half is recompiled against the
 * interfaces (router id default, `protocol direct` prefixes); if that fails the previous BIRD half is kept, as BIRD
 * keeps running.
 */
function assemble(host: LinuxHost, interfaces: RunningConfig["interfaces"], kernelRoutes: readonly KernelStatic[] = host.applied?.kernelRoutes ?? []): RunningConfig {
  const prev = host.applied;
  let bird: Omit<RunningConfig, "hostname" | "interfaces"> = {
    routerId: prev?.routerId ?? 0,
    statics: prev?.statics ?? [],
    ospf: prev?.ospf ?? [],
    bgp: prev?.bgp ?? null,
    originate: prev?.originate ?? [],
    originateOspf: prev?.originateOspf ?? false,
    ...(prev?.roaTables && { roaTables: prev.roaTables }),
    ...(prev?.rpki && { rpki: prev.rpki }),
    ...(prev?.kernel && { kernel: prev.kernel }),
    ...(prev?.device !== undefined && { device: prev.device }),
  };
  const text = host.fs[RUN_BIRD_CONF];
  if (text !== undefined) {
    const res = compileBird(text, runningContext(host, interfaces), appliedBirdSource(host.fs));
    if (res.ok) {
      const { routerId, statics, ospf, bgp, originate, originateOspf, kernel, device, roaTables, rpki } = res.config;
      bird = { routerId, statics, ospf, bgp, originate, originateOspf, kernel, device, ...(roaTables.length > 0 && { roaTables }), ...(rpki.length > 0 && { rpki }) };
    }
  } else {
    const v4 = interfaces.flatMap((i) => i.addrs.map((a) => a.addr)).filter((a): a is number => typeof a === "number");
    bird.routerId = v4.length > 0 ? Math.min(...v4) : 0;
  }
  return { hostname: hostnameOf(host.fs), interfaces, ...bird, ...(kernelRoutes.length > 0 && { kernelRoutes: [...kernelRoutes] }) };
}

export interface ApplyResult {
  ok: boolean;
  out: string[];
}

/** `networkctl reload`: compile `/etc/systemd/network/*.network`; on success snapshot them and apply. */
export function networkdReload(host: LinuxHost, effects: Effect[]): ApplyResult {
  const files = networkFiles(host.fs, NETWORKD_DIR);
  const res = compileNetworkd(files, host.ifaces);
  if (!res.ok) {
    return { ok: false, out: [...res.errors.map(formatNetworkdDiag), "Configuration not reloaded; the previous network configuration is still active."] };
  }
  for (const path of [...filesIn(host.fs, RUN_NETWORKD_DIR, ".netdev"), ...filesIn(host.fs, RUN_NETWORKD_DIR, ".network")]) delete host.fs[path];
  for (const f of files) host.fs[`${RUN_NETWORKD_DIR}/${f.path.slice(NETWORKD_DIR.length + 1)}`] = f.text;
  host.applied = assemble(host, res.interfaces, res.routes);
  effects.push({ kind: "applied", what: "networkd" });
  return { ok: true, out: [] };
}

/** Protocols a route limit disabled, which the next successful `birdc configure` enables. */
export const limitDisabled = (net: NetView): string[] => net.sessions().flatMap((s) => (s.limit?.action === "disable" ? [s.name] : []));

/** BIRD routes reach the FIB only through a kernel protocol (Resolution 16). */
export const KERNEL_WARNING = "<WARN> Warning: no kernel protocol, routes are not exported to the kernel";

/** BGP or OSPF runs, but no kernel protocol exports their routes. */
const kernelMissing = (protocols: readonly ProtocolInfo[]): boolean => protocols.some((p) => p.proto === "BGP" || p.proto === "OSPF") && !protocols.some((p) => p.proto === "Kernel");

/** The warning the applied BIRD configuration deserves on load, if any. */
export function kernelWarning(host: LinuxHost): string | null {
  const b = appliedBird(host);
  return b && kernelMissing(b.protocols) ? KERNEL_WARNING : null;
}

/** The running config with its BIRD half compiled again from the `/run` snapshot (saves from older versions). */
export function rebuildBird(host: LinuxHost): RunningConfig | null {
  return host.applied && assemble(host, host.applied.interfaces);
}

/**
 * `birdc configure [check]`: compile `/etc/bird/bird.conf`; on success snapshot and apply, otherwise keep the old one.
 * `disabled`: protocols a route limit disabled. Like BIRD 2.15 (nest/proto.c `proto_reconfigure` returns 0 for a down
 * protocol, `protos_commit` restarts it), any successful configure, changed or not, enables those still configured.
 */
export function birdConfigure(host: LinuxHost, effects: Effect[], check: boolean, disabled: readonly string[] = [], fresh = false): ApplyResult {
  const out = [BIRD_READY, `Reading configuration from ${BIRD_CONF}`];
  const text = host.fs[BIRD_CONF];
  if (text === undefined) {
    const msg = `Unable to open configuration file ${BIRD_CONF}: No such file or directory`;
    appendLog(host.fs, BIRD_LOG, [`<ERR> ${msg}`]);
    return { ok: false, out: [...out, msg] };
  }
  const res = compileBird(text, { ifaces: birdIfaceNames(host, host.applied?.interfaces ?? []), interfaces: host.applied?.interfaces ?? [] }, { path: BIRD_CONF, files: host.fs });
  if (!res.ok) {
    const e = res.error;
    const line = `${e.file ?? BIRD_CONF}:${e.line}:${e.col} ${e.message}`;
    appendLog(host.fs, BIRD_LOG, [`<ERR> ${line}`]);
    return { ok: false, out: [...out, line] };
  }
  if (check) return { ok: true, out: [...out, "Configuration OK"] };
  const fileDisabled = disabledProtocols(host.fs).map((d) => d.name);
  const included = res.included.map((path) => [`${RUN_BIRD_INCLUDE_DIR}${path}`, host.fs[path]!] as const);
  host.fs[RUN_BIRD_CONF] = text;
  for (const k of Object.keys(host.fs)) if (k.startsWith(`${RUN_BIRD_INCLUDE_DIR}/`)) delete host.fs[k];
  for (const [k, t] of included) host.fs[k] = t;
  // BIRD 2.15 restarts every protocol whose `disabled` differs from the config, so a configure enables them all.
  delete host.fs[RUN_BIRD_DISABLED];
  // The interfaces stay as networkd last applied them; a host set up without a networkd snapshot keeps its own.
  host.applied = assemble(host, host.applied?.interfaces ?? []);
  const enabled = [...new Set([...disabled, ...fileDisabled])].filter((name) => res.config.protocols.some((p) => p.name === name));
  const warn = kernelMissing(res.config.protocols) ? [KERNEL_WARNING] : [];
  // `fresh`: a daemon just started reads the file once, with no reconfiguration and nothing to enable.
  appendLog(host.fs, BIRD_LOG, fresh ? warn : ["<INFO> Reconfiguring", ...enabled.map((name) => `<INFO> Enabling protocol ${name}`), "<INFO> Reconfigured", ...warn]);
  effects.push({ kind: "applied", what: "bird" });
  for (const proto of enabled.filter((name) => disabled.includes(name))) effects.push({ kind: "enable", proto });
  return { ok: true, out: [...out, "Reconfigured"] };
}

/**
 * `systemctl restart bird` (Resolution 25): `birdc configure` on a fresh daemon — every disabled protocol enabled,
 * every BGP session restarted, Since reset for all. A file that does not compile fails like `reload` and keeps BIRD.
 */
export function birdRestart(host: LinuxHost, effects: Effect[], day: number, limitOff: readonly string[]): ApplyResult {
  const check = birdConfigure(host, effects, true);
  if (!check.ok) return check;
  appendLog(host.fs, BIRD_LOG, ["<INFO> Shutting down", "<FATAL> Shutdown completed"]);
  const res = birdConfigure(host, effects, false, limitOff, true);
  appendLog(host.fs, BIRD_LOG, ["<INFO> Started"]);
  markSince(host.fs, "*", day);
  for (const s of host.applied?.bgp?.sessions ?? []) effects.push({ kind: "clearBgp", proto: s.name });
  return res;
}
