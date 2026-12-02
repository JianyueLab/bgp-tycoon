import { bird2 } from "@bgp-tycoon/bird";
import type { World } from "@bgp-tycoon/core";
import {
  ActionError,
  applyAction,
  busierMbps,
  compileOptions,
  createEngine,
  deserialize,
  diffLines,
  engineFromState,
  MONTH_DAYS,
  monthlyProfit,
  netOf,
  operationsScore,
  orientationFacts,
  ROUTER_MODELS,
  runCommand,
  serialize,
  step,
  trafficOf,
  type Engine,
  type LedgerEntry,
} from "@bgp-tycoon/engine";
import type { ConfigRef, FromWorker, LinkView, MonthTotals, PortView, Query, QueryResults, SessionView, Speed, ToWorker, View } from "../protocol.ts";
import { monthOf, PROFIT_MONTHS, SNAPSHOT_EVERY, VIEW_LOG } from "../protocol.ts";

export interface Handler {
  onMessage(m: ToWorker): void;
  /** Simulates one day when unpaused. */
  tick(): void;
  readonly speed: Speed;
  /** Test hook: the live engine, null before `new`/`load`. */
  readonly engine: Engine | null;
}

/** What `world` messages track: routers, links (with capacities, which resizes change) and IX memberships, not configs or link state. */
function structureKey(w: World): string {
  return `${w.routers.map((r) => `${r.hostname}/${r.interfaces.length}`).join(",")}|${w.links.map((l) => l.capacityMbps).join(",")}|${w.ixMembers.length}|${w.relations.length}`;
}

/** The last month whose bill day has passed, itemised; month 1 so far before the first bill. `day` is `state.day`. */
export function billsOf(ledger: readonly LedgerEntry[], day: number): View["bills"] {
  const billed = Math.floor((day - 1) / MONTH_DAYS);
  const month = Math.max(1, billed);
  return { month, complete: billed >= 1, entries: ledger.filter((l) => monthOf(l.day) === month) };
}

/** Income and expenses per month for the last `PROFIT_MONTHS` months up to the current one. */
export function monthTotals(ledger: readonly LedgerEntry[], day: number): MonthTotals[] {
  const current = monthOf(day - 1);
  const first = Math.max(1, current - PROFIT_MONTHS + 1);
  const months: MonthTotals[] = [];
  for (let m = first; m <= current; m++) months.push({ month: m, income: 0, expense: 0 });
  for (const l of ledger) {
    const t = months[monthOf(l.day) - first];
    if (!t) continue;
    if (l.cents >= 0) t.income += l.cents;
    else t.expense += l.cents;
  }
  return months;
}

export function buildView(e: Engine, speed: Speed): View {
  const s = e.state;
  const w = s.world;
  const mine = (router: number) => w.routers[router]?.asn === w.playerAsn;
  const net = netOf(e);
  const { result } = trafficOf(e);
  const links: LinkView[] = w.links
    .filter((l) => mine(l.a.router) || mine(l.b.router))
    .map((l) => {
      const load = result.linkLoads[l.id] ?? { ab: 0, ba: 0 };
      const mbps = busierMbps(load);
      const { ab, ba } = load;
      return { id: l.id, up: l.up, ab, ba, mbps, capacityMbps: l.capacityMbps, util: l.capacityMbps > 0 ? mbps / l.capacityMbps : 0 };
    });
  const ports: PortView[] = result.portLoads
    .filter((p) => mine(p.router))
    .map((p) => {
      const mbps = Math.max(p.inMbps, p.outMbps);
      return { ix: p.ix, router: p.router, iface: p.iface, inMbps: p.inMbps, outMbps: p.outMbps, mbps, capacityMbps: p.capacityMbps, util: p.capacityMbps > 0 ? mbps / p.capacityMbps : 0 };
    });
  const sessions: SessionView[] = net.sessions
    .filter((x) => mine(x.router))
    .map((x) => ({
      router: x.router,
      proto: x.proto,
      peerRouter: x.peerRouter,
      peerAsn: x.peerRouter === null ? null : (w.routers[x.peerRouter]?.asn ?? null),
      state: x.state,
      info: x.info,
      ibgp: x.ibgp,
    }));
  const routers = s.routers.map((o) => {
    const r = w.routers[o.router]!;
    const m = ROUTER_MODELS[r.model];
    return {
      id: r.id,
      hostname: r.hostname,
      model: r.model,
      datacenter: r.datacenter,
      portsUsed: r.interfaces.filter((i) => i.name !== "lo").length,
      portsTotal: m.ports10g + m.ports100g,
    };
  });
  const since = s.day - MONTH_DAYS;
  return structuredClone({
    day: s.day,
    cash: s.cash,
    difficulty: s.difficulty,
    speed,
    ended: s.ended,
    rpki: s.unlocked.rpki,
    score: operationsScore(s),
    components: s.scoreHistory.at(-1) ?? null,
    scoreTrend: s.scoreHistory.slice(-MONTH_DAYS).map((d) => d.total),
    monthlyProfit: monthlyProfit(s),
    events: s.events,
    alerts: s.log.filter((l) => l.kind === "alert" && l.day >= since),
    log: s.log.slice(-VIEW_LOG),
    assets: { racks: s.racks, routers, circuits: s.circuits, contracts: s.contracts, ixPorts: s.ixPorts, peerings: s.peerings, customers: s.customers },
    links,
    ports,
    sessions,
    // Expired offers stay in the state until the next monthly draw; they can no longer be accepted.
    offers: s.offers.filter((o) => o.expires >= s.day),
    bills: billsOf(s.ledger, s.day),
    months: monthTotals(s.ledger, s.day),
    netVersion: s.netVersion,
    orientation: orientationFacts(e),
  });
}

