import { STATE_VERSION, type GameState } from "./state.ts";

/**
 * Save format: JSON with each `bigint` (IPv6 addresses) written as `{"$bigint": "<decimal>"}`. A plain string
 * would be ambiguous: file contents are strings too.
 */
export function encodeState(state: GameState): string {
  return JSON.stringify(state, (_, v: unknown) => (typeof v === "bigint" ? { $bigint: v.toString() } : v));
}

export function decodeState(data: string): GameState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data, (_, v: unknown) => {
      if (v !== null && typeof v === "object" && !Array.isArray(v) && "$bigint" in v && Object.keys(v).length === 1) {
        const big = v.$bigint;
        if (typeof big === "string" && /^-?\d+$/.test(big)) return BigInt(big);
      }
      return v;
    });
  } catch {
    throw new Error("not a bgp-tycoon save");
  }
  const s = parsed as Partial<GameState> | null;
  if (s === null || typeof s !== "object" || typeof s.version !== "number") throw new Error("not a bgp-tycoon save");
  if (s.version !== STATE_VERSION) throw new Error(`save version ${s.version} is not supported (expected ${STATE_VERSION})`);
  if (typeof s.day !== "number" || typeof s.cash !== "number" || !s.world || !Array.isArray(s.mail) || !s.scenario || !Array.isArray(s.ledger)) {
    throw new Error("save is incomplete");
  }
  return s as GameState;
}
