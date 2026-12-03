import { createGame } from "@bgp-tycoon/game";
import { DEFAULT_COMPANY, newNames, type UpstreamSpec } from "@bgp-tycoon/game/names";
import type { Terminal } from "@xterm/xterm";
import { MUTATING, type Client, type GameApi, type View } from "../rpc.ts";

/** World names of `testGame()` (seed 1, default company). */
export const N = newNames(1, DEFAULT_COMPANY);
/** Device ids of the first, second and third story router. */
export const [R1, R2, R3] = N.routers as [string, string, string];
export const UP: UpstreamSpec = N.upstreams[0]!;
export const UP_B: UpstreamSpec = N.upstreams[1]!;
/** A player device's hostname (`br1.ald1.northline.net`). */
export const host = (dev: string) => `${dev}.${N.domain}`;
/** A device id's short host name, as in the shell prompt (`br1`). */
export const short = (dev: string) => dev.split(".")[0]!;

/** The real game after `newGame(seed)`; typed as the RPC surface, which the engine must implement. */
export function testGame(seed = 1): GameApi {
  const game: GameApi = createGame();
  game.newGame(seed);
  return game;
}

export type DirectClient = Client & { calls: { method: string; args: unknown[] }[] };

/** A `Client` that calls `game` directly (no worker), pushing the view after mutating calls as the worker does. */
export function directClient(game: GameApi): DirectClient {
  const listeners = new Set<(v: View) => void>();
  const calls: { method: string; args: unknown[] }[] = [];
  const client: Record<string, unknown> = {
    calls,
    onView(l: (v: View) => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
  for (const method of Object.keys(game) as (keyof GameApi)[]) {
    client[method] = async (...args: unknown[]) => {
      calls.push({ method, args });
      const value = await (game[method] as (...a: unknown[]) => unknown)(...args);
      if (!MUTATING.includes(method)) return value;
      const view = game.view();
      for (const l of listeners) l(view);
      return value;
    };
  }
  return client as unknown as DirectClient;
}

/** Resolves once xterm has parsed everything written so far. */
export function flush(term: Terminal): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  term.write("", resolve);
  return promise;
}

/** Visible lines of an xterm buffer, right-trimmed, without trailing empty lines. */
export async function screen(term: Terminal): Promise<string[]> {
  await flush(term);
  const buf = term.buffer.active;
  const lines: string[] = [];
  for (let y = 0; y < buf.length; y++) lines.push(buf.getLine(y)?.translateToString(true) ?? "");
  while (lines.length && lines.at(-1) === "") lines.pop();
  return lines;
}

/** Cursor position (absolute buffer row) after pending writes. */
export async function cursor(term: Terminal): Promise<{ x: number; y: number }> {
  await flush(term);
  return { x: term.buffer.active.cursorX, y: term.buffer.active.cursorY + term.buffer.active.baseY };
}
