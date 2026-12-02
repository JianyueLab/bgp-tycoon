/** Power: feed loads, trips, maintenance and single-fed detection (plan decision 4). */
import { DEVICE_MODELS } from "./catalogue.ts";
import type { DcDevice, DcState, Feed } from "./types.ts";

export const FEEDS: readonly Feed[] = ["A", "B"];

export const feedKey = (rack: string, feed: Feed) => `${rack}:${feed}`;

export interface FeedReport {
  rack: string;
  feed: Feed;
  w: number;
  maxW: number;
  live: boolean;
  tripped: boolean;
  /** Down for planned maintenance today. */
  maintenance: boolean;
}

export interface PowerReport {
  feeds: FeedReport[];
  /** Device ids with at least one PSU on a live feed. */
  powered: Set<string>;
  /** Racked devices whose connected PSUs all sit on one feed (or none). */
  singleFed: string[];
  /** Feeds that tripped during this settlement. */
  tripped: string[];
}

/** Live feeds a device draws from. */
function liveFeeds(d: DcDevice, live: (rack: string, f: Feed) => boolean): Feed[] {
  if (d.rack === null) return [];
  const rack = d.rack;
  return d.psus.filter((f): f is Feed => f !== null && live(rack, f));
}

/**
 * Settles power for one day: draw is split across each device's live PSUs; any feed over its
 * limit trips, which moves its load to the other feeds and may trip them in turn. Returns the
 * state with new trips persisted, plus a report. `down` holds `feedKey`s under maintenance.
 */
export function settlePower(dc: DcState, down: ReadonlySet<string> = new Set()): { dc: DcState; report: PowerReport } {
  const tripped = new Set(dc.racks.flatMap((r) => FEEDS.filter((f) => r.pdus[f].tripped).map((f) => feedKey(r.id, f))));
  const newly: string[] = [];
  const live = (rack: string, f: Feed) => !tripped.has(feedKey(rack, f)) && !down.has(feedKey(rack, f));
  let load = new Map<string, number>();
  for (;;) {
    load = new Map();
    for (const d of dc.devices) {
      const feeds = liveFeeds(d, live);
      for (const f of feeds) {
        const k = feedKey(d.rack!, f);
        load.set(k, (load.get(k) ?? 0) + DEVICE_MODELS[d.model].drawW / feeds.length);
      }
    }
    const over = dc.racks.flatMap((r) => FEEDS.filter((f) => live(r.id, f) && (load.get(feedKey(r.id, f)) ?? 0) > r.pdus[f].maxW).map((f) => feedKey(r.id, f)));
    if (over.length === 0) break;
    for (const k of over) {
      tripped.add(k);
      newly.push(k);
    }
  }
  const racks = dc.racks.map((r) =>
    FEEDS.some((f) => tripped.has(feedKey(r.id, f)) !== r.pdus[f].tripped)
      ? { ...r, pdus: { A: { ...r.pdus.A, tripped: tripped.has(feedKey(r.id, "A")) }, B: { ...r.pdus.B, tripped: tripped.has(feedKey(r.id, "B")) } } }
      : r,
  );
  const feeds = dc.racks.flatMap((r) =>
    FEEDS.map((f): FeedReport => {
      const k = feedKey(r.id, f);
      return { rack: r.id, feed: f, w: load.get(k) ?? 0, maxW: r.pdus[f].maxW, live: live(r.id, f), tripped: tripped.has(k), maintenance: down.has(k) };
    }),
  );
  const powered = new Set(dc.devices.filter((d) => liveFeeds(d, live).length > 0).map((d) => d.id));
  const singleFed = dc.devices.filter((d) => d.rack !== null && new Set(d.psus.filter((f) => f !== null)).size < 2).map((d) => d.id);
  return { dc: newly.length ? { ...dc, racks } : dc, report: { feeds, powered, singleFed, tripped: newly } };
}

/** Clears a trip from DCIM. The next settlement trips it again if the load still exceeds the limit. */
export function resetFeed(dc: DcState, rack: string, feed: Feed): DcState {
  return { ...dc, racks: dc.racks.map((r) => (r.id === rack ? { ...r, pdus: { ...r.pdus, [feed]: { ...r.pdus[feed], tripped: false } } } : r)) };
}
