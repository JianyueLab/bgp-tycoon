/** DCIM view helpers over the game's DC state: labels, link lookup per port and cable, action text. */
import { endKey, linkKey, resolvePath, type DcAction, type DcState, type End, type InventoryItem } from "@bgp-tycoon/game/dc";
import type { MessageKey } from "@bgp-tycoon/i18n";
import type { Translator } from "../../i18n.tsx";
import type { DcView } from "../../rpc.ts";

export type DcLink = DcView["links"][number];

export function endLabel(t: Translator, e: End): string {
  if (e.kind === "port") return `${e.dev} ${e.port}`;
  if (e.kind === "panel") return t("dcim.panelPort", { panel: e.panel, port: e.port });
  return t("dcim.xcEnd", { xc: e.xc });
}

export function itemLabel(t: Translator, item: InventoryItem): string {
  if (item.kind === "device") return item.model;
  if (item.kind === "optic") return item.optic;
  return t("dcim.patchCable", { fibre: item.fibre, length: item.lengthM });
}

export function describeAction(t: Translator, a: DcAction): string {
  switch (a.kind) {
    case "install":
      return t("dcim.do.install", { model: a.model, dev: a.dev, rack: a.rack, u: a.u });
    case "uninstall":
      return t("dcim.do.uninstall", { dev: a.dev });
    case "insertOptic":
      return t("dcim.do.insertOptic", { optic: a.optic, dev: a.dev, port: a.port });
    case "removeOptic":
      return t("dcim.do.removeOptic", { dev: a.dev, port: a.port });
    case "cable":
      return t("dcim.do.cable", { a: endLabel(t, a.a), b: endLabel(t, a.b), fibre: a.fibre, length: a.lengthM });
    case "uncable":
      return t("dcim.do.uncable", { cable: a.cable });
    case "power":
      return a.feed ? t("dcim.do.power", { dev: a.dev, psu: a.psu + 1, feed: a.feed }) : t("dcim.do.unpower", { dev: a.dev, psu: a.psu + 1 });
    case "crossConnect":
      return t("dcim.do.crossConnect", { xc: a.xc, panel: a.panelPort.panel, port: a.panelPort.port });
    case "resetFeed":
      return t("dcim.do.resetFeed", { feed: a.feed, rack: a.rack });
  }
}

/** Link state of a device port's link, or null when the port has no complete cable path. */
export function portLink(dc: DcState, links: readonly DcLink[], dev: string, port: string): DcLink | null {
  const path = resolvePath(dc, dev, port);
  if (!path) return null;
  const key = linkKey(`${dev}:${port}`, path.far.kind === "port" ? `${path.far.dev}:${path.far.port}` : path.far.to);
  return links.find((l) => l.key === key) ?? null;
}

/** Where a device port's cable path ends: `r2 eth3`, or the cross-connect's provider by name (`xcNames`). */
export function farEnd(dc: DcState, dev: string, port: string, xcNames: Record<string, string>): string | null {
  const path = resolvePath(dc, dev, port);
  if (!path) return null;
  return path.far.kind === "port" ? `${path.far.dev} ${path.far.port}` : `${xcNames[path.far.to] ?? path.far.to} (${path.far.xc})`;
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

/** The suggested name for a new router in datacenter `site`: the next free border router name, `brN.<site>`. */
export function nextDeviceId(dc: DcState, site: string): string {
  const used = new Set(dc.devices.map((d) => d.id));
  let n = 1;
  while (used.has(`br${n}.${site}`)) n++;
  return `br${n}.${site}`;
}

/** A cable id not in use yet. */
export function nextCableId(dc: DcState): string {
  const used = new Set(dc.cables.map((c) => c.id));
  let n = dc.cables.length + 1;
  while (used.has(`c${n}`)) n++;
  return `c${n}`;
}

const REASONS: Record<NonNullable<DcLink["reason"]>, MessageKey> = {
  "no cable": "dcim.reason.noCable",
  "no optic": "dcim.reason.noOptic",
  "optic mismatch": "dcim.reason.opticMismatch",
  "wrong fibre": "dcim.reason.wrongFibre",
  unpowered: "dcim.reason.unpowered",
  "admin down": "dcim.reason.adminDown",
  "low light": "dcim.reason.lowLight",
};

/** Link badge text: `up, -2.1 dBm` or `down: wrong fibre, LOS`. */
export function linkText(t: Translator, link: DcLink | null): string {
  if (!link) return t("dcim.link.none");
  const rx = link.rxDbm <= -40 ? "LOS" : `${link.rxDbm.toFixed(1)} dBm`;
  return link.up ? t("dcim.link.up", { rx }) : t("dcim.link.down", { reason: link.reason ? t(REASONS[link.reason]) : "LOS", rx });
}
