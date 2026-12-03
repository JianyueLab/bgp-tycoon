/** Fault engine state stored in `GameState.faults` (M5 plan decision 4, spec §11 "Real faults"). Plain JSON. */

/**
 * Physical faults change the DC state; the others are overlays on the simulated network, applied while the fault is
 * active (`overlay.ts`), so rebuilt filters and customer configs never wipe them out.
 */
export type FaultKind =
  | "optic-degrade"
  | "patch-unplugged"
  | "optic-failed"
  | "pdu-trip"
  | "upstream-session-reset"
  | "upstream-filter"
  | "upstream-congestion"
  | "customer-wrong-as"
  | "customer-extra-prefix"
  | "customer-mtu"
  | "customer-saturation"
  | "remote-hijack"
  | "route-leak"
  | "ddos"
  | "longhaul-cut";

/** Who can remove the cause: the player (DCIM, configs), an upstream, a customer, or someone on the Internet. */
export type FaultOwner = "player" | "supplier" | "customer" | "internet";

/**
 * - `active`: the cause is in the network.
 * - `fixed`: the player repaired it, or the responsible party did after a supplier ticket.
 * - `expired`: the responsible party found it on its own (never for player-owned faults).
 */
export type FaultState = "active" | "fixed" | "expired";

/** What a customer reports; each has its own simulation check of whether it is still there (`kinds.ts`). */
export type Symptom = "linkDown" | "linkErrors" | "remote" | "inbound" | "offline" | "unreachable" | "slow" | "stall" | "full" | "flood";

export interface Fault {
  /** `F-<n>`. */
  id: string;
  kind: FaultKind;
  day: number;
  state: FaultState;
  endDay: number | null;
  /** The service ticket the symptom opened, once a customer noticed. */
  ticket: string | null;
  /** The customer who reports the symptom (and owns the ticket). */
  reporter: string | null;
  /** The reported symptom, with the upstream whose part of the Internet it is about. */
  symptom: { kind: Symptom; upstream: string | null } | null;
  /** Upstream id the fault sits in or arrives through; for a long-haul cut, the carrier's `short`. */
  upstream: string | null;
  /** Customer id the fault is about (the offender for an extra prefix, the victim for a hijack or attack). */
  customer: string | null;
  /** Second customer: the victim of another customer's extra prefix. */
  victim: string | null;
  /** Cross-connect `to` of the circuit a physical fault hits (`upstream:A`, `customer:c2`); a long-haul cut's circuit id. */
  circuit: string | null;
  /** Cable id (degrading patch); the unplugged patch's ends are in `ends`. */
  cable: string | null;
  /** Device port of a failed optic or an unplugged patch, `dev:port`. */
  port: string | null;
  /** The unplugged patch: its id, other end, fibre and length, so it can go back where it was. */
  patch: { id: string; far: { kind: "panel"; panel: string; port: number }; fibre: "SMF" | "MMF"; lengthM: number } | null;
  /** Tripped feed `rack:feed`. */
  feed: string | null;
  /** Kind-specific number: wrong AS, MTU, degradation step in dB, congested capacity or flood size in Mbps. */
  value: number | null;
  /** Bad actor (hijack, leak, attack): name and AS. */
  actor: { name: string; asn: number } | null;
  /** Working day the cause goes away by itself (non-player faults). */
  selfFixDay: number | null;
}

/** `advised`: no fault of theirs, but they saw what hits the player (an attack) and said what they offer. */
export type SupplierTicketState = "open" | "fixed" | "noFault" | "advised";

/** A ticket the player raised with an upstream or a customer about a problem on their side. */
export interface SupplierTicket {
  /** `<party short>-<n>` for upstreams, `<customer id>-<n>` for customers. */
  id: string;
  /** Upstream id or customer id. */
  party: string;
  day: number;
  /** The player's service ticket it refers to, if any. */
  ticket: string | null;
  /** What the player wrote; mail quotes it back. */
  note: string;
  state: SupplierTicketState;
  /** The working day the party answers. */
  answerDay: number;
  /** The fault the party found (hidden from views). */
  fault: string | null;
}

export interface FaultsState {
  rng: { state: number };
  /** Day open play's fault schedule started; null before. */
  start: number | null;
  /** Working day of the next fault draw. */
  nextDay: number | null;
  faults: Fault[];
  supplierTickets: SupplierTicket[];
}

export const newFaults = (seed: number): FaultsState => ({ rng: { state: (seed ^ 0x4641554c) >>> 0 }, start: null, nextDay: null, faults: [], supplierTickets: [] });
