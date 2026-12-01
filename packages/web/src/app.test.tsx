import { afterAll, beforeAll, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ToWorker, View } from "./protocol.ts";
import { connect, view, world, type WorkerLike } from "./store.ts";
import { newGame } from "./ui/model/fixture.ts";

// Narrower than MIN_WIDTH, so App shows the notice instead of the game.
beforeAll(() => GlobalRegistrator.register({ width: 800, height: 600 }));
afterAll(() => GlobalRegistrator.unregister());

// Imported after happy-dom registers so preact and the app see `document` and `window`.
const { render } = await import("preact");
const { act: flush } = await import("preact/test-utils");
const { App } = await import("./app.tsx");

const speeds = (sent: ToWorker[]) => sent.filter((m) => m.type === "speed").map((m) => (m as { speed: number }).speed);

test("a running game pauses behind the narrow-window notice and when the tab is hidden", () => {
  const sent: ToWorker[] = [];
  const w: WorkerLike = { onmessage: null, postMessage: (m) => void sent.push(m) };
  connect(w);
  const g = newGame("app-pause");
  world.value = g.world;
  const running: View = { ...g.view, speed: 2 };
  w.onmessage?.({ data: { type: "view", view: running } } as MessageEvent);
  const root = document.createElement("div");
  document.body.append(root);
  flush(() => render(<App />, root));
  expect(root.textContent).toContain("Desktop browser required.");
  expect(speeds(sent)).toEqual([0]);

  w.onmessage?.({ data: { type: "view", view: running } } as MessageEvent);
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
  expect(speeds(sent)).toEqual([0, 0]);

  flush(() => render(null, root));
  root.remove();
  world.value = null;
  view.value = null;
});
