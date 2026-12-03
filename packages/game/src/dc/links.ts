/** Link resolution over the cable graph (plan decision 3). */
import { CONNECTOR_LOSS_DB, LOS_DBM, OPTICS, type OpticSpec } from "./catalogue.ts";
import type { Cable, DcState, End } from "./types.ts";

export type LinkReason = "no cable" | "no optic" | "optic mismatch" | "wrong fibre" | "unpowered" | "admin down" | "low light";

export interface LinkState {
  up: boolean;
  reason: LinkReason | null;
  rxDbm: number;
}

export interface ResolvedPath {
  /** Far end: a device port, or a cross-connect provider (`to`). */
  far: { kind: "port"; dev: string; port: string } | { kind: "xc"; xc: string; to: string };
  cables: Cable[];
  /** Panel and cross-connect hops passed through. */
  hops: number;
}

export interface LinkOptions {
  /** Devices with at least one PSU on a live feed (from `settlePower`). */
  powered: ReadonlySet<string>;
  /** Interface admin state from the device config; defaults to up. */
  adminUp?: (dev: string, port: string) => boolean;
  /**
   * Whether the provider behind cross-connect `to` (reached from `dev`'s `port`) sends light; defaults to yes.
   * A provider port shut for maintenance, or a far end that is down, leaves the near end at loss of light.
   */
  farLit?: (to: string, dev: string, port: string) => boolean;
}

export const endKey = (e: End): string => (e.kind === "port" ? `${e.dev}:${e.port}` : e.kind === "panel" ? `panel:${e.panel}:${e.port}` : `xc:${e.xc}`);

/** Order-independent key of a link between two far ends (`dev:port` or the xc's `to`). */
export const linkKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Walks from a device port through cables, panels and cross-connects; null when it ends nowhere. */
export function resolvePath(dc: DcState, dev: string, port: string): ResolvedPath | null {
  const byEnd = new Map<string, Cable[]>();
  for (const c of dc.cables) for (const e of [c.a, c.b]) byEnd.set(endKey(e), [...(byEnd.get(endKey(e)) ?? []), c]);
  const xcAtPanel = (panel: string, p: number) => dc.crossConnects.find((x) => x.panelPort?.panel === panel && x.panelPort.port === p);
  const cables: Cable[] = [];
  let at: End = { kind: "port", dev, port };
  let hops = 0;
  for (;;) {
    const prev = cables.at(-1);
    const next: Cable | undefined = (byEnd.get(endKey(at)) ?? []).find((c) => c !== prev);
    if (!next || cables.includes(next)) return null;
    cables.push(next);
    const other: End = endKey(next.a) === endKey(at) ? next.b : next.a;
    if (other.kind === "port") return { far: other, cables, hops };
    hops++;
    if (other.kind === "xc") {
      const x = dc.crossConnects.find((c) => c.id === other.xc);
      return x ? { far: { kind: "xc", xc: x.id, to: x.to }, cables, hops } : null;
    }
    const x = xcAtPanel(other.panel, other.port);
    if (x) return { far: { kind: "xc", xc: x.id, to: x.to }, cables, hops: hops + 1 };
    at = other;
  }
}

/** Received power for an optic over a path (plus `extraDb` of dirty patches); LOS when below the receiver's sensitivity. */
export function rxDbm(optic: OpticSpec, lengthM: number, hops: number, extraDb = 0): number {
  const rx = optic.txDbm - (optic.lossDbPerKm * lengthM) / 1000 - CONNECTOR_LOSS_DB * hops - extraDb;
  return rx < optic.minRxDbm ? LOS_DBM : Math.round(rx * 10) / 10;
}

const down = (reason: LinkReason): LinkState => ({ up: false, reason, rxDbm: LOS_DBM });

/** State of the link seen from one device port. Cross-connect far sides are present and matching. */
export function portLinkState(dc: DcState, dev: string, port: string, opts: LinkOptions): LinkState {
  const path = resolvePath(dc, dev, port);
  if (!path) return down("no cable");
  const portAt = (d: string, p: string) => dc.devices.find((x) => x.id === d)?.ports.find((x) => x.name === p);
  const opticAt = (d: string, p: string) => portAt(d, p)?.optic ?? null;
  const near = opticAt(dev, port);
  const far = path.far.kind === "port" ? opticAt(path.far.dev, path.far.port) : near;
  if (!near || !far) return down("no optic");
  const a = OPTICS[near];
  const b = OPTICS[far];
  if (a.family !== b.family || a.gbps !== b.gbps) return down("optic mismatch");
  if (path.cables.some((c) => c.fibre !== a.fibre)) return down("wrong fibre");
  const ends = path.far.kind === "port" ? [{ dev, port }, path.far] : [{ dev, port }];
  if (ends.some((e) => !opts.powered.has(e.dev))) return down("unpowered");
  if (ends.some((e) => !(opts.adminUp?.(e.dev, e.port) ?? true))) return down("admin down");
  // A failed optic sends and reads no light at all.
  if (portAt(dev, port)?.failed || (path.far.kind === "port" && portAt(path.far.dev, path.far.port)?.failed)) return { up: false, reason: "low light", rxDbm: LOS_DBM };
  if (path.far.kind === "xc" && !(opts.farLit?.(path.far.to, dev, port) ?? true)) return { up: false, reason: "low light", rxDbm: LOS_DBM };
  const rx = rxDbm(a, path.cables.reduce((s, c) => s + c.lengthM, 0), path.hops, path.cables.reduce((s, c) => s + (c.lossDb ?? 0), 0));
  return rx === LOS_DBM ? { up: false, reason: "low light", rxDbm: rx } : { up: true, reason: null, rxDbm: rx };
}

/** Every link that has a complete cable path, keyed by `linkKey`. */
export function linkStates(dc: DcState, opts: LinkOptions): Map<string, LinkState> {
  const out = new Map<string, LinkState>();
  for (const d of dc.devices)
    for (const p of d.ports) {
      const path = resolvePath(dc, d.id, p.name);
      if (!path) continue;
      const key = linkKey(`${d.id}:${p.name}`, path.far.kind === "port" ? `${path.far.dev}:${path.far.port}` : path.far.to);
      if (!out.has(key)) out.set(key, portLinkState(dc, d.id, p.name, opts));
    }
  return out;
}
