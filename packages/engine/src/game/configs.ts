import { bird2, formatDiagnostic } from "@bgp-tycoon/bird";
import type { CompileOptions, Router } from "@bgp-tycoon/core";
import { generatePlayerConfigs, withConfigs } from "../world/configs/ai.ts";
import { CONFIG_HISTORY_CAP } from "./balance.ts";
import { ActionError, reject } from "./errors.ts";
import { minimalConfig, snippets, type Change } from "./player-configs.ts";
import { addLog, type GameState } from "./state.ts";
import { playerRouter } from "./topology.ts";

const conf = (r: Router) => r.configs["bird.conf"] ?? "";

const AI_LOCKS: CompileOptions = { locked: { rpki: false, communities: false } };

/** Compile options for a router: AI routers use every feature; the player's RPKI stays locked until unlocked. */
export function compileOptions(s: GameState, r: Router): CompileOptions {
  return r.asn === s.world.playerAsn ? { locked: { rpki: !s.unlocked.rpki, communities: false } } : AI_LOCKS;
}

/**
 * Sets a router's applied config and records it: history entry (oldest dropped beyond `CONFIG_HISTORY_CAP`),
 * draft = the applied text, `netVersion` bumped. The text must compile (callers check).
 */
function install(s: GameState, r: Router, text: string, note: string): void {
  r.configs = { ...r.configs, "bird.conf": text };
  const list = (s.history[r.id] ??= []);
  list.push({ day: s.day, text, note });
  if (list.length > CONFIG_HISTORY_CAP) list.splice(0, list.length - CONFIG_HISTORY_CAP);
  s.netVersion++;
}

/**
 * `applyConfig`: compiles `text` for player router `routerId` with the current locks (RPKI until unlocked). Any
 * error diagnostic → `ActionError` carrying all diagnostics, nothing changes. Otherwise the config is applied,
 * recorded in the history and becomes the router's draft.
 */
export function applyConfig(s: GameState, routerId: number, text: string, note = "Applied"): void {
  const r = playerRouter(s.world, routerId);
  const res = bird2.compile({ "bird.conf": text }, compileOptions(s, r));
  const errors = res.diagnostics.filter((d) => d.severity === "error");
  if (res.config === null || errors.length > 0) {
    throw new ActionError(`${r.hostname}: bird.conf has ${errors.length} error${errors.length === 1 ? "" : "s"}: ${errors.map(formatDiagnostic).join("; ")}`, res.diagnostics);
  }
  install(s, r, text, note);
  s.drafts[r.id] = text;
  addLog(s, { kind: "config", text: `${r.hostname}: configuration applied${note === "Applied" ? "" : ` (${note})`}` });
}

/** `rollbackConfig`: applies history entry `index` of the router again. */
export function rollbackConfig(s: GameState, routerId: number, index: number): void {
  const r = playerRouter(s.world, routerId);
  const entry = Number.isSafeInteger(index) ? s.history[r.id]?.[index] : undefined;
  if (!entry) reject(`${r.hostname} has no config history entry ${index}`);
  applyConfig(s, r.id, entry.text, `Rollback to day ${entry.day}`);
}

/**
 * Regenerates every AI router's config for the current world and replaces the ones that changed: the counterparts
 * of a new or cancelled link, IX session or relation, and the routers whose customer cones changed with it. A
 * router edited by an active event keeps its edit; its saved original becomes the new text.
 */
export function refreshAiConfigs(s: GameState): void {
  const fresh = withConfigs(s.world);
  for (const r of s.world.routers) {
    if (r.asn === s.world.playerAsn) continue;
    const text = conf(fresh[r.id]!);
    const edits = s.events.flatMap((e) => e.edits).filter((x) => x.router === r.id);
    for (const edit of edits) edit.original = text;
    if (edits.length === 0 && conf(r) !== text) {
      r.configs = { ...r.configs, "bird.conf": text };
      s.netVersion++;
    }
  }
}

/** Easy: regenerates every player router's config (player mode of the AI generator) and applies the ones that changed. */
export function regeneratePlayerConfigs(s: GameState): void {
  const defaultOnly = new Set(s.customers.filter((c) => c.sessionType === "default").map((c) => c.asn));
  for (const [id, text] of generatePlayerConfigs(s.world, { defaultOnly })) {
    const r = s.world.routers[id]!;
    if (conf(r) === text) continue;
    const res = bird2.compile({ "bird.conf": text }, compileOptions(s, r));
    if (res.config === null) throw new Error(`${r.hostname}: generated config does not compile: ${res.diagnostics.map(formatDiagnostic).join("; ")}`);
    install(s, r, text, "Generated (Easy)");
  }
}

/**
 * After a structural action (or a game-made change such as churn): AI counterparts are regenerated, then the
 * player's configs follow the difficulty — Easy regenerates and applies them, Normal appends commented snippets to
 * the drafts (nothing is applied), Hard leaves them alone. Always bumps `netVersion` (the world changed).
 */
export function syncConfigs(s: GameState, changes: readonly Change[]): void {
  refreshAiConfigs(s);
  if (s.difficulty === "easy") regeneratePlayerConfigs(s);
  else if (s.difficulty === "normal") {
    const draftOf = (id: number) => (s.drafts[id] ??= conf(s.world.routers[id]!));
    for (const c of changes) {
      if (c.kind === "router") s.drafts[c.router] = minimalConfig(s.world, s.world.routers[c.router]!);
      for (const { router, text } of snippets(s.world, s.world.playerAsn, s.day, c, draftOf)) s.drafts[router] = draftOf(router) + text;
    }
  }
  s.netVersion++;
}

/** The new game's first router: Easy gets a generated config, Normal a commented minimal draft, Hard nothing. */
export function setupInitialConfigs(s: GameState): void {
  const home = s.world.routers.find((r) => r.asn === s.world.playerAsn)!;
  if (s.difficulty === "easy") regeneratePlayerConfigs(s);
  else if (s.difficulty === "normal") s.drafts[home.id] = minimalConfig(s.world, home);
}
