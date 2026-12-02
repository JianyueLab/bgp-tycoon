/** DCIM view helpers over the game's DC state: labels, link lookup per port and cable, action text. */
import { endKey, linkKey, resolvePath, type DcAction, type DcState, type End, type InventoryItem } from "@bgp-tycoon/game/dc";
import type { DcView } from "../../rpc.ts";

export type DcLink = DcView["links"][number];

export function endLabel(e: End): string {
  if (e.kind === "port") return `${e.dev} ${e.port}`;
  if (e.kind === "panel") return `${e.panel} port ${e.port}`;
  return `cross-connect ${e.xc}`;
}

export function itemLabel(item: InventoryItem): string {
  if (item.kind === "device") return item.model;
  if (item.kind === "optic") return item.optic;
  return `${item.fibre} patch cable, ${item.lengthM} m`;
}

export function describeAction(a: DcAction): string {
  switch (a.kind) {
    case "install":
      return `Install ${a.model} as ${a.dev} in ${a.rack} U${a.u}`;
    case "insertOptic":
      return `Insert ${a.optic} into ${a.dev} ${a.port}`;
    case "removeOptic":
      return `Remove the optic from ${a.dev} ${a.port}`;
    case "cable":
      return `Cable ${endLabel(a.a)} to ${endLabel(a.b)} (${a.fibre}, ${a.lengthM} m)`;
    case "uncable":
      return `Remove cable ${a.cable}`;
    case "power":
      return `Connect ${a.dev} PSU ${a.psu + 1} to ${a.feed ? `feed ${a.feed}` : "nothing"}`;
    case "crossConnect":
      return `Move cross-connect ${a.xc} to ${a.panelPort.panel} port ${a.panelPort.port}`;
    case "resetFeed":
      return `Reset feed ${a.feed} in ${a.rack}`;
  }
}

/** Link state of a device port's link, or null when the port has no complete cable path. */
export function portLink(dc: DcState, links: readonly DcLink[], dev: string, port: string): DcLink | null {
  const path = resolvePath(dc, dev, port);
  if (!path) return null;
  const key = linkKey(`${dev}:${port}`, path.far.kind === "port" ? `${path.far.dev}:${path.far.port}` : path.far.to);
  return links.find((l) => l.key === key) ?? null;
}

/** Where a device port's cable path ends: `r2 eth3`, or the cross-connect's provider. */
export function farEnd(dc: DcState, dev: string, port: string): string | null {
  const path = resolvePath(dc, dev, port);
  if (!path) return null;
  return path.far.kind === "port" ? `${path.far.dev} ${path.far.port}` : `${path.far.to} (${path.far.xc})`;
}

/** Each cable on a complete path between device ports or to a provider, with that link's state. */
export function cableLinks(dc: DcState, links: readonly DcLink[]): Map<string, DcLink> {
  const out = new Map<string, DcLink>();
  for (const d of dc.devices)
    for (const p of d.ports) {
      const link = portLink(dc, links, d.id, p.name);
      if (!link) continue;
      for (const c of resolvePath(dc, d.id, p.name)!.cables) out.set(c.id, link);
    }
  return out;
}

export const cablesAt = (dc: DcState, e: End) => dc.cables.filter((c) => endKey(c.a) === endKey(e) || endKey(c.b) === endKey(e));

/** The suggested name for a new router: the next free `rN`. */
export function nextDeviceId(dc: DcState): string {
  const used = new Set(dc.devices.map((d) => d.id));
  let n = 1;
  while (used.has(`r${n}`)) n++;
  return `r${n}`;
}

/** A cable id not in use yet. */
export function nextCableId(dc: DcState): string {
  const used = new Set(dc.cables.map((c) => c.id));
  let n = dc.cables.length + 1;
  while (used.has(`c${n}`)) n++;
  return `c${n}`;
}

/** Link badge text: `up, -2.1 dBm` or `down: wrong fibre, LOS`. */
export function linkText(link: DcLink | null): string {
  if (!link) return "no cable path";
  const rx = link.rxDbm <= -40 ? "LOS" : `${link.rxDbm.toFixed(1)} dBm`;
  return link.up ? `up, ${rx}` : `down: ${link.reason ?? "LOS"}, ${rx}`;
}
