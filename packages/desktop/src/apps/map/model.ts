/** Map app layout and classification: pure functions over the engine's `MapView`. */
import type { MapCity, MapLink, MapSession, MapSite, MapView } from "../../rpc.ts";

/** Pixels per city tile. */
export const TILE = 16;
/** Spacing of device icons inside a site, px. */
const DEVICE_GAP = 22;

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const devicesAt = (v: MapView, site: string) => v.devices.filter((d) => d.site === site);

/** Device icon centres in the city view: a site's devices in a small grid centred on its tile. */
export function cityPositions(v: MapView): Map<string, Point> {
  const out = new Map<string, Point>();
  for (const site of v.sites) {
    const ds = devicesAt(v, site.id);
    const cols = Math.ceil(Math.sqrt(ds.length));
    const rows = Math.ceil(ds.length / Math.max(cols, 1));
    const cx = site.x * TILE + TILE / 2;
    const cy = site.y * TILE + TILE / 2;
    ds.forEach((d, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      out.set(d.id, { x: cx + (col - (cols - 1) / 2) * DEVICE_GAP, y: cy + (row - (rows - 1) / 2) * DEVICE_GAP });
    });
  }
  return out;
}

/** A site's building: around its devices, at least 4 × 3 tiles. */
export function siteBox(v: MapView, site: MapSite): Box {
  const ds = devicesAt(v, site.id).length;
  const cols = Math.max(1, Math.ceil(Math.sqrt(ds)));
  const rows = Math.max(1, Math.ceil(ds / cols));
  const w = Math.max(4 * TILE, cols * DEVICE_GAP + TILE);
  const h = Math.max(3 * TILE, rows * DEVICE_GAP + TILE);
  return { x: site.x * TILE + TILE / 2 - w / 2, y: site.y * TILE + TILE / 2 - h / 2, w, h };
}

/** Spreads `n` items evenly over `from`–`to`, centres of equal slots. */
const spread = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + ((i + 0.5) * (to - from)) / n);

/**
 * Logical view (plan decision 6): player routers in the middle row, upstreams above, customers below, the IX route
 * servers and the members the player has sessions with in a column on the right. Order within a row follows the
 * view. Other IX members and the fabric (a switch, no BGP) get no position: the logical view leaves them out.
 */
export function logicalPositions(v: MapView, w: number, h: number): Map<string, Point> {
  const out = new Map<string, Point>();
  const right = w * 0.82;
  const row = (role: string, y: number) => {
    const ds = v.devices.filter((d) => d.role === role);
    spread(ds.length, 0, right).forEach((x, i) => out.set(ds[i]!.id, { x, y }));
  };
  row("upstream", h * 0.16);
  row("player", h * 0.5);
  row("customer", h * 0.84);
  const peered = new Set(v.sessions.map((s) => s.peerDev));
  const ix = v.devices.filter((d) => d.role === "routeserver" || (d.role === "member" && peered.has(d.id)));
  spread(ix.length, h * 0.2, h * 0.8).forEach((y, i) => out.set(ix[i]!.id, { x: w * 0.92, y }));
  return out;
}

/** Width of a map label, px: `svg text` is 12 px monospace, about 0.6 em per character. */
export const labelWidth = (text: string): number => text.length * 7.2;

/** Centre of a label of `width` placed at `x`, moved so the whole label stays inside 0–`w`. */
export const clampLabelX = (x: number, width: number, w: number): number => Math.min(Math.max(x, width / 2 + 2), w - width / 2 - 2);

/** A router's label in the logical view. */
export const logicalText = (d: { label: string; asn: number }): string => `${d.label} · AS${d.asn}`;

export interface Label {
  x: number;
  y: number;
  anchor: "start" | "middle";
  /** Rotation in degrees about (x, y): slanted labels run down to the right. */
  rotate: number;
}

const SLANT = 35;

/**
 * Labels under the routers in the logical view: centred and kept inside the drawing. A row whose centred labels would
 * overlap (many customers) gets slanted labels instead. Returns them with the drawing size they need (at least w × h).
 */
export function logicalLabels(v: MapView, pos: Map<string, Point>, w: number, h: number): { labels: Map<string, Label>; size: { w: number; h: number } } {
  const labels = new Map<string, Label>();
  const size = { w, h };
  const rows = new Map<number, MapView["devices"]>();
  for (const d of v.devices) {
    const y = pos.get(d.id)!.y;
    rows.set(y, [...(rows.get(y) ?? []), d]);
  }
  const rad = (SLANT * Math.PI) / 180;
  for (const row of rows.values()) {
    const sorted = [...row].sort((a, b) => pos.get(a.id)!.x - pos.get(b.id)!.x);
    const crowded = sorted.some((d, i) => {
      const next = sorted[i + 1];
      return next !== undefined && pos.get(next.id)!.x - pos.get(d.id)!.x < (labelWidth(logicalText(d)) + labelWidth(logicalText(next))) / 2 + 8;
    });
    for (const d of sorted) {
      const p = pos.get(d.id)!;
      const width = labelWidth(logicalText(d));
      if (!crowded) {
        labels.set(d.id, { x: clampLabelX(p.x, width, w), y: p.y + 18, anchor: "middle", rotate: 0 });
        continue;
      }
      const label: Label = { x: p.x - 4, y: p.y + 14, anchor: "start", rotate: SLANT };
      labels.set(d.id, label);
      size.w = Math.max(size.w, Math.ceil(label.x + width * Math.cos(rad) + 4));
      size.h = Math.max(size.h, Math.ceil(label.y + width * Math.sin(rad) + 8));
    }
  }
  return { labels, size };
}

