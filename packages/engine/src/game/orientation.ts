import type { Protocol } from "@bgp-tycoon/core";
import { compiledOf, netOf, type Engine } from "./engine.ts";

/** A BGP protocol of a player router's applied config toward one neighbour AS. */
export interface OrientationSession { proto: string; established: boolean; importAll: boolean }

/**
 * Read-only facts about the player's network for the client's orientation quest: which routers run an applied
 * config, and for each transit contract and customer the applied BGP protocols toward that AS (by neighbour ASN),
 * whether they are Established and whether any of their channels imports `all`.
 */
export interface OrientationFacts {
  /** Player routers whose applied `bird.conf` is not empty. */
  configured: number[];
  transit: { router: number; provider: number; sessions: OrientationSession[] }[];
  customers: { router: number; asn: number; sessions: OrientationSession[] }[];
}

type Bgp = Extract<Protocol, { kind: "bgp" }>;

export function orientationFacts(e: Engine): OrientationFacts {
  const s = e.state;
  const w = s.world;
  const net = netOf(e);
  const sessionsTo = (router: number, asn: number): OrientationSession[] => {
    const r = w.routers[router];
    const config = r ? compiledOf(e, r).config : null;
    if (!config) return [];
    return config.protocols
      .filter((p): p is Bgp => p.kind === "bgp" && p.neighbor.asn === asn)
      .map((p) => ({
        proto: p.name,
        established: net.sessions.some((x) => x.router === router && x.proto === p.name && x.state === "Established"),
        importAll: p.channels.some((c) => c.import.kind === "all"),
      }));
  };
  return {
    configured: s.routers.map((o) => o.router).filter((id) => (w.routers[id]?.configs["bird.conf"] ?? "").trim() !== ""),
    transit: s.contracts.map((t) => ({ router: t.router, provider: t.provider, sessions: sessionsTo(t.router, t.provider) })),
    customers: s.customers.map((c) => ({ router: c.router, asn: c.asn, sessions: sessionsTo(c.router, c.asn) })),
  };
}
