import type { Action, World } from "@bgp-tycoon/sim";
import type { FromWorker, View } from "../../protocol.ts";
import { createHandler, type Handler } from "../../worker/handler.ts";

/** Test helper: a real game driven through the worker handler. */
export interface Game {
  h: Handler;
  readonly world: World;
  readonly view: View;
  /** Apply an action; throws with the ActionError text when the sim refuses it. */
  act(action: Action): void;
  /** Tick `n` times, resuming after auto-pauses. */
  run(n: number): void;
}

export function newGame(seed = "panels"): Game {
  const out: FromWorker[] = [];
  const h = createHandler((m) => out.push(m));
  h.onMessage({ type: "new", seed });
  let req = 0;
  const last = <T extends FromWorker["type"]>(type: T) => out.findLast((m) => m.type === type) as Extract<FromWorker, { type: T }>;
  return {
    h,
    get world() {
      return last("world").world;
    },
    get view() {
      return last("view").view;
    },
    act(action) {
      const reqId = ++req;
      h.onMessage({ type: "action", reqId, action });
      const res = out.findLast((m) => m.type === "actionResult" && m.reqId === reqId);
      if (res?.type === "actionResult" && !res.ok) throw new Error(res.error);
    },
    run(n) {
      for (let i = 0; i < n && !h.engine!.state.ended; i++) {
        if (h.speed === 0) h.onMessage({ type: "speed", speed: 3 });
        h.tick();
      }
    },
  };
}

export interface Played extends Game {
  /** City of the new PoP: has an IX and a tier-1, and is not home. */
  city: number;
  ix: number;
  /** Tier-1 the player bought transit from in `city`. */
  provider: number;
  transitLink: number;
  /** An AS that accepted peering at `ix`. */
  peer: number;
  peerLink: number;
}

/** PoP in an IX city with a tier-1, transit from that tier-1, IX membership and one accepted peering. */
export function playedGame(seed = "panels"): Played {
  const g = newGame(seed);
  const w = g.world;
  const P = w.playerAsn;
  const home = w.ases.find((a) => a.asn === P)!.home;
  const ix = w.ixes.find((x) => x.city !== home && w.ases.some((a) => a.kind === "tier1" && a.cities.includes(x.city)))!;
  const provider = w.ases.find((a) => a.kind === "tier1" && a.cities.includes(ix.city))!.asn;
  g.act({ type: "buildPop", city: ix.city });
  g.act({ type: "buyTransit", provider, city: ix.city, mbps: 1000 });
  const transitLink = g.world.links.length - 1;
  g.act({ type: "joinIx", ix: ix.id });
  const open = w.ases.filter((a) => a.kind !== "tier1" && a.kind !== "player" && a.policy === "open" && a.cities.includes(ix.city));
  for (let i = 0; i < 20; i++) {
    for (const a of open) {
      const before = g.world.links.length;
      try {
        g.act({ type: "requestPeering", asn: a.asn, ix: ix.id });
      } catch {
        continue;
      }
      if (g.world.links.length > before)
        return Object.assign(g, { city: ix.city, ix: ix.id, provider, transitLink, peer: a.asn, peerLink: before });
    }
  }
  throw new Error("playedGame: no peering accepted");
}