/**
 * A logical-view edge as an SVG path and the point for its label: straight, or bowed upwards when another router sits on
 * the straight line between its ends (the first and third router with the second between them), which would otherwise hide it under two other edges.
 */
export function edgeGeometry(v: MapView, pos: Map<string, Point>, a: string, b: string): { d: string; label: Point } {
  const p = pos.get(a)!;
  const q = pos.get(b)!;
  const hidden =
    p.y === q.y &&
    v.devices.some((d) => {
      const o = pos.get(d.id)!;
      return d.id !== a && d.id !== b && o.y === p.y && o.x > Math.min(p.x, q.x) && o.x < Math.max(p.x, q.x);
    });
  const mx = (p.x + q.x) / 2;
  if (!hidden) return { d: `M${p.x} ${p.y}L${q.x} ${q.y}`, label: { x: mx, y: (p.y + q.y) / 2 } };
  // A quadratic curve peaks halfway to its control point: `lift` above the row.
  const lift = Math.abs(q.x - p.x) / 4;
  return { d: `M${p.x} ${p.y}Q${mx} ${p.y - 2 * lift} ${q.x} ${q.y}`, label: { x: mx, y: p.y - lift } };
}

export type EdgeState = "up" | "partial" | "down";

/** The sessions between two routers, drawn as one edge; counts are from the player router `a`'s side. */
export interface SessionEdge {
  key: string;
  a: string;
  b: string;
  state: EdgeState;
  received: number;
  sent: number;
  sessions: MapSession[];
}

/** Groups player sessions by router pair. iBGP pairs count prefixes from the first router's sessions only. */
export function sessionEdges(v: MapView): SessionEdge[] {
  const players = new Set(v.devices.filter((d) => d.role === "player").map((d) => d.id));
  const edges = new Map<string, SessionEdge>();
  for (const s of v.sessions) {
    if (s.peerDev === null || !v.devices.some((d) => d.id === s.peerDev)) continue;
    const [a, b] = players.has(s.peerDev) && s.peerDev < s.dev ? [s.peerDev, s.dev] : [s.dev, s.peerDev];
    const key = `${a}|${b}`;
    let e = edges.get(key);
    if (!e) edges.set(key, (e = { key, a, b, state: "up", received: 0, sent: 0, sessions: [] }));
    e.sessions.push(s);
    if (s.dev === a) {
      e.received += s.received;
      e.sent += s.sent;
    }
  }
  for (const e of edges.values()) {
    const up = e.sessions.filter((s) => s.state === "Established").length;
    e.state = up === e.sessions.length ? "up" : up === 0 ? "down" : "partial";
  }
  return [...edges.values()];
}

/** Player sessions the map cannot draw: no router owns the neighbour address. */
export const unplacedSessions = (v: MapView): MapSession[] => v.sessions.filter((s) => s.peerDev === null || !v.devices.some((d) => d.id === s.peerDev));

export type Load = "down" | "idle" | "low" | "mid" | "high" | "full";

/** Utilisation colour band; `full` matches Monitor's 90% alert. */
export function loadOf(l: MapLink): Load {
  if (!l.up) return "down";
  if (l.ab === 0 && l.ba === 0) return "idle";
  if (l.utilisation >= 0.9) return "full";
  if (l.utilisation >= 0.7) return "high";
  if (l.utilisation >= 0.4) return "mid";
  return "low";
}

/** Traffic dots per direction (0–3) and seconds per trip: busier links show more, faster dots. */
export function dots(mbps: number, capacity: number): { n: number; dur: number } {
  if (mbps <= 0 || capacity <= 0) return { n: 0, dur: 0 };
  const u = Math.min(1, mbps / capacity);
  return { n: 1 + Math.min(2, Math.floor(u * 3)), dur: Math.round((5 - 3.5 * u) * 10) / 10 };
}

export const rate = (mbps: number): string => (mbps >= 1000 ? `${Math.round(mbps / 100) / 10} Gbps` : `${Math.round(mbps)} Mbps`);

/** The part of the view in city `city` (M6): its sites, the devices at them and the links between those devices. */
export function cityView(v: MapView, city: string): MapView {
  const sites = v.sites.filter((s) => s.city === city);
  const ids = new Set(sites.map((s) => s.id));
  const devices = v.devices.filter((d) => ids.has(d.site));
  const on = new Set(devices.map((d) => d.id));
  return { ...v, sites, devices, links: v.links.filter((l) => on.has(l.a.dev) && on.has(l.b.dev)) };
}

/**
 * Backbone view (M6): one box per city side by side, holding that city's player routers in a column. Long-haul links
 * run between the boxes.
 */
export function backboneLayout(v: MapView, w: number, h: number): { boxes: { city: MapCity; box: Box }[]; pos: Map<string, Point> } {
  const pos = new Map<string, Point>();
  const slot = w / Math.max(v.cities.length, 1);
  const cityOf = new Map(v.sites.map((s) => [s.id, s.city]));
  const boxes = v.cities.map((city, i) => {
    const routers = v.devices.filter((d) => d.role === "player" && cityOf.get(d.site) === city.id);
    const cx = slot * (i + 0.5);
    spread(routers.length, h * 0.3, h * 0.8).forEach((y, j) => pos.set(routers[j]!.id, { x: cx, y }));
    return { city, box: { x: cx - slot * 0.3, y: h * 0.18, w: slot * 0.6, h: h * 0.7 } };
  });
  return { boxes, pos };
}
