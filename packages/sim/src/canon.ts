import type { GameState } from "./game/state.ts";
import { hashString } from "./rng.ts";

/** JSON with object keys sorted recursively; undefined properties omitted. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(obj).sort()) {
    const v = obj[key];
    if (v === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${canonicalJson(v)}`);
  }
  return `{${parts.join(",")}}`;
}

/** FNV-1a 32 of the canonical JSON, 8 lowercase hex chars. */
export function stateHash(state: GameState): string {
  return hashString(canonicalJson(state)).toString(16).padStart(8, "0");
}
