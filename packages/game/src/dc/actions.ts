/** Physical DC actions shared by DCIM (local) and remote hands (remote). Pure: return a new state. */
import { tx, type MessageKey, type Params, type Text } from "@bgp-tycoon/i18n";
import { DEVICE_MODELS, portSpec, OPTICS, type Fibre, type ModelId, type OpticId } from "./catalogue.ts";
import { endKey } from "./links.ts";
import { resetFeed } from "./power.ts";
import type { DcState, End, Feed, InventoryItem } from "./types.ts";

export type DcAction =
  | { kind: "install"; dev: string; model: ModelId; rack: string; u: number }
  | { kind: "uninstall"; dev: string }
  | { kind: "insertOptic"; dev: string; port: string; optic: OpticId }
  | { kind: "removeOptic"; dev: string; port: string }
  | { kind: "cable"; id: string; a: End; b: End; fibre: Fibre; lengthM: number }
  | { kind: "uncable"; cable: string }
  | { kind: "power"; dev: string; psu: number; feed: Feed | null }
  | { kind: "crossConnect"; xc: string; panelPort: { panel: string; port: number } }
  | { kind: "resetFeed"; rack: string; feed: Feed };

export type ActionResult = { ok: true; dc: DcState } | { ok: false; error: Text };

const sameItem = (a: InventoryItem, b: InventoryItem) => JSON.stringify(a) === JSON.stringify(b);

function take(dc: DcState, site: string, item: InventoryItem): DcState | null {
  const i = dc.inventory.findIndex((l) => l.dc === site && l.qty > 0 && sameItem(l.item, item));
  if (i < 0) return null;
  return { ...dc, inventory: dc.inventory.map((l, j) => (j === i ? { ...l, qty: l.qty - 1 } : l)).filter((l) => l.qty > 0) };
}

function put(dc: DcState, site: string, item: InventoryItem): DcState {
  const i = dc.inventory.findIndex((l) => l.dc === site && sameItem(l.item, item));
  if (i < 0) return { ...dc, inventory: [...dc.inventory, { dc: site, item, qty: 1 }] };
  return { ...dc, inventory: dc.inventory.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l)) };
}

/** Datacenter an end lives in, or null when it does not exist. */
export function endSite(dc: DcState, e: End): string | null {
  if (e.kind === "port") {
    const d = dc.devices.find((x) => x.id === e.dev);
    if (!d?.ports.some((p) => p.name === e.port)) return null;
    return dc.racks.find((r) => r.id === d.rack)?.dc ?? null;
  }
  if (e.kind === "panel") {
    const p = dc.panels.find((x) => x.id === e.panel);
    if (!p || e.port < 1 || e.port > p.ports) return null;
    return dc.racks.find((r) => r.id === p.rack)?.dc ?? null;
  }
  return dc.crossConnects.find((x) => x.id === e.xc)?.dc ?? null;
}

/** Datacenter an action happens in (decides local vs remote hands). */
export function actionSite(dc: DcState, a: DcAction): string | null {
  const rackDc = (rack: string | null | undefined) => dc.racks.find((r) => r.id === rack)?.dc ?? null;
  const devRack = (dev: string) => dc.devices.find((d) => d.id === dev)?.rack;
  switch (a.kind) {
    case "install":
    case "resetFeed":
      return rackDc(a.rack);
    case "insertOptic":
    case "removeOptic":
    case "power":
    case "uninstall":
      return rackDc(devRack(a.dev));
    case "cable":
      return endSite(dc, a.a);
    case "uncable": {
      const c = dc.cables.find((x) => x.id === a.cable);
      return c ? endSite(dc, c.a) : null;
    }
    case "crossConnect":
      return dc.crossConnects.find((x) => x.id === a.xc)?.dc ?? null;
  }
}

