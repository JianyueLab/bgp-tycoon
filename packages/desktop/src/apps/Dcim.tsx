import { endKey, endSite, OPTICS, portSpec, type DcAction, type DcState, type End, type Feed } from "@bgp-tycoon/game/dc";
import { useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n.tsx";
import type { Client, DcView } from "../rpc.ts";
import { cableLinks, cablesAt, describeAction, endLabel, farEnd, itemLabel, linkText, nextCableId, nextDeviceId, portLink, type DcLink } from "./dcim/model.ts";
import { Elevation, FrontPanel, PanelStrip, PortStrip, type DragPayload, type Drop, type Selection, type StartDrag } from "./dcim/svg.tsx";
import { errorText, useLoad } from "./useLoad.ts";

type Dialog =
  | { kind: "install"; model: DragPayload & { kind: "device" }; rack: string; u: number; name: string }
  | { kind: "reinstall"; dev: string; model: DragPayload & { kind: "device" }; rack: string; u: number }
  | { kind: "uninstall"; dev: string; rack: string; u: number }
  | { kind: "cable"; a: End; b: End; cable: string };
type Status = { text: string; error: boolean };

/** Pixels a pointer must move before a press becomes a drag. */
const DRAG_START_PX = 4;

function LinkBadge({ link }: { link: DcLink | null }) {
  const t = useT();
  return <span className={`badge ${link ? (link.up ? "up" : "down") : "none"}`}>{linkText(t, link)}</span>;
}

/**
 * DCIM app: floor plan → rack elevation → device front panel, an inventory to drag devices from, a
 * details pane for the clicked port, PSU or panel port, the connection table and remote hands tickets.
 * `focus` (the Map's DCIM action) opens that device's front panel; a new `nav` opens it again.
 */
export function Dcim({ client, view, onHelp, focus, nav }: { client: Pick<Client, "dcView" | "dcAct">; view: unknown; onHelp: (slug: string, anchor?: string) => void; focus?: string | undefined; nav?: string | undefined }) {
  const t = useT();
  const { data, error, reload } = useLoad(() => client.dcView(), view);
  const [site, setSite] = useState<string | null>(null);
  const [at, setAt] = useState<{ rack: string | null; dev: string | null }>({ rack: null, dev: null });
  const [selection, setSelection] = useState<Selection | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [tab, setTab] = useState<"Connections" | "Remote hands">("Connections");
  const [query, setQuery] = useState("");
  const [ghost, setGhost] = useState<{ label: string; x: number; y: number } | null>(null);
  const drag = useRef<{ payload: DragPayload; sx: number; sy: number; moved: boolean } | null>(null);
  const [focused, setFocused] = useState<string | undefined>(undefined);
  if (data && focus && nav !== focused) {
    setFocused(nav);
    const d = data.dc.devices.find((x) => x.id === focus);
    const rack = data.dc.racks.find((r) => r.id === d?.rack);
    if (rack) {
      setSite(rack.dc);
      setAt({ rack: rack.id, dev: focus });
    }
  }

  if (!data) return <p className={error ? "app-status error" : "muted"}>{error ?? t("common.loading")}</p>;
  const dc: DcState = data.dc;
  const here = site ?? dc.datacenters[0]?.id ?? "";
  const dcInfo = dc.datacenters.find((d) => d.id === here);
  /** The open remote hands ticket delivering cross-connect `id` to a panel port, if any. */
  const ordered = (id: string) => data.tickets.find((t) => !t.done && t.action.kind === "crossConnect" && t.action.xc === id);
  const racks = dc.racks.filter((r) => r.dc === here);
  const rack = racks.find((r) => r.id === at.rack) ?? null;
  const device = dc.devices.find((d) => d.id === at.dev && d.rack !== null) ?? null;
  const inventory = dc.inventory.filter((l) => l.dc === here);
  /** Devices taken out of a rack here, waiting in the inventory with their optics, files and configuration. */
  const stored = dc.devices.filter((d) => d.rack === null && d.site === here);
  const hostOf = (id: string) => data.hostnames[id] ?? id;
  const xcName = (to: string) => data.xcNames[to] ?? to;
  const panels = dc.panels.filter((p) => racks.some((r) => r.id === p.rack));
  const racked = dc.devices.filter((d) => d.rack !== null && racks.some((r) => r.id === d.rack));
  const byCable = cableLinks(dc, data.links);

  const act = async (action: DcAction): Promise<boolean> => {
    try {
      const r = await client.dcAct(action);
      setStatus({ text: r.kind === "done" ? t("dcim.done", { action: describeAction(t, action) }) : t("dcim.ticketOpened", { id: r.id, action: describeAction(t, action), day: r.dueDay }), error: false });
      reload();
      return true;
    } catch (e) {
      setStatus({ text: t("dcim.failed", { action: describeAction(t, action), error: errorText(t, e) }), error: true });
      return false;
    }
  };

  const opticAt = (e: End) => (e.kind === "port" ? (dc.devices.find((d) => d.id === e.dev)?.ports.find((p) => p.name === e.port)?.optic ?? null) : null);
  const cableStock = inventory.filter((l) => l.item.kind === "cable");

  const drop = (payload: DragPayload, target: Drop) => {
    if (payload.kind === "device" && target.kind === "u") {
      if (payload.dev) setDialog({ kind: "reinstall", dev: payload.dev, model: payload, rack: target.rack, u: target.u });
      else setDialog({ kind: "install", model: payload, rack: target.rack, u: target.u, name: nextDeviceId(dc, dc.racks.find((r) => r.id === target.rack)!.dc) });
    }
    if (payload.kind === "end" && target.kind === "end" && endKey(payload.end) !== endKey(target.end)) {
      const optic = opticAt(payload.end) ?? opticAt(target.end);
      const fibre = optic ? OPTICS[optic].fibre : null;
      const pick = cableStock.find((l) => l.item.kind === "cable" && l.item.fibre === fibre) ?? cableStock[0];
      setDialog({ kind: "cable", a: payload.end, b: target.end, cable: pick ? JSON.stringify(pick.item) : "" });
    }
  };

  const startDrag: StartDrag = (e, payload) => {
    if (e.button !== 0) return;
    e.preventDefault();
    drag.current = { payload, sx: e.clientX, sy: e.clientY, moved: false };
    const label = payload.kind === "device" ? (payload.dev ? hostOf(payload.dev) : payload.model) : endLabel(t, payload.end);
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d || (!d.moved && Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) < DRAG_START_PX)) return;
      d.moved = true;
      setGhost({ label, x: ev.clientX, y: ev.clientY });
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      const d = drag.current;
      drag.current = null;
      setGhost(null);
      return d;
    };
    const up = (ev: PointerEvent) => {
      const d = end();
      if (!d?.moved) return;
      const under = document.elementFromPoint(ev.clientX, ev.clientY) ?? (ev.target instanceof Element ? ev.target : null);
      const target = under?.closest("[data-drop]")?.getAttribute("data-drop");
      if (target) drop(d.payload, JSON.parse(target) as Drop);
    };
    // The browser took the pointer (scroll, touch gesture, lost focus): abandon the drag without dropping.
    const cancel = () => void end();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  const submitDialog = async (e: FormEvent) => {
    e.preventDefault();
    if (!dialog) return;
    if (dialog.kind === "install") {
      const name = dialog.name.trim();
      if (!/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/.test(name)) return setStatus({ text: t("dcim.badHost"), error: true });
      if (await act({ kind: "install", dev: name, model: dialog.model.model, rack: dialog.rack, u: dialog.u })) {
        setAt({ rack: dialog.rack, dev: name });
        setDialog(null);
      }
      return;
    }
    if (dialog.kind === "reinstall") {
      if (await act({ kind: "install", dev: dialog.dev, model: dialog.model.model, rack: dialog.rack, u: dialog.u })) {
        setAt({ rack: dialog.rack, dev: dialog.dev });
        setDialog(null);
      }
      return;
    }
    if (dialog.kind === "uninstall") {
      if (await act({ kind: "uninstall", dev: dialog.dev })) setDialog(null);
      return;
    }
    if (!dialog.cable) return;
    const item = JSON.parse(dialog.cable) as { kind: "cable"; fibre: "SMF" | "MMF"; lengthM: number };
    if (await act({ kind: "cable", id: nextCableId(dc), a: dialog.a, b: dialog.b, fibre: item.fibre, lengthM: item.lengthM })) setDialog(null);
  };

  const select = (s: Selection) => setSelection(s);
  const strips = { dc, links: data.links, selection, onStartDrag: startDrag, onSelect: select };

  const details = () => {
    const s = selection;
    if (!s) return <p className="muted">{t("dcim.clickHint")}</p>;
    if (s.kind === "port") {
      const d = dc.devices.find((x) => x.id === s.dev);
      const port = d?.ports.find((p) => p.name === s.port);
      if (!d || !port) return null;
      const type = portSpec(d.model, port.name)?.type;
      const end: End = { kind: "port", dev: d.id, port: port.name };
      const cables = cablesAt(dc, end);
      const fitting = inventory.filter((l) => l.item.kind === "optic" && OPTICS[l.item.optic].port === type);
      return (
        <>
          <h4>
            {d.id} {port.name} <span className="muted">({type})</span>
          </h4>
          <p>{t("dcim.optic", { optic: port.optic ?? t("dcim.none") })}</p>
          <p>
            {t("dcim.link")} <LinkBadge link={portLink(dc, data.links, d.id, port.name)} />{" "}
            <button type="button" className="link" onClick={() => onHelp("dc-cabling", "link-state")}>
              ?
            </button>
          </p>
          {farEnd(dc, d.id, port.name, data.xcNames) && <p>{t("dcim.farEnd", { end: farEnd(dc, d.id, port.name, data.xcNames)! })}</p>}
          <div className="actions">
            {port.optic ? (
              <button type="button" onClick={() => void act({ kind: "removeOptic", dev: d.id, port: port.name })}>
                {t("dcim.removeOptic")}
              </button>
            ) : fitting.length ? (
              fitting.map((l) => (
                <button key={itemLabel(t, l.item)} type="button" onClick={() => l.item.kind === "optic" && void act({ kind: "insertOptic", dev: d.id, port: port.name, optic: l.item.optic })}>
                  {t("dcim.insert", { item: itemLabel(t, l.item), qty: l.qty })}
                </button>
              ))
            ) : (
              <span className="muted">{t("dcim.noOptics", { type: type ?? "" })}</span>
            )}
            {cables.map((c) => (
              <button key={c.id} type="button" onClick={() => void act({ kind: "uncable", cable: c.id })}>
                {t("dcim.removeCable", { cable: c.id })}
              </button>
            ))}
          </div>
        </>
      );
    }
    if (s.kind === "psu") {
      const d = dc.devices.find((x) => x.id === s.dev);
      if (!d) return null;
      const feed = d.psus[s.psu] ?? null;
      return (
        <>
          <h4>
            {d.id} PSU {s.psu + 1}
          </h4>
          <p>{feed ? t("dcim.connectedFeed", { feed }) : t("dcim.connectedNothing")}</p>
          <div className="actions">
            {(["A", "B", null] as (Feed | null)[]).map((f) => (
              <button key={f ?? "none"} type="button" aria-pressed={feed === f} disabled={feed === f} onClick={() => void act({ kind: "power", dev: d.id, psu: s.psu, feed: f })}>
                {f ? t("monitorApp.feedLabel", { feed: f }) : t("dcim.noFeed")}
              </button>
            ))}
          </div>
        </>
      );
    }
    const end: End = { kind: "panel", panel: s.panel, port: s.port };
    const xc = dc.crossConnects.find((x) => x.panelPort?.panel === s.panel && x.panelPort.port === s.port);
    // Circuits waiting in the meet-me room (a customer's after its LOA).
    const waiting = dc.crossConnects.filter((x) => x.dc === here && x.panelPort === null);
    const free = panels.flatMap((p) => Array.from({ length: p.ports }, (_, i) => ({ panel: p.id, port: i + 1 }))).filter((pp) => !dc.crossConnects.some((x) => x.panelPort?.panel === pp.panel && x.panelPort.port === pp.port));
    return (
      <>
        <h4>{t("dcim.panelPort", { panel: s.panel, port: s.port })}</h4>
        {xc && (
          <form
            className="actions"
            onSubmit={(e) => {
              e.preventDefault();
              const [panel, port] = String(new FormData(e.currentTarget).get("to")).split(":");
              void act({ kind: "crossConnect", xc: xc.id, panelPort: { panel: panel!, port: Number(port) } });
            }}
          >
            <p>{t("dcim.xcTo", { xc: xc.id, to: xcName(xc.to) })}</p>
            <label>
              {t("dcim.moveTo")}{" "}
              <select name="to" aria-label={t("dcim.moveXc")}>
                {free.map((pp) => (
                  <option key={`${pp.panel}:${pp.port}`} value={`${pp.panel}:${pp.port}`}>
                    {t("dcim.panelPort", { panel: pp.panel, port: pp.port })}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit">{t("dcim.orderMove")}</button>
          </form>
        )}
        <div className="actions">
          {cablesAt(dc, end).map((c) => (
            <button key={c.id} type="button" onClick={() => void act({ kind: "uncable", cable: c.id })}>
              {t("dcim.removeCableTo", { cable: c.id, end: endLabel(t, endKey(c.a) === endKey(end) ? c.b : c.a) })}
            </button>
          ))}
          {cablesAt(dc, end).length === 0 && !xc && <span className="muted">{t("dcim.notCabled")}</span>}
        </div>
        {!xc &&
          waiting.map((x) => (
            <div key={x.id} className="actions">
              <span>{t("dcim.meetMe", { xc: x.id, to: xcName(x.to) })}</span>
              {ordered(x.id) ? (
                <span className="muted">{t("dcim.ordered", { id: ordered(x.id)!.id })}</span>
              ) : (
                <button type="button" onClick={() => void act({ kind: "crossConnect", xc: x.id, panelPort: { panel: s.panel, port: s.port } })}>
                  {t("dcim.deliverHere", { xc: x.id })}
                </button>
              )}
            </div>
          ))}
      </>
    );
  };

  const feeds = (rackId: string) => data.power.feeds.filter((f) => f.rack === rackId);
  const words = query.toLowerCase().replace(/:/g, " ").split(/\s+/).filter(Boolean);
  const cables = dc.cables.filter((c) => endSite(dc, c.a) === here);
  const shown = cables.filter((c) => {
    const text = `${c.id} ${endLabel(t, c.a)} ${endLabel(t, c.b)}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });

  return (
    <div className="dcim app-col">
      <div className="app-toolbar">
        <select aria-label={t("catalogue.datacenter")} value={here} onChange={(e) => (setSite(e.target.value), setAt({ rack: null, dev: null }))}>
          {dc.datacenters.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
              {d.remote ? t("dcim.remoteSuffix") : ""}
            </option>
          ))}
        </select>
        <nav className="crumbs" aria-label={t("dcim.location")}>
          <button type="button" className="link" onClick={() => setAt({ rack: null, dev: null })}>
            {t("dcim.floor")}
          </button>
          {rack && (
            <>
              {" › "}
              <button type="button" className="link" onClick={() => setAt({ rack: rack.id, dev: null })}>
                {rack.name}
              </button>
            </>
          )}
          {device && <> › {device.id}</>}
        </nav>
      </div>
      <div className="dcim-main">
        <div className="dcim-view">
          {!rack && (
            <svg className="floor" viewBox={`0 0 ${racks.length * 110 + 10} 190`} width={racks.length * 110 + 10} height={190} role="group" aria-label={t("dcim.floorPlan")}>
              {racks.map((r, i) => {
                const fs = feeds(r.id);
                const bad = fs.some((f) => f.tripped);
                const maint = fs.some((f) => f.maintenance);
                const n = dc.devices.filter((d) => d.rack === r.id).length;
                return (
                  <g key={r.id} role="button" tabIndex={0} aria-label={r.name} className={`floor-rack${bad ? " tripped" : maint ? " maintenance" : ""}`} onClick={() => setAt({ rack: r.id, dev: null })} onKeyDown={(e) => e.key === "Enter" && setAt({ rack: r.id, dev: null })}>
                    <rect x={10 + i * 110} y={10} width={95} height={150} />
                    <text x={57 + i * 110} y={40} textAnchor="middle">
                      {r.name}
                    </text>
                    <text x={57 + i * 110} y={62} textAnchor="middle" className="small">
                      {t("dcim.devices", { n })}
                    </text>
                    {fs.map((f, j) => (
                      <text key={f.feed} x={57 + i * 110} y={92 + j * 18} textAnchor="middle" className="small">
                        {f.feed}: {f.tripped ? t("dcim.tripped") : f.maintenance ? t("dcim.maintenance") : `${Math.round(f.w)} W`}
                      </text>
                    ))}
                    <text x={57 + i * 110} y={180} textAnchor="middle" className="small">
                      {dc.panels.filter((p) => p.rack === r.id).map((p) => p.id).join(", ")}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
          {rack && !device && (
            <div className="rack-view">
              <Elevation dc={dc} rack={rack} links={data.links} onDevice={(id) => setAt({ rack: rack.id, dev: id })} />
              <div className="rack-side">
                <h4>{t("monitorApp.tab.power")}</h4>
                {feeds(rack.id).map((f) => (
                  <div key={f.feed} className={`bar-row${f.live ? "" : " down"}`}>
                    <span className="bar-label">{t("monitorApp.feedLabel", { feed: f.feed })}</span>
                    <div className="bar" role="meter" aria-label={t("monitorApp.feedLabel", { feed: f.feed })} aria-valuemin={0} aria-valuemax={f.maxW} aria-valuenow={Math.round(f.w)}>
                      <div className={`bar-fill${f.w > 0.8 * f.maxW ? " hot" : ""}`} style={{ width: `${Math.min(100, (100 * f.w) / f.maxW)}%` }} />
                      <div className="bar-mark" style={{ left: "80%" }} />
                    </div>
                    <span className="bar-value">{f.tripped ? t("dcim.tripped") : f.maintenance ? t("dcim.maintenance") : `${Math.round(f.w)} W / ${f.maxW} W`}</span>
                    {f.tripped && (
                      <button type="button" onClick={() => void act({ kind: "resetFeed", rack: rack.id, feed: f.feed })}>
                        {t("dcim.resetFeed", { feed: f.feed })}
                      </button>
                    )}
                  </div>
                ))}
                {data.maintenance
                  .filter((m) => m.rack === rack.id)
                  .map((m) => (
                    <p key={`${m.feed}${m.day}`} className="muted">
                      {t("dcim.plannedMaintenance", { feed: m.feed, day: m.day })}
                    </p>
                  ))}
                <h4>{t("dcim.patchPanels")}</h4>
                {dc.panels
                  .filter((p) => p.rack === rack.id)
                  .map((p) => (
                    <PanelStrip key={p.id} {...strips} xcNames={data.xcNames} panel={p} />
                  ))}
                <p className="muted">{t("dcim.rackHint")}</p>
              </div>
            </div>
          )}
          {device && (
            <div className="device-view">
              <FrontPanel {...strips} device={device} />
              <p className="muted">
                {t("dcim.deviceHint", { rack: rack?.name ?? "", u: device.u ?? 0 })}
              </p>
              <div className="actions">
                <button type="button" onClick={() => setDialog({ kind: "uninstall", dev: device.id, rack: rack?.name ?? device.rack ?? "", u: device.u ?? 0 })}>
                  {t("dcim.removeFromRack")}
                </button>
              </div>
              <h4>{t("dcim.patchPanels")}</h4>
              {panels.map((p) => (
                <PanelStrip key={p.id} {...strips} xcNames={data.xcNames} panel={p} />
              ))}
              <h4>{t("dcim.otherDevices")}</h4>
              {racked
                .filter((d) => d.id !== device.id)
                .map((d) => (
                  <PortStrip key={d.id} {...strips} device={d} />
                ))}
            </div>
          )}
        </div>
        <aside className="dcim-side">
          <h4>{t("dcim.inventory")}</h4>
          {inventory.length === 0 && stored.length === 0 ? (
            <p className="muted">{t("dcim.inventoryEmpty")}</p>
          ) : (
            <ul className="inventory" aria-label={t("dcim.inventory")}>
              {stored.map((d) => (
                <li key={d.id} className="draggable" title={t("dcim.dragHint")} onPointerDown={(e) => startDrag(e, { kind: "device", model: d.model, dev: d.id })}>
                  {t("dcim.storedDevice", { host: hostOf(d.id), model: d.model })}
                </li>
              ))}
              {inventory.map((l) => (
                <li
                  key={JSON.stringify(l.item)}
                  className={l.item.kind === "device" ? "draggable" : undefined}
                  title={l.item.kind === "device" ? t("dcim.dragHint") : undefined}
                  onPointerDown={l.item.kind === "device" ? (e) => l.item.kind === "device" && startDrag(e, { kind: "device", model: l.item.model }) : undefined}
                >
                  {t("catalogue.line", { qty: l.qty, item: itemLabel(t, l.item) })}
                </li>
              ))}
            </ul>
          )}
          <h4>{t("dcim.details")}</h4>
          <div className="details" aria-label={t("dcim.details")}>
            {details()}
          </div>
        </aside>
      </div>
      <div className="dcim-bottom">
        <div className="app-tabs" role="tablist">
          {(["Connections", "Remote hands"] as const).map((x) => (
            <button key={x} type="button" role="tab" aria-selected={x === tab} onClick={() => setTab(x)}>
              {t(x === "Connections" ? "dcim.connections" : "dcim.remoteHands")}
            </button>
          ))}
          {tab === "Connections" && <input type="search" aria-label={t("dcim.searchConnections")} placeholder={t("dcim.devicePort")} value={query} onChange={(e) => setQuery(e.target.value)} />}
        </div>
        <div className="app-scroll">
          {tab === "Connections" ? (
            <>
              <table className="grid" aria-label={t("dcim.connections")}>
                <thead>
                  <tr>
                    <th>{t("dcim.cable")}</th>
                    <th>{t("dcim.endA")}</th>
                    <th>{t("dcim.endB")}</th>
                    <th>{t("dcim.fibre")}</th>
                    <th>{t("dcim.linkCol")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.id}>
                      <td>{c.id}</td>
                      <td>{endLabel(t, c.a)}</td>
                      <td>{endLabel(t, c.b)}</td>
                      <td>
                        {c.fibre} {c.lengthM} m
                      </td>
                      <td>
                        <LinkBadge link={byCable.get(c.id) ?? null} />
                      </td>
                      <td>
                        <button type="button" onClick={() => void act({ kind: "uncable", cable: c.id })}>
                          {t("rir.remove")}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {shown.length === 0 && (
                    <tr>
                      <td colSpan={6} className="muted">
                        {t(cables.length ? "dcim.noCableMatch" : "dcim.noCables")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              <table className="grid" aria-label={t("dcim.crossConnects")}>
                <thead>
                  <tr>
                    <th>{t("dcim.crossConnect")}</th>
                    <th>{t("dcim.to")}</th>
                    <th>{t("dcim.deliveredOn")}</th>
                  </tr>
                </thead>
                <tbody>
                  {dc.crossConnects
                    .filter((x) => x.dc === here)
                    .map((x) => (
                      <tr key={x.id}>
                        <td>{x.id}</td>
                        <td>{xcName(x.to)}</td>
                        <td>{x.panelPort ? t("dcim.panelPort", { panel: x.panelPort.panel, port: x.panelPort.port }) : ordered(x.id) ? t("dcim.notYetOpen", { id: ordered(x.id)!.id }) : t("dcim.notYet")}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </>
          ) : (
            <TicketTable view={data} />
          )}
        </div>
      </div>
      {status && (
        <p className={`app-status${status.error ? " error" : ""}`} role="status">
          {status.text}
        </p>
      )}
      {dialog && (
        <form className="dcim-dialog bevel" role="dialog" aria-label={t(dialog.kind === "install" || dialog.kind === "reinstall" ? "dcim.installDevice" : dialog.kind === "uninstall" ? "dcim.removeFromRack" : "dcim.connectCable")} onSubmit={(e) => void submitDialog(e)}>
          {dialog.kind === "install" ? (
            <>
              <p>{t(dcInfo?.remote ? "dcim.installRemote" : "dcim.installText", { model: dialog.model.model, rack: dc.racks.find((r) => r.id === dialog.rack)?.name ?? dialog.rack, u: dialog.u })}</p>
              <label>
                {t("dcim.hostName")} <input aria-label={t("dcim.hostName")} value={dialog.name} onChange={(e) => setDialog({ ...dialog, name: e.target.value })} autoFocus />
              </label>
            </>
          ) : dialog.kind === "reinstall" ? (
            <p>{t(dcInfo?.remote ? "dcim.reinstallRemote" : "dcim.reinstallText", { dev: hostOf(dialog.dev), model: dialog.model.model, rack: dc.racks.find((r) => r.id === dialog.rack)?.name ?? dialog.rack, u: dialog.u })}</p>
          ) : dialog.kind === "uninstall" ? (
            <p>{t(dcInfo?.remote ? "dcim.uninstallRemote" : "dcim.uninstallText", { dev: hostOf(dialog.dev), rack: dialog.rack, u: dialog.u })}</p>
          ) : (
            <>
              <p>{t("dcim.cableText", { a: endLabel(t, dialog.a), b: endLabel(t, dialog.b) })}</p>
              {cableStock.length ? (
                <label>
                  {t("dcim.cable")}{" "}
                  <select aria-label={t("dcim.cable")} value={dialog.cable} onChange={(e) => setDialog({ ...dialog, cable: e.target.value })}>
                    {cableStock.map((l) => (
                      <option key={JSON.stringify(l.item)} value={JSON.stringify(l.item)}>
                        {t("dcim.inStock", { item: itemLabel(t, l.item), qty: l.qty })}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="muted">{t("dcim.noPatchCables")}</p>
              )}
            </>
          )}
          <div className="actions">
            <button type="submit" disabled={dialog.kind === "cable" && !dialog.cable}>
              {t(dialog.kind === "install" || dialog.kind === "reinstall" ? "dcim.install" : dialog.kind === "uninstall" ? "dcim.removeFromRack" : "dcim.connect")}
            </button>
            <button type="button" onClick={() => setDialog(null)}>
              {t("dcim.cancel")}
            </button>
          </div>
        </form>
      )}
      {ghost &&
        createPortal(
          <div className="drag-ghost" style={{ left: ghost.x + 12, top: ghost.y + 8 }}>
            {ghost.label}
          </div>,
          document.body,
        )}
    </div>
  );
}

function TicketTable({ view }: { view: DcView }) {
  const t = useT();
  if (view.tickets.length === 0) return <p className="muted">{t("dcim.noTickets")}</p>;
  return (
    <table className="grid" aria-label={t("dcim.rhTickets")}>
      <thead>
        <tr>
          <th>{t("tickets.ticket")}</th>
          <th>{t("dcim.work")}</th>
          <th>{t("dcim.due")}</th>
          <th>{t("finance.status")}</th>
        </tr>
      </thead>
      <tbody>
        {[...view.tickets].reverse().map((k) => (
          <tr key={k.id}>
            <td>{k.id}</td>
            <td>{describeAction(t, k.action)}</td>
            <td>{t("finance.dayN", { day: k.dueDay })}</td>
            <td>{t(k.done ? "dcim.ticketDone" : "dcim.ticketOpen")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
