/** DCIM drawings: rack elevation (U1 at the bottom), device front panel, patch panel and compact port strips. */
import { DEVICE_MODELS, portSpec, type DcDevice, type DcState, type End, type Panel, type Rack } from "@bgp-tycoon/game/dc";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useT } from "../../i18n.tsx";
import { cablesAt, linkText, portLink, type DcLink } from "./model.ts";

export const U_PX = 14;

/** What a drag carries (`dev`: a device out of its rack, going back in); drop targets carry `data-drop` with a `Drop` as JSON. */
export type DragPayload = { kind: "device"; model: DcDevice["model"]; dev?: string } | { kind: "end"; end: End };
export type Drop = { kind: "u"; rack: string; u: number } | { kind: "end"; end: End };
export type StartDrag = (e: ReactPointerEvent, payload: DragPayload) => void;

/** What the details pane shows. */
export type Selection = { kind: "port"; dev: string; port: string } | { kind: "psu"; dev: string; psu: number } | { kind: "panel"; panel: string; port: number };

export const sameSelection = (a: Selection | null, b: Selection) => JSON.stringify(a) === JSON.stringify(b);

interface PortProps {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  name: string;
  /** Device ports: link up, down, or no cable; panel ports: cabled or empty. */
  state: "up" | "down" | "empty" | "cabled";
  optic: boolean;
  extra?: string;
  title: string;
  end: End;
  selected: boolean;
  onStartDrag: StartDrag;
  onSelect: () => void;
}

function Port({ x, y, w, h, label, name, state, optic, extra = "", title, end, selected, onStartDrag, onSelect }: PortProps) {
  return (
    <g
      className={`port ${state}${optic ? " optic" : ""}${selected ? " selected" : ""} ${extra}`}
      role="button"
      aria-label={name}
      aria-pressed={selected}
      tabIndex={0}
      data-drop={JSON.stringify({ kind: "end", end } satisfies Drop)}
      onPointerDown={(e) => onStartDrag(e, { kind: "end", end })}
      onClick={onSelect}
      onKeyDown={(e) => e.key === "Enter" && onSelect()}
    >
      <title>{title}</title>
      <rect x={x} y={y} width={w} height={h} className="port-cage" />
      {optic && <rect x={x + 3} y={y + 3} width={w - 6} height={h - 6} className="port-optic" />}
      <circle cx={x + w - 4} cy={y + 4} r={2.5} className="port-led" />
      <text x={x + w / 2} y={y + h + 9} textAnchor="middle" className="port-label">
        {label}
      </text>
    </g>
  );
}

interface DeviceProps {
  dc: DcState;
  links: readonly DcLink[];
  device: DcDevice;
  selection: Selection | null;
  onStartDrag: StartDrag;
  onSelect: (s: Selection) => void;
}

/** Ports in two rows (odd numbers on top), a gap before each change of port type. */
function portLayout(device: DcDevice, size: number) {
  let col = 0;
  let prevType: string | null = null;
  return device.ports.map((p, i) => {
    const type = portSpec(device.model, p.name)?.type ?? "";
    if (prevType !== null && type !== prevType && i % 2 === 0) col++;
    prevType = type;
    const pos = { p, type, x: col * (size + 6), row: i % 2 };
    if (i % 2 === 1) col++;
    return pos;
  });
}

function portState(dc: DcState, links: readonly DcLink[], dev: string, port: string): { state: PortProps["state"]; link: DcLink | null } {
  const link = portLink(dc, links, dev, port);
  if (link) return { state: link.up ? "up" : "down", link };
  return { state: cablesAt(dc, { kind: "port", dev, port }).length ? "down" : "empty", link: null };
}

