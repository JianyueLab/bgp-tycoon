/** M6 Task 3 (second city): state stored in `GameState.city2`. Plain JSON. */
import type { UpstreamSpec } from "../world/names.ts";

export type CircuitSpeed = "10G" | "100G";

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

/** A long-haul circuit between the home datacenter (A end) and the second city's (B end). */
export interface Circuit {
  id: string;
  /** The carrier's `short`. */
  carrier: string;
  speed: CircuitSpeed;
  /** Fibre route length, km. */
  km: number;
  /** One-way latency, µs. */
  latencyUs: number;
  ordered: number;
  /** Working day the carrier hands the circuit over. */
  dueDay: number;
  delivered: number | null;
  /** Cross-connects at the A end (home) and B end (second city). */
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
