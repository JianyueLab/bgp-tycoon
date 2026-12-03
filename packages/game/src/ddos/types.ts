/** DDoS mitigation bought from upstreams (M6 Task 5), stored in `GameState.ddos`. Plain JSON. */

/** A scrubbing order: attack traffic for `prefix` entering through `upstream` is cleaned on days `day`–`until`. */
export interface ScrubOrder {
  /** `SCR-<n>`. */
  id: string;
  /** Upstream id. */
  upstream: string;
  prefix: string;
  day: number;
  until: number;
}

export interface DdosState {
  scrubs: ScrubOrder[];
}

export const newDdos = (): DdosState => ({ scrubs: [] });
