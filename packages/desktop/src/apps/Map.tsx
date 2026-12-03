import type { MessageKey } from "@bgp-tycoon/i18n";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { useT, type Translator } from "../i18n.tsx";
import type { Client, MapDevice, MapLink, MapView } from "../rpc.ts";
import { backboneLayout, cityPositions, cityView, clampLabelX, dots, edgeGeometry, labelWidth, loadOf, logicalLabels, logicalPositions, logicalText, rate, sessionEdges, siteBox, TILE, unplacedSessions, type Point } from "./map/model.ts";
import { useLoad } from "./useLoad.ts";

/** The Backbone view (M6) appears once there is a second city. */
const VIEWS = ["City", "Logical", "Backbone"] as const;
const VIEW_TEXT: Record<(typeof VIEWS)[number], MessageKey> = { City: "mapApp.city", Logical: "mapApp.logical", Backbone: "mapApp.backbone" };
type Mode = (typeof VIEWS)[number];
/** Backbone view drawing size, px. */
const BACKBONE = { w: 768, h: 360 };
/** Logical view drawing size, px. */
const LOGICAL = { w: 768, h: 480 };

const ROLE_TEXT: Record<MapDevice["role"], MessageKey> = {
  player: "mapApp.role.player",
  upstream: "mapApp.role.upstream",
  customer: "mapApp.role.customer",
  routeserver: "mapApp.role.routeserver",
  member: "mapApp.role.member",
  fabric: "mapApp.role.fabric",
};

interface Props {
  client: Pick<Client, "mapView">;
  /** The game view: the map reloads whenever it changes. */
  view: unknown;
  onDcim: (dev: string) => void;
  onSsh: (hostname: string) => void;
  onMonitor: (dev: string) => void;
}

