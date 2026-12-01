import {
  ActionError,
  applyAction,
  asIndex,
  computeRoutes,
  createEngine,
  engineFromState,
  bgpInputFor,
  netWorth,
  playerReach,
  routesOf,
  routingKey,
  step,
  traceroute,
  trafficOf,
  type ActionLogEntry,
  type Engine,
  type LogEntry,
  type SessionPolicy,
} from "@bgp-tycoon/sim";
import type { FromWorker, LinkView, Query, Speed, ToWorker, View } from "../protocol.ts";
import { SNAPSHOT_EVERY } from "../protocol.ts";

const VIEW_LOG = 50;

export interface Handler {
  onMessage(m: ToWorker): void;
  tick(): void;
  readonly speed: Speed;
  /** Test hook: the live engine, null before `new`/`load`. */
  readonly engine: Engine | null;
  readonly log: readonly ActionLogEntry[];
}

/**
 * `e` with routes for the current routingVersion, for reading between ticks.
 * Converged routes go into the engine's own route cache, and `routesOf` installs them: they are exactly what
 * `step` would compute, and `routesOf` logs nothing for them. Unsettled routes stay in a throwaway copy, because
 * `routesOf` would log "Routing did not settle" now, ahead of entries that `step` logs before it routes (bills,
 * unlocks, events), and a replay would put it after them.
 */
function readable(e: Engine): Engine {
  const v = e.state.routingVersion;
  if (e.routes !== null && e.routesVersion === v) return e;
  const input = bgpInputFor(e.state);
  const key = routingKey(input);
  const routes = e.routeCache.get(key) ?? computeRoutes(input);
  if (!routes.converged) return { ...e, routes, routesVersion: v, traffic: null, trafficKey: "" };
  e.routeCache.set(key, routes);
  routesOf(e);
  return e;
}

