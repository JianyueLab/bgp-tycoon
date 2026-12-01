import type { World } from "@bgp-tycoon/core";
import type { NetState } from "@bgp-tycoon/engine";

/**
 * Local stand-ins for the engine CLI (`engine/src/cli/`, built in parallel). Integration replaces the imports of
 * this file with `@bgp-tycoon/engine` and deletes it.
 */

/** One line of a unified diff: kept (" "), inserted ("+") or deleted ("-"). */
export interface DiffLine { op: " " | "+" | "-"; text: string }

/** Runs one `birdc` command line on `router` and returns its output text. */
export function runCommand(_net: NetState, world: World, router: number, line: string): string {
  const hostname = world.routers[router]?.hostname ?? `#${router}`;
  return `${hostname}: ${line.trim()}: not implemented yet`;
}

/** Line diff of `a` → `b`. */
export function diffLines(a: string, b: string): DiffLine[] {
  const x = a.split("\n");
  const y = b.split("\n");
  if (a === b) return x.map((text) => ({ op: " ", text }));
  return [...x.map((text): DiffLine => ({ op: "-", text })), ...y.map((text): DiffLine => ({ op: "+", text }))];
}
