/** Map app layout and classification: pure functions over the engine's `MapView`. */
import type { MapLink, MapSession, MapSite, MapView } from "../../rpc.ts";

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
 * Logical view (plan decision 6): player routers in the middle row, upstreams above, customers below,
 * IX route servers in a column on the right. Order within a row follows the view.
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
  const rs = v.devices.filter((d) => d.role === "routeserver");
  spread(rs.length, h * 0.3, h * 0.7).forEach((y, i) => out.set(rs[i]!.id, { x: w * 0.92, y }));
  return out;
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
