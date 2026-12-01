import { formatIp, formatPrefix, parseIp, parsePrefix, type IpAddr, type Prefix } from "@bgp-tycoon/core";
import { GAME_VERSION, type GameState } from "./state.ts";

/**
 * Save format: JSON of the state where every `IpAddr` becomes `{"@ip": "<text>"}` and every `Prefix`
 * `{"@net": "<text>"}` (a v6 value is a `bigint`, which JSON cannot hold). The state's `version` must equal
 * `GAME_VERSION`.
 */

function isAddr(v: object): v is IpAddr | Prefix {
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  return (o.af === 4 && typeof o.v === "number") || (o.af === 6 && typeof o.v === "bigint")
    ? keys.length === 2 || (keys.length === 3 && typeof o.len === "number")
    : false;
}

export function serialize(state: GameState): string {
  return JSON.stringify(state, (_key, value: unknown) => {
    if (typeof value === "object" && value !== null && !Array.isArray(value) && isAddr(value)) {
      return "len" in value ? { "@net": formatPrefix(value) } : { "@ip": formatIp(value) };
    }
    return value;
  });
}

export function deserialize(text: string): GameState {
  const state = JSON.parse(text, (_key, value: unknown) => {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const o = value as Record<string, unknown>;
      if (typeof o["@ip"] === "string") return parseIp(o["@ip"]);
      if (typeof o["@net"] === "string") return parsePrefix(o["@net"]);
    }
    return value;
  }) as GameState;
  if (state.version !== GAME_VERSION) throw new Error(`save version ${String(state.version)} is not supported (expected ${GAME_VERSION})`);
  return state;
}
