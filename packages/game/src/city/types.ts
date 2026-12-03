/** M6 Task 3 (second city): state stored in `GameState.city2`. Plain JSON. */
import type { UpstreamSpec } from "../world/names.ts";

export type CircuitSpeed = "10G" | "100G";

/**
 * Where a long-haul circuit runs: home (A end) to the second city (B end), or (M7) home or the second city (A end) to
 * the acquired company's site (B end).
 */
export const CIRCUIT_ROUTES = ["city", "home-acq", "city-acq"] as const;
export type CircuitRoute = (typeof CIRCUIT_ROUTES)[number];

/** The second city and its remote datacenter, seeded at unlock. */
export interface CityNames {
  city: string;
  stem: string;
  /** Lower-case site in hostnames and the datacenter id (`vsb1`); upper-case in order numbers (`VSB1`). */
  site: string;
  siteCode: string;
  dc: { name: string; operator: string; domain: string };
  racks: string[];
  panels: string[];
  /** Straight-line distance from the home city, km. */
  distanceKm: number;
  /** Cross-connect and circuit numbering at this site. */
  xcBase: number;
}

/** A long-haul carrier: its fibre route is `routeFactor` times the straight line; `price` scales its price list. */
export interface CarrierSpec {
  name: string;
  short: string;
  domain: string;
  routeFactor: number;
  price: number;
  /** Working days from order to delivery (10–20). */
  leadDays: number;
}

/** A long-haul circuit between two of the player's datacenters, on `route`. */
export interface Circuit {
  id: string;
  /** The carrier's `short`. */
  carrier: string;
  route: CircuitRoute;
  speed: CircuitSpeed;
  /** Fibre route length, km. */
  km: number;
  /** One-way latency, µs. */
  latencyUs: number;
  ordered: number;
  /** Working day the carrier hands the circuit over. */
  dueDay: number;
  delivered: number | null;
  /** Cross-connects at the A end and the B end of its route. */
  xcA: string;
  xcB: string;
  /** Supplier contract for the monthly fee; billing starts on delivery. */
  contract: string;
  /** Fibre cut: no light at either end until repaired (chapter 6 fault). */
  cut: boolean;
}

export interface CityState {
  names: CityNames;
  /** The second city's transit upstream, label `C`. */
  upstream: UpstreamSpec;
  carriers: CarrierSpec[];
  circuits: Circuit[];
  /** The upstream's transit contract; billing starts the first morning its port is up. */
  transit: string;
}

/**
 * Chapter 6, second city (`GameState.ch6`): 0 not started, 1 rack a router in the remote datacenter, 2 order a
 * long-haul circuit, 3 OSPF and iBGP across the cities, 4 the second city's upstream, 5 the dual-homed customer on
 * both legs, 6 hot or cold potato, 7 the long-haul cut, 8 done.
 */
export type Ch6Step = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type Potato = "hot" | "cold";

/** The long-haul cut chapter 6 ends with, while it lasts and as it was graded. */
export interface Ch6Drill {
  /** Day of the cut. */
  day: number;
  /** The `longhaul-cut` fault and its circuit. */
  fault: string;
  circuit: string;
  /** The dual-homed customer stayed reachable at every check during the cut. */
  ok: boolean;
  /** Another long-haul circuit carried the backbone at every check during the cut. */
  backbone: boolean;
}

export interface Ch6State {
  step: Ch6Step;
  /** The dual-homed customer the sales lead brings in. */
  customer: string | null;
  /** The traffic engineering the network ran when step 6 was done. */
  potato: Potato | null;
  drill: Ch6Drill | null;
  /** Working day of the next cut, after step 6 or after a failed one. */
  drillDay: number | null;
}

export const emptyCh6 = (): Ch6State => ({ step: 0, customer: null, potato: null, drill: null, drillDay: null });
