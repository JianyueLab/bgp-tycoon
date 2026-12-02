import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** `UPDATE_GOLDEN=1 bun test` rewrites golden files from the current output. */
export const UPDATE = process.env.UPDATE_GOLDEN === "1";

export function goldenFiles(dir: string, suffix: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(suffix))
    .sort()
    .map((f) => join(dir, f));
}

export const readText = (path: string): string => readFileSync(path, "utf8");

/** Compares `actual` with the golden file, or rewrites it in update mode. Returns the expected text. */
export function golden(path: string, actual: string): string {
  if (UPDATE) {
    writeFileSync(path, actual);
    return actual;
  }
  return readText(path);
}

/** JSON with `bigint` written as strings. */
export const stableJson = (v: unknown): string => `${JSON.stringify(v, (_, x: unknown) => (typeof x === "bigint" ? x.toString() : x), 2)}\n`;
