import { bird2 } from "@bgp-tycoon/bird";
import type { CompiledConfig, CompileResult, Router, World } from "@bgp-tycoon/core";
import { computeNetwork } from "../net/compute.ts";
import type { NetState, Roa } from "../net/types.ts";
import { compileOptions, setupInitialConfigs } from "./configs.ts";
import { initialState, type Difficulty, type GameState } from "./state.ts";

/**
 * A game state plus derived caches, which are never saved: compiled configs (by hostname and text), the `NetState`
 * of the current `netVersion`, and named values from `derive`. Actions go through `applyAction`, days through
 * `step` (`day.ts`).
 */
export interface Engine {
  state: GameState;
  /** Compiled config per hostname, valid while the text and lock options match. */
  compiled: Map<string, { text: string; locks: string; result: CompileResult }>;
  net: NetState | null;
  netVersion: number;
  derived: Map<string, { key: string; value: unknown }>;
  /** Test hook: how often the network was computed. */
  stats: { netComputes: number };
}

export function engineFromState(state: GameState): Engine {
  return { state, compiled: new Map(), net: null, netVersion: -1, derived: new Map(), stats: { netComputes: 0 } };
}

/** A new game: generated world, home rack and router, start cash, and the first router's config per difficulty. */
export function createGame(seed: string, difficulty: Difficulty): GameState {
  const s = initialState(seed, difficulty);
  setupInitialConfigs(s);
  return s;
}

export function createEngine(seed: string, difficulty: Difficulty): Engine {
  return engineFromState(createGame(seed, difficulty));
}

/** Compiles a router's applied `bird.conf`, cached by text and options. */
export function compiledOf(e: Engine, r: Router): CompileResult {
  const text = r.configs["bird.conf"] ?? "";
  const opts = compileOptions(e.state, r);
  const locks = JSON.stringify(opts.locked);
  const hit = e.compiled.get(r.hostname);
  if (hit && hit.text === text && hit.locks === locks) return hit.result;
  const result = bird2.compile({ "bird.conf": text }, opts);
  e.compiled.set(r.hostname, { text, locks, result });
  return result;
}

/** ROAs published by the game before RIR applications exist: every AS's blocks, up to /24 and /48. */
export function gameRoas(w: World): Roa[] {
  return w.ases.flatMap((a) => [...a.blocks4, ...a.blocks6].map((prefix) => ({ prefix, maxLen: Math.max(prefix.len, prefix.af === 4 ? 24 : 48), asn: a.asn })));
}

/** The converged network of the current state; recomputed only when `state.netVersion` changed. */
export function netOf(e: Engine): NetState {
  const s = e.state;
  if (e.net === null || e.netVersion !== s.netVersion) {
    const configs: (CompiledConfig | null)[] = s.world.routers.map((r) => compiledOf(e, r).config);
    e.net = computeNetwork(s.world, configs, { ixDown: s.ixDown, roas: gameRoas(s.world) });
    e.netVersion = s.netVersion;
    e.stats.netComputes++;
  }
  return e.net;
}

/**
 * A derived value cached on the engine under `name` until `key` changes (e.g. `${netVersion}:${month}`). For
 * per-day modules (traffic, score) that must not recompute when nothing changed.
 */
export function derive<T>(e: Engine, name: string, key: string, compute: () => T): T {
  const hit = e.derived.get(name);
  if (hit && hit.key === key) return hit.value as T;
  const value = compute();
  e.derived.set(name, { key, value });
  return value;
}
