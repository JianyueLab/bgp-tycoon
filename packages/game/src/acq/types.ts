/**
 * M7 Task 1 (the acquisition target): state stored in `GameState.acq`. Plain JSON. The target is a seeded regional
 * ISP with its own ASN and address space, two vendor-x routers at its own site, 15–25 BGP customers and one upstream.
 */
import type { VxState } from "@bgp-tycoon/persona";
import type { Quote } from "../finance/contracts.ts";
import type { UpstreamSpec } from "../world/names.ts";

import type { TargetCustomer, TargetFlaw } from "../deal/types.ts";

/** The target as the deal sees it is `deal/types.ts`'s `Target`; the generator seeds its flaws and customers. */
export { FINDING_KINDS, type FindingKind, type Target, type TargetCustomer, type TargetFlaw, type TargetSupplier } from "../deal/types.ts";

/** The target company and its site. */
export interface AcqNames {
  name: string;
  short: string;
  domain: string;
  city: string;
  /** Lower-case site in hostnames and the datacenter id (`klm1`); upper-case in order numbers. */
  site: string;
  siteCode: string;
  /** Their point of presence: a datacenter in their city, the rack their routers are in and its patch panel. */
  dc: { name: string; operator: string; domain: string };
  rack: string;
  panel: string;
  asn: number;
  /** Their /22 and /32. */
  prefix4: string;
  prefix6: string;
}

/** A target router, read-only (`dd-audit` login) until ownership transfers. */
export interface AcqRouter {
  id: string;
  hostname: string;
  /** Its configuration as sold; the player device gets its own copy at the transfer. */
  vx: VxState;
}

/** A target customer and how it is connected. */
export interface AcqCustomer extends TargetCustomer {
  /** Router of the target it hangs off and the port there. */
  router: string;
  port: string;
  /** Link nets from the target's space: the router takes the first address, the customer the second. */
  link4: string;
  link6: string;
  /** Contract number as the data room shows it. */
  contract: string;
  /** Traffic it sends and receives at peak, Mbps. */
  demandMbps: number;
  /** Unpaid invoices, dollars (0: none). */
  overdue: number;
}

/** The target's upstream and its transit contract. */
export interface AcqUpstream {
  spec: UpstreamSpec;
  /** Contract number as the data room shows it. */
  contract: string;
  quote: Quote;
  monthsLeft: number;
}

/** One month of the target's financials, oldest first; dollars. */
export interface AcqMonth {
  /** Months before the data room opened: 12 … 1. */
  ago: number;
  revenue: number;
  transit: number;
  colocation: number;
  staff: number;
  other: number;
}

/** The target's RIR objects (holder: the target until the transfer). */
export interface AcqRegistry {
  roas: { prefix: string; maxLen: number; asn: number }[];
  routes: { prefix: string; origin: number }[];
}

export interface AcqState {
  names: AcqNames;
  routers: AcqRouter[];
  customers: AcqCustomer[];
  upstream: AcqUpstream;
  months: AcqMonth[];
  registry: AcqRegistry;
  flaws: TargetFlaw[];
  /** Day the data room opened (`unlockAcquisition`). */
  day: number;
  /** Day ownership transferred (`transferOwnership`); null before. */
  owned: number | null;
  /** Day the player returned the target's ASN to the RIR; null before. */
  asnReturned: number | null;
}
