import type { Policy, RunningConfig } from "@bgp-tycoon/net";
import { compileBird, compileBirdWhere, type BirdConfig } from "./bird/compile.ts";
import type { Diagnostic, IncludeSource } from "./bird/lexer.ts";
import { appendLog, BIRD_CONF, BIRD_LOG, filesIn, NETWORKD_DIR, RUN_BIRD_CONF, RUN_BIRD_INCLUDE_DIR, RUN_NETWORKD_DIR, type Files } from "./fs.ts";
import { hostnameOf, type Effect, type LinuxHost } from "./host.ts";
import { compileNetworkd, formatNetworkdDiag } from "./networkd.ts";
import type { NetView } from "./netview.ts";

export const BIRD_VERSION = "2.15";
export const BIRD_READY = `BIRD ${BIRD_VERSION} ready.`;

const networkFiles = (fs: Files, dir: string): { path: string; text: string }[] => filesIn(fs, dir, ".network").map((path) => ({ path, text: fs[path]! }));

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
  const res = compileBird(text, { ifaces: host.ifaces, interfaces: host.applied?.interfaces ?? [], runningRouterId: host.applied?.routerId }, appliedBirdSource(host.fs));
  return res.ok ? res.config : null;
}

/** `birdc show route where COND` against the running configuration; null when BIRD runs no configuration. */
export function appliedBirdWhere(host: LinuxHost, cond: string): { ok: true; policy: Policy } | { ok: false; error: Diagnostic } | null {
  const text = host.fs[RUN_BIRD_CONF];
  if (text === undefined) return null;
  return compileBirdWhere(text, { ifaces: host.ifaces, interfaces: host.applied?.interfaces ?? [], runningRouterId: host.applied?.routerId }, appliedBirdSource(host.fs), cond);
}

/**
 * Running config for `interfaces` plus the BIRD snapshot under `/run`. The BIRD half is recompiled against the
 * interfaces (router id default, `protocol direct` prefixes); if that fails the previous BIRD half is kept, as BIRD
 * keeps running.
 */
function assemble(host: LinuxHost, interfaces: RunningConfig["interfaces"]): RunningConfig {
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
  };
  const text = host.fs[RUN_BIRD_CONF];
  if (text !== undefined) {
    const res = compileBird(text, { ifaces: host.ifaces, interfaces, runningRouterId: prev?.routerId }, appliedBirdSource(host.fs));
    if (res.ok) {
      const { routerId, statics, ospf, bgp, originate, originateOspf, roaTables, rpki } = res.config;
      bird = { routerId, statics, ospf, bgp, originate, originateOspf, ...(roaTables.length > 0 && { roaTables }), ...(rpki.length > 0 && { rpki }) };
    }
  } else {
    const v4 = interfaces.flatMap((i) => i.addrs.map((a) => a.addr)).filter((a): a is number => typeof a === "number");
    bird.routerId = v4.length > 0 ? Math.min(...v4) : 0;
  }
  return { hostname: hostnameOf(host.fs), interfaces, ...bird };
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
  for (const path of filesIn(host.fs, RUN_NETWORKD_DIR, ".network")) delete host.fs[path];
  for (const f of files) host.fs[`${RUN_NETWORKD_DIR}/${f.path.slice(NETWORKD_DIR.length + 1)}`] = f.text;
  host.applied = assemble(host, res.interfaces);
  effects.push({ kind: "applied", what: "networkd" });
  return { ok: true, out: [] };
}

/** Protocols a route limit disabled, which the next successful `birdc configure` enables. */
export const limitDisabled = (net: NetView): string[] => net.sessions().flatMap((s) => (s.limit?.action === "disable" ? [s.name] : []));

/**
 * `birdc configure [check]`: compile `/etc/bird/bird.conf`; on success snapshot and apply, otherwise keep the old one.
 * `disabled`: protocols a route limit disabled. Like BIRD 2.15 (nest/proto.c `proto_reconfigure` returns 0 for a down
 * protocol, `protos_commit` restarts it), any successful configure, changed or not, enables those still configured.
 */
export function birdConfigure(host: LinuxHost, effects: Effect[], check: boolean, disabled: readonly string[] = []): ApplyResult {
  const out = [BIRD_READY, `Reading configuration from ${BIRD_CONF}`];
  const text = host.fs[BIRD_CONF];
  if (text === undefined) {
    const msg = `Unable to open configuration file ${BIRD_CONF}: No such file or directory`;
    appendLog(host.fs, BIRD_LOG, [`<ERR> ${msg}`]);
    return { ok: false, out: [...out, msg] };
  }
  const res = compileBird(text, { ifaces: host.ifaces, interfaces: host.applied?.interfaces ?? [] }, { path: BIRD_CONF, files: host.fs });
  if (!res.ok) {
    const e = res.error;
    const line = `${e.file ?? BIRD_CONF}:${e.line}:${e.col} ${e.message}`;
    appendLog(host.fs, BIRD_LOG, [`<ERR> ${line}`]);
    return { ok: false, out: [...out, line] };
  }
  if (check) return { ok: true, out: [...out, "Configuration OK"] };
  const included = res.included.map((path) => [`${RUN_BIRD_INCLUDE_DIR}${path}`, host.fs[path]!] as const);
  host.fs[RUN_BIRD_CONF] = text;
  for (const k of Object.keys(host.fs)) if (k.startsWith(`${RUN_BIRD_INCLUDE_DIR}/`)) delete host.fs[k];
  for (const [k, t] of included) host.fs[k] = t;
  // The interfaces stay as networkd last applied them; a host set up without a networkd snapshot keeps its own.
  host.applied = assemble(host, host.applied?.interfaces ?? []);
  const enabled = disabled.filter((name) => res.config.protocols.some((p) => p.name === name));
  appendLog(host.fs, BIRD_LOG, ["<INFO> Reconfiguring", ...enabled.map((name) => `<INFO> Enabling protocol ${name}`), "<INFO> Reconfigured"]);
  effects.push({ kind: "applied", what: "bird" });
  for (const proto of enabled) effects.push({ kind: "enable", proto });
  return { ok: true, out: [...out, "Reconfigured"] };
}