export function createHandler(post: (m: FromWorker) => void): Handler {
  let engine: Engine | null = null;
  let log: ActionLogEntry[] = [];
  let speed: Speed = 0;
  let sentLinks = -1;
  let sentRoas = -1;

  function postWorld(force: boolean): void {
    if (!engine) return;
    const w = engine.state.world;
    if (!force && w.links.length === sentLinks && w.roas.length === sentRoas) return;
    sentLinks = w.links.length;
    sentRoas = w.roas.length;
    post({ type: "world", world: w });
  }

  function buildView(e: Engine): View {
    const s = e.state;
    const r = readable(e);
    const loads = trafficOf(r).loads;
    const links: LinkView[] = s.world.links.map((l) => {
      const st = s.links[l.id];
      const status = st?.status ?? "removed";
      const load = status === "up" ? (loads[l.id] ?? 0) : 0;
      return {
        id: l.id,
        status,
        load,
        util: l.capacityMbps > 0 ? Math.trunc((load * 1000) / l.capacityMbps) : 0,
        capacity: l.capacityMbps,
        commit: st?.commitMbps ?? 0,
        price: st?.pricePerMbps ?? 0,
      };
    });
    const P = s.world.playerAsn;
    const me = s.world.ases.find((a) => a.asn === P);
    const own = `${P}:`;
    const sessions: Record<number, SessionPolicy> = {};
    for (const [key, policy] of Object.entries(s.policies.sessions))
      if (key.startsWith(own)) sessions[Number(key.slice(own.length))] = structuredClone(policy);
    return {
      tick: s.tick,
      cash: s.cash,
      netWorth: netWorth(s),
      playerPrice: s.playerPrice,
      marketPrice: s.marketPrice,
      pops: me ? me.cities.slice() : [],
      ixMemberships: s.ixMemberships.slice(),
      customers: s.customers.map((c) => ({ ...c })),
      links,
      events: s.events.map((ev) => ({ ...ev, links: ev.links.slice() })),
      log: s.log.slice(-VIEW_LOG),
      lastReport: s.lastReport ? { ...s.lastReport } : null,
      unlocked: { ...s.unlocked },
      blackholed: s.blackholed.slice(),
      reach: playerReach(r),
      ended: s.ended,
      endReason: s.endReason,
      speed,
      worldLinkCount: s.world.links.length,
      sessions,
      rov: s.policies.ases[P]?.rov === true,
      transitPriceFactor: s.transitPriceFactor,
      routingVersion: s.routingVersion,
    };
  }

  function postView(): void {
    if (engine) post({ type: "view", view: buildView(engine) });
  }

  /** Copied here so the client can keep it while the engine moves on (a real worker clones it again). */
  function postSnapshot(): void {
    if (engine) post({ type: "snapshot", state: structuredClone(engine.state), log: structuredClone(log) });
  }

  function start(e: Engine, entries: ActionLogEntry[]): void {
    engine = e;
    log = entries;
    speed = 0;
    postWorld(true);
    postView();
    postSnapshot();
  }

  function runQuery(e: Engine, q: Query): unknown {
    switch (q.kind) {
      case "lookingGlass": {
        const routes = routesOf(readable(e));
        const i = asIndex(routes).get(q.asn);
        return i === undefined ? [] : (routes.candidates[i]?.[q.prefix] ?? []);
      }
      case "traceroute": {
        const r = readable(e);
        return traceroute(e.state, routesOf(r), trafficOf(r).loads, q.fromAsn, q.prefix);
      }
    }
  }

  function handle(m: ToWorker): void {
    switch (m.type) {
      case "new":
        start(createEngine(m.seed), []);
        return;
      case "load":
        start(engineFromState(m.state), m.log.slice());
        return;
      case "speed":
        speed = m.speed;
        postView();
        return;
      case "action": {
        if (!engine) {
          post({ type: "actionResult", reqId: m.reqId, ok: false, error: "No game running" });
          return;
        }
        try {
          if (engine.state.ended) throw new ActionError("Run has ended");
          applyAction(engine, m.action);
        } catch (err) {
          if (!(err instanceof ActionError)) throw err;
          post({ type: "actionResult", reqId: m.reqId, ok: false, error: err.message });
          return;
        }
        log.push({ tick: engine.state.tick, action: m.action });
        post({ type: "actionResult", reqId: m.reqId, ok: true });
        postWorld(false);
        postView();
        postSnapshot();
        return;
      }
      case "query":
        post({ type: "queryResult", reqId: m.reqId, result: engine ? runQuery(engine, m.query) : null });
        return;
      case "fastForward":
        if (!engine) return;
        while (!engine.state.ended) step(engine, []);
        speed = 0;
        postWorld(false);
        postView();
        postSnapshot();
        return;
    }
  }

  function advance(): void {
    if (!engine || speed === 0 || engine.state.ended) return;
    const s = engine.state;
    const t = s.tick;
    // Every entry `step` logs carries tick t; entries already stamped t came from actions or a loaded save.
    const seen = new Set(s.log.filter((l) => l.tick === t));
    step(engine, []);
    const explained: LogEntry[] = s.log.filter((l) => l.tick === t && l.explain !== undefined && !seen.has(l));
    if (explained.length > 0 || s.ended) speed = 0;
    postWorld(false);
    postView();
    for (const reason of explained) post({ type: "pause", reason });
    if (s.tick % SNAPSHOT_EVERY === 0 || s.ended) postSnapshot();
  }

  /**
   * A bug (anything but an ActionError) pauses the game and is reported instead of killing the worker silently;
   * the client fails its pending requests. No view is posted here: building it may be what threw.
   */
  function guard(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      speed = 0;
      post({ type: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  return {
    get speed() {
      return speed;
    },
    get engine() {
      return engine;
    },
    get log() {
      return log;
    },
    onMessage: (m) => guard(() => handle(m)),
    tick: () => guard(advance),
  };
}
