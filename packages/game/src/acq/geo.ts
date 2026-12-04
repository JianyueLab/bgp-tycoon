/**
 * Where the acquisition target is (M7): its city is never the home city or the second city, so the carriers reach it
 * by long-haul from both. Distances come from their own stream of the world seed: the generator's output is the same
 * whether or not anyone asked.
 */
import { newCity } from "../city/names.ts";
import { rng, type WorldNames } from "../world/names.ts";
import type { AcqState } from "./types.ts";

/** Straight-line distances from the target's city to the home city and to the second city, km (a real triangle). */
export function acqDistances(seed: number, n: WorldNames): { home: number; city: number } {
  const r = rng((seed ^ 0x6e0d15) >>> 0);
  const int = (lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
  const d = newCity(seed, n).names.distanceKm;
  const home = int(220, 850);
  const city = int(Math.max(150, Math.abs(home - d) + 60), home + d - 60);
  return { home, city };
}

/** Cross-connect number `k` at the target's site: its upstream is 0, customers 1 and up, long-haul ends 5000 and up. */
export function acqXcId(a: Pick<AcqState, "names" | "upstream">, k: number): string {
  const base = Number(a.upstream.spec.xc.slice(-6));
  return `XC-${a.names.siteCode}-${String(base + k * 37).padStart(6, "0")}`;
}