export function applyAction(dc: DcState, a: DcAction): ActionResult {
  const fail = (key: MessageKey, params?: Params): ActionResult => ({ ok: false, error: tx(key, params) });
  switch (a.kind) {
    case "install": {
      const rack = dc.racks.find((r) => r.id === a.rack);
      if (!rack) return fail("error.dc.noRack", { rack: a.rack });
      // A device coming back from the inventory keeps its own model.
      const existing = dc.devices.find((d) => d.id === a.dev);
      const h = DEVICE_MODELS[existing?.model ?? a.model].heightU;
      if (a.u < 1 || a.u + h - 1 > rack.units) return fail("error.dc.outside", { u: a.u, rack: rack.name });
      const clash = dc.devices.some((d) => d.rack === rack.id && d.u !== null && d.u < a.u + h && a.u < d.u + DEVICE_MODELS[d.model].heightU);
      if (clash) return fail("error.dc.occupied", { u: a.u, rack: rack.name });
      if (existing?.rack) return fail("error.dc.racked", { dev: a.dev });
      if (existing?.site !== undefined && existing.site !== rack.dc) return fail("error.dc.otherSite", { dev: a.dev, dc: existing.site });
      let next = dc;
      if (!existing) {
        const taken = take(dc, rack.dc, { kind: "device", model: a.model });
        if (!taken) return fail("error.dc.noStock", { item: a.model });
        next = { ...taken, devices: [...taken.devices, { id: a.dev, model: a.model, rack: null, u: null, psus: Array(DEVICE_MODELS[a.model].psus).fill(null), ports: DEVICE_MODELS[a.model].ports.map((p) => ({ name: p.name, optic: null })) }] };
      }
      return {
        ok: true,
        dc: {
          ...next,
          devices: next.devices.map((d) => {
            if (d.id !== a.dev) return d;
            const { site: _, ...rest } = d;
            return { ...rest, rack: rack.id, u: a.u };
          }),
        },
      };
    }
    case "uninstall": {
      const d = dc.devices.find((x) => x.id === a.dev);
      const rack = dc.racks.find((r) => r.id === d?.rack);
      if (!d || !rack) return fail("error.dc.notRacked", { dev: a.dev });
      const cabled = d.ports.filter((p) => dc.cables.some((c) => [c.a, c.b].some((e) => e.kind === "port" && e.dev === d.id && e.port === p.name))).map((p) => p.name);
      if (cabled.length) return fail("error.dc.uninstallCabled", { dev: d.id, ports: cabled.join(", ") });
      const plugged = d.psus.flatMap((f, i) => (f === null ? [] : [String(i + 1)]));
      if (plugged.length) return fail("error.dc.uninstallPowered", { dev: d.id, psus: plugged.join(", ") });
      // Optics stay in their ports; the device waits in this datacenter's inventory.
      return { ok: true, dc: { ...dc, devices: dc.devices.map((x) => (x.id === d.id ? { ...x, rack: null, u: null, site: rack.dc } : x)) } };
    }
    case "insertOptic": {
      const d = dc.devices.find((x) => x.id === a.dev);
      const spec = d && portSpec(d.model, a.port);
      if (!d || !spec) return fail("error.dc.noPort", { dev: a.dev, port: a.port });
      if (OPTICS[a.optic].port !== spec.type) return fail("error.dc.opticFit", { optic: a.optic, type: spec.type });
      if (d.ports.find((p) => p.name === a.port)?.optic) return fail("error.dc.hasOptic", { dev: a.dev, port: a.port });
      const site = actionSite(dc, a);
      const taken = site && take(dc, site, { kind: "optic", optic: a.optic });
      if (!taken) return fail("error.dc.noStock", { item: a.optic });
      return { ok: true, dc: { ...taken, devices: taken.devices.map((x) => (x.id === a.dev ? { ...x, ports: x.ports.map((p) => (p.name === a.port ? { ...p, optic: a.optic } : p)) } : x)) } };
    }
    case "removeOptic": {
      const old = dc.devices.find((x) => x.id === a.dev)?.ports.find((p) => p.name === a.port);
      const optic = old?.optic;
      const site = actionSite(dc, a);
      if (!optic || !site) return fail("error.dc.noOptic", { dev: a.dev, port: a.port });
      // A failed optic goes in the bin, not back on the shelf.
      const next = old?.failed ? dc : put(dc, site, { kind: "optic", optic });
      return { ok: true, dc: { ...next, devices: next.devices.map((x) => (x.id === a.dev ? { ...x, ports: x.ports.map((p) => (p.name === a.port ? { name: p.name, optic: null } : p)) } : x)) } };
    }
    case "cable": {
      const sa = endSite(dc, a.a);
      const sb = endSite(dc, a.b);
      if (!sa || !sb) return fail("error.dc.noEnd");
      if (sa !== sb) return fail("error.dc.endsApart");
      if (endKey(a.a) === endKey(a.b)) return fail("error.dc.endsSame");
      // Device ports and xc demarcs take one cable; panel ports one on each side.
      for (const e of [a.a, a.b]) {
        const used = dc.cables.filter((c) => endKey(c.a) === endKey(e) || endKey(c.b) === endKey(e)).length;
        const xcFed = e.kind === "panel" && dc.crossConnects.some((x) => x.panelPort?.panel === e.panel && x.panelPort.port === e.port);
        if (used >= (e.kind === "panel" && !xcFed ? 2 : 1)) return fail("error.dc.cabled", { end: endKey(e) });
      }
      if (dc.cables.some((c) => c.id === a.id)) return fail("error.dc.cableExists", { cable: a.id });
      const taken = take(dc, sa, { kind: "cable", fibre: a.fibre, lengthM: a.lengthM });
      if (!taken) return fail("error.dc.noCableStock", { length: a.lengthM, fibre: a.fibre });
      return { ok: true, dc: { ...taken, cables: [...taken.cables, { id: a.id, a: a.a, b: a.b, fibre: a.fibre, lengthM: a.lengthM }] } };
    }
    case "uncable": {
      const c = dc.cables.find((x) => x.id === a.cable);
      const site = actionSite(dc, a);
      if (!c || !site) return fail("error.dc.noCable", { cable: a.cable });
      const next = put(dc, site, { kind: "cable", fibre: c.fibre, lengthM: c.lengthM });
      return { ok: true, dc: { ...next, cables: next.cables.filter((x) => x.id !== a.cable) } };
    }
    case "power": {
      const d = dc.devices.find((x) => x.id === a.dev);
      if (!d?.rack) return fail("error.dc.notRacked", { dev: a.dev });
      if (a.psu < 0 || a.psu >= d.psus.length) return fail("error.dc.noPsu", { dev: a.dev, psu: a.psu + 1 });
      return { ok: true, dc: { ...dc, devices: dc.devices.map((x) => (x.id === a.dev ? { ...x, psus: x.psus.map((f, i) => (i === a.psu ? a.feed : f)) } : x)) } };
    }
    case "crossConnect": {
      const x = dc.crossConnects.find((c) => c.id === a.xc);
      const p = dc.panels.find((c) => c.id === a.panelPort.panel);
      if (!x) return fail("error.dc.noXc", { xc: a.xc });
      if (!p || a.panelPort.port < 1 || a.panelPort.port > p.ports) return fail("error.dc.noPanelPort");
      if (dc.crossConnects.some((c) => c.id !== x.id && c.panelPort?.panel === p.id && c.panelPort.port === a.panelPort.port)) return fail("error.dc.panelTaken");
      // The cross-connect takes the rear of the port: only one patch cable may stay on it.
      const end = endKey({ kind: "panel", panel: p.id, port: a.panelPort.port });
      if (dc.cables.filter((c) => endKey(c.a) === end || endKey(c.b) === end).length > 1) return fail("error.dc.patchedBoth", { panel: p.id, port: a.panelPort.port });
      return { ok: true, dc: { ...dc, crossConnects: dc.crossConnects.map((c) => (c.id === x.id ? { ...c, panelPort: a.panelPort } : c)) } };
    }
    case "resetFeed":
      return dc.racks.some((r) => r.id === a.rack) ? { ok: true, dc: resetFeed(dc, a.rack, a.feed) } : fail("error.dc.noRack", { rack: a.rack });
  }
}
