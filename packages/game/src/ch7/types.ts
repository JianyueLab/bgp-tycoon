/** Chapter 7, the acquisition (spec §13): state stored in `GameState.ch7`. Plain JSON. */

/**
 * - 0 not started.
 * - 1 due diligence: the data room and read-only logins are open; the report is due.
 * - 2 the offer: negotiation, financing and the board's approval, until the deal closes.
 * - 3 interconnect the networks and bring up BGP between them.
 * - 4 the target's routers run our AS; their customers keep peering with the old one through `local-as`.
 * - 5 the target's routers join our OSPF and iBGP backbone.
 * - 6 the target's prefixes and its customers' leave from our AS, ROAs and route objects follow, the old AS
 *   announces nothing.
 * - 7 the old AS goes back to the RIR, and the target's upstream contract is given notice.
 * - 8 done: the board's final review is scheduled.
 */
export type Ch7Step = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Migration steps by the key their day is kept under. */
export const CH7_DONE_KEYS = ["interconnect", "localAs", "backbone", "prefixes", "retired"] as const;
export type Ch7DoneKey = (typeof CH7_DONE_KEYS)[number];

export type Ch7Grade = "A" | "B" | "C" | "D";

/** A morning on which a target customer had no route to the Internet and back, during the migration. */
export interface Ch7Outage {
  day: number;
  /** The target customer's id (`acq-c<n>`). */
  customer: string;
}

export interface Ch7State {
  step: Ch7Step;
  /** Day the CEO proposed the acquisition. */
  start: number | null;
  /** Day the deal closed: the migration and its SLA count start. */
  closed: number | null;
  /** Day each migration step was done. */
  done: Partial<Record<Ch7DoneKey, number>>;
  /** Mornings each target customer was cut off while the migration ran. */
  outages: Ch7Outage[];
  /** The last morning sampled for outages. */
  sampled: number | null;
  /** The migration's grade, from its outages, once done. */
  grade: Ch7Grade | null;
}

export const emptyCh7 = (): Ch7State => ({ step: 0, start: null, closed: null, done: {}, outages: [], sampled: null, grade: null });