/** One device's front: ports with optics and link LEDs, PSUs with their feeds. */
export function FrontPanel({ dc, links, device, selection, onStartDrag, onSelect }: DeviceProps) {
  const t = useT();
  const size = 26;
  const layout = portLayout(device, size);
  const portsW = Math.max(...layout.map((l) => l.x)) + size;
  const W = 90 + portsW + 20 + device.psus.length * 54;
  const H = 86;
  return (
    <svg className="front-panel" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group" aria-label={t("dcim.frontPanel", { dev: device.id })}>
      <rect x={1} y={1} width={W - 2} height={H - 2} className="chassis" />
      <text x={10} y={24} className="chassis-name">
        {device.id}
      </text>
      <text x={10} y={40} className="chassis-model">
        {device.model}
      </text>
      {layout.map(({ p, type, x, row }) => {
        const { state, link } = portState(dc, links, device.id, p.name);
        const sel: Selection = { kind: "port", dev: device.id, port: p.name };
        return (
          <Port
            key={p.name}
            x={90 + x}
            y={10 + row * (size + 14)}
            w={size}
            h={size - 4}
            label={p.name.replace(/^\D*(?:\d+\/)*/, "")}
            name={`${device.id} ${p.name}`}
            state={state}
            optic={p.optic !== null}
            extra={type === "QSFP28" ? "qsfp" : ""}
            title={t("dcim.portTitle", { port: `${device.id} ${p.name} (${type})`, optic: p.optic ?? t("dcim.noOptic"), link: state === "empty" ? t("dcim.noCable") : linkText(t, link) })}
            end={{ kind: "port", dev: device.id, port: p.name }}
            selected={sameSelection(selection, sel)}
            onStartDrag={onStartDrag}
            onSelect={() => onSelect(sel)}
          />
        );
      })}
      {device.psus.map((feed, i) => {
        const sel: Selection = { kind: "psu", dev: device.id, psu: i };
        const x = 90 + portsW + 20 + i * 54;
        return (
          <g
            key={i}
            className={`psu${feed ? ` feed-${feed}` : " unfed"}${sameSelection(selection, sel) ? " selected" : ""}`}
            role="button"
            aria-label={`${device.id} PSU ${i + 1}`}
            tabIndex={0}
            onClick={() => onSelect(sel)}
            onKeyDown={(e) => e.key === "Enter" && onSelect(sel)}
          >
            <title>{t(feed ? "dcim.psuFeed" : "dcim.psuUnfed", { psu: i + 1, feed: feed ?? "" })}</title>
            <rect x={x} y={14} width={46} height={58} className="psu-body" />
            <text x={x + 23} y={36} textAnchor="middle">
              PSU{i + 1}
            </text>
            <text x={x + 23} y={56} textAnchor="middle" className="psu-feed">
              {feed ?? "—"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** A device's ports at small size, as cable ends from another view. */
export function PortStrip({ dc, links, device, selection, onStartDrag, onSelect }: DeviceProps) {
  const t = useT();
  const size = 16;
  const layout = portLayout(device, size);
  const W = 40 + Math.max(...layout.map((l) => l.x)) + size + 4;
  return (
    <svg className="strip" viewBox={`0 0 ${W} 54`} width={W} height={54} role="group" aria-label={t("dcim.ports", { dev: device.id })}>
      <rect x={1} y={1} width={W - 2} height={52} className="chassis" />
      <text x={6} y={28} className="chassis-name small">
        {device.id}
      </text>
      {layout.map(({ p, x, row }) => {
        const { state, link } = portState(dc, links, device.id, p.name);
        const sel: Selection = { kind: "port", dev: device.id, port: p.name };
        return (
          <Port
            key={p.name}
            x={40 + x}
            y={4 + row * 24}
            w={size}
            h={13}
            label=""
            name={`${device.id} ${p.name}`}
            state={state}
            optic={p.optic !== null}
            title={t("dcim.portTitle", { port: `${device.id} ${p.name}`, optic: p.optic ?? t("dcim.noOptic"), link: state === "empty" ? t("dcim.noCable") : linkText(t, link) })}
            end={{ kind: "port", dev: device.id, port: p.name }}
            selected={sameSelection(selection, sel)}
            onStartDrag={onStartDrag}
            onSelect={() => onSelect(sel)}
          />
        );
      })}
    </svg>
  );
}

/** A patch panel: ports in two rows; cross-connect-fed ports are marked `XC`. `xcNames` names each cross-connect's far side. */
export function PanelStrip({ dc, panel, xcNames, selection, onStartDrag, onSelect }: { dc: DcState; panel: Panel; xcNames: Record<string, string>; selection: Selection | null; onStartDrag: StartDrag; onSelect: (s: Selection) => void }) {
  const t = useT();
  const size = 18;
  const perRow = Math.ceil(panel.ports / 2);
  // The ports start right of the panel's name (10 px bold, about 7 px a character).
  const x0 = Math.max(40, 12 + panel.id.length * 7);
  const W = x0 + perRow * (size + 4) + 4;
  return (
    <svg className="strip" viewBox={`0 0 ${W} 62`} width={W} height={62} role="group" aria-label={t("dcim.panel", { panel: panel.id })}>
      <rect x={1} y={1} width={W - 2} height={60} className="chassis panel" />
      <text x={6} y={34} className="chassis-name small">
        {panel.id}
      </text>
      {Array.from({ length: panel.ports }, (_, i) => {
        const port = i + 1;
        const end: End = { kind: "panel", panel: panel.id, port };
        const xc = dc.crossConnects.find((x) => x.panelPort?.panel === panel.id && x.panelPort.port === port);
        const cabled = cablesAt(dc, end).length;
        const sel: Selection = { kind: "panel", panel: panel.id, port };
        return (
          <Port
            key={port}
            x={x0 + (i % perRow) * (size + 4)}
            y={4 + Math.floor(i / perRow) * 29}
            w={size}
            h={16}
            label={String(port)}
            name={t("dcim.panelPort", { panel: panel.id, port })}
            state={cabled ? "cabled" : "empty"}
            optic={false}
            extra={xc ? "xc" : ""}
            title={t(xc ? "dcim.panelPortTitleXc" : "dcim.panelPortTitle", { panel: panel.id, port, xc: xc?.id ?? "", to: xc ? (xcNames[xc.to] ?? xc.to) : "", n: cabled })}
            end={end}
            selected={sameSelection(selection, sel)}
            onStartDrag={onStartDrag}
            onSelect={() => onSelect(sel)}
          />
        );
      })}
    </svg>
  );
}

/** Rack elevation, U1 at the bottom. Free U positions are drop targets for devices. */
export function Elevation({ dc, rack, links, onDevice }: { dc: DcState; rack: Rack; links: readonly DcLink[]; onDevice: (id: string) => void }) {
  const t = useT();
  const W = 200;
  const L = 30;
  const H = rack.units * U_PX;
  const devices = dc.devices.filter((d) => d.rack === rack.id && d.u !== null);
  const occupied = new Set(devices.flatMap((d) => Array.from({ length: DEVICE_MODELS[d.model].heightU }, (_, i) => d.u! + i)));
  const top = (u: number, h = 1) => (rack.units - (u + h - 1)) * U_PX;
  return (
    <svg className="elevation" viewBox={`0 0 ${L + W + 8} ${H + 8}`} width={L + W + 8} height={H + 8} role="group" aria-label={t("dcim.elevation", { rack: rack.name })}>
      <rect x={L - 4} y={0} width={W + 8} height={H + 8} className="rack-frame" />
      {Array.from({ length: rack.units }, (_, i) => {
        const u = i + 1;
        return (
          <g key={u}>
            <text x={L - 8} y={top(u) + 4 + U_PX - 3} textAnchor="end" className="u-label">
              {u}
            </text>
            {!occupied.has(u) && <rect x={L} y={top(u) + 4} width={W} height={U_PX - 1} className="slot" aria-label={t("dcim.freeU", { u })} data-drop={JSON.stringify({ kind: "u", rack: rack.id, u } satisfies Drop)} />}
          </g>
        );
      })}
      {devices.map((d) => {
        const h = DEVICE_MODELS[d.model].heightU;
        const lit = d.ports.filter((p) => portLink(dc, links, d.id, p.name)?.up).length;
        const cabled = d.ports.filter((p) => cablesAt(dc, { kind: "port", dev: d.id, port: p.name }).length).length;
        return (
          <g key={d.id} className="rack-device" role="button" tabIndex={0} aria-label={`${d.id} U${d.u}`} onClick={() => onDevice(d.id)} onKeyDown={(e) => e.key === "Enter" && onDevice(d.id)}>
            <title>{t("dcim.deviceTitle", { dev: d.id, model: d.model, u: d.u ?? 0, lit, cabled })}</title>
            <rect x={L} y={top(d.u!, h) + 4} width={W} height={h * U_PX - 1} className="device-body" />
            <text x={L + 6} y={top(d.u!, h) + 4 + U_PX - 3}>
              {d.id} · {d.model}
            </text>
            <text x={L + W - 6} y={top(d.u!, h) + 4 + U_PX - 3} textAnchor="end" className={lit < cabled ? "warn" : "ok"}>
              {lit}/{cabled}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
