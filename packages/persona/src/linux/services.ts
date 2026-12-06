import { afOf, formatIp } from "@bgp-tycoon/net";
import { appliedNetworkFiles, birdConfigure, limitDisabled, networkdReload } from "./apply.ts";
import { BIRD_LOG, type Files } from "./fs.ts";
import { fail, ok, type CommandCtx, type CommandOut } from "./host.ts";
import { linkLocal, type IfaceView } from "./netview.ts";

interface LinkRow {
  idx: number;
  name: string;
  type: "loopback" | "ether";
  oper: string;
  setup: "configured" | "unmanaged";
  view: IfaceView | undefined;
}

function linkRows(ctx: CommandCtx): LinkRow[] {
  const views = new Map(ctx.net.ifaces().map((v) => [v.name, v]));
  const managed = new Set(ctx.host.applied?.interfaces.map((i) => i.name) ?? []);
  const operOf = (v: IfaceView | undefined, loopback: boolean): string => {
    if (loopback) return v && v.addrs.length > 0 ? "routable" : "carrier";
    if (!v?.admin) return "off";
    if (!v.oper) return "no-carrier";
    return v.addrs.length > 0 ? "routable" : "carrier";
  };
  return ["lo", ...ctx.host.ifaces].map((name, i) => ({
    idx: i + 1,
    name,
    type: name === "lo" ? "loopback" : "ether",
    oper: operOf(views.get(name), name === "lo"),
    setup: managed.has(name) ? "configured" : "unmanaged",
    view: views.get(name),
  }));
}

function table(header: string[], rows: string[][]): string[] {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const fmt = (r: string[]): string => r.map((c, i) => (i === 0 ? c.padStart(widths[i]!) : c.padEnd(widths[i]!))).join(" ").trimEnd();
  return [fmt(header), ...rows.map(fmt)];
}

function linkStatus(row: LinkRow, networkFile: string | undefined): string[] {
  const ll = row.name !== "lo" && row.view?.oper ? [{ addr: linkLocal(row.view.mac), len: 64 }] : [];
  const addrs = [...(row.name === "lo" ? [{ addr: 0x7f000001, len: 8 }] : []), ...(row.view?.addrs ?? []), ...(row.name === "lo" ? [{ addr: 1n, len: 128 }] : []), ...ll].sort(
    (a, b) => afOf(a.addr) - afOf(b.addr),
  );
  const out = [
    `● ${row.idx}: ${row.name}`,
    ...(networkFile ? [`         Network File: ${networkFile}`] : []),
    `                 Type: ${row.type}`,
    `                State: ${row.oper} (${row.setup})`,
    `                  MTU: ${row.name === "lo" ? 65536 : (row.view?.mtu ?? 1500)}`,
  ];
  addrs.forEach((a, i) => out.push(`${i === 0 ? "              Address:" : "                      "} ${formatIp(a.addr)}/${a.len}`));
  return out;
}

/** `networkctl [list]`, `networkctl status [IFACE…]`, `networkctl reload`. */
export function networkctl(args: string[], ctx: CommandCtx): CommandOut {
  const [verb = "list", ...rest] = args;
  const rows = linkRows(ctx);
  if (verb === "list") {
    const shown = rest.length > 0 ? rows.filter((r) => rest.includes(r.name)) : rows;
    return ok([
      ...table(
        ["IDX", "LINK", "TYPE", "OPERATIONAL", "SETUP"],
        shown.map((r) => [String(r.idx), r.name, r.type, r.oper, r.setup]),
      ),
      "",
      `${shown.length} links listed.`,
    ]);
  }
  if (verb === "status") {
    const missing = rest.find((n) => !rows.some((r) => r.name === n));
    if (missing) return fail([`Interface "${missing}" not found.`]);
    const shown = rest.length > 0 ? rows.filter((r) => rest.includes(r.name)) : rows;
    const files = appliedNetworkFiles(ctx.host);
    return ok(shown.flatMap((r, i) => [...(i > 0 ? [""] : []), ...linkStatus(r, files[r.name])]));
  }
  if (verb === "reload") {
    const res = networkdReload(ctx.host, ctx.effects);
    return res.ok ? ok(res.out) : fail(res.out);
  }
  if (["up", "down", "renew", "reconfigure", "forcerenew", "delete", "edit", "cat"].includes(verb)) {
    return fail([`networkctl ${verb} is not supported by the game; edit /etc/systemd/network and run networkctl reload`]);
  }
  return fail([`Unknown command verb '${verb}'.`]);
}

const UNITS = new Map<string, { name: string; description: string; log: string | null }>([
  ["bird", { name: "bird.service", description: "BIRD Internet Routing Daemon", log: BIRD_LOG }],
  ["systemd-networkd", { name: "systemd-networkd.service", description: "Network Configuration", log: null }],
]);

/** Unit names as systemctl completes them. */
export const UNIT_NAMES: readonly string[] = [...UNITS.values()].map((u) => u.name);

function unitStatus(fs: Files, unit: string): string[] {
  const u = UNITS.get(unit)!;
  const log = u.log ? (fs[u.log] ?? "").replace(/\n$/, "").split("\n").filter(Boolean).slice(-5) : [];
  return [
    `● ${u.name} - ${u.description}`,
    `     Loaded: loaded (/lib/systemd/system/${u.name}; enabled; preset: enabled)`,
    "     Active: active (running)",
    ...(log.length > 0 ? ["", ...log] : []),
  ];
}

/** `systemctl status UNIT`; reload/restart are added with the apply logic. */
export function systemctl(args: string[], ctx: CommandCtx): CommandOut {
  const [verb, unitArg] = args;
  if (verb === undefined) return fail(["systemctl: listing units is not supported by the game; try systemctl status bird"]);
  if (unitArg === undefined) return fail([`Too few arguments.`]);
  const unit = unitArg.replace(/\.service$/, "");
  if (!UNITS.has(unit)) return fail([`Unit ${unit}.service could not be found.`]);
  if (verb === "status") return ok(unitStatus(ctx.host.fs, unit));
  if (verb === "reload" || verb === "restart" || verb === "reload-or-restart" || verb === "try-restart") {
    if (unit === "systemd-networkd") {
      const res = networkdReload(ctx.host, ctx.effects);
      return res.ok ? ok(res.out) : fail(res.out);
    }
    const res = birdConfigure(ctx.host, ctx.effects, false, limitDisabled(ctx.net));
    if (res.ok) return ok();
    return fail([
      `Job for bird.service failed because the control process exited with error code.`,
      `See "systemctl status bird.service" for details.`,
    ]);
  }
  return fail([`systemctl ${verb}: not supported by the game`]);
}
