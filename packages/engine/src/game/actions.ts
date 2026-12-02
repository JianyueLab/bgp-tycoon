import type { RouterModelId } from "@bgp-tycoon/core";
import { acceptOffer, cancelPeering, cancelTransit, declineOffer, orderTransit, requestPeering, resizeTransit } from "./commercial.ts";
import { applyConfig, rollbackConfig, syncConfigs } from "./configs.ts";
import type { Engine } from "./engine.ts";
import { ActionError } from "./errors.ts";
import { buyRouter, cancelCircuit, joinIx, leaveIx, orderCircuit, releaseRack, rentRack, resizeCircuit, sellRouter } from "./infra.ts";
import type { Change } from "./player-configs.ts";
import type { GameState } from "./state.ts";

/** A player action, applied between days. Router and link ids are those of the current state. */
export type Action =
  | { type: "rentRack"; datacenter: number }
  | { type: "releaseRack"; datacenter: number }
  | { type: "buyRouter"; datacenter: number; model: RouterModelId }
  | { type: "sellRouter"; router: number }
  | { type: "orderCircuit"; a: number; b: number; mbps: number }
  | { type: "cancelCircuit"; link: number }
  /** `circuit`: the link id of a backbone circuit. */
  | { type: "resizeCircuit"; circuit: number; mbps: number }
  | { type: "joinIx"; ix: number; router: number; speedMbps: number }
  | { type: "leaveIx"; ix: number; router: number }
  | { type: "orderTransit"; provider: number; router: number; portMbps: number; commitMbps: number }
  /** Changes the port, the commit or both (at least one). */
  | { type: "resizeTransit"; provider: number; portMbps?: number; commitMbps?: number }
  | { type: "cancelTransit"; provider: number }
  | { type: "requestPeering"; asn: number; via: { ix: number } | { pni: number } }
  | { type: "cancelPeering"; asn: number }
  | { type: "acceptOffer"; offer: number; router: number }
  | { type: "declineOffer"; offer: number }
  | { type: "applyConfig"; router: number; text: string }
  | { type: "rollbackConfig"; router: number; index: number };

type Handler<T extends Action["type"]> = (s: GameState, a: Extract<Action, { type: T }>) => Change[] | null;

/** Each handler validates and mutates; it returns structural changes (then `syncConfigs` runs), or null for none. */
const HANDLERS: { [T in Action["type"]]: Handler<T> } = {
  rentRack,
  releaseRack,
  buyRouter,
  sellRouter,
  orderCircuit,
  cancelCircuit,
  resizeCircuit,
  joinIx,
  leaveIx,
  orderTransit,
  cancelTransit,
  resizeTransit,
  requestPeering,
  cancelPeering,
  acceptOffer,
  declineOffer,
  applyConfig: (s, a) => (applyConfig(s, a.router, a.text), null),
  rollbackConfig: (s, a) => (rollbackConfig(s, a.router, a.index), null),
};

/**
 * Applies one action atomically: it runs on a copy of the state, which replaces the state's contents only when the
 * action succeeds, so an `ActionError` leaves `e.state` exactly as it was. Structural actions then regenerate AI
 * counterparts and the player's configs per difficulty (`syncConfigs`).
 */
export function applyAction(e: Engine, a: Action): void {
  if (e.state.ended) throw new ActionError("The game has ended");
  const handler = HANDLERS[a.type] as Handler<Action["type"]> | undefined;
  if (!handler) throw new ActionError(`Unknown action ${String(a.type)}`);
  const draft = structuredClone(e.state);
  const changes = handler(draft, a);
  if (changes !== null) syncConfigs(draft, changes);
  Object.assign(e.state, draft);
}