function configText(e: Engine, router: number, ref: ConfigRef): string {
  const s = e.state;
  switch (ref.kind) {
    case "applied":
      return s.world.routers[router]?.configs["bird.conf"] ?? "";
    case "version":
      return s.history[router]?.[ref.index]?.text ?? "";
    case "text":
      return ref.text;
  }
}

function routerOf(e: Engine, id: number) {
  const r = e.state.world.routers[id];
  if (!r || r.asn !== e.state.world.playerAsn) throw new ActionError(`Router ${id} is not yours`);
  return r;
}

export function runQuery(e: Engine, q: Query): QueryResults[Query["kind"]] {
  const s = e.state;
  const r = routerOf(e, q.router);
  switch (q.kind) {
    case "terminal":
      return runCommand(netOf(e), s.world, r.id, q.command);
    case "config": {
      const applied = r.configs["bird.conf"] ?? "";
      return structuredClone({ applied, draft: s.drafts[r.id] ?? applied, history: s.history[r.id] ?? [] });
    }
    case "diff":
      return diffLines(configText(e, r.id, q.a), configText(e, r.id, q.b));
    case "check":
      return bird2.compile({ "bird.conf": q.text }, compileOptions(s, r)).diagnostics;
  }
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function createHandler(post: (m: FromWorker) => void): Handler {
  let engine: Engine | null = null;
  let speed: Speed = 0;
  let sentWorld = "";

  function postWorld(force: boolean): void {
    if (!engine) return;
    const key = structureKey(engine.state.world);
    if (!force && key === sentWorld) return;
    sentWorld = key;
    post({ type: "world", world: structuredClone(engine.state.world) });
  }

  const postView = () => engine && post({ type: "view", view: buildView(engine, speed) });
  const postSnapshot = () => engine && post({ type: "snapshot", save: serialize(engine.state) });

  function start(e: Engine): void {
    engine = e;
    speed = 0;
    postWorld(true);
    postView();
    postSnapshot();
  }

  function handle(m: ToWorker): void {
    switch (m.type) {
      case "new":
        start(createEngine(m.seed, m.difficulty));
        return;
      case "load": {
        let e: Engine;
        try {
          e = engineFromState(deserialize(m.save));
        } catch (err) {
          speed = 0;
          post({ type: "error", message: `Save could not be loaded: ${errorText(err)}` });
          return;
        }
        start(e);
        return;
      }
      case "speed":
        speed = m.speed;
        postView();
        return;
      case "snapshot":
        postSnapshot();
        return;
      case "action": {
        if (!engine) {
          post({ type: "actionResult", reqId: m.reqId, ok: false, error: "No game running", diagnostics: [] });
          return;
        }
        try {
          applyAction(engine, m.action);
        } catch (err) {
          if (!(err instanceof ActionError)) throw err;
          post({ type: "actionResult", reqId: m.reqId, ok: false, error: err.message, diagnostics: err.diagnostics });
          return;
        }
        post({ type: "actionResult", reqId: m.reqId, ok: true });
        postWorld(false);
        postView();
        postSnapshot();
        return;
      }
      case "query": {
        let result: QueryResults[Query["kind"]] | null = null;
        if (engine) {
          try {
            result = runQuery(engine, m.query);
          } catch (err) {
            if (!(err instanceof ActionError)) throw err;
          }
        }
        post({ type: "queryResult", reqId: m.reqId, result });
        return;
      }
    }
  }

  function advance(): void {
    if (!engine || speed === 0 || engine.state.ended) return;
    step(engine);
    const s = engine.state;
    if (s.ended) speed = 0;
    postWorld(false);
    postView();
    if (s.day % SNAPSHOT_EVERY === 0 || s.ended) postSnapshot();
  }

  /** A bug (anything but an ActionError) pauses the game and is reported instead of killing the worker silently. */
  function guard(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      speed = 0;
      post({ type: "error", message: `Simulation error: ${errorText(err)}` });
    }
  }

  return {
    get speed() {
      return speed;
    },
    get engine() {
      return engine;
    },
    onMessage: (m) => guard(() => handle(m)),
    tick: () => guard(advance),
  };
}