/** Map app: the city with sites, links and traffic, and the logical BGP view; clicking your router offers DCIM, ssh and Monitor. */
export function MapApp({ client, view, onDcim, onSsh, onMonitor }: Props) {
  const t = useT();
  const { data, error } = useLoad(() => client.mapView(), view);
  const [mode, setMode] = useState<Mode>("City");
  const [city, setCity] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ dev: string; x: number; y: number } | null>(null);

  if (!data) return <p className={error ? "app-status error" : "muted"}>{error ?? t("common.loading")}</p>;
  const open = (dev: string, e: MouseEvent | KeyboardEvent) => {
    const host = (e.currentTarget as Element).closest(".map-body")!.getBoundingClientRect();
    const at = "clientX" in e ? { x: e.clientX, y: e.clientY } : (e.currentTarget as Element).getBoundingClientRect();
    setMenu({ dev, x: at.x - host.left, y: at.y - host.top });
  };
  const device = (d: MapDevice, p: Point) => (
    <g
      key={d.id}
      className={`map-dev ${d.role}`}
      role="button"
      tabIndex={0}
      aria-label={d.label}
      onClick={(e) => open(d.id, e)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open(d.id, e))}
    >
      <title>{t("mapApp.deviceTitle", { label: d.label, role: t(ROLE_TEXT[d.role]), asn: d.asn })}</title>
      <rect x={p.x - 7} y={p.y - 5} width={14} height={10} />
      <rect className="map-dev-led" x={p.x - 5} y={p.y - 3} width={2} height={2} />
    </g>
  );
  const picked = menu && data.devices.find((d) => d.id === menu.dev);
  const modes = VIEWS.filter((v) => v !== "Backbone" || data.cities.length > 1);
  const shown = modes.includes(mode) ? mode : "City";
  const here = data.cities.find((c) => c.id === city)?.id ?? data.cities[0]?.id ?? "";

  return (
    <div className="map app-col">
      <div className="app-tabs" role="tablist">
        {modes.map((v) => (
          <button key={v} type="button" role="tab" aria-selected={v === shown} onClick={() => (setMode(v), setMenu(null))}>
            {t(VIEW_TEXT[v])}
          </button>
        ))}
        {shown === "City" && data.cities.length > 1 && (
          <select aria-label={t("mapApp.cityPick")} value={here} onChange={(e) => (setCity(e.target.value), setMenu(null))}>
            {data.cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <span className="app-spacer" />
        <span className="muted">{t("mapApp.dayAs", { day: data.day, asn: data.asn })}</span>
      </div>
      {error && (
        <p className="app-status error" role="status">
          {error}
        </p>
      )}
      <div className="map-body" role="tabpanel" aria-label={t(VIEW_TEXT[shown])} onKeyDown={(e) => e.key === "Escape" && setMenu(null)}>
        {shown === "City" ? <City data={cityView(data, here)} device={device} /> : shown === "Logical" ? <Logical data={data} device={device} /> : <Backbone data={data} device={device} />}
        {picked && (
          <div className="map-menu bevel" role="menu" aria-label={picked.label} style={{ left: menu.x, top: menu.y }}>
            <div className="map-menu-title">
              <b>{picked.label}</b>
              <span className="muted">
                {t(ROLE_TEXT[picked.role])} · AS{picked.asn}
                {picked.model && ` · ${picked.model}`}
              </span>
            </div>
            {picked.role === "player" ? (
              <>
                <MenuItem onSelect={() => (setMenu(null), onDcim(picked.id))}>DCIM</MenuItem>
                <MenuItem onSelect={() => (setMenu(null), onSsh(picked.label))}>ssh</MenuItem>
                <MenuItem onSelect={() => (setMenu(null), onMonitor(picked.id))}>{t("app.monitor")}</MenuItem>
              </>
            ) : (
              <p className="muted">{t("mapApp.operatedBy", { name: data.ases.find((a) => a.asn === picked.asn)?.name ?? `AS${picked.asn}` })}</p>
            )}
            <MenuItem onSelect={() => setMenu(null)}>{t("mapApp.close")}</MenuItem>
          </div>
        )}
      </div>
    </div>
  );
}

function MenuItem({ onSelect, children }: { onSelect: () => void; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onSelect}>
      {children}
    </button>
  );
}

type DeviceFn = (d: MapDevice, p: Point) => ReactNode;

const linkTitle = (t: Translator, l: MapLink) =>
  l.up
    ? t("mapApp.linkUp", { a: `${l.a.dev} ${l.a.iface}`, b: `${l.b.dev} ${l.b.iface}`, ab: rate(l.ab), ba: rate(l.ba), capacity: rate(l.capacity), pct: Math.round(l.utilisation * 100) })
    : t("mapApp.linkDown", { a: `${l.a.dev} ${l.a.iface}`, b: `${l.b.dev} ${l.b.iface}` });

/** Traffic dots running from `p` to `q`. */
function Dots({ p, q, mbps, capacity }: { p: Point; q: Point; mbps: number; capacity: number }) {
  const { n, dur } = dots(mbps, capacity);
  return Array.from({ length: n }, (_, i) => (
    <rect key={i} className="map-dot" x={-1.5} y={-1.5} width={3} height={3}>
      <animateMotion dur={`${dur}s`} begin={`${(-i * dur) / n}s`} repeatCount="indefinite" path={`M${p.x},${p.y} L${q.x},${q.y}`} />
    </rect>
  ));
}

/** Streets, a river and parks: fixed scenery under the sites. */
function Scenery({ w, h }: { w: number; h: number }) {
  const streets: ReactNode[] = [];
  for (let x = 8; x < w; x += 9) streets.push(<rect key={`v${x}`} className="map-street" x={x * TILE} y={0} width={TILE} height={h * TILE} />);
  for (let y = 9; y < h; y += 9) streets.push(<rect key={`h${y}`} className="map-street" x={0} y={y * TILE} width={w * TILE} height={TILE} />);
  // A stepped river from the north-east corner to the south edge.
  const river = Array.from({ length: h }, (_, y) => <rect key={`r${y}`} className="map-river" x={(w - 3 - Math.floor(y / 2)) * TILE} y={y * TILE} width={2 * TILE} height={TILE} />);
  const parks = [
    [1, 1, 5, 3],
    [27, 19, 4, 3],
    [1, 27, 6, 2],
  ].map(([x, y, pw, ph], i) => <rect key={`p${i}`} className="map-park" x={x! * TILE} y={y! * TILE} width={pw! * TILE} height={ph! * TILE} />);
  return (
    <g aria-hidden="true">
      <rect className="map-ground" width={w * TILE} height={h * TILE} />
      {streets}
      {river}
      {parks}
    </g>
  );
}

function City({ data, device }: { data: MapView; device: DeviceFn }) {
  const pos = cityPositions(data);
  const { w, h } = data.size;
  const t = useT();
  return (
    <svg className="map-svg" role="group" aria-label={t("mapApp.cityMap")} viewBox={`0 0 ${w * TILE} ${h * TILE}`} shapeRendering="crispEdges">
      <Scenery w={w} h={h} />
      {data.sites.map((s) => {
        const b = siteBox(data, s);
        return (
          <g key={s.id} className={`map-site ${s.kind}${s.connected ? "" : " dark"}`} aria-label={s.name} role="img">
            <rect x={b.x} y={b.y} width={b.w} height={b.h} />
            <rect className="map-roof" x={b.x} y={b.y} width={b.w} height={4} />
          </g>
        );
      })}
      {data.links.map((l) => {
        const p = pos.get(l.a.dev)!;
        const q = pos.get(l.b.dev)!;
        return (
          <g key={`${l.a.dev}:${l.a.iface}|${l.b.dev}:${l.b.iface}`} className={`map-link ${loadOf(l)}`} data-load={loadOf(l)}>
            <title>{linkTitle(t, l)}</title>
            <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
            {l.up && <Dots p={p} q={q} mbps={l.ab} capacity={l.capacity} />}
            {l.up && <Dots p={q} q={p} mbps={l.ba} capacity={l.capacity} />}
          </g>
        );
      })}
      {data.sites.map((s) => {
        const b = siteBox(data, s);
        return (
          <text key={`l-${s.id}`} className="map-label" x={clampLabelX(b.x + b.w / 2, labelWidth(s.name), w * TILE)} y={b.y + b.h + 10} textAnchor="middle" aria-hidden="true">
            {s.name}
          </text>
        );
      })}
      {data.devices.map((d) => device(d, pos.get(d.id)!))}
      <Legend x={8} y={h * TILE - 86} items={[["idle", t("mapApp.legend.idle")], ["low", "< 40%"], ["mid", "40–70%"], ["high", "70–90%"], ["full", "≥ 90%"], ["down", t("mapApp.legend.down")]]} />
    </svg>
  );
}

function Logical({ data: all, device }: { data: MapView; device: DeviceFn }) {
  const t = useT();
  const pos = logicalPositions(all, LOGICAL.w, LOGICAL.h);
  // Only routers with a place in the logical view: IX members without a session and the fabric stay out.
  const data = { ...all, devices: all.devices.filter((d) => pos.has(d.id)) };
  const { labels, size } = logicalLabels(data, pos, LOGICAL.w, LOGICAL.h);
  const edges = sessionEdges(data);
  const unplaced = unplacedSessions(data);
  const label = (d: MapDevice) => {
    const l = labels.get(d.id)!;
    return (
      <text key={`l-${d.id}`} className="map-label" x={l.x} y={l.y} textAnchor={l.anchor} transform={l.rotate ? `rotate(${l.rotate} ${l.x} ${l.y})` : undefined}>
        {logicalText(d)}
      </text>
    );
  };
  return (
    <>
      <svg className="map-svg" role="group" aria-label={t("mapApp.logicalMap")} viewBox={`0 0 ${size.w} ${size.h}`}>
        <rect className="map-paper" width={size.w} height={size.h} />
        {edges.map((e) => {
          const { d, label: at } = edgeGeometry(data, pos, e.a, e.b);
          return (
            <g key={e.key} className={`map-session ${e.state}`} data-state={e.state}>
              <title>{e.sessions.map((s) => t(s.state === "Established" ? "mapApp.sessionUp" : "mapApp.session", { session: `${s.dev} ${s.name} → AS${s.peerAs} ${s.peer}`, state: s.state, received: s.received, sent: s.sent })).join("\n")}</title>
              <path d={d} />
              <text x={at.x + 4} y={at.y - 4}>
                ↓{e.received} ↑{e.sent}
              </text>
            </g>
          );
        })}
        {data.devices.map((d) => label(d))}
        {data.devices.map((d) => device(d, pos.get(d.id)!))}
        <Legend x={8} y={8} items={[["up", "Established"], ["partial", t("mapApp.legend.partial")], ["down", t("mapApp.legend.notUp")]]} />
      </svg>
      {data.sessions.length === 0 && <p className="map-note muted">{t("mapApp.noSessions")}</p>}
      {unplaced.length > 0 && (
        <p className="map-note">
          {t("mapApp.unplaced", { sessions: unplaced.map((s) => `${s.dev} ${s.name} (${s.peer}, ${s.state})`) })}
        </p>
      )}
    </>
  );
}

/** Legend box: at least 112 px wide, wider when a translated label needs it (measured where the browser can). */
function Legend({ x, y, items }: { x: number; y: number; items: [string, string][] }) {
  const keys = useRef<SVGGElement>(null);
  const [width, setWidth] = useState(112);
  const labels = items.map(([, text]) => text).join("\n");
  useLayoutEffect(() => {
    const g = keys.current;
    if (g && typeof g.getBBox === "function") setWidth(Math.max(112, Math.ceil(g.getBBox().width) + 12));
  }, [labels]);
  return (
    <g className="map-legend" transform={`translate(${x},${y})`} aria-hidden="true">
      <rect width={width} height={items.length * 12 + 6} />
      <g ref={keys}>
        {items.map(([cls, text], i) => (
          <g key={cls} className={`map-key ${cls}`} transform={`translate(6,${i * 12 + 9})`}>
            <line x1={0} y1={0} x2={14} y2={0} />
            <text x={20} y={3}>
              {text}
            </text>
          </g>
        ))}
      </g>
    </g>
  );
}

/** Backbone view (M6): each city as a box with its routers, and the long-haul links between them with distance, delay and load. */
function Backbone({ data, device }: { data: MapView; device: DeviceFn }) {
  const t = useT();
  const { w, h } = BACKBONE;
  const { boxes, pos } = backboneLayout(data, w, h);
  const longHaul = data.links.filter((l) => l.longHaul && pos.has(l.a.dev) && pos.has(l.b.dev));
  const routers = data.devices.filter((d) => pos.has(d.id));
  return (
    <>
      <svg className="map-svg" role="group" aria-label={t("mapApp.backboneMap")} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges">
        <rect className="map-ground" width={w} height={h} />
        {boxes.map(({ city, box }) => (
          <g key={city.id} className="map-site datacenter" role="img" aria-label={city.name}>
            <rect x={box.x} y={box.y} width={box.w} height={box.h} />
            <rect className="map-roof" x={box.x} y={box.y} width={box.w} height={4} />
            <text className="map-label" x={box.x + box.w / 2} y={box.y - 8} textAnchor="middle">
              {city.km > 0 ? t("mapApp.cityKm", { name: city.name, km: city.km }) : city.name}
            </text>
          </g>
        ))}
        {longHaul.map((l) => {
          const p = pos.get(l.a.dev)!;
          const q = pos.get(l.b.dev)!;
          const info = l.longHaul!;
          return (
            <g key={info.circuit} className={`map-link ${loadOf(l)}`} data-load={loadOf(l)}>
              <title>{`${t("mapApp.longHaul", { circuit: info.circuit, carrier: info.carrier, km: info.km, rtt: info.rttMs })}\n${linkTitle(t, l)}`}</title>
              <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
              {l.up && <Dots p={p} q={q} mbps={l.ab} capacity={l.capacity} />}
              {l.up && <Dots p={q} q={p} mbps={l.ba} capacity={l.capacity} />}
              <text className="map-label" x={(p.x + q.x) / 2} y={(p.y + q.y) / 2 - 6} textAnchor="middle">
                {`${info.km} km · ${info.rttMs} ms`}
              </text>
            </g>
          );
        })}
        {routers.map((d) => {
          const p = pos.get(d.id)!;
          return (
            <text key={`l-${d.id}`} className="map-label" x={p.x} y={p.y + 18} textAnchor="middle" aria-hidden="true">
              {d.label}
            </text>
          );
        })}
        {routers.map((d) => device(d, pos.get(d.id)!))}
      </svg>
      {longHaul.length === 0 && <p className="map-note muted">{t("mapApp.noLongHaul")}</p>}
    </>
  );
}
