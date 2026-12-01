import { compareRoutes, type ForwardOutcome, type Neighbor, type Route, type TraceHop, type World } from "@bgp-tycoon/sim";
import type { View } from "../../protocol.ts";
import { asMap, cityName } from "./common.ts";

export type RpkiStatus = "valid" | "invalid" | "not-found";

/** RFC 6811 origin validation against `world.roas`: not-found without a ROA for the prefix. */
export function rpkiStatus(world: World, prefix: number, origin: number): RpkiStatus {
  const roas = world.roas.filter((r) => r.prefix === prefix);
  if (roas.length === 0) return "not-found";
  return roas.some((r) => r.asn === origin) ? "valid" : "invalid";
}

export interface RouteRow {
  /** 1-based, most preferred first. */
  rank: number;
  best: boolean;
  /** "*" on the best route. */
  mark: "*" | "";
  path: number[];
  /** "AS64600 AS64612", or "(local)" for a locally originated route. */
  pathText: string;
  /** "AS64600 Aster Global → …", for the `title` tooltip. */
  pathTitle: string;
  /** Link the route was learned over; -1 when local. */
  via: number;
  /** City of `via`, or "local". */
  nextHopCity: string;
  localPref: number;
  med: number;
  rel: Neighbor | "self";
  rpki: RpkiStatus;
}

/** Looking glass table (decision 5) from a `lookingGlass` query result. Sorted most preferred first. */
export function routeRows(world: World, routes: readonly Route[]): RouteRow[] {
  const ases = asMap(world);
  return routes
    .slice()
    .sort(compareRoutes)
    .map((r, i) => {
      const link = r.via >= 0 ? world.links[r.via] : undefined;
      const origin = r.path.at(-1) ?? r.from;
      return {
        rank: i + 1,
        best: i === 0,
        mark: i === 0 ? "*" : "",
        path: r.path.slice(),
        pathText: r.path.length === 0 ? "(local)" : r.path.map((a) => `AS${a}`).join(" "),
        pathTitle: r.path.map((a) => `AS${a} ${ases.get(a)?.name ?? "?"}`).join(" → "),
        via: r.via,
        nextHopCity: link ? cityName(world, link.city) : "local",
        localPref: r.localPref,
        med: r.med,
        rel: r.rel,
        rpki: rpkiStatus(world, r.prefix, origin),
      };
    });
}

export interface TracerouteResult {
  outcome: ForwardOutcome;
  hops: TraceHop[];
}

/** Traceroute output (decision 6): `1  AS64600 Aster Global  Corvel  3.0 ms` per hop, then the outcome. */
export function tracerouteLines(world: World, result: TracerouteResult): string[] {
  const ases = asMap(world);
  const label = (asn: number) => `AS${asn} ${ases.get(asn)?.name ?? "?"}`;
  const lines = result.hops.map(
    (h, i) => `${i + 1}  ${label(h.asn)}  ${cityName(world, h.city)}  ${(h.latencyMs / 1000).toFixed(1)} ms`,
  );
  const last = result.hops.at(-1);
  if (result.outcome === "hijacked" && last) lines.push(`hijacked by ${label(last.asn)}`);
  else lines.push(result.outcome);
  return lines;
}

export interface PrefixOption {
  id: number;
  /** "10.1.0.0/16 (Aster Global)". */
  label: string;
}

export function prefixOptions(world: World): PrefixOption[] {
  const ases = asMap(world);
  return world.prefixes.map((p) => ({ id: p.id, label: `${p.label} (${ases.get(p.owner)?.name ?? `AS${p.owner}`})` }));
}

export type RoaState = "locked" | "missing" | "published";

/** "Create ROA" status for the player's own prefix (decision 4). */
export function roaState(world: World, view: View): RoaState {
  if (!view.unlocked.roa) return "locked";
  const P = world.playerAsn;
  const mine = world.prefixes.find((p) => p.owner === P);
  return mine && world.roas.some((r) => r.prefix === mine.id && r.asn === P) ? "published" : "missing";
}
