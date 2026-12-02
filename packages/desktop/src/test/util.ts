import { createGame } from "@bgp-tycoon/game";
import type { Terminal } from "@xterm/xterm";
import { MUTATING, type Client, type GameApi, type View } from "../rpc.ts";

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
