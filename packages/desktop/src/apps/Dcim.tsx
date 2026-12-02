import { endKey, endSite, OPTICS, portSpec, type DcAction, type DcState, type End, type Feed } from "@bgp-tycoon/game/dc";
import { useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { Client, DcView } from "../rpc.ts";
import { cableLinks, cablesAt, describeAction, endLabel, farEnd, itemLabel, linkText, nextCableId, nextDeviceId, portLink, type DcLink } from "./dcim/model.ts";
import { Elevation, FrontPanel, PanelStrip, PortStrip, type DragPayload, type Drop, type Selection, type StartDrag } from "./dcim/svg.tsx";
import { errorText, useLoad } from "./useLoad.ts";

type Dialog = { kind: "install"; model: DragPayload & { kind: "device" }; rack: string; u: number; name: string } | { kind: "cable"; a: End; b: End; cable: string };
type Status = { text: string; error: boolean };

/** Pixels a pointer must move before a press becomes a drag. */
const DRAG_START_PX = 4;

function LinkBadge({ link }: { link: DcLink | null }) {
  return <span className={`badge ${link ? (link.up ? "up" : "down") : "none"}`}>{linkText(link)}</span>;
}

/**
 * DCIM app: floor plan → rack elevation → device front panel, an inventory to drag devices from, a
 * details pane for the clicked port, PSU or panel port, the connection table and remote hands tickets.
 * `focus` (the Map's DCIM action) opens that device's front panel; a new `nav` opens it again.
 */
export function Dcim({ client, view, onHelp, focus, nav }: { client: Pick<Client, "dcView" | "dcAct">; view: unknown; onHelp: (slug: string, anchor?: string) => void; focus?: string | undefined; nav?: string | undefined }) {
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

  if (!data) return <p className={error ? "app-status error" : "muted"}>{error ?? "Loading…"}</p>;
  const dc: DcState = data.dc;
  const here = site ?? dc.datacenters[0]?.id ?? "";
  const dcInfo = dc.datacenters.find((d) => d.id === here);
  /** The open remote hands ticket delivering cross-connect `id` to a panel port, if any. */
  const ordered = (id: string) => data.tickets.find((t) => !t.done && t.action.kind === "crossConnect" && t.action.xc === id);
  const racks = dc.racks.filter((r) => r.dc === here);
  const rack = racks.find((r) => r.id === at.rack) ?? null;
  const device = dc.devices.find((d) => d.id === at.dev && d.rack !== null) ?? null;
  const inventory = dc.inventory.filter((l) => l.dc === here);
  const panels = dc.panels.filter((p) => racks.some((r) => r.id === p.rack));
  const racked = dc.devices.filter((d) => d.rack !== null && racks.some((r) => r.id === d.rack));
  const byCable = cableLinks(dc, data.links);

  const act = async (action: DcAction): Promise<boolean> => {
    try {
      const r = await client.dcAct(action);
      setStatus({ text: r.kind === "done" ? `${describeAction(action)}: done.` : `Remote hands ticket ${r.id} opened: ${describeAction(action)}. Due day ${r.dueDay}.`, error: false });
      reload();
      return true;
    } catch (e) {
      setStatus({ text: `${describeAction(action)}: ${errorText(e)}`, error: true });
      return false;
    }
  };

  const opticAt = (e: End) => (e.kind === "port" ? (dc.devices.find((d) => d.id === e.dev)?.ports.find((p) => p.name === e.port)?.optic ?? null) : null);
  const cableStock = inventory.filter((l) => l.item.kind === "cable");

  const drop = (payload: DragPayload, target: Drop) => {
    if (payload.kind === "device" && target.kind === "u") setDialog({ kind: "install", model: payload, rack: target.rack, u: target.u, name: nextDeviceId(dc) });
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
    const label = payload.kind === "device" ? payload.model : endLabel(payload.end);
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
      if (!/^[a-z][a-z0-9-]*$/.test(name)) return setStatus({ text: "Host names use lower-case letters, digits and -, starting with a letter.", error: true });
      if (await act({ kind: "install", dev: name, model: dialog.model.model, rack: dialog.rack, u: dialog.u })) {
        setAt({ rack: dialog.rack, dev: name });
        setDialog(null);
      }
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
    if (!s) return <p className="muted">Click a port, PSU or panel port.</p>;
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
          <p>Optic: {port.optic ?? "none"}</p>
          <p>
            Link: <LinkBadge link={portLink(dc, data.links, d.id, port.name)} />{" "}
            <button type="button" className="link" onClick={() => onHelp("dc-cabling", "link-state")}>
              ?
            </button>
          </p>
          {farEnd(dc, d.id, port.name) && <p>Far end: {farEnd(dc, d.id, port.name)}</p>}
          <div className="actions">
            {port.optic ? (
              <button type="button" onClick={() => void act({ kind: "removeOptic", dev: d.id, port: port.name })}>
                Remove optic
              </button>
            ) : fitting.length ? (
              fitting.map((l) => (
                <button key={itemLabel(l.item)} type="button" onClick={() => l.item.kind === "optic" && void act({ kind: "insertOptic", dev: d.id, port: port.name, optic: l.item.optic })}>
                  Insert {itemLabel(l.item)} ({l.qty})
                </button>
              ))
            ) : (
              <span className="muted">No {type} optics in inventory.</span>
            )}
            {cables.map((c) => (
              <button key={c.id} type="button" onClick={() => void act({ kind: "uncable", cable: c.id })}>
                Remove cable {c.id}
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
          <p>Connected to: {feed ? `feed ${feed}` : "nothing"}</p>
          <div className="actions">
            {(["A", "B", null] as (Feed | null)[]).map((f) => (
              <button key={f ?? "none"} type="button" aria-pressed={feed === f} disabled={feed === f} onClick={() => void act({ kind: "power", dev: d.id, psu: s.psu, feed: f })}>
                {f ? `Feed ${f}` : "None"}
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
        <h4>
          {s.panel} port {s.port}
        </h4>
        {xc && (
          <form
            className="actions"
            onSubmit={(e) => {
              e.preventDefault();
              const [panel, port] = String(new FormData(e.currentTarget).get("to")).split(":");
              void act({ kind: "crossConnect", xc: xc.id, panelPort: { panel: panel!, port: Number(port) } });
            }}
          >
            <p>
              Cross-connect {xc.id} to {xc.to}
            </p>
            <label>
              Move to{" "}
              <select name="to" aria-label="Move cross-connect to">
                {free.map((pp) => (
                  <option key={`${pp.panel}:${pp.port}`} value={`${pp.panel}:${pp.port}`}>
                    {pp.panel} port {pp.port}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit">Order move (remote hands)</button>
          </form>
        )}
        <div className="actions">
          {cablesAt(dc, end).map((c) => (
            <button key={c.id} type="button" onClick={() => void act({ kind: "uncable", cable: c.id })}>
              Remove cable {c.id} to {endLabel(endKey(c.a) === endKey(end) ? c.b : c.a)}
            </button>
          ))}
          {cablesAt(dc, end).length === 0 && !xc && <span className="muted">Not cabled.</span>}
        </div>
        {!xc &&
          waiting.map((x) => (
            <div key={x.id} className="actions">
              <span>
                Cross-connect {x.id} to {x.to} is in the meet-me room.
              </span>
              {ordered(x.id) ? (
                <span className="muted">Ordered ({ordered(x.id)!.id}).</span>
              ) : (
                <button type="button" onClick={() => void act({ kind: "crossConnect", xc: x.id, panelPort: { panel: s.panel, port: s.port } })}>
                  Deliver {x.id} here (remote hands)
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
    const text = `${c.id} ${endLabel(c.a)} ${endLabel(c.b)}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });

  return (
    <div className="dcim app-col">
      <div className="app-toolbar">
        <select aria-label="Datacenter" value={here} onChange={(e) => (setSite(e.target.value), setAt({ rack: null, dev: null }))}>
          {dc.datacenters.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
              {d.remote ? " (remote hands)" : ""}
            </option>
          ))}
        </select>
        <nav className="crumbs" aria-label="Location">
          <button type="button" className="link" onClick={() => setAt({ rack: null, dev: null })}>
            Floor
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
            <svg className="floor" viewBox={`0 0 ${racks.length * 110 + 10} 190`} width={racks.length * 110 + 10} height={190} role="group" aria-label="Floor plan">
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
                      {n} {n === 1 ? "device" : "devices"}
                    </text>
                    {fs.map((f, j) => (
                      <text key={f.feed} x={57 + i * 110} y={92 + j * 18} textAnchor="middle" className="small">
                        {f.feed}: {f.tripped ? "TRIPPED" : f.maintenance ? "maintenance" : `${Math.round(f.w)} W`}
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
                <h4>Power</h4>
                {feeds(rack.id).map((f) => (
                  <div key={f.feed} className={`bar-row${f.live ? "" : " down"}`}>
                    <span className="bar-label">Feed {f.feed}</span>
                    <div className="bar" role="meter" aria-label={`Feed ${f.feed}`} aria-valuemin={0} aria-valuemax={f.maxW} aria-valuenow={Math.round(f.w)}>
                      <div className={`bar-fill${f.w > 0.8 * f.maxW ? " hot" : ""}`} style={{ width: `${Math.min(100, (100 * f.w) / f.maxW)}%` }} />
                      <div className="bar-mark" style={{ left: "80%" }} />
                    </div>
                    <span className="bar-value">{f.tripped ? "TRIPPED" : f.maintenance ? "maintenance" : `${Math.round(f.w)} W / ${f.maxW} W`}</span>
                    {f.tripped && (
                      <button type="button" onClick={() => void act({ kind: "resetFeed", rack: rack.id, feed: f.feed })}>
                        Reset feed {f.feed}
                      </button>
                    )}
                  </div>
                ))}
                {data.maintenance
                  .filter((m) => m.rack === rack.id)
                  .map((m) => (
                    <p key={`${m.feed}${m.day}`} className="muted">
                      Planned maintenance: feed {m.feed} off on day {m.day}
                    </p>
                  ))}
                <h4>Patch panels</h4>
                {dc.panels
                  .filter((p) => p.rack === rack.id)
                  .map((p) => (
                    <PanelStrip key={p.id} {...strips} panel={p} />
                  ))}
                <p className="muted">Drag a device from the inventory to a free U. Click a device to open its front panel.</p>
              </div>
            </div>
          )}
          {device && (
            <div className="device-view">
              <FrontPanel {...strips} device={device} />
              <p className="muted">
                {rack?.name} U{device.u}. Click a port for its optic and link, a PSU for its feed. Drag from a port to another port or a panel port to cable it.
              </p>
              <h4>Patch panels</h4>
              {panels.map((p) => (
                <PanelStrip key={p.id} {...strips} panel={p} />
              ))}
              <h4>Other devices</h4>
              {racked
                .filter((d) => d.id !== device.id)
                .map((d) => (
                  <PortStrip key={d.id} {...strips} device={d} />
                ))}
            </div>
          )}
        </div>
        <aside className="dcim-side">
          <h4>Inventory</h4>
          {inventory.length === 0 ? (
            <p className="muted">Empty. Order from the Catalogue.</p>
          ) : (
            <ul className="inventory" aria-label="Inventory">
              {inventory.map((l) => (
                <li
                  key={JSON.stringify(l.item)}
                  className={l.item.kind === "device" ? "draggable" : undefined}
                  title={l.item.kind === "device" ? "Drag to a free U in a rack" : undefined}
                  onPointerDown={l.item.kind === "device" ? (e) => l.item.kind === "device" && startDrag(e, { kind: "device", model: l.item.model }) : undefined}
                >
                  {l.qty} × {itemLabel(l.item)}
                </li>
              ))}
            </ul>
          )}
          <h4>Details</h4>
          <div className="details" aria-label="Details">
            {details()}
          </div>
        </aside>
      </div>
      <div className="dcim-bottom">
        <div className="app-tabs" role="tablist">
          {(["Connections", "Remote hands"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
          {tab === "Connections" && <input type="search" aria-label="Search connections" placeholder="Device or port" value={query} onChange={(e) => setQuery(e.target.value)} />}
        </div>
        <div className="app-scroll">
          {tab === "Connections" ? (
            <>
              <table className="grid" aria-label="Connections">
                <thead>
                  <tr>
                    <th>Cable</th>
                    <th>End A</th>
                    <th>End B</th>
                    <th>Fibre</th>
                    <th>Link</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.id}>
                      <td>{c.id}</td>
                      <td>{endLabel(c.a)}</td>
                      <td>{endLabel(c.b)}</td>
                      <td>
                        {c.fibre} {c.lengthM} m
                      </td>
                      <td>
                        <LinkBadge link={byCable.get(c.id) ?? null} />
                      </td>
                      <td>
                        <button type="button" onClick={() => void act({ kind: "uncable", cable: c.id })}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                  {shown.length === 0 && (
                    <tr>
                      <td colSpan={6} className="muted">
                        {cables.length ? "No cable matches." : "No cables."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              <table className="grid" aria-label="Cross-connects">
                <thead>
                  <tr>
                    <th>Cross-connect</th>
                    <th>To</th>
                    <th>Delivered on</th>
                  </tr>
                </thead>
                <tbody>
                  {dc.crossConnects
                    .filter((x) => x.dc === here)
                    .map((x) => (
                      <tr key={x.id}>
                        <td>{x.id}</td>
                        <td>{x.to}</td>
                        <td>{x.panelPort ? `${x.panelPort.panel} port ${x.panelPort.port}` : ordered(x.id) ? `not yet (${ordered(x.id)!.id} open)` : "not yet: pick a free panel port"}</td>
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
        <form className="dcim-dialog bevel" role="dialog" aria-label={dialog.kind === "install" ? "Install device" : "Connect cable"} onSubmit={(e) => void submitDialog(e)}>
          {dialog.kind === "install" ? (
            <>
              <p>
                Install {dialog.model.model} in {dc.racks.find((r) => r.id === dialog.rack)?.name} U{dialog.u}
                {dcInfo?.remote ? " (remote hands ticket)" : ""}.
              </p>
              <label>
                Host name <input aria-label="Host name" value={dialog.name} onChange={(e) => setDialog({ ...dialog, name: e.target.value })} autoFocus />
              </label>
            </>
          ) : (
            <>
              <p>
                Cable {endLabel(dialog.a)} to {endLabel(dialog.b)}.
              </p>
              {cableStock.length ? (
                <label>
                  Cable{" "}
                  <select aria-label="Cable" value={dialog.cable} onChange={(e) => setDialog({ ...dialog, cable: e.target.value })}>
                    {cableStock.map((l) => (
                      <option key={JSON.stringify(l.item)} value={JSON.stringify(l.item)}>
                        {itemLabel(l.item)} ({l.qty} in stock)
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="muted">No patch cables in inventory. Order some in the Catalogue.</p>
              )}
            </>
          )}
          <div className="actions">
            <button type="submit" disabled={dialog.kind === "cable" && !dialog.cable}>
              {dialog.kind === "install" ? "Install" : "Connect"}
            </button>
            <button type="button" onClick={() => setDialog(null)}>
              Cancel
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
  if (view.tickets.length === 0) return <p className="muted">No remote hands tickets.</p>;
  return (
    <table className="grid" aria-label="Remote hands tickets">
      <thead>
        <tr>
          <th>Ticket</th>
          <th>Work</th>
          <th>Due</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {[...view.tickets].reverse().map((t) => (
          <tr key={t.id}>
            <td>{t.id}</td>
            <td>{describeAction(t.action)}</td>
            <td>day {t.dueDay}</td>
            <td>{t.done ? "done" : "open"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
